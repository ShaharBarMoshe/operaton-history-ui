import { addDays } from 'date-fns';
import type { Outcome } from '@/config/outcomes';
import {
  formatDay,
  serializeFilters,
  DEFAULT_FILTERS,
  type Filters,
  type RangeFilter,
} from '@/features/metrics/filters';

/** Range filter covering a bucket [start, end) with whole days (bucket edges are day aligned). */
export function rangeForBucket(start: Date, end: Date): RangeFilter {
  return { kind: 'custom', from: formatDay(start), to: formatDay(addDays(end, -1)) };
}

/** Link to the instance list with matching filters (P7.8). */
export function instancesHref(opts: {
  range: RangeFilter;
  process?: string;
  outcome?: Outcome | 'all';
  version?: number | 'all';
}): string {
  const filters: Filters = {
    ...DEFAULT_FILTERS,
    range: opts.range,
    process: opts.process ?? 'all',
    outcome: opts.outcome ?? 'all',
    version: opts.version ?? 'all',
  };
  const qs = serializeFilters(filters).toString();
  return `/instances${qs ? `?${qs}` : ''}`;
}

export function processHref(key: string, search?: URLSearchParams | string): string {
  const params = new URLSearchParams(search);
  params.delete('process');
  params.delete('version');
  params.delete('page');
  const qs = params.toString();
  return `/processes/${encodeURIComponent(key)}${qs ? `?${qs}` : ''}`;
}

export function instanceHref(id: string): string {
  return `/instances/${encodeURIComponent(id)}`;
}
