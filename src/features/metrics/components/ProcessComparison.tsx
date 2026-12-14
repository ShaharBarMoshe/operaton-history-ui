import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ChartFrame } from '@/components/ChartFrame';
import { RankedBars, type RankedBarItem } from '@/components/RankedBars';
import { processColor, processLabel } from '@/config/processes';
import { formatCount, formatDuration, formatPercent } from '@/lib/format';
import { processHref } from '@/lib/links';
import { useChartTheme } from '@/lib/useChartTheme';
import { useProcessComparison } from '../hooks';
import type { Kpis, MetricsQuery, ProcessSummary } from '../MetricsSource';
import { ratio } from '../stats';

type Metric = 'technicalFailureRate' | 'businessErrorRate' | 'avgDuration';

const METRICS: ReadonlyArray<{ id: Metric; label: string }> = [
  { id: 'technicalFailureRate', label: 'Technical failure rate' },
  { id: 'businessErrorRate', label: 'Business error rate' },
  { id: 'avgDuration', label: 'Avg duration' },
];

function metricValue(metric: Metric, k: Kpis): number | null {
  switch (metric) {
    case 'technicalFailureRate':
      return ratio(k.technicalFailures, k.finished);
    case 'businessErrorRate':
      return ratio(k.businessErrors, k.finished);
    case 'avgDuration':
      return k.avgDurationMs;
  }
}

function metricDisplay(metric: Metric, v: number | null): string {
  return metric === 'avgDuration' ? formatDuration(v) : formatPercent(v);
}

export function ProcessComparison({
  query,
  processes,
  processesError,
  onRetryProcesses,
}: {
  query: MetricsQuery;
  processes: ProcessSummary[];
  /** The definitions request failed: show that instead of "nothing deployed". */
  processesError?: unknown;
  onRetryProcesses?: () => void;
}) {
  const [metric, setMetric] = useState<Metric>('technicalFailureRate');
  const [params] = useSearchParams();
  const theme = useChartTheme();
  const keys = processes.map((p) => p.key);
  const result = useProcessComparison(query, keys);
  const allKeys = keys;

  const items: RankedBarItem[] = result.rows.map(({ key, kpis }) => {
    const p = processes.find((x) => x.key === key);
    const name = processLabel(key, p?.name);
    const value = kpis ? metricValue(metric, kpis) : null;
    return {
      key,
      name,
      label: (
        <>
          <span
            className="lane-key"
            style={{ background: processColor(key, theme.scheme, allKeys) }}
            aria-hidden="true"
          />
          {name}
        </>
      ),
      value,
      display: metricDisplay(metric, value),
      color: processColor(key, theme.scheme, allKeys),
      detail: kpis ? `${formatCount(kpis.finished)} finished` : undefined,
      href: processHref(key, params),
    };
  });

  const switcher = (
    <div className="segmented" role="radiogroup" aria-label="Compare by">
      {METRICS.map((m) => (
        <label key={m.id} className="segmented__option">
          <input
            type="radio"
            name="comparison-metric"
            value={m.id}
            checked={metric === m.id}
            onChange={() => setMetric(m.id)}
          />
          <span>{m.label}</span>
        </label>
      ))}
    </div>
  );

  const table = (
    <div className="table-wrap" role="region" aria-label="Process comparison, table" tabIndex={0}>
      <table className="data-table" data-testid="comparison-table">
        <caption className="visually-hidden">Outcome rates and duration per process</caption>
        <thead>
          <tr>
            <th scope="col">Process</th>
            <th scope="col" className="num">
              Finished
            </th>
            <th scope="col" className="num">
              Technical failure rate
            </th>
            <th scope="col" className="num">
              Business error rate
            </th>
            <th scope="col" className="num">
              Avg duration
            </th>
          </tr>
        </thead>
        <tbody>
          {result.rows.map(({ key, kpis }) => (
            <tr key={key}>
              <th scope="row">
                <Link to={processHref(key, params)}>
                  {processLabel(key, processes.find((p) => p.key === key)?.name)}
                </Link>
              </th>
              <td className="num">{formatCount(kpis?.finished)}</td>
              <td className="num">
                {kpis ? formatPercent(ratio(kpis.technicalFailures, kpis.finished)) : '–'}
              </td>
              <td className="num">{kpis ? formatPercent(ratio(kpis.businessErrors, kpis.finished)) : '–'}</td>
              <td className="num">{formatDuration(kpis?.avgDurationMs)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <ChartFrame
      title="Processes compared"
      description="Instances finished in the period, ranked. Select a process to drill down."
      actions={switcher}
      chart={
        <RankedBars
          items={items}
          label={`Processes by ${METRICS.find((m) => m.id === metric)!.label}`}
          testId="comparison-bars"
        />
      }
      table={table}
      isLoading={result.isPending && result.rows.every((r) => !r.kpis)}
      isRefetching={result.isPlaceholderData || (result.isFetching && !result.isPending)}
      error={processesError ?? result.error}
      onRetry={() => (processesError ? onRetryProcesses?.() : void result.refetch())}
      isEmpty={keys.length === 0}
      emptyMessage="No process definitions are deployed."
      emptyHint="Deploy a BPMN process to the engine, then refresh."
      minHeight={120}
      testId="process-comparison"
    />
  );
}
