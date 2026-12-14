/** Instance timeline helpers (pure, P9.2). */
import type { ActivityExecution } from '../metrics/MetricsSource';

export interface TimelineEntry extends ActivityExecution {
  /** ms from the instance start to this activity's start. */
  offsetMs: number;
  /** ms the activity took, or ran so far when unfinished (measured to `now`). */
  spanMs: number;
  running: boolean;
}

/** Same-millisecond ties: start events first, end events last (backdated history is often ms-equal). */
export function typeRank(activityType: string): number {
  if (/startEvent/i.test(activityType)) return 0;
  if (/endEvent/i.test(activityType)) return 2;
  return 1;
}

/**
 * Order by start time, then start / other / end event; remaining ties keep the input order, which is the
 * engine's execution sequence (`sortBy=occurrence`). Live instances often run a task and the gateway
 * after it in the same millisecond, so end time or id would put the gateway first. Offsets are relative
 * to the earliest start.
 */
export function buildTimeline(
  activities: readonly ActivityExecution[],
  now: Date = new Date(),
): TimelineEntry[] {
  // Array.prototype.sort is stable, so equal keys keep the engine's order.
  const sorted = [...activities].sort(
    (a, b) =>
      a.startTime.getTime() - b.startTime.getTime() || typeRank(a.activityType) - typeRank(b.activityType),
  );
  const origin = sorted[0]?.startTime.getTime() ?? 0;
  return sorted.map((a) => {
    const end = a.endTime ?? now;
    return {
      ...a,
      offsetMs: a.startTime.getTime() - origin,
      spanMs: a.durationMs ?? Math.max(0, end.getTime() - a.startTime.getTime()),
      running: !a.endTime,
    };
  });
}

/** Total span of a timeline (for scaling the Gantt column). */
export function timelineExtent(entries: readonly TimelineEntry[]): number {
  return Math.max(1, ...entries.map((e) => e.offsetMs + e.spanMs));
}
