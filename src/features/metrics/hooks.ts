/**
 * TanStack Query hooks over MetricsSource (P6.6). Every list/series hook keeps the previous data while a
 * new filter loads (`keepPreviousData`), so charts hold their frame at reduced opacity instead of flashing.
 */
import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { previousRange } from './filters';
import type { IncidentQuery, InstanceListQuery, Kpis, MetricsQuery } from './MetricsSource';
import { useMetricsSource } from './useMetricsSource';
import { metricsKeys } from './queryKeys';

export function useProcesses() {
  const source = useMetricsSource();
  return useQuery({
    queryKey: metricsKeys.processes(),
    queryFn: ({ signal }) => source.getProcesses(signal),
    staleTime: 5 * 60_000,
  });
}

export function useKpis(query: MetricsQuery, enabled = true) {
  const source = useMetricsSource();
  return useQuery({
    queryKey: metricsKeys.kpis(query),
    queryFn: ({ signal }) => source.getKpis(query, signal),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** KPIs for the period and the equally long period before it (for deltas). */
export function useKpiComparison(query: MetricsQuery) {
  const previousQuery = useMemo<MetricsQuery>(() => ({ ...query, ...previousRange(query) }), [query]);
  const current = useKpis(query);
  const previous = useKpis(previousQuery);
  return { current, previous };
}

export function useOutcomeSeries(query: MetricsQuery) {
  const source = useMetricsSource();
  return useQuery({
    queryKey: metricsKeys.outcomeSeries(query),
    queryFn: ({ signal }) => source.getOutcomeSeries(query, signal),
    placeholderData: keepPreviousData,
  });
}

export function useDurationSeries(query: MetricsQuery) {
  const source = useMetricsSource();
  return useQuery({
    queryKey: metricsKeys.durationSeries(query),
    queryFn: ({ signal }) => source.getDurationSeries(query, signal),
    placeholderData: keepPreviousData,
  });
}

export function useActivityStats(query: MetricsQuery) {
  const source = useMetricsSource();
  return useQuery({
    queryKey: metricsKeys.activityStats(query),
    queryFn: ({ signal }) => source.getActivityStats(query, signal),
    placeholderData: keepPreviousData,
    enabled: Boolean(query.processKey),
  });
}

export interface ProcessKpiRow {
  key: string;
  kpis: Kpis | undefined;
}

/** KPIs per process for the comparison chart; reuses the same cache entries as the drill-down pages. */
export function useProcessComparison(query: MetricsQuery, processKeys: readonly string[]) {
  const source = useMetricsSource();
  return useQueries({
    queries: processKeys.map((key) => {
      const q: MetricsQuery = { ...query, processKey: key, version: undefined };
      return {
        queryKey: metricsKeys.kpis(q),
        queryFn: ({ signal }: { signal: AbortSignal }) => source.getKpis(q, signal),
        placeholderData: keepPreviousData,
      };
    }),
    combine: (results) => ({
      rows: processKeys.map((key, i) => ({ key, kpis: results[i]?.data })) as ProcessKpiRow[],
      isPending: results.some((r) => r.isPending),
      isFetching: results.some((r) => r.isFetching),
      isPlaceholderData: results.some((r) => r.isPlaceholderData),
      error: results.find((r) => r.error)?.error ?? null,
      refetch: () => Promise.all(results.map((r) => r.refetch())),
    }),
  });
}

export function useInstances(query: InstanceListQuery) {
  const source = useMetricsSource();
  return useQuery({
    queryKey: metricsKeys.instances(query),
    queryFn: ({ signal }) => source.getInstances(query, signal),
    placeholderData: keepPreviousData,
  });
}

export function useIncidents(query: IncidentQuery, enabled = true) {
  const source = useMetricsSource();
  return useQuery({
    queryKey: metricsKeys.incidents(query),
    queryFn: ({ signal }) => source.getIncidents(query, signal),
    enabled,
  });
}

export function useInstance(id: string) {
  const source = useMetricsSource();
  return useQuery({
    queryKey: metricsKeys.instance(id),
    queryFn: ({ signal }) => source.getInstance(id, signal),
  });
}

export function useInstanceActivities(id: string) {
  const source = useMetricsSource();
  return useQuery({
    queryKey: metricsKeys.instanceActivities(id),
    queryFn: ({ signal }) => source.getInstanceActivities(id, signal),
  });
}

export function useInstanceVariables(id: string) {
  const source = useMetricsSource();
  return useQuery({
    queryKey: metricsKeys.instanceVariables(id),
    queryFn: ({ signal }) => source.getInstanceVariables(id, signal),
  });
}

export function useDiagramXml(processDefinitionId: string | undefined) {
  const source = useMetricsSource();
  return useQuery({
    queryKey: metricsKeys.diagram(processDefinitionId ?? ''),
    queryFn: ({ signal }) => source.getDiagramXml(processDefinitionId!, signal),
    enabled: Boolean(processDefinitionId),
    staleTime: Number.POSITIVE_INFINITY,
  });
}
