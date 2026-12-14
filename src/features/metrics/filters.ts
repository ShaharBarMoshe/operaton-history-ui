/**
 * Filters model and URL codec (P6.1). Filters live in URL search params so a copied link reproduces the
 * view. Every parser is total: invalid params fall back to defaults instead of throwing.
 */
import { addDays, differenceInCalendarDays, format, isValid, parse, startOfDay } from 'date-fns';
import { isOutcome, type Outcome } from '@/config/outcomes';

export const RANGE_PRESETS = ['7d', '30d', '90d'] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];
export const PRESET_DAYS: Readonly<Record<RangePreset, number>> = { '7d': 7, '30d': 30, '90d': 90 };
export const PRESET_LABELS: Readonly<Record<RangePreset, string>> = {
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  '90d': 'Last 90 days',
};

export const GRANULARITIES = ['day', 'week', 'month'] as const;
export type Granularity = (typeof GRANULARITIES)[number];

export type RangeFilter =
  | { kind: 'preset'; preset: RangePreset }
  /** Inclusive calendar dates, `yyyy-MM-dd`, local time. */
  | { kind: 'custom'; from: string; to: string };

export interface Filters {
  range: RangeFilter;
  /** Process definition key, or 'all'. */
  process: string;
  outcome: Outcome | 'all';
  /** 'auto' picks from the range length (see autoGranularity). */
  granularity: Granularity | 'auto';
  /** Process definition version on the drill-down page, or 'all'. */
  version: number | 'all';
}

export const DEFAULT_FILTERS: Filters = {
  range: { kind: 'preset', preset: '30d' },
  process: 'all',
  outcome: 'all',
  granularity: 'auto',
  version: 'all',
};

/** Longest span (days) allowed per granularity, to bound the number of per-bucket count calls. */
export const MAX_DAYS_PER_GRANULARITY: Readonly<Record<Granularity, number>> = {
  day: 92,
  week: 731,
  month: Number.POSITIVE_INFINITY,
};

/** Longest custom range accepted. */
export const MAX_CUSTOM_DAYS = 731;

const DATE_FMT = 'yyyy-MM-dd';
const PROCESS_KEY_RE = /^[A-Za-z0-9_.:-]{1,255}$/;

export function parseDay(value: string | null | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = parse(value, DATE_FMT, new Date(0));
  return isValid(d) && format(d, DATE_FMT) === value ? d : null;
}

export function formatDay(date: Date): string {
  return format(date, DATE_FMT);
}

/** Concrete half-open interval [start, end) in local time. */
export interface DateRange {
  start: Date;
  end: Date;
}

/**
 * Presets cover N whole calendar days ending today: [today - (N-1), tomorrow). Day-aligned bounds keep
 * query keys stable for the whole day and make bucket edges line up.
 */
export function resolveRange(range: RangeFilter, now: Date = new Date()): DateRange {
  if (range.kind === 'preset') {
    const end = addDays(startOfDay(now), 1);
    return { start: addDays(end, -PRESET_DAYS[range.preset]), end };
  }
  const from = parseDay(range.from) ?? startOfDay(now);
  const to = parseDay(range.to) ?? startOfDay(now);
  return { start: startOfDay(from), end: addDays(startOfDay(to), 1) };
}

/** The equally long period immediately before `range` (for KPI deltas). */
export function previousRange(range: DateRange): DateRange {
  const days = differenceInCalendarDays(range.end, range.start);
  return { start: addDays(range.start, -days), end: range.start };
}

export function rangeDays(range: DateRange): number {
  return differenceInCalendarDays(range.end, range.start);
}

export function autoGranularity(range: DateRange): Granularity {
  const days = rangeDays(range);
  if (days <= 31) return 'day';
  if (days <= 180) return 'week';
  return 'month';
}

export function allowedGranularities(range: DateRange): Granularity[] {
  const days = rangeDays(range);
  return GRANULARITIES.filter((g) => days <= MAX_DAYS_PER_GRANULARITY[g]);
}

export function resolveGranularity(filters: Pick<Filters, 'granularity'>, range: DateRange): Granularity {
  if (filters.granularity === 'auto') return autoGranularity(range);
  return allowedGranularities(range).includes(filters.granularity)
    ? filters.granularity
    : autoGranularity(range);
}

function parseRange(params: URLSearchParams): RangeFilter {
  const from = params.get('from');
  const to = params.get('to');
  if (from || to) {
    const f = parseDay(from);
    const t = parseDay(to);
    if (f && t && f <= t && differenceInCalendarDays(t, f) < MAX_CUSTOM_DAYS) {
      return { kind: 'custom', from: formatDay(f), to: formatDay(t) };
    }
    return DEFAULT_FILTERS.range;
  }
  const preset = params.get('range');
  if (preset && (RANGE_PRESETS as readonly string[]).includes(preset)) {
    return { kind: 'preset', preset: preset as RangePreset };
  }
  return DEFAULT_FILTERS.range;
}

/** Decode filters from URL search params. Unknown or malformed values fall back to defaults. */
export function parseFilters(params: URLSearchParams): Filters {
  const process = params.get('process');
  const outcome = params.get('outcome');
  const granularity = params.get('granularity');
  const version = params.get('version');
  const versionNum = version !== null && /^\d{1,6}$/.test(version) ? Number(version) : NaN;
  return {
    range: parseRange(params),
    process: process && PROCESS_KEY_RE.test(process) ? process : 'all',
    outcome: isOutcome(outcome) ? outcome : 'all',
    granularity:
      granularity && (GRANULARITIES as readonly string[]).includes(granularity)
        ? (granularity as Granularity)
        : 'auto',
    version: Number.isInteger(versionNum) && versionNum > 0 ? versionNum : 'all',
  };
}

/** Encode filters; defaults are omitted so URLs stay short. Unrelated params in `base` are kept. */
export function serializeFilters(filters: Filters, base?: URLSearchParams): URLSearchParams {
  const params = new URLSearchParams(base);
  for (const key of ['range', 'from', 'to', 'process', 'outcome', 'granularity', 'version'])
    params.delete(key);
  if (filters.range.kind === 'custom') {
    params.set('from', filters.range.from);
    params.set('to', filters.range.to);
  } else if (
    DEFAULT_FILTERS.range.kind !== 'preset' ||
    filters.range.preset !== DEFAULT_FILTERS.range.preset
  ) {
    params.set('range', filters.range.preset);
  }
  if (filters.process !== 'all') params.set('process', filters.process);
  if (filters.outcome !== 'all') params.set('outcome', filters.outcome);
  if (filters.granularity !== 'auto') params.set('granularity', filters.granularity);
  if (filters.version !== 'all') params.set('version', String(filters.version));
  return params;
}

export function rangeLabel(range: RangeFilter): string {
  if (range.kind === 'preset') return PRESET_LABELS[range.preset];
  const from = parseDay(range.from);
  const to = parseDay(range.to);
  if (!from || !to) return 'Custom range';
  const sameYear = from.getFullYear() === to.getFullYear();
  return `${format(from, sameYear ? 'd MMM' : 'd MMM yyyy')} to ${format(to, 'd MMM yyyy')}`;
}

/** Name of the comparison period used in KPI deltas. */
export function previousPeriodLabel(range: RangeFilter): string {
  if (range.kind === 'preset') return `prior ${PRESET_DAYS[range.preset]} days`;
  return 'prior period';
}
