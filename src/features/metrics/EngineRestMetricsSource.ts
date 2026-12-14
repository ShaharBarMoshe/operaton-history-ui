/**
 * MetricsSource over the standard Camunda 7 / Operaton REST API (P6.2 - P6.5). All REST work in the app
 * goes through here. Every request shares one limiter, so at most `maxConcurrency` (default 6) are in
 * flight at a time across all widgets.
 */
import {
  createEngineClient,
  type EngineClient,
  type EngineClientOptions,
  type QueryParams,
} from '@/api/client';
import { createLimiter, type Limiter } from '@/api/concurrency';
import { parseEngineDate, toEngineDate } from '@/api/dates';
import { EngineApiError } from '@/api/errors';
import {
  countSchema,
  durationReportSchema,
  historicActivityInstanceListSchema,
  historicIncidentListSchema,
  historicIncidentSchema,
  historicProcessInstanceListSchema,
  historicProcessInstanceSchema,
  historicVariableInstanceListSchema,
  processDefinitionListSchema,
  processDefinitionXmlSchema,
  versionSchema,
  type HistoricIncident,
  type HistoricProcessInstance,
} from '@/api/schemas';
import {
  businessErrorEndEvents,
  classifyOutcome,
  outcomeConfigFor,
  type ClassifiableIncident,
} from '@/config/outcomes';
import { sortProcessKeys } from '@/config/processes';
import { z } from 'zod';
import {
  aggregateActivityStats,
  averageDuration,
  durationSeries,
  type FinishedDurationRow,
} from './aggregate';
import { buildBuckets } from './bucketing';
import {
  combineOutcomeCounts,
  createdWindow,
  finishedWindow,
  instanceListPlan,
  outcomeCountRequests,
  pickEndActivityId,
  SORT_FIELD_TO_ENGINE,
  startedWindow,
  toPostBody,
  type OutcomeCountResults,
  type ScopeParams,
  type Window,
} from './engineQueries';
import type {
  ActivityExecution,
  ActivityStat,
  DurationBucket,
  IncidentInfo,
  IncidentQuery,
  InstanceDetail,
  InstanceListQuery,
  InstancePage,
  InstanceRow,
  Kpis,
  MetricsQuery,
  MetricsScope,
  MetricsSource,
  OutcomeBucket,
  ProcessDefinitionInfo,
  ProcessSummary,
  VariableInfo,
} from './MetricsSource';

export interface EngineRestMetricsSourceOptions extends Omit<EngineClientOptions, 'schedule'> {
  /** Maximum requests in flight (ADR 0001). */
  maxConcurrency?: number;
  /** Page size for paged history fetches. */
  pageSize?: number;
  /** How long shared raw fetches (definitions, finished instances) are reused, in ms. */
  memoTtlMs?: number;
  /** Clock, injectable for tests. */
  now?: () => number;
}

const ID_EXCLUSION_CAP = 1000;
const idOnlySchema = z.array(z.object({ id: z.string() }));

function toIncidentInfo(i: HistoricIncident): IncidentInfo {
  return {
    id: i.id,
    processInstanceId: i.processInstanceId ?? null,
    processDefinitionKey: i.processDefinitionKey ?? null,
    activityId: i.activityId ?? null,
    failedActivityId: i.failedActivityId ?? null,
    incidentType: i.incidentType,
    message: i.incidentMessage ?? null,
    createTime: parseEngineDate(i.createTime) ?? new Date(0),
    endTime: parseEngineDate(i.endTime),
    state: i.open
      ? 'open'
      : i.deleted
        ? 'deleted'
        : i.resolved
          ? 'resolved'
          : i.endTime
            ? 'resolved'
            : 'open',
  };
}

export class EngineRestMetricsSource implements MetricsSource {
  readonly client: EngineClient;
  readonly limiter: Limiter;
  private readonly probeClient: EngineClient;
  private readonly pageSize: number;
  private readonly memoTtlMs: number;
  private readonly now: () => number;
  private readonly memo = new Map<string, { at: number; value: Promise<unknown> }>();

  constructor(options: EngineRestMetricsSourceOptions = {}) {
    this.limiter = createLimiter(options.maxConcurrency ?? 6);
    this.client = createEngineClient({ ...options, schedule: this.limiter });
    this.probeClient = createEngineClient(options);
    this.pageSize = options.pageSize ?? 1000;
    this.memoTtlMs = options.memoTtlMs ?? 30_000;
    this.now = options.now ?? (() => Date.now());
  }

  /**
   * Share one in-flight fetch between callers for a short time (e.g. KPIs and the duration chart).
   * The shared request never uses a caller's AbortSignal (one caller leaving, e.g. a StrictMode remount,
   * must not fail the others); a caller that aborts only stops waiting.
   */
  private remember<T>(key: string, factory: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const hit = this.memo.get(key);
    const t = this.now();
    let value: Promise<T>;
    if (hit && t - hit.at < this.memoTtlMs) {
      value = hit.value as Promise<T>;
    } else {
      value = factory();
      this.memo.set(key, { at: t, value });
      value.catch(() => this.memo.delete(key));
    }
    if (!signal) return value;
    return new Promise<T>((resolve, reject) => {
      const onAbort = () =>
        reject(
          new EngineApiError({
            status: 0,
            type: 'AbortError',
            message: 'Request aborted',
            kind: 'aborted',
            path: key,
          }),
        );
      if (signal.aborted) return onAbort();
      signal.addEventListener('abort', onAbort, { once: true });
      value.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
    });
  }

  private async count(path: string, params: QueryParams, signal?: AbortSignal): Promise<number> {
    return (await this.client.get(path, params, countSchema, { signal })).count;
  }

  private async countPost(
    path: string,
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<number> {
    return (await this.client.post(path, toPostBody(body, toEngineDate), countSchema, { signal })).count;
  }

  // ---------- definitions ----------

  async getProcesses(signal?: AbortSignal): Promise<ProcessSummary[]> {
    return this.remember(
      'processes',
      async () => {
        const defs = await this.client.get(
          '/process-definition',
          { sortBy: 'version', sortOrder: 'desc', maxResults: 1000 },
          processDefinitionListSchema,
        );
        const byKey = new Map<string, ProcessDefinitionInfo[]>();
        for (const d of defs) {
          const info: ProcessDefinitionInfo = {
            id: d.id,
            key: d.key,
            name: d.name ?? null,
            version: d.version,
          };
          byKey.set(d.key, [...(byKey.get(d.key) ?? []), info]);
        }
        return sortProcessKeys([...byKey.keys()]).map((key) => {
          const versions = [...byKey.get(key)!].sort((a, b) => b.version - a.version);
          return { key, name: versions[0]!.name, latest: versions[0]!, versions };
        });
      },
      signal,
    );
  }

  private async definitionsFor(scope: MetricsScope, signal?: AbortSignal): Promise<ProcessDefinitionInfo[]> {
    if (!scope.processKey) return [];
    const processes = await this.getProcesses(signal);
    const p = processes.find((x) => x.key === scope.processKey);
    if (!p) return [];
    return scope.version ? p.versions.filter((v) => v.version === scope.version) : p.versions;
  }

  /** Engine filter for a scope; a specific version resolves to its definition id. */
  private async scopeParams(scope: MetricsScope, signal?: AbortSignal): Promise<ScopeParams> {
    if (!scope.processKey) return {};
    if (scope.version) {
      const [def] = await this.definitionsFor(scope, signal);
      // Unknown version: an impossible id yields empty results rather than silently widening the scope.
      return { processDefinitionId: def?.id ?? `${scope.processKey}:${scope.version}:missing` };
    }
    return { processDefinitionKey: scope.processKey };
  }

  // ---------- counts & series ----------

  private async outcomeCounts(
    scope: ScopeParams,
    w: Window,
    processKey: string | undefined,
    signal?: AbortSignal,
  ) {
    const req = outcomeCountRequests(scope, w, processKey);
    const path = '/history/process-instance/count';
    const [finished, completed, completedWithIncidents, businessError, businessErrorWithIncidents] =
      await Promise.all([
        this.count(path, req.finished, signal),
        this.count(path, req.completed, signal),
        this.count(path, req.completedWithIncidents, signal),
        req.businessError ? this.count(path, req.businessError, signal) : Promise.resolve(undefined),
        req.businessErrorWithIncidents
          ? this.count(path, req.businessErrorWithIncidents, signal)
          : Promise.resolve(undefined),
      ]);
    const results: OutcomeCountResults = { finished, completed, completedWithIncidents };
    if (businessError !== undefined) results.businessError = businessError;
    if (businessErrorWithIncidents !== undefined)
      results.businessErrorWithIncidents = businessErrorWithIncidents;
    return { finished, counts: combineOutcomeCounts(results) };
  }

  /** Finished instances in a window (only the fields duration stats need), paged and memoised. */
  private finishedRows(scope: ScopeParams, w: Window, signal?: AbortSignal): Promise<FinishedDurationRow[]> {
    const params: QueryParams = { ...scope, ...finishedWindow(w), finished: true };
    const key = `finished:${JSON.stringify(params)}`;
    return this.remember(
      key,
      async () => {
        const total = await this.count('/history/process-instance/count', params);
        const pages = Math.ceil(total / this.pageSize);
        const results = await Promise.all(
          Array.from({ length: pages }, (_, i) =>
            this.client.get(
              '/history/process-instance',
              {
                ...params,
                sortBy: 'instanceId',
                sortOrder: 'asc',
                firstResult: i * this.pageSize,
                maxResults: this.pageSize,
              },
              historicProcessInstanceListSchema,
            ),
          ),
        );
        return results
          .flat()
          .map((r) => ({ endTime: r.endTime ?? null, durationInMillis: r.durationInMillis ?? null }));
      },
      signal,
    );
  }

  async getKpis(query: MetricsQuery, signal?: AbortSignal): Promise<Kpis> {
    const scope = await this.scopeParams(query, signal);
    const w: Window = { start: query.start, end: query.end };
    const [started, outcome, openIncidents, rows] = await Promise.all([
      this.count('/history/process-instance/count', { ...scope, ...startedWindow(w) }, signal),
      this.outcomeCounts(scope, w, query.processKey, signal),
      // Snapshot "now", not period-bound (docs/metrics.md).
      this.count('/history/incident/count', { ...scope, open: true }, signal),
      this.finishedRows(scope, w, signal),
    ]);
    return {
      started,
      finished: outcome.finished,
      succeeded: outcome.counts.SUCCESS,
      businessErrors: outcome.counts.BUSINESS_ERROR,
      technicalFailures: outcome.counts.TECHNICAL_FAILURE,
      avgDurationMs: averageDuration(rows),
      openIncidents,
    };
  }

  async getOutcomeSeries(query: MetricsQuery, signal?: AbortSignal): Promise<OutcomeBucket[]> {
    const scope = await this.scopeParams(query, signal);
    const buckets = buildBuckets(query.start, query.end, query.granularity);
    return Promise.all(
      buckets.map(async (b) => {
        const { finished, counts } = await this.outcomeCounts(scope, b, query.processKey, signal);
        return { start: b.start, end: b.end, key: b.key, label: b.label, counts, total: finished };
      }),
    );
  }

  async getDurationSeries(query: MetricsQuery, signal?: AbortSignal): Promise<DurationBucket[]> {
    const scope = await this.scopeParams(query, signal);
    const rows = await this.finishedRows(scope, { start: query.start, end: query.end }, signal);
    return durationSeries(rows, query.start, query.end, query.granularity);
  }

  /**
   * Averages straight from the engine's duration report (finished instances grouped by START month; the
   * `period` has no year, and only month / quarter exist). The UI uses the paged path, which also gives
   * p95 and day / week buckets; this exists for cross-checks (P6.I2). Filters by start time.
   */
  async getDurationReport(
    scope: MetricsScope,
    w: Window,
    periodUnit: 'month' | 'quarter' = 'month',
    signal?: AbortSignal,
  ) {
    return this.client.get(
      '/history/process-instance/report',
      {
        reportType: 'duration',
        periodUnit,
        processDefinitionKeyIn: scope.processKey ? [scope.processKey] : undefined,
        startedAfter: w.start,
        startedBefore: new Date(w.end.getTime() - 1),
      },
      durationReportSchema,
      { signal },
    );
  }

  async getActivityStats(query: MetricsQuery, signal?: AbortSignal): Promise<ActivityStat[]> {
    const defs = await this.definitionsFor(query, signal);
    if (defs.length === 0) return [];
    const w: Window = { start: query.start, end: query.end };
    const perDefinition = await Promise.all(
      defs.map(async (def) => {
        const params: QueryParams = { processDefinitionId: def.id, finished: true, ...finishedWindow(w) };
        const total = await this.count('/history/activity-instance/count', params, signal);
        const pages = Math.ceil(total / this.pageSize);
        const results = await Promise.all(
          Array.from({ length: pages }, (_, i) =>
            this.client.get(
              '/history/activity-instance',
              {
                ...params,
                sortBy: 'activityInstanceId',
                sortOrder: 'asc',
                firstResult: i * this.pageSize,
                maxResults: this.pageSize,
              },
              historicActivityInstanceListSchema,
              { signal },
            ),
          ),
        );
        return results.flat();
      }),
    );
    const scope = await this.scopeParams(query, signal);
    const incidents = await this.client.get(
      '/history/incident',
      { ...scope, open: true, maxResults: 5000 },
      historicIncidentListSchema,
      { signal },
    );
    return aggregateActivityStats(perDefinition.flat(), incidents);
  }

  // ---------- instances ----------

  private async idsMatching(body: Record<string, unknown>, signal?: AbortSignal): Promise<string[]> {
    const rows = await this.client.post(
      '/history/process-instance',
      toPostBody(body, toEngineDate),
      idOnlySchema,
      {
        signal,
        params: { firstResult: 0, maxResults: ID_EXCLUSION_CAP },
      },
    );
    return rows.map((r) => r.id);
  }

  async getInstances(query: InstanceListQuery, signal?: AbortSignal): Promise<InstancePage> {
    const scope = await this.scopeParams(query, signal);
    const plan = instanceListPlan(
      scope,
      { start: query.start, end: query.end },
      query.outcome,
      query.processKey,
    );
    if (plan.empty) return { total: 0, rows: [], basis: plan.basis, approximate: false };

    const body: Record<string, unknown> = { ...plan.body };
    let approximate = plan.approximate;
    if (plan.include) {
      const groups = await Promise.all(
        plan.include.map((extra) => this.idsMatching({ ...plan.body, ...extra }, signal)),
      );
      if (groups.some((g) => g.length >= ID_EXCLUSION_CAP)) approximate = true;
      const union = [...new Set(groups.flat())];
      // An empty id list would be ignored by the engine and match everything.
      if (union.length === 0) return { total: 0, rows: [], basis: plan.basis, approximate };
      body.processInstanceIds = union;
    }
    if (plan.exclude) {
      const excluded = await this.idsMatching({ ...plan.body, ...plan.exclude }, signal);
      if (excluded.length >= ID_EXCLUSION_CAP) approximate = true;
      if (excluded.length > 0) body.processInstanceIdNotIn = excluded;
    }
    body.sorting = [{ sortBy: SORT_FIELD_TO_ENGINE[query.sortBy], sortOrder: query.sortOrder }];
    const postBody = toPostBody(body, toEngineDate);

    const [total, rows] = await Promise.all([
      this.countPost('/history/process-instance/count', { ...body, sorting: undefined }, signal),
      this.client.post('/history/process-instance', postBody, historicProcessInstanceListSchema, {
        signal,
        params: { firstResult: query.firstResult, maxResults: query.maxResults },
      }),
    ]);

    const ids = rows.map((r) => r.id);
    // The REST DTO has no endActivityId: classify the page with three id lookups (docs/metrics.md).
    const errorEnds = businessErrorEndEvents(query.processKey);
    const [withIncidents, withOpen, atErrorEnd] = ids.length
      ? await Promise.all([
          this.idsMatching({ processInstanceIds: ids, withIncidents: true }, signal),
          this.idsMatching({ processInstanceIds: ids, incidentStatus: 'open' }, signal),
          errorEnds.length
            ? this.idsMatching(
                { processInstanceIds: ids, completed: true, executedActivityIdIn: errorEnds },
                signal,
              )
            : Promise.resolve([] as string[]),
        ])
      : [[], [], []];
    const anySet = new Set(withIncidents);
    const openSet = new Set(withOpen);
    const errorSet = new Set(atErrorEnd);

    return {
      total,
      basis: plan.basis,
      approximate,
      rows: rows.map((r) => this.toRow(r, anySet.has(r.id), openSet.has(r.id), errorSet.has(r.id))),
    };
  }

  private toRow(
    r: HistoricProcessInstance,
    hasIncident: boolean,
    hasOpenIncident: boolean,
    endedAtErrorEnd: boolean,
  ): InstanceRow {
    const incidents: ClassifiableIncident[] = hasOpenIncident
      ? [{ open: true }]
      : hasIncident
        ? [{ open: false }]
        : [];
    const key = r.processDefinitionKey ?? r.processDefinitionId.split(':')[0] ?? '';
    const config = outcomeConfigFor(key);
    // Only "ended at an error end event" is known per row; other completed rows fall to rule 6/7.
    const endActivityId =
      r.endActivityId ?? (endedAtErrorEnd ? (config.businessErrorEndEvents[0] ?? null) : null);
    return {
      id: r.id,
      businessKey: r.businessKey ?? null,
      processDefinitionId: r.processDefinitionId,
      processDefinitionKey: key,
      processDefinitionName: r.processDefinitionName ?? null,
      version: r.processDefinitionVersion ?? null,
      startTime: parseEngineDate(r.startTime) ?? new Date(0),
      endTime: parseEngineDate(r.endTime),
      durationMs: r.durationInMillis ?? null,
      state: r.state,
      endActivityId,
      outcome: classifyOutcome({ ...r, endActivityId }, incidents, config),
      incidents: hasOpenIncident ? 'open' : hasIncident ? 'resolved' : null,
    };
  }

  async getIncidents(query: IncidentQuery, signal?: AbortSignal): Promise<IncidentInfo[]> {
    const scope = query.processInstanceId ? {} : await this.scopeParams(query, signal);
    const params: QueryParams = {
      ...scope,
      processInstanceId: query.processInstanceId,
      open: query.open === true ? true : undefined,
      ...(query.start && query.end ? createdWindow({ start: query.start, end: query.end }) : {}),
      sortBy: 'createTime',
      sortOrder: 'desc',
      maxResults: 1000,
    };
    const rows = await this.client.get('/history/incident', params, historicIncidentListSchema, { signal });
    return rows.map(toIncidentInfo);
  }

  async getInstance(id: string, signal?: AbortSignal): Promise<InstanceDetail> {
    const path = `/history/process-instance/${encodeURIComponent(id)}`;
    const [r, incidents, activities] = await Promise.all([
      this.client.get(path, undefined, historicProcessInstanceSchema, { signal }),
      this.client.get('/history/incident', { processInstanceId: id }, z.array(historicIncidentSchema), {
        signal,
      }),
      this.getInstanceActivities(id, signal),
    ]);
    const key = r.processDefinitionKey ?? r.processDefinitionId.split(':')[0] ?? '';
    const config = outcomeConfigFor(key);
    const infos = incidents.map(toIncidentInfo);
    const endActivityId = r.endActivityId ?? (r.endTime ? pickEndActivityId(activities, config) : null);
    return {
      id: r.id,
      businessKey: r.businessKey ?? null,
      processDefinitionId: r.processDefinitionId,
      processDefinitionKey: key,
      processDefinitionName: r.processDefinitionName ?? null,
      version: r.processDefinitionVersion ?? null,
      state: r.state,
      startTime: parseEngineDate(r.startTime) ?? new Date(0),
      endTime: parseEngineDate(r.endTime),
      durationMs: r.durationInMillis ?? null,
      startActivityId: r.startActivityId ?? null,
      endActivityId,
      deleteReason: r.deleteReason ?? null,
      outcome: classifyOutcome({ ...r, endActivityId }, incidents, config),
      incidents: infos,
    };
  }

  async getInstanceActivities(id: string, signal?: AbortSignal): Promise<ActivityExecution[]> {
    // Shared briefly between the instance summary (end event lookup) and the timeline.
    const rows = await this.remember(
      `activities:${id}`,
      () =>
        this.client.get(
          '/history/activity-instance',
          // 'occurrence' is the engine's execution sequence: right even when steps share a millisecond
          { processInstanceId: id, sortBy: 'occurrence', sortOrder: 'asc', maxResults: 2000 },
          historicActivityInstanceListSchema,
        ),
      signal,
    );
    return rows.map((a) => ({
      id: a.id,
      activityId: a.activityId,
      activityName: a.activityName ?? null,
      activityType: a.activityType,
      startTime: parseEngineDate(a.startTime) ?? new Date(0),
      endTime: parseEngineDate(a.endTime),
      durationMs: a.durationInMillis ?? null,
      canceled: Boolean(a.canceled),
      assignee: a.assignee ?? null,
      parentActivityInstanceId: a.parentActivityInstanceId ?? null,
    }));
  }

  async getInstanceVariables(id: string, signal?: AbortSignal): Promise<VariableInfo[]> {
    const rows = await this.client.get(
      '/history/variable-instance',
      {
        processInstanceId: id,
        deserializeValues: false,
        sortBy: 'variableName',
        sortOrder: 'asc',
        maxResults: 1000,
      },
      historicVariableInstanceListSchema,
      { signal },
    );
    return rows.map((v) => ({
      id: v.id,
      name: v.name,
      type: v.type ?? null,
      value: v.value,
      valueInfo: v.valueInfo ?? null,
      activityInstanceId: v.activityInstanceId ?? null,
      createTime: parseEngineDate(v.createTime),
      errorMessage: v.errorMessage ?? null,
    }));
  }

  async getDiagramXml(processDefinitionId: string, signal?: AbortSignal): Promise<string> {
    return this.remember(
      `xml:${processDefinitionId}`,
      async () => {
        const res = await this.client.get(
          `/process-definition/${encodeURIComponent(processDefinitionId)}/xml`,
          undefined,
          processDefinitionXmlSchema,
        );
        return res.bpmn20Xml;
      },
      signal,
    );
  }

  async ping(signal?: AbortSignal): Promise<string> {
    // Uses an unscheduled client so the health probe is never queued behind a burst of chart requests.
    return (await this.probeClient.get('/version', undefined, versionSchema, { signal })).version;
  }
}
