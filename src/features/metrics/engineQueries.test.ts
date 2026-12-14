/** Pure request builders of the metrics layer (P6.4 / P8.5 shapes). */
import { describe, expect, it } from 'vitest';
import { buildQuery } from '@/api/client';
import {
  combineOutcomeCounts,
  inclusiveEnd,
  instanceListPlan,
  outcomeCountRequests,
  pickEndActivityId,
  toPostBody,
} from './engineQueries';
import { toEngineDate } from '@/api/dates';

const w = { start: new Date('2026-11-15T00:00:00.000+02:00'), end: new Date('2026-12-15T00:00:00.000+02:00') };

describe('outcomeCountRequests', () => {
  it('sends a half-open window as inclusive engine bounds (end - 1 ms)', () => {
    const req = outcomeCountRequests({ processDefinitionKey: 'loan-approval' }, w, 'loan-approval');
    expect(buildQuery(req.finished)).toBe(
      'processDefinitionKey=loan-approval&finishedAfter=2026-11-15T00%3A00%3A00.000%2B0200&finishedBefore=2026-12-14T23%3A59%3A59.999%2B0200&finished=true',
    );
    expect(inclusiveEnd(w.end).getTime()).toBe(w.end.getTime() - 1);
  });

  it('asks for business errors only when the process has error end events', () => {
    const loan = outcomeCountRequests({ processDefinitionKey: 'loan-approval' }, w, 'loan-approval');
    expect(loan.businessError).toMatchObject({ completed: true, executedActivityIdIn: ['EndEvent_Rejected'] });
    expect(loan.businessErrorWithIncidents).toMatchObject({ withIncidents: true });
    expect(loan.completedWithIncidents).toMatchObject({ completed: true, withIncidents: true });

    const invoice = outcomeCountRequests({ processDefinitionKey: 'invoice-approval' }, w, 'invoice-approval');
    expect(invoice.businessError).toBeUndefined();
    expect(invoice.businessErrorWithIncidents).toBeUndefined();

    // all processes: the union of error end events
    const all = outcomeCountRequests({}, w);
    expect(all.businessError?.executedActivityIdIn).toEqual(['EndEvent_OutOfStock', 'EndEvent_Rejected']);
  });
});

describe('combineOutcomeCounts', () => {
  it('splits finished into success / business error / technical failure that sum to finished', () => {
    // recorded 30-day loan counts: finished 592, completed 577, with incidents 0, rejected 210
    const c = combineOutcomeCounts({ finished: 592, completed: 577, completedWithIncidents: 0, businessError: 210, businessErrorWithIncidents: 0 });
    expect(c).toEqual({ SUCCESS: 367, BUSINESS_ERROR: 210, TECHNICAL_FAILURE: 15 });
    expect(c.SUCCESS + c.BUSINESS_ERROR + c.TECHNICAL_FAILURE).toBe(592);
  });

  it('counts completed-with-incident instances as technical failures, never as business errors', () => {
    const c = combineOutcomeCounts({ finished: 10, completed: 9, completedWithIncidents: 2, businessError: 3, businessErrorWithIncidents: 1 });
    expect(c).toEqual({ SUCCESS: 5, BUSINESS_ERROR: 2, TECHNICAL_FAILURE: 3 });
  });

  it('never goes negative on inconsistent input', () => {
    expect(combineOutcomeCounts({ finished: 0, completed: 1, completedWithIncidents: 0 })).toEqual({
      SUCCESS: 1,
      BUSINESS_ERROR: 0,
      TECHNICAL_FAILURE: 0,
    });
  });
});

describe('instanceListPlan', () => {
  const scope = { processDefinitionKey: 'order-fulfillment' };

  it("'all' lists instances started in the period", () => {
    const plan = instanceListPlan(scope, w, 'all', 'order-fulfillment');
    expect(plan.basis).toBe('started');
    expect(plan.body).toEqual({ ...scope, startedAfter: w.start, startedBefore: inclusiveEnd(w.end) });
  });

  it('TECHNICAL_FAILURE is the union of terminated and completed-with-incidents (no OR in the engine)', () => {
    const plan = instanceListPlan(scope, w, 'TECHNICAL_FAILURE', 'order-fulfillment');
    expect(plan.basis).toBe('finished');
    expect(plan.include).toEqual([
      { externallyTerminated: true },
      { internallyTerminated: true },
      { completed: true, withIncidents: true },
    ]);
    expect(plan.body).toMatchObject({ finishedAfter: w.start, finished: true });
  });

  it('BUSINESS_ERROR and SUCCESS exclude instances with any incident', () => {
    const be = instanceListPlan(scope, w, 'BUSINESS_ERROR', 'order-fulfillment');
    expect(be.body).toMatchObject({ completed: true, executedActivityIdIn: ['EndEvent_OutOfStock'] });
    expect(be.exclude).toEqual({ withIncidents: true });
    const ok = instanceListPlan(scope, w, 'SUCCESS', 'order-fulfillment');
    expect(ok.body).toMatchObject({ completed: true, executedActivityIdIn: ['EndEvent_Shipped'] });
    expect(ok.exclude).toEqual({ withIncidents: true });
    const all = instanceListPlan({}, w, 'SUCCESS');
    expect(all.body).toMatchObject({ executedActivityIdIn: ['EndEvent_Shipped', 'EndEvent_Approved', 'EndEvent_Archived'] });
  });

  it('BUSINESS_ERROR is empty for a process without error end events', () => {
    expect(instanceListPlan({ processDefinitionKey: 'invoice-approval' }, w, 'BUSINESS_ERROR', 'invoice-approval').empty).toBe(true);
  });

  it('RUNNING / STUCK list unfinished instances started before the period end', () => {
    const stuck = instanceListPlan(scope, w, 'STUCK', 'order-fulfillment');
    expect(stuck).toMatchObject({ basis: 'unfinished', body: { unfinished: true, incidentStatus: 'open', startedBefore: inclusiveEnd(w.end) } });
    const running = instanceListPlan(scope, w, 'RUNNING', 'order-fulfillment');
    expect(running.exclude).toEqual({ incidentStatus: 'open' });
    expect(running.body).not.toHaveProperty('incidentStatus');
  });

  it('toPostBody turns dates into engine strings (nested too) and drops empty values', () => {
    expect(
      toPostBody({ a: w.start, b: undefined, c: null, d: [w.end], e: { f: w.start }, g: false }, toEngineDate),
    ).toEqual({
      a: '2026-11-15T00:00:00.000+0200',
      d: ['2026-12-15T00:00:00.000+0200'],
      e: { f: '2026-11-15T00:00:00.000+0200' },
      g: false,
    });
  });
});

describe('pickEndActivityId', () => {
  const cfg = {
    successEndEvents: ['EndEvent_Approved'],
    businessErrorEndEvents: ['EndEvent_Rejected'],
    nonTerminalEndEvents: ['EndEvent_Escalated'],
  };
  const at = (h: number) => new Date(2026, 11, 1, h);

  it('prefers a business-error end, then a success end', () => {
    expect(
      pickEndActivityId(
        [
          { activityId: 'EndEvent_Approved', activityType: 'noneEndEvent', endTime: at(1) },
          { activityId: 'EndEvent_Rejected', activityType: 'errorEndEvent', endTime: at(2) },
        ],
        cfg,
      ),
    ).toBe('EndEvent_Rejected');
    expect(pickEndActivityId([{ activityId: 'EndEvent_Approved', activityType: 'noneEndEvent', endTime: at(1) }], cfg)).toBe(
      'EndEvent_Approved',
    );
  });

  it('otherwise takes the latest end event that is not a branch end', () => {
    expect(
      pickEndActivityId(
        [
          { activityId: 'EndEvent_Other', activityType: 'noneEndEvent', endTime: at(1) },
          { activityId: 'EndEvent_Escalated', activityType: 'noneEndEvent', endTime: at(5) },
          { activityId: 'Task_X', activityType: 'userTask', endTime: at(6) },
        ],
        cfg,
      ),
    ).toBe('EndEvent_Other');
    expect(pickEndActivityId([{ activityId: 'EndEvent_Escalated', activityType: 'noneEndEvent', endTime: at(5) }], cfg)).toBeNull();
  });
});
