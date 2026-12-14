/**
 * Outcome classification (plan step P1.3). This file and docs/metrics.md are the single source of truth.
 *
 * Precedence, first match wins:
 *   unfinished (no end time, state ACTIVE / SUSPENDED)
 *     1. STUCK              at least one OPEN incident
 *     2. RUNNING            otherwise
 *   finished
 *     3. TECHNICAL_FAILURE  state INTERNALLY_TERMINATED or EXTERNALLY_TERMINATED
 *     4. TECHNICAL_FAILURE  finished with >= 1 incident (open or resolved)
 *     5. BUSINESS_ERROR     state COMPLETED and endActivityId in the process's business-error end events
 *     6. SUCCESS            state COMPLETED and endActivityId in the process's success end events
 *     7. config.unmatchedCompleted (default SUCCESS) for any other COMPLETED end event
 *
 * Rule 7 keeps the count-based KPI formula (success = completed - completed with incidents - business
 * errors) and per-instance classification in agreement.
 */

export const OUTCOMES = ['SUCCESS', 'BUSINESS_ERROR', 'TECHNICAL_FAILURE', 'RUNNING', 'STUCK'] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** Outcomes of finished instances; these partition the finished instances of a period. */
export const FINISHED_OUTCOMES = ['SUCCESS', 'BUSINESS_ERROR', 'TECHNICAL_FAILURE'] as const;
export type FinishedOutcome = (typeof FINISHED_OUTCOMES)[number];

export const HISTORY_STATES = [
  'ACTIVE',
  'SUSPENDED',
  'COMPLETED',
  'EXTERNALLY_TERMINATED',
  'INTERNALLY_TERMINATED',
] as const;
export type HistoryState = (typeof HISTORY_STATES)[number];

export interface ProcessOutcomeConfig {
  /** End event ids that mean the business goal was reached. */
  successEndEvents: readonly string[];
  /** End event ids that mean a modelled business error (e.g. rejected, out of stock). */
  businessErrorEndEvents: readonly string[];
  /**
   * End events that close only a branch (the instance continues), e.g. loan-approval's escalation path.
   * They never decide the outcome and are skipped when looking for the instance's end event.
   */
  nonTerminalEndEvents?: readonly string[];
  /** Outcome for a COMPLETED instance whose end event is in neither list. Defaults to SUCCESS. */
  unmatchedCompleted?: 'SUCCESS' | 'BUSINESS_ERROR';
}

/** Per-process configuration. Keys and end events are fixed by the engine app (docs/processes.md). */
export const OUTCOME_CONFIG: Readonly<Record<string, ProcessOutcomeConfig>> = {
  'order-fulfillment': {
    successEndEvents: ['EndEvent_Shipped'],
    businessErrorEndEvents: ['EndEvent_OutOfStock'],
  },
  'loan-approval': {
    successEndEvents: ['EndEvent_Approved'],
    businessErrorEndEvents: ['EndEvent_Rejected'],
    // Ends the 2-day escalation branch only; the review task stays open (docs/processes.md).
    nonTerminalEndEvents: ['EndEvent_Escalated'],
  },
  'invoice-approval': {
    successEndEvents: ['EndEvent_Archived'],
    businessErrorEndEvents: [],
  },
};

export const DEFAULT_OUTCOME_CONFIG: ProcessOutcomeConfig = {
  successEndEvents: [],
  businessErrorEndEvents: [],
};

export function outcomeConfigFor(processKey: string | undefined | null): ProcessOutcomeConfig {
  return (processKey && OUTCOME_CONFIG[processKey]) || DEFAULT_OUTCOME_CONFIG;
}

/** Business-error end events for one process, or the union over all configured processes. */
export function businessErrorEndEvents(processKey?: string | null): string[] {
  if (processKey) return [...outcomeConfigFor(processKey).businessErrorEndEvents];
  return Object.values(OUTCOME_CONFIG).flatMap((c) => c.businessErrorEndEvents);
}

export interface ClassifiableInstance {
  state: string;
  endTime?: string | null;
  endActivityId?: string | null;
}

/** Minimal incident shape: history incidents carry `open`; runtime incidents are always open. */
export interface ClassifiableIncident {
  open?: boolean | null;
  resolved?: boolean | null;
  deleted?: boolean | null;
  endTime?: string | null;
}

export function isIncidentOpen(incident: ClassifiableIncident): boolean {
  if (typeof incident.open === 'boolean') return incident.open;
  if (incident.resolved || incident.deleted) return false;
  return incident.endTime == null;
}

export function isFinished(instance: ClassifiableInstance): boolean {
  if (instance.state === 'ACTIVE' || instance.state === 'SUSPENDED') return false;
  if (
    instance.state === 'COMPLETED' ||
    instance.state === 'EXTERNALLY_TERMINATED' ||
    instance.state === 'INTERNALLY_TERMINATED'
  ) {
    return true;
  }
  return instance.endTime != null;
}

export function classifyOutcome(
  instance: ClassifiableInstance,
  incidents: readonly ClassifiableIncident[],
  config: ProcessOutcomeConfig = DEFAULT_OUTCOME_CONFIG,
): Outcome {
  if (!isFinished(instance)) {
    return incidents.some(isIncidentOpen) ? 'STUCK' : 'RUNNING';
  }
  if (instance.state === 'INTERNALLY_TERMINATED' || instance.state === 'EXTERNALLY_TERMINATED') {
    return 'TECHNICAL_FAILURE';
  }
  if (incidents.length > 0) return 'TECHNICAL_FAILURE';
  const end = instance.endActivityId ?? '';
  if (config.businessErrorEndEvents.includes(end)) return 'BUSINESS_ERROR';
  if (config.successEndEvents.includes(end)) return 'SUCCESS';
  return config.unmatchedCompleted ?? 'SUCCESS';
}

export type StatusRole = 'good' | 'warning' | 'serious' | 'critical' | 'neutral';

export interface OutcomeMeta {
  label: string;
  /** Plural noun for counts, e.g. "Technical failures". */
  plural: string;
  role: StatusRole;
  description: string;
}

export const OUTCOME_META: Readonly<Record<Outcome, OutcomeMeta>> = {
  SUCCESS: {
    label: 'Success',
    plural: 'Succeeded',
    role: 'good',
    description: 'Completed at a success end event without incidents',
  },
  BUSINESS_ERROR: {
    label: 'Business error',
    plural: 'Business errors',
    role: 'warning',
    description: 'Completed at a modelled error end event (for example rejected or out of stock)',
  },
  TECHNICAL_FAILURE: {
    label: 'Technical failure',
    plural: 'Technical failures',
    role: 'critical',
    description: 'Terminated, or finished after at least one incident',
  },
  RUNNING: {
    label: 'Running',
    plural: 'Running',
    role: 'neutral',
    description: 'Not finished, no open incident',
  },
  STUCK: {
    label: 'Stuck',
    plural: 'Stuck',
    role: 'serious',
    description: 'Not finished, has an open incident',
  },
};

export function isOutcome(value: unknown): value is Outcome {
  return typeof value === 'string' && (OUTCOMES as readonly string[]).includes(value);
}
