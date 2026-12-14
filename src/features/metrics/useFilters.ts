import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { format } from 'date-fns';
import {
  parseFilters,
  resolveGranularity,
  resolveRange,
  serializeFilters,
  type DateRange,
  type Filters,
  type Granularity,
} from './filters';
import type { MetricsQuery } from './MetricsSource';

export interface UseFiltersResult {
  filters: Filters;
  /** Merge a partial update into the URL (replace, so the back button is not flooded). */
  setFilters: (patch: Partial<Filters>) => void;
  range: DateRange;
  granularity: Granularity;
  /** The query every widget on the page uses, so all numbers come from the same slice. */
  query: MetricsQuery;
}

/** Today's date as a string: the memo key that keeps resolved ranges stable for the whole day. */
function useToday(): string {
  return format(new Date(), 'yyyy-MM-dd');
}

/**
 * URL-backed filters (P6.1). `routeProcessKey` (from /processes/:key) overrides the `process` param.
 */
export function useFilters(routeProcessKey?: string): UseFiltersResult {
  const [params, setParams] = useSearchParams();
  const today = useToday();
  const search = params.toString();

  const filters = useMemo(() => {
    const parsed = parseFilters(new URLSearchParams(search));
    return routeProcessKey ? { ...parsed, process: routeProcessKey } : { ...parsed, version: 'all' as const };
  }, [search, routeProcessKey]);

  const range = useMemo(
    () => resolveRange(filters.range, new Date(`${today}T12:00:00`)),
    [filters.range, today],
  );
  const granularity = resolveGranularity(filters, range);

  const query = useMemo<MetricsQuery>(
    () => ({
      start: range.start,
      end: range.end,
      granularity,
      processKey: filters.process === 'all' ? undefined : filters.process,
      version: filters.version === 'all' ? undefined : filters.version,
    }),
    [range, granularity, filters.process, filters.version],
  );

  const setFilters = useCallback(
    (patch: Partial<Filters>) => {
      setParams(
        (prev) => {
          const current = parseFilters(prev);
          const next = { ...current, ...patch };
          // The route owns the process on the drill-down page; keep it out of the query string there.
          if (routeProcessKey) next.process = 'all';
          const out = serializeFilters(next, prev);
          // A new slice starts at the first page of the instance table.
          out.delete('page');
          return out;
        },
        { replace: true },
      );
    },
    [setParams, routeProcessKey],
  );

  return { filters, setFilters, range, granularity, query };
}
