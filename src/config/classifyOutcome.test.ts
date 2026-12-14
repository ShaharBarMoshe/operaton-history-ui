/**
 * P6.U1 (and P1.U1): the truth table T1-T16 of docs/metrics.md, row by row. If you change a row here,
 * change docs/metrics.md too, and the other way round.
 */
import { describe, expect, it } from 'vitest';
import {
  classifyOutcome,
  isFinished,
  isIncidentOpen,
  outcomeConfigFor,
  type ClassifiableIncident,
  type Outcome,
} from './outcomes';

const OPEN: ClassifiableIncident = { open: true, resolved: false, deleted: false, endTime: null };
const RESOLVED: ClassifiableIncident = {
  open: false,
  resolved: true,
  deleted: false,
  endTime: '2026-12-01T10:00:00.000+0200',
};
const DELETED: ClassifiableIncident = {
  open: false,
  resolved: false,
  deleted: true,
  endTime: '2026-12-01T10:00:00.000+0200',
};

const END = '2026-12-01T12:00:00.000+0200';

interface Row {
  case: string;
  process: string;
  finished: boolean;
  state: string;
  end: string | null;
  incidents: ClassifiableIncident[];
  expected: Outcome;
}

// prettier-ignore
const TRUTH_TABLE: Row[] = [
  { case: 'T1',  process: 'loan-approval',     finished: false, state: 'ACTIVE',                end: null,                 incidents: [],                 expected: 'RUNNING' },
  { case: 'T2',  process: 'loan-approval',     finished: false, state: 'ACTIVE',                end: null,                 incidents: [OPEN],             expected: 'STUCK' },
  { case: 'T3',  process: 'loan-approval',     finished: false, state: 'ACTIVE',                end: null,                 incidents: [RESOLVED],         expected: 'RUNNING' },
  { case: 'T4',  process: 'loan-approval',     finished: false, state: 'SUSPENDED',             end: null,                 incidents: [],                 expected: 'RUNNING' },
  { case: 'T5',  process: 'loan-approval',     finished: true,  state: 'COMPLETED',             end: 'EndEvent_Approved',  incidents: [],                 expected: 'SUCCESS' },
  { case: 'T6',  process: 'loan-approval',     finished: true,  state: 'COMPLETED',             end: 'EndEvent_Rejected',  incidents: [],                 expected: 'BUSINESS_ERROR' },
  { case: 'T7',  process: 'loan-approval',     finished: true,  state: 'COMPLETED',             end: 'EndEvent_Approved',  incidents: [RESOLVED],         expected: 'TECHNICAL_FAILURE' },
  { case: 'T8',  process: 'loan-approval',     finished: true,  state: 'COMPLETED',             end: 'EndEvent_Rejected',  incidents: [RESOLVED],         expected: 'TECHNICAL_FAILURE' },
  { case: 'T9',  process: 'loan-approval',     finished: true,  state: 'EXTERNALLY_TERMINATED', end: null,                 incidents: [],                 expected: 'TECHNICAL_FAILURE' },
  { case: 'T10', process: 'loan-approval',     finished: true,  state: 'INTERNALLY_TERMINATED', end: null,                 incidents: [],                 expected: 'TECHNICAL_FAILURE' },
  { case: 'T11', process: 'loan-approval',     finished: true,  state: 'EXTERNALLY_TERMINATED', end: null,                 incidents: [DELETED],          expected: 'TECHNICAL_FAILURE' },
  { case: 'T12', process: 'loan-approval',     finished: true,  state: 'COMPLETED',             end: 'EndEvent_Other',     incidents: [],                 expected: 'SUCCESS' },
  { case: 'T13', process: 'order-fulfillment', finished: true,  state: 'COMPLETED',             end: 'EndEvent_Shipped',   incidents: [],                 expected: 'SUCCESS' },
  { case: 'T14', process: 'order-fulfillment', finished: true,  state: 'COMPLETED',             end: 'EndEvent_OutOfStock', incidents: [],                expected: 'BUSINESS_ERROR' },
  { case: 'T15', process: 'invoice-approval',  finished: true,  state: 'COMPLETED',             end: 'EndEvent_Archived',  incidents: [],                 expected: 'SUCCESS' },
  { case: 'T16', process: 'loan-approval',     finished: false, state: 'ACTIVE',                end: null,                 incidents: [OPEN, RESOLVED],   expected: 'STUCK' },
];

describe('classifyOutcome truth table (docs/metrics.md)', () => {
  it('covers T1..T16 exactly once', () => {
    expect(TRUTH_TABLE.map((r) => r.case)).toEqual(Array.from({ length: 16 }, (_, i) => `T${i + 1}`));
  });

  it.each(TRUTH_TABLE)('$case: $process $state end=$end -> $expected', (row) => {
    const instance = { state: row.state, endTime: row.finished ? END : null, endActivityId: row.end };
    expect(isFinished(instance)).toBe(row.finished);
    expect(classifyOutcome(instance, row.incidents, outcomeConfigFor(row.process))).toBe(row.expected);
  });
});

describe('classification edge rules', () => {
  it('rule 7: an unmatched end event follows config.unmatchedCompleted', () => {
    const cfg = { ...outcomeConfigFor('loan-approval'), unmatchedCompleted: 'BUSINESS_ERROR' as const };
    expect(classifyOutcome({ state: 'COMPLETED', endTime: END, endActivityId: 'X' }, [], cfg)).toBe('BUSINESS_ERROR');
  });

  it('an unknown process has no end events, so any completed instance is SUCCESS', () => {
    expect(classifyOutcome({ state: 'COMPLETED', endTime: END, endActivityId: 'EndEvent_Rejected' }, [])).toBe(
      'SUCCESS',
    );
  });

  it('an unknown state counts as finished only with an end time', () => {
    expect(isFinished({ state: 'WEIRD', endTime: END })).toBe(true);
    expect(isFinished({ state: 'WEIRD', endTime: null })).toBe(false);
  });

  it('isIncidentOpen uses the open flag first, then resolved / deleted, then the end time', () => {
    expect(isIncidentOpen(OPEN)).toBe(true);
    expect(isIncidentOpen(RESOLVED)).toBe(false);
    expect(isIncidentOpen(DELETED)).toBe(false);
    expect(isIncidentOpen({ open: false, endTime: null })).toBe(false);
    // Runtime incidents have no flags and no end time: open.
    expect(isIncidentOpen({})).toBe(true);
    expect(isIncidentOpen({ resolved: true })).toBe(false);
    expect(isIncidentOpen({ endTime: END })).toBe(false);
  });

  it('EndEvent_Escalated is configured as a non-terminal end of loan-approval', () => {
    expect(outcomeConfigFor('loan-approval').nonTerminalEndEvents).toContain('EndEvent_Escalated');
    expect(outcomeConfigFor('invoice-approval').businessErrorEndEvents).toEqual([]);
  });
});
