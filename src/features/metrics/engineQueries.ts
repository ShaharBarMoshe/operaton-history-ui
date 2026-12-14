/**
 * Pure builders for engine query parameters. Kept apart from EngineRestMetricsSource so the request
 * shapes can be unit-tested without a network.
 *
 * Window semantics: the engine's *After / *Before filters are inclusive (>= / <=), so a half-open window
 * [start, end) is sent as after=start, before=end - 1 ms. Adjacent buckets therefore never double count.
 */
import {
  businessErrorEndEvents,
  OUTCOME_CONFIG,
  outcomeConfigFor,
  type FinishedOutcome,
  type Outcome,
} from '@/config/outcomes';
import type { QueryParams } from '@/api/client';
import type { InstanceSortField } from './MetricsSource';

export interface Window {
  start: Date;
  end: Date;
}

/** Engine-side scope: a definition key, or a specific definition id (version), or nothing (all). */
export interface ScopeParams {
  processDefinitionKey?: string;
  processDefinitionId?: string;
}

export function inclusiveEnd(end: Date): Date {
  return new Date(end.getTime() - 1);
}

export function startedWindow(w: Window) {
  return { startedAfter: w.start, startedBefore: inclusiveEnd(w.end) };
}

export function finishedWindow(w: Window) {
  return { finishedAfter: w.start, finishedBefore: inclusiveEnd(w.end) };
}

export function createdWindow(w: Window) {
  return { createTimeAfter: w.start, createTimeBefore: inclusiveEnd(w.end) };
}

/** Named /history/process-instance/count requests that together give the outcome split of a window. */
export interface OutcomeCountRequests {
  finished: QueryParams;
  completed: QueryParams;
  completedWithIncidents: QueryParams;
  /** Absent when the scope has no business-error end events. */
  businessError?: QueryParams;
  businessErrorWithIncidents?: QueryParams;
}

export function outcomeCountRequests(
  scope: ScopeParams,
  w: Window,
  processKey?: string,
): OutcomeCountRequests {
  const base = { ...scope, ...finishedWindow(w) };
  const errorEnds = businessErrorEndEvents(processKey);
  const requests: OutcomeCountRequests = {
    finished: { ...base, finished: true },
    completed: { ...base, completed: true },
    completedWithIncidents: { ...base, completed: true, withIncidents: true },
  };
  if (errorEnds.length > 0) {
    requests.businessError = { ...base, completed: true, executedActivityIdIn: errorEnds };
    requests.businessErrorWithIncidents = { ...requests.businessError, withIncidents: true };
  }
  return requests;
}

export interface OutcomeCountResults {
  finished: number;
  completed: number;
  completedWithIncidents: number;
  businessError?: number;
  businessErrorWithIncidents?: number;
}

/**
 * Combine the counts with the P1.3 rules:
 *   technical failure = terminated (finished - completed) + completed with an incident
 *   business error    = completed at an error end event, without incidents
 *   success           = the remaining completed instances (rule 7: unmatched end events count as success)
 * The three always sum to `finished`.
 */
export function combineOutcomeCounts(c: OutcomeCountResults): Record<FinishedOutcome, number> {
  const terminated = Math.max(0, c.finished - c.completed);
  const businessError = Math.max(0, (c.businessError ?? 0) - (c.businessErrorWithIncidents ?? 0));
  const technicalFailure = terminated + c.completedWithIncidents;
  const success = Math.max(0, c.completed - c.completedWithIncidents - businessError);
  return { SUCCESS: success, BUSINESS_ERROR: businessError, TECHNICAL_FAILURE: technicalFailure };
}

export const SORT_FIELD_TO_ENGINE: Readonly<Record<InstanceSortField, string>> = {
  startTime: 'startTime',
  endTime: 'endTime',
  duration: 'duration',
  businessKey: 'businessKey',
  instanceId: 'instanceId',
};

export interface InstanceListPlan {
  /** Body for POST /history/process-instance (and /count). */
  body: Record<string, unknown>;
  basis: 'started' | 'finished' | 'unfinished';
  /**
   * The engine has no negative filter for incidents, so some outcomes need a second query whose ids are
   * excluded with processInstanceIdNotIn: 'withIncidents' (any incident) or 'openIncidents'.
   */
  exclude: { withIncidents: true } | { incidentStatus: 'open' } | null;
  /**
   * The engine has no OR across these filters (`orQueries` silently drops `withIncidents`, verified), so
   * some outcomes are the union of several queries: their ids are fetched and listed with
   * processInstanceIds. Each entry is merged into `body`.
   */
  include: Array<Record<string, unknown>> | null;
  /** The filter cannot be expressed; the list is known to be empty. */
  empty: boolean;
  /** The server filter is a close superset of the outcome (rows still carry their exact badge). */
  approximate: boolean;
}

/**
 * Map an outcome filter to a history query (P8.5). Finished outcomes use the finished window, like the
 * charts, so a bar segment and its instance list agree; 'all' lists instances started in the period;
 * RUNNING / STUCK list instances that were started before the period end and are still unfinished.
 */
export function instanceListPlan(
  scope: ScopeParams,
  w: Window,
  outcome: Outcome | 'all',
  processKey?: string,
): InstanceListPlan {
  const plan = (
    p: Partial<InstanceListPlan> & Pick<InstanceListPlan, 'body' | 'basis'>,
  ): InstanceListPlan => ({
    exclude: null,
    include: null,
    empty: false,
    approximate: false,
    ...p,
  });
  const finished = { ...scope, ...finishedWindow(w) };
  switch (outcome) {
    case 'all':
      return plan({ body: { ...scope, ...startedWindow(w) }, basis: 'started' });
    case 'STUCK':
      return plan({
        body: { ...scope, unfinished: true, incidentStatus: 'open', startedBefore: inclusiveEnd(w.end) },
        basis: 'unfinished',
      });
    case 'RUNNING':
      return plan({
        body: { ...scope, unfinished: true, startedBefore: inclusiveEnd(w.end) },
        basis: 'unfinished',
        exclude: { incidentStatus: 'open' },
      });
    case 'TECHNICAL_FAILURE':
      // terminated (either way) or completed after at least one incident
      return plan({
        body: { ...finished, finished: true },
        basis: 'finished',
        include: [
          { externallyTerminated: true },
          { internallyTerminated: true },
          { completed: true, withIncidents: true },
        ],
      });
    case 'BUSINESS_ERROR': {
      const errorEnds = businessErrorEndEvents(processKey);
      if (errorEnds.length === 0) return plan({ body: finished, basis: 'finished', empty: true });
      return plan({
        body: { ...finished, completed: true, executedActivityIdIn: errorEnds },
        basis: 'finished',
        exclude: { withIncidents: true },
      });
    }
    case 'SUCCESS': {
      const successEnds = processKey
        ? [...outcomeConfigFor(processKey).successEndEvents]
        : successEndEventsForAll();
      // Without configured success end events, "success" is completed minus errors; approximate.
      if (successEnds.length === 0) {
        return plan({
          body: { ...finished, completed: true },
          basis: 'finished',
          exclude: { withIncidents: true },
          approximate: businessErrorEndEvents(processKey).length > 0,
        });
      }
      return plan({
        body: { ...finished, completed: true, executedActivityIdIn: successEnds },
        basis: 'finished',
        exclude: { withIncidents: true },
      });
    }
  }
}

function successEndEventsForAll(): string[] {
  return Object.values(OUTCOME_CONFIG).flatMap((c) => c.successEndEvents);
}

function toPostValue(v: unknown, toDate: (d: Date) => string): unknown {
  if (v instanceof Date) return toDate(v);
  if (Array.isArray(v)) return v.map((x) => toPostValue(x, toDate));
  if (v && typeof v === 'object') return toPostBody(v as Record<string, unknown>, toDate);
  return v;
}

/** Convert params for a POST JSON body: Dates become engine date strings, null/undefined are dropped. */
export function toPostBody(
  params: Record<string, unknown>,
  toDate: (d: Date) => string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    out[k] = toPostValue(v, toDate);
  }
  return out;
}

/**
 * End event of one finished instance from its activity history (the REST DTO has no endActivityId).
 * A configured business-error end wins, then a success end, then the latest finished end event.
 */
export function pickEndActivityId(
  activities: ReadonlyArray<{ activityId: string; activityType: string; endTime: Date | null }>,
  config: {
    successEndEvents: readonly string[];
    businessErrorEndEvents: readonly string[];
    nonTerminalEndEvents?: readonly string[];
  },
): string | null {
  const executed = new Set(activities.map((a) => a.activityId));
  const error = config.businessErrorEndEvents.find((id) => executed.has(id));
  if (error) return error;
  const success = config.successEndEvents.find((id) => executed.has(id));
  if (success) return success;
  const ends = activities
    .filter(
      (a) =>
        /EndEvent$/i.test(a.activityType) &&
        a.endTime &&
        !(config.nonTerminalEndEvents ?? []).includes(a.activityId),
    )
    .sort((a, b) => b.endTime!.getTime() - a.endTime!.getTime());
  return ends[0]?.activityId ?? null;
}
