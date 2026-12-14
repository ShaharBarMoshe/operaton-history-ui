/** P8.U1: activity stats -> diagram overlays; P9.U1 (path part): executed path and taken flows. */
import { describe, expect, it } from 'vitest';
import { processColor, processSlot } from '@/config/processes';
import { CATEGORICAL, OTHER_COLOR } from '@/config/palette';
import type { ActivityExecution, ActivityStat, IncidentInfo } from '../metrics/MetricsSource';
import { buildActivityOverlays, heatBins, pathMarkers, takenFlows } from './overlays';

const stat = (activityId: string, avgMs: number | null, extra: Partial<ActivityStat> = {}): ActivityStat => ({
  activityId,
  activityName: `Name ${activityId}`,
  activityType: 'userTask',
  count: 10,
  avgMs,
  p95Ms: avgMs === null ? null : avgMs * 2,
  maxMs: avgMs,
  openIncidents: 0,
  ...extra,
});

describe('buildActivityOverlays', () => {
  const ids = new Set(['Task_Fast', 'Task_Slow', 'Task_Mid', 'Task_Never']);

  it('maps stats onto diagram activities and ignores unknown activity ids', () => {
    const overlays = buildActivityOverlays(
      [stat('Task_Slow', 10 * 3_600_000), stat('Task_Fast', 1000), stat('Task_Ghost', 999_999_999), stat('Task_Mid', 5 * 3_600_000)],
      ids,
    );
    expect(overlays.map((o) => o.activityId)).toEqual(['Task_Slow', 'Task_Fast', 'Task_Mid']);
  });

  it('scales heat against the slowest shown activity (the ghost does not stretch the scale)', () => {
    const overlays = buildActivityOverlays(
      [stat('Task_Slow', 10_000), stat('Task_Fast', 0), stat('Task_Mid', 5_000), stat('Task_Ghost', 1e12)],
      ids,
    );
    const step = Object.fromEntries(overlays.map((o) => [o.activityId, o.heatStep]));
    expect(step.Task_Slow).toBe(4);
    expect(step.Task_Fast).toBe(0);
    expect(step.Task_Mid).toBeGreaterThan(0);
    expect(step.Task_Mid).toBeLessThan(4);
  });

  it('renders duration, count, incidents and a full sentence for assistive tech', () => {
    const [o] = buildActivityOverlays(
      [stat('Task_Slow', 2 * 3_600_000 + 5 * 60_000, { count: 12_345, openIncidents: 2, activityName: 'Manual review' })],
      ids,
    );
    expect(o).toEqual({
      activityId: 'Task_Slow',
      heatStep: 4,
      avgText: '2h 5m',
      countText: '12.3K',
      openIncidents: 2,
      description: 'Manual review: 12.3K finished, average 2h 5m, 95th percentile 4h 10m, 2 open incidents',
    });
  });

  it('an activity with only incidents has no heat and no duration text', () => {
    const [o] = buildActivityOverlays([stat('Task_Never', null, { count: 0, openIncidents: 1, activityName: null })], ids);
    expect(o).toMatchObject({ heatStep: null, avgText: '', countText: '0', openIncidents: 1 });
    expect(o!.description).toBe('Task_Never: 0 finished, 1 open incident');
  });

  it('heat bins split [0, max] into five equal steps', () => {
    expect(heatBins(100)).toEqual([
      { from: 0, to: 20 },
      { from: 20, to: 40 },
      { from: 40, to: 60 },
      { from: 60, to: 80 },
      { from: 80, to: 100 },
    ]);
  });
});

describe('pathMarkers / takenFlows', () => {
  const t = (h: number) => new Date(2026, 11, 1, h);
  const exec = (activityId: string, end: Date | null): ActivityExecution => ({
    id: `${activityId}:1`,
    activityId,
    activityName: activityId,
    activityType: 'serviceTask',
    startTime: t(0),
    endTime: end,
    durationMs: end ? end.getTime() - t(0).getTime() : null,
    canceled: false,
    assignee: null,
    parentActivityInstanceId: null,
  });
  const incident = (failedActivityId: string | null, activityId: string | null): IncidentInfo => ({
    id: 'i',
    processInstanceId: 'p',
    processDefinitionKey: 'order-fulfillment',
    activityId,
    failedActivityId,
    incidentType: 'failedJob',
    message: null,
    createTime: t(1),
    endTime: null,
    state: 'open',
  });

  it('marks done, active (wins over an earlier finished run) and failed activities', () => {
    const m = pathMarkers(
      [exec('Start', t(0)), exec('Task_CheckStock', t(1)), exec('Task_ChargePayment', null), exec('Task_Loop', t(1)), exec('Task_Loop', null)],
      [incident('Task_ChargePayment', 'Task_ChargePayment'), incident(null, 'Task_Other'), incident(null, null)],
    );
    expect(m.done.sort()).toEqual(['Start', 'Task_CheckStock']);
    expect(m.active.sort()).toEqual(['Task_ChargePayment', 'Task_Loop']);
    expect(m.failed.sort()).toEqual(['Task_ChargePayment', 'Task_Other']);
  });

  it('a flow is taken when both of its ends were executed', () => {
    const flows = [
      { id: 'F1', sourceId: 'Start', targetId: 'Task_CheckStock' },
      { id: 'F2', sourceId: 'Task_CheckStock', targetId: 'Gateway' },
      { id: 'F3', sourceId: 'Gateway', targetId: 'EndEvent_OutOfStock' },
    ];
    expect(takenFlows(flows, new Set(['Start', 'Task_CheckStock', 'Gateway']))).toEqual(['F1', 'F2']);
    expect(takenFlows(flows, new Set())).toEqual([]);
  });
});

describe('process colours', () => {
  it('follow the process key, never its rank, and run out into "other"', () => {
    expect(processSlot('order-fulfillment')).toBe(0);
    expect(processSlot('invoice-approval', ['zeta', 'invoice-approval'])).toBe(2);
    expect(processSlot('alpha', ['zeta', 'alpha'])).toBe(3);
    expect(processSlot('zeta', ['zeta', 'alpha'])).toBe(4);
    expect(processColor('loan-approval', 'dark')).toBe(CATEGORICAL.dark[1]);
    const many = Array.from({ length: 20 }, (_, i) => `p${String(i).padStart(2, '0')}`);
    expect(processSlot('p19', many)).toBe(-1);
    expect(processColor('p19', 'light', many)).toBe(OTHER_COLOR.light);
  });
});
