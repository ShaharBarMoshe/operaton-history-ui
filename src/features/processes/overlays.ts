/** Pure mapping from metrics to BPMN diagram decorations (P8.3, P9.3). */
import { sequentialStep } from '@/config/palette';
import { formatCompact, formatDuration } from '@/lib/format';
import type { ActivityExecution, ActivityStat, IncidentInfo } from '../metrics/MetricsSource';

export interface ActivityOverlay {
  activityId: string;
  /** 0..4 step of the sequential heat scale, null when the activity has no finished executions. */
  heatStep: number | null;
  avgText: string;
  countText: string;
  openIncidents: number;
  /** Full sentence for assistive tech and tooltips. */
  description: string;
}

/**
 * One overlay per activity that exists in the diagram; ids not in the diagram are ignored. Heat is scaled
 * against the slowest activity shown, so the darkest step is always the current bottleneck.
 */
export function buildActivityOverlays(
  stats: readonly ActivityStat[],
  diagramIds: ReadonlySet<string>,
): ActivityOverlay[] {
  const shown = stats.filter((s) => diagramIds.has(s.activityId));
  const maxAvg = Math.max(0, ...shown.map((s) => s.avgMs ?? 0));
  return shown.map((s) => {
    const name = s.activityName ?? s.activityId;
    const parts = [`${name}: ${formatCompact(s.count)} finished`];
    if (s.avgMs !== null) parts.push(`average ${formatDuration(s.avgMs)}`);
    if (s.p95Ms !== null) parts.push(`95th percentile ${formatDuration(s.p95Ms)}`);
    if (s.openIncidents > 0)
      parts.push(`${s.openIncidents} open incident${s.openIncidents === 1 ? '' : 's'}`);
    return {
      activityId: s.activityId,
      heatStep: s.avgMs === null || s.count === 0 ? null : sequentialStep(s.avgMs, maxAvg),
      avgText: s.avgMs === null ? '' : formatDuration(s.avgMs),
      countText: formatCompact(s.count),
      openIncidents: s.openIncidents,
      description: parts.join(', '),
    };
  });
}

/** Heat bin boundaries (ms) for the scale legend, matching sequentialStep's equal-width bins. */
export function heatBins(maxAvgMs: number, steps = 5): Array<{ from: number; to: number }> {
  return Array.from({ length: steps }, (_, i) => ({
    from: (maxAvgMs * i) / steps,
    to: (maxAvgMs * (i + 1)) / steps,
  }));
}

export interface PathMarkers {
  /** Activities that completed at least once. */
  done: string[];
  /** Activities currently active (no end time). */
  active: string[];
  /** Activities with an incident (open or resolved). */
  failed: string[];
}

export function pathMarkers(
  activities: readonly ActivityExecution[],
  incidents: readonly IncidentInfo[],
): PathMarkers {
  const done = new Set<string>();
  const active = new Set<string>();
  for (const a of activities) {
    if (a.endTime) done.add(a.activityId);
    else active.add(a.activityId);
  }
  const failed = new Set<string>();
  for (const i of incidents) {
    const id = i.failedActivityId || i.activityId;
    if (id) failed.add(id);
  }
  for (const id of active) done.delete(id);
  return { done: [...done], active: [...active], failed: [...failed] };
}

export interface FlowRef {
  id: string;
  sourceId: string;
  targetId: string;
}

/**
 * History records activities, not sequence flows. A flow counts as taken when both ends were executed.
 * (Approximation: with loops or parallel branches a flow between two executed nodes may not have fired.)
 */
export function takenFlows(flows: readonly FlowRef[], executedIds: ReadonlySet<string>): string[] {
  return flows.filter((f) => executedIds.has(f.sourceId) && executedIds.has(f.targetId)).map((f) => f.id);
}
