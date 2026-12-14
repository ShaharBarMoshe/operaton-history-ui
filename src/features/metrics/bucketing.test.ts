/** P6.U2: buckets (DST, partition, empty buckets), percentile and summaries, duration aggregation. */
import { addDays } from 'date-fns';
import { describe, expect, it } from 'vitest';
import { aggregateActivityStats, averageDuration, durationSeries, isWorkActivity } from './aggregate';
import { bucketIndexOf, buildBuckets, groupIntoBuckets } from './bucketing';
import { percentile, ratio, relativeChange, summarize } from './stats';

const HOUR = 3_600_000;

/** Local midnights of the two DST changes in the test zone (Asia/Jerusalem, set in vitest.config.ts). */
function dstDays(year: number): { spring: Date; autumn: Date } {
  const found: Date[] = [];
  for (let d = new Date(year, 0, 1); d.getFullYear() === year; d = addDays(d, 1)) {
    const next = addDays(d, 1);
    if (next.getTime() - d.getTime() !== 24 * HOUR) found.push(d);
  }
  const [spring, autumn] = found;
  if (!spring || !autumn) throw new Error('test zone has no DST');
  return { spring, autumn };
}

describe('buildBuckets', () => {
  it('runs in the zone the fixtures were recorded in', () => {
    expect(new Date('2026-12-14T12:00:00Z').getTimezoneOffset()).toBe(-120);
  });

  it('gives a 23 h day at the spring change and a 25 h day at the autumn change, edges stay at midnight', () => {
    const { spring, autumn } = dstDays(2026);
    for (const [day, hours] of [
      [spring, 23],
      [autumn, 25],
    ] as const) {
      const buckets = buildBuckets(addDays(day, -1), addDays(day, 2), 'day');
      expect(buckets).toHaveLength(3);
      expect(buckets.map((b) => (b.end.getTime() - b.start.getTime()) / HOUR)).toEqual([24, hours, 24]);
      for (const b of buckets) {
        expect([b.start.getHours(), b.start.getMinutes()]).toEqual([0, 0]);
      }
    }
  });

  it('keeps ISO weeks on Monday midnight across the autumn change', () => {
    const { autumn } = dstDays(2026);
    const buckets = buildBuckets(addDays(autumn, -14), addDays(autumn, 14), 'week');
    for (const b of buckets.slice(1)) {
      expect(b.start.getDay()).toBe(1);
      expect(b.start.getHours()).toBe(0);
    }
    // the week that contains the change is one hour longer
    const lengths = buckets.slice(1, -1).map((b) => (b.end.getTime() - b.start.getTime()) / HOUR);
    expect(lengths).toContain(7 * 24 + 1);
  });

  it('partitions [start, end) exactly, clipping the first and last bucket', () => {
    const start = new Date(2026, 10, 15, 0, 0);
    const end = new Date(2026, 11, 15, 0, 0);
    for (const g of ['day', 'week', 'month'] as const) {
      const buckets = buildBuckets(start, end, g);
      expect(buckets[0]!.start).toEqual(start);
      expect(buckets.at(-1)!.end).toEqual(end);
      for (let i = 1; i < buckets.length; i += 1) expect(buckets[i]!.start).toEqual(buckets[i - 1]!.end);
    }
    expect(buildBuckets(start, end, 'day')).toHaveLength(30);
    expect(buildBuckets(start, end, 'month').map((b) => b.label)).toEqual(['Nov 2026', 'Dec 2026']);
    expect(buildBuckets(start, end, 'week')[0]!.label).toBe('Wk of 15 Nov');
    expect(buildBuckets(start, end, 'day')[0]).toMatchObject({ key: '2026-11-15', label: '15 Nov' });
  });

  it('returns no buckets for an empty or inverted range', () => {
    const d = new Date(2026, 0, 1);
    expect(buildBuckets(d, d, 'day')).toEqual([]);
    expect(buildBuckets(addDays(d, 1), d, 'day')).toEqual([]);
  });

  it('finds the bucket of a date with half-open bounds', () => {
    const buckets = buildBuckets(new Date(2026, 11, 1), new Date(2026, 11, 4), 'day');
    expect(bucketIndexOf(buckets, new Date(2026, 11, 1))).toBe(0);
    expect(bucketIndexOf(buckets, new Date(2026, 11, 1, 23, 59, 59, 999))).toBe(0);
    expect(bucketIndexOf(buckets, new Date(2026, 11, 2))).toBe(1);
    expect(bucketIndexOf(buckets, new Date(2026, 11, 4))).toBe(-1);
    expect(bucketIndexOf(buckets, new Date(2026, 10, 30))).toBe(-1);
  });

  it('groupIntoBuckets keeps every bucket, empty ones as [], and skips items without a date', () => {
    const buckets = buildBuckets(new Date(2026, 11, 1), new Date(2026, 11, 4), 'day');
    const groups = groupIntoBuckets(
      buckets,
      [new Date(2026, 11, 3, 5), null, new Date(2026, 11, 3, 6), new Date(2027, 0, 1)],
      (d) => d,
    );
    expect(groups.map((g) => g.length)).toEqual([0, 0, 2]);
  });
});

describe('percentile (nearest rank) and summarize', () => {
  it('is null for an empty sample and the only value for one value', () => {
    expect(percentile([], 95)).toBeNull();
    expect(percentile([7], 95)).toBe(7);
    expect(percentile([7], 0)).toBe(7);
  });

  it('p95 of small samples is the maximum up to 19 values, the 19th of 20', () => {
    expect(percentile([3, 1, 2], 95)).toBe(3);
    const ten = Array.from({ length: 10 }, (_, i) => i + 1);
    expect(percentile(ten, 95)).toBe(10);
    expect(percentile(ten, 50)).toBe(5);
    const twenty = Array.from({ length: 20 }, (_, i) => 20 - i);
    expect(percentile(twenty, 95)).toBe(19);
    expect(percentile(twenty, 100)).toBe(20);
  });

  it('does not mutate its input and rejects p outside [0, 100]', () => {
    const v = [3, 1, 2];
    percentile(v, 50);
    expect(v).toEqual([3, 1, 2]);
    expect(() => percentile(v, 101)).toThrow(RangeError);
    expect(() => percentile(v, Number.NaN)).toThrow(RangeError);
  });

  it('summarize returns count / avg / min / max / p50 / p95', () => {
    expect(summarize([])).toEqual({ count: 0, avg: null, min: null, max: null, p50: null, p95: null });
    expect(summarize([0, 10, 20, 30])).toEqual({ count: 4, avg: 15, min: 0, max: 30, p50: 10, p95: 30 });
  });

  it('relativeChange and ratio guard against a zero base', () => {
    expect(relativeChange(15, 10)).toBeCloseTo(0.5);
    expect(relativeChange(5, 0)).toBeNull();
    expect(relativeChange(null, 3)).toBeNull();
    expect(ratio(1, 4)).toBe(0.25);
    expect(ratio(1, 0)).toBeNull();
  });
});

describe('durationSeries / aggregateActivityStats', () => {
  it('buckets durations by end time, fills empty buckets with count 0 and null stats', () => {
    const start = new Date(2026, 11, 1);
    const end = new Date(2026, 11, 4);
    const series = durationSeries(
      [
        { endTime: '2026-12-01T10:00:00.000+0200', durationInMillis: 1000 },
        { endTime: '2026-12-01T11:00:00.000+0200', durationInMillis: 3000 },
        { endTime: '2026-12-03T23:59:59.999+0200', durationInMillis: 500 },
        { endTime: '2026-12-04T00:00:00.000+0200', durationInMillis: 9 }, // outside [start, end)
        { endTime: null, durationInMillis: 7 },
        { endTime: '2026-12-02T10:00:00.000+0200', durationInMillis: null },
      ],
      start,
      end,
      'day',
    );
    expect(series.map((b) => [b.key, b.count, b.avgMs, b.minMs, b.maxMs, b.p95Ms])).toEqual([
      ['2026-12-01', 2, 2000, 1000, 3000, 3000],
      ['2026-12-02', 0, null, null, null, null],
      ['2026-12-03', 1, 500, 500, 500, 500],
    ]);
    expect(averageDuration([{ durationInMillis: 1 }, { durationInMillis: 3 }, { durationInMillis: null }])).toBe(2);
    expect(averageDuration([])).toBeNull();
  });

  it('aggregates per activity, slowest first, and lists incident-only activities', () => {
    const stats = aggregateActivityStats(
      [
        { activityId: 'A', activityName: 'Fast', activityType: 'serviceTask', durationInMillis: 10 },
        { activityId: 'B', activityName: null, activityType: 'userTask', durationInMillis: 100 },
        { activityId: 'B', activityName: 'Slow', activityType: 'userTask', durationInMillis: 300 },
        { activityId: 'C', activityType: 'startEvent', durationInMillis: null },
      ],
      [{ failedActivityId: 'B' }, { activityId: 'Z' }, { activityId: null }],
    );
    expect(stats.map((s) => [s.activityId, s.activityName, s.count, s.avgMs, s.p95Ms, s.openIncidents])).toEqual([
      ['B', 'Slow', 2, 200, 300, 1],
      ['A', 'Fast', 1, 10, 10, 0],
      ['C', null, 1, null, null, 0],
      ['Z', null, 0, null, null, 1],
    ]);
    expect(isWorkActivity('userTask')).toBe(true);
    expect(isWorkActivity('subProcess')).toBe(true);
    expect(isWorkActivity('exclusiveGateway')).toBe(false);
  });
});
