import { useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { RetryIcon } from '@/components/icons';
import { OUTCOMES, OUTCOME_META, isOutcome } from '@/config/outcomes';
import { processLabel } from '@/config/processes';
import { processHref } from '@/lib/links';
import {
  allowedGranularities,
  formatDay,
  MAX_CUSTOM_DAYS,
  parseDay,
  PRESET_LABELS,
  RANGE_PRESETS,
  type Granularity,
  type RangePreset,
} from '../filters';
import { useProcesses } from '../hooks';
import { metricsKeys } from '../queryKeys';
import type { UseFiltersResult } from '../useFilters';
import { addDays, differenceInCalendarDays } from 'date-fns';

export interface FilterBarProps {
  state: UseFiltersResult;
  /** Show the outcome filter (pages with an instance list). */
  showOutcome?: boolean;
  /** Show granularity (pages with time series). */
  showGranularity?: boolean;
  /**
   * 'navigate': choosing a process opens its drill-down page (overview, drill-down).
   * 'filter': it only changes the `process` filter (instance list).
   */
  processMode?: 'navigate' | 'filter';
}

const GRANULARITY_LABELS: Readonly<Record<Granularity, string>> = {
  day: 'Day',
  week: 'Week',
  month: 'Month',
};

/**
 * One filter row above everything it scopes (dataviz interaction rules): date range first, presets before
 * a custom range, then process, outcome and granularity.
 */
export function FilterBar({
  state,
  showOutcome = false,
  showGranularity = true,
  processMode = 'navigate',
}: FilterBarProps) {
  const { filters, setFilters, range, granularity } = state;
  const processes = useProcesses();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const queryClient = useQueryClient();
  const ids = { process: useId(), outcome: useId(), gran: useId(), from: useId(), to: useId() };

  const isCustom = filters.range.kind === 'custom';
  const [customOpen, setCustomOpen] = useState(isCustom);
  const [customError, setCustomError] = useState<string | null>(null);
  const customFrom =
    isCustom && filters.range.kind === 'custom' ? filters.range.from : formatDay(range.start);
  const customTo =
    isCustom && filters.range.kind === 'custom' ? filters.range.to : formatDay(addDays(range.end, -1));

  const onPreset = (preset: RangePreset) => {
    setCustomOpen(false);
    setCustomError(null);
    setFilters({ range: { kind: 'preset', preset } });
  };

  const onApplyCustom = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const from = parseDay(String(data.get('from') ?? ''));
    const to = parseDay(String(data.get('to') ?? ''));
    if (!from || !to) return setCustomError('Enter both dates.');
    if (from > to) return setCustomError('The start date must be on or before the end date.');
    if (differenceInCalendarDays(to, from) >= MAX_CUSTOM_DAYS) {
      return setCustomError(`Pick at most ${MAX_CUSTOM_DAYS} days.`);
    }
    setCustomError(null);
    setFilters({ range: { kind: 'custom', from: formatDay(from), to: formatDay(to) } });
  };

  const onProcess = (key: string) => {
    if (processMode === 'filter') {
      setFilters({ process: key, version: 'all' });
      return;
    }
    const next = new URLSearchParams(params);
    next.delete('process');
    next.delete('version');
    next.delete('page');
    if (key === 'all') {
      const qs = next.toString();
      void navigate(`/${qs ? `?${qs}` : ''}`);
    } else {
      void navigate(processHref(key, next));
    }
  };

  const allowed = allowedGranularities(range);

  return (
    <div className="filter-bar" role="search" aria-label="Filters" data-testid="filter-bar">
      <fieldset className="filter-bar__group">
        <legend className="visually-hidden">Date range</legend>
        <div className="segmented">
          {RANGE_PRESETS.map((p) => (
            <label key={p} className="segmented__option">
              <input
                type="radio"
                name="range"
                value={p}
                checked={!customOpen && filters.range.kind === 'preset' && filters.range.preset === p}
                onChange={() => onPreset(p)}
              />
              <span>{PRESET_LABELS[p]}</span>
            </label>
          ))}
          <label className="segmented__option">
            <input
              type="radio"
              name="range"
              value="custom"
              checked={customOpen}
              onChange={() => setCustomOpen(true)}
            />
            <span>Custom</span>
          </label>
        </div>
        {customOpen && (
          <form className="filter-bar__custom" onSubmit={onApplyCustom} key={`${customFrom}-${customTo}`}>
            <label htmlFor={ids.from}>From</label>
            <input id={ids.from} name="from" type="date" defaultValue={customFrom} required />
            <label htmlFor={ids.to}>to</label>
            <input id={ids.to} name="to" type="date" defaultValue={customTo} required />
            <button type="submit" className="button">
              Apply
            </button>
            {customError && (
              <p className="filter-bar__error" role="alert">
                {customError}
              </p>
            )}
          </form>
        )}
      </fieldset>

      <div className="filter-bar__field">
        <label htmlFor={ids.process}>Process</label>
        <select id={ids.process} value={filters.process} onChange={(e) => onProcess(e.target.value)}>
          <option value="all">All processes</option>
          {(processes.data ?? []).map((p) => (
            <option key={p.key} value={p.key}>
              {processLabel(p.key, p.name)}
            </option>
          ))}
          {filters.process !== 'all' && !processes.data?.some((p) => p.key === filters.process) && (
            <option value={filters.process}>{filters.process}</option>
          )}
        </select>
      </div>

      {showOutcome && (
        <div className="filter-bar__field">
          <label htmlFor={ids.outcome}>Outcome</label>
          <select
            id={ids.outcome}
            value={filters.outcome}
            onChange={(e) => setFilters({ outcome: isOutcome(e.target.value) ? e.target.value : 'all' })}
          >
            <option value="all">Any outcome</option>
            {OUTCOMES.map((o) => (
              <option key={o} value={o}>
                {OUTCOME_META[o].label}
              </option>
            ))}
          </select>
        </div>
      )}

      {showGranularity && (
        <div className="filter-bar__field">
          <label htmlFor={ids.gran}>Group by</label>
          <select
            id={ids.gran}
            value={filters.granularity}
            onChange={(e) => setFilters({ granularity: e.target.value as Granularity | 'auto' })}
          >
            <option value="auto">Auto ({GRANULARITY_LABELS[granularity].toLowerCase()})</option>
            {(['day', 'week', 'month'] as const).map((g) => (
              <option key={g} value={g} disabled={!allowed.includes(g)}>
                {GRANULARITY_LABELS[g]}
              </option>
            ))}
          </select>
        </div>
      )}

      <button
        type="button"
        className="button button--ghost filter-bar__refresh"
        onClick={() => void queryClient.invalidateQueries({ queryKey: metricsKeys.all })}
      >
        <RetryIcon /> Refresh
      </button>
    </div>
  );
}
