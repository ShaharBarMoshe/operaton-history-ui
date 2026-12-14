/** Pure aggregations from raw engine rows to the shapes MetricsSource returns. */
import { parseEngineDate } from '@/api/dates';
import { buildBuckets, groupIntoBuckets } from './bucketing';
import type { Granularity } from './filters';
import type { ActivityStat, DurationBucket } from './MetricsSource';
import { summarize } from './stats';

export interface FinishedDurationRow {
  endTime?: string | null;
  durationInMillis?: number | null;
}

/** Bucket finished instances by end time and summarise durations per bucket; empty buckets are kept. */
export function durationSeries(
  rows: readonly FinishedDurationRow[],
  start: Date,
  end: Date,
  granularity: Granularity,
): DurationBucket[] {
  const buckets = buildBuckets(start, end, granularity);
  const valid = rows.filter((r) => typeof r.durationInMillis === 'number');
  const groups = groupIntoBuckets(buckets, valid, (r) => parseEngineDate(r.endTime));
  return buckets.map((b, i) => {
    const s = summarize(groups[i]!.map((r) => r.durationInMillis as number));
    return {
      start: b.start,
      end: b.end,
      key: b.key,
      label: b.label,
      count: s.count,
      avgMs: s.avg,
      minMs: s.min,
      maxMs: s.max,
      p95Ms: s.p95,
    };
  });
}

export function averageDuration(rows: readonly FinishedDurationRow[]): number | null {
  return summarize(rows.flatMap((r) => (typeof r.durationInMillis === 'number' ? [r.durationInMillis] : [])))
    .avg;
}

export interface ActivityRow {
  activityId: string;
  activityName?: string | null;
  activityType: string;
  durationInMillis?: number | null;
}

export interface IncidentActivityRow {
  activityId?: string | null;
  failedActivityId?: string | null;
}

/**
 * Per-activity count / avg / p95 / max, plus open incidents keyed by activity. Activities that only have
 * incidents still appear (count 0). Sorted by average duration, slowest first.
 */
export function aggregateActivityStats(
  rows: readonly ActivityRow[],
  openIncidents: readonly IncidentActivityRow[] = [],
): ActivityStat[] {
  const byId = new Map<string, { name: string | null; type: string; durations: number[]; count: number }>();
  for (const r of rows) {
    let entry = byId.get(r.activityId);
    if (!entry) {
      entry = { name: r.activityName ?? null, type: r.activityType, durations: [], count: 0 };
      byId.set(r.activityId, entry);
    }
    entry.count += 1;
    if (typeof r.durationInMillis === 'number') entry.durations.push(r.durationInMillis);
    if (!entry.name && r.activityName) entry.name = r.activityName;
  }
  const incidentCounts = new Map<string, number>();
  for (const inc of openIncidents) {
    const id = inc.failedActivityId || inc.activityId;
    if (id) incidentCounts.set(id, (incidentCounts.get(id) ?? 0) + 1);
  }
  const stats: ActivityStat[] = [...byId.entries()].map(([activityId, e]) => {
    const s = summarize(e.durations);
    return {
      activityId,
      activityName: e.name,
      activityType: e.type,
      count: e.count,
      avgMs: s.avg,
      p95Ms: s.p95,
      maxMs: s.max,
      openIncidents: incidentCounts.get(activityId) ?? 0,
    };
  });
  for (const [activityId, n] of incidentCounts) {
    if (!byId.has(activityId)) {
      stats.push({
        activityId,
        activityName: null,
        activityType: 'unknown',
        count: 0,
        avgMs: null,
        p95Ms: null,
        maxMs: null,
        openIncidents: n,
      });
    }
  }
  return stats.sort((a, b) => (b.avgMs ?? -1) - (a.avgMs ?? -1) || a.activityId.localeCompare(b.activityId));
}

/** Activity types that represent work (used for the bottleneck list; events and gateways are instant). */
export function isWorkActivity(type: string): boolean {
  return /task$/i.test(type) || /subprocess/i.test(type) || type === 'callActivity';
}
