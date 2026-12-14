/**
 * The only data contract the UI knows (P6.2, ADR 0001). EngineRestMetricsSource implements it with the
 * standard engine REST API; a BFF or a test fake can replace it without touching components.
 */
import type { FinishedOutcome, Outcome } from '@/config/outcomes';
import type { Granularity } from './filters';

/** What a metric is computed over. Process and version are optional (all processes / all versions). */
export interface MetricsScope {
  processKey?: string;
  /** Specific definition version; requires processKey. */
  version?: number;
}

export interface MetricsQuery extends MetricsScope {
  /** Inclusive start. */
  start: Date;
  /** Exclusive end. */
  end: Date;
  granularity: Granularity;
}

export interface Kpis {
  /** Instances started in the period (attributed by start time). */
  started: number;
  /** Instances finished in the period (attributed by end time); equals the sum of the three outcomes. */
  finished: number;
  succeeded: number;
  businessErrors: number;
  technicalFailures: number;
  /** Mean duration of instances finished in the period, null when none finished. */
  avgDurationMs: number | null;
  /** Incidents created in the period that are still open. */
  openIncidents: number;
}

export interface OutcomeBucket {
  start: Date;
  end: Date;
  key: string;
  label: string;
  counts: Record<FinishedOutcome, number>;
  /** Finished instances in the bucket (sum of counts). */
  total: number;
}

export interface DurationBucket {
  start: Date;
  end: Date;
  key: string;
  label: string;
  count: number;
  avgMs: number | null;
  minMs: number | null;
  maxMs: number | null;
  p95Ms: number | null;
}

export interface ActivityStat {
  activityId: string;
  activityName: string | null;
  activityType: string;
  /** Finished executions in the period. */
  count: number;
  avgMs: number | null;
  p95Ms: number | null;
  maxMs: number | null;
  /** Open incidents created in the period at this activity. */
  openIncidents: number;
}

export interface ProcessDefinitionInfo {
  id: string;
  key: string;
  name: string | null;
  version: number;
}

export interface ProcessSummary {
  key: string;
  name: string | null;
  latest: ProcessDefinitionInfo;
  /** All versions, newest first. */
  versions: ProcessDefinitionInfo[];
}

export type InstanceSortField = 'startTime' | 'endTime' | 'duration' | 'businessKey' | 'instanceId';
export type SortOrder = 'asc' | 'desc';

export interface InstanceListQuery extends MetricsScope {
  start: Date;
  end: Date;
  outcome: Outcome | 'all';
  firstResult: number;
  maxResults: number;
  sortBy: InstanceSortField;
  sortOrder: SortOrder;
}

export interface InstanceRow {
  id: string;
  businessKey: string | null;
  processDefinitionId: string;
  processDefinitionKey: string;
  processDefinitionName: string | null;
  version: number | null;
  startTime: Date;
  endTime: Date | null;
  durationMs: number | null;
  state: string;
  endActivityId: string | null;
  outcome: Outcome;
  /** 'open' if any incident is open, 'resolved' if it had only closed incidents, null if none. */
  incidents: 'open' | 'resolved' | null;
}

export interface InstancePage {
  total: number;
  rows: InstanceRow[];
  /** How the period was applied to this list, for the caption. */
  basis: 'started' | 'finished' | 'unfinished';
  /** True when the server filter could not express the outcome exactly (see EngineRestMetricsSource). */
  approximate: boolean;
}

export interface IncidentInfo {
  id: string;
  processInstanceId: string | null;
  processDefinitionKey: string | null;
  activityId: string | null;
  failedActivityId: string | null;
  incidentType: string;
  message: string | null;
  createTime: Date;
  endTime: Date | null;
  state: 'open' | 'resolved' | 'deleted';
}

export interface IncidentQuery extends MetricsScope {
  processInstanceId?: string;
  open?: boolean;
  /** Restrict to incidents created in [start, end). */
  start?: Date;
  end?: Date;
}

export interface InstanceDetail {
  id: string;
  businessKey: string | null;
  processDefinitionId: string;
  processDefinitionKey: string;
  processDefinitionName: string | null;
  version: number | null;
  state: string;
  startTime: Date;
  endTime: Date | null;
  durationMs: number | null;
  startActivityId: string | null;
  endActivityId: string | null;
  deleteReason: string | null;
  outcome: Outcome;
  incidents: IncidentInfo[];
}

export interface ActivityExecution {
  id: string;
  activityId: string;
  activityName: string | null;
  activityType: string;
  startTime: Date;
  endTime: Date | null;
  durationMs: number | null;
  canceled: boolean;
  assignee: string | null;
  parentActivityInstanceId: string | null;
}

export interface VariableInfo {
  id: string;
  name: string;
  type: string | null;
  value: unknown;
  valueInfo: Record<string, unknown> | null;
  activityInstanceId: string | null;
  createTime: Date | null;
  errorMessage: string | null;
}

export interface MetricsSource {
  getProcesses(signal?: AbortSignal): Promise<ProcessSummary[]>;
  getKpis(query: MetricsQuery, signal?: AbortSignal): Promise<Kpis>;
  getOutcomeSeries(query: MetricsQuery, signal?: AbortSignal): Promise<OutcomeBucket[]>;
  getDurationSeries(query: MetricsQuery, signal?: AbortSignal): Promise<DurationBucket[]>;
  getActivityStats(query: MetricsQuery, signal?: AbortSignal): Promise<ActivityStat[]>;
  getInstances(query: InstanceListQuery, signal?: AbortSignal): Promise<InstancePage>;
  getIncidents(query: IncidentQuery, signal?: AbortSignal): Promise<IncidentInfo[]>;
  getInstance(id: string, signal?: AbortSignal): Promise<InstanceDetail>;
  getInstanceActivities(id: string, signal?: AbortSignal): Promise<ActivityExecution[]>;
  getInstanceVariables(id: string, signal?: AbortSignal): Promise<VariableInfo[]>;
  /** BPMN 2.0 XML of a process definition. */
  getDiagramXml(processDefinitionId: string, signal?: AbortSignal): Promise<string>;
  /** Cheap liveness probe (GET /version); rejects with EngineApiError when unreachable or unauthorised. */
  ping(signal?: AbortSignal): Promise<string>;
}
