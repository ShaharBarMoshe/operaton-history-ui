/** Descriptive statistics over durations (pure). */

/**
 * Nearest-rank percentile: the smallest value such that at least p% of values are <= it.
 * Defined for any non-empty sample (p95 of 3 values is the max). Returns null for an empty sample.
 */
export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  if (!(p >= 0 && p <= 100)) throw new RangeError('p must be within [0, 100]');
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1]!;
}

export interface Summary {
  count: number;
  avg: number | null;
  min: number | null;
  max: number | null;
  p50: number | null;
  p95: number | null;
}

export const EMPTY_SUMMARY: Summary = { count: 0, avg: null, min: null, max: null, p50: null, p95: null };

export function summarize(values: readonly number[]): Summary {
  if (values.length === 0) return EMPTY_SUMMARY;
  let sum = 0;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const v of values) {
    sum += v;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return {
    count: values.length,
    avg: sum / values.length,
    min,
    max,
    p50: percentile(values, 50),
    p95: percentile(values, 95),
  };
}

/** Relative change, or null when the base is 0 (no meaningful percentage). */
export function relativeChange(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null;
  return (current - previous) / previous;
}

export function ratio(part: number, whole: number): number | null {
  return whole > 0 ? part / whole : null;
}
