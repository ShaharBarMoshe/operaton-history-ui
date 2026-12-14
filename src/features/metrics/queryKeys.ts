/**
 * Query key factory (P6.6). Keys are `['metrics', resource, serialisable params]`; Dates become ISO
 * strings so equal filters always produce equal keys.
 */
import type { IncidentQuery, InstanceListQuery, MetricsQuery } from './MetricsSource';

export interface MetricsQueryKeyPart {
  start: string;
  end: string;
  granularity: string;
  process: string;
  version: number | 'all';
}

export function keyPart(q: MetricsQuery): MetricsQueryKeyPart {
  return {
    start: q.start.toISOString(),
    end: q.end.toISOString(),
    granularity: q.granularity,
    process: q.processKey ?? 'all',
    version: q.version ?? 'all',
  };
}

export const metricsKeys = {
  all: ['metrics'] as const,
  processes: () => [...metricsKeys.all, 'processes'] as const,
  kpis: (q: MetricsQuery) => [...metricsKeys.all, 'kpis', keyPart(q)] as const,
  outcomeSeries: (q: MetricsQuery) => [...metricsKeys.all, 'outcome-series', keyPart(q)] as const,
  durationSeries: (q: MetricsQuery) => [...metricsKeys.all, 'duration-series', keyPart(q)] as const,
  activityStats: (q: MetricsQuery) => [...metricsKeys.all, 'activity-stats', keyPart(q)] as const,
  instances: (q: InstanceListQuery) =>
    [
      ...metricsKeys.all,
      'instances',
      {
        start: q.start.toISOString(),
        end: q.end.toISOString(),
        process: q.processKey ?? 'all',
        version: q.version ?? 'all',
        outcome: q.outcome,
        firstResult: q.firstResult,
        maxResults: q.maxResults,
        sortBy: q.sortBy,
        sortOrder: q.sortOrder,
      },
    ] as const,
  incidents: (q: IncidentQuery) =>
    [
      ...metricsKeys.all,
      'incidents',
      {
        processInstanceId: q.processInstanceId ?? null,
        process: q.processKey ?? 'all',
        version: q.version ?? 'all',
        open: q.open ?? null,
        start: q.start?.toISOString() ?? null,
        end: q.end?.toISOString() ?? null,
      },
    ] as const,
  instance: (id: string) => [...metricsKeys.all, 'instance', id] as const,
  instanceActivities: (id: string) => [...metricsKeys.all, 'instance', id, 'activities'] as const,
  instanceVariables: (id: string) => [...metricsKeys.all, 'instance', id, 'variables'] as const,
  diagram: (processDefinitionId: string) => [...metricsKeys.all, 'diagram', processDefinitionId] as const,
};

export const engineKeys = {
  health: ['engine', 'health'] as const,
};
