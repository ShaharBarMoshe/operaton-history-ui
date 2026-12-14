/**
 * Time buckets (pure). Buckets follow local calendar boundaries, so a DST change gives a 23 h or 25 h day
 * rather than shifting every later bucket. Weeks start on Monday (ISO). The first and last buckets are
 * clipped to the range, and buckets always partition [start, end) exactly.
 */
import { addDays, addMonths, addWeeks, format, startOfDay, startOfISOWeek, startOfMonth } from 'date-fns';
import type { Granularity } from './filters';

export interface Bucket {
  /** Inclusive start. */
  start: Date;
  /** Exclusive end. */
  end: Date;
  /** Stable id, `yyyy-MM-dd` of the start. */
  key: string;
  /** Short axis label. */
  label: string;
}

export function bucketFloor(date: Date, granularity: Granularity): Date {
  switch (granularity) {
    case 'day':
      return startOfDay(date);
    case 'week':
      return startOfISOWeek(date);
    case 'month':
      return startOfMonth(date);
  }
}

export function nextBoundary(date: Date, granularity: Granularity): Date {
  const floor = bucketFloor(date, granularity);
  switch (granularity) {
    case 'day':
      return addDays(floor, 1);
    case 'week':
      return addWeeks(floor, 1);
    case 'month':
      return addMonths(floor, 1);
  }
}

export function bucketLabel(start: Date, granularity: Granularity): string {
  switch (granularity) {
    case 'day':
      return format(start, 'd MMM');
    case 'week':
      return `Wk of ${format(start, 'd MMM')}`;
    case 'month':
      return format(start, 'MMM yyyy');
  }
}

export function buildBuckets(start: Date, end: Date, granularity: Granularity): Bucket[] {
  const buckets: Bucket[] = [];
  let cursor = start;
  // Hard stop guards against a pathological range (e.g. inverted or far apart dates).
  for (let i = 0; cursor < end && i < 5000; i += 1) {
    const boundary = nextBoundary(cursor, granularity);
    const bucketEnd = boundary < end ? boundary : end;
    buckets.push({
      start: cursor,
      end: bucketEnd,
      key: format(cursor, 'yyyy-MM-dd'),
      label: bucketLabel(cursor, granularity),
    });
    cursor = bucketEnd;
  }
  return buckets;
}

/** Index of the bucket containing `date`, or -1. Buckets must be sorted and contiguous. */
export function bucketIndexOf(buckets: readonly Bucket[], date: Date): number {
  let lo = 0;
  let hi = buckets.length - 1;
  const t = date.getTime();
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const b = buckets[mid]!;
    if (t < b.start.getTime()) hi = mid - 1;
    else if (t >= b.end.getTime()) lo = mid + 1;
    else return mid;
  }
  return -1;
}

/** Group items into buckets by a date accessor; every bucket is present, empty ones as []. */
export function groupIntoBuckets<T>(
  buckets: readonly Bucket[],
  items: readonly T[],
  dateOf: (item: T) => Date | null,
): T[][] {
  const groups: T[][] = buckets.map(() => []);
  for (const item of items) {
    const d = dateOf(item);
    if (!d) continue;
    const idx = bucketIndexOf(buckets, d);
    if (idx >= 0) groups[idx]!.push(item);
  }
  return groups;
}
