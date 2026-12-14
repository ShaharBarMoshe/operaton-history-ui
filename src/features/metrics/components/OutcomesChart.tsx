import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartFrame } from '@/components/ChartFrame';
import { ChartTooltip } from '@/components/ChartTooltip';
import { ROLE_ICON } from '@/components/roleIcons';
import { Legend } from '@/components/Legend';
import { FINISHED_OUTCOMES, OUTCOME_META, type FinishedOutcome } from '@/config/outcomes';
import { formatCompact, formatCount, formatPercent } from '@/lib/format';
import { instancesHref, rangeForBucket } from '@/lib/links';
import { useChartTheme } from '@/lib/useChartTheme';
import type { Filters } from '../filters';
import { useOutcomeSeries } from '../hooks';
import type { MetricsQuery, OutcomeBucket } from '../MetricsSource';

interface Row {
  key: string;
  label: string;
  start: Date;
  end: Date;
  total: number;
  SUCCESS: number;
  BUSINESS_ERROR: number;
  TECHNICAL_FAILURE: number;
}

function toOutcomeRows(buckets: readonly OutcomeBucket[]): Row[] {
  return buckets.map((b) => ({
    key: b.key,
    label: b.label,
    start: b.start,
    end: b.end,
    total: b.total,
    ...b.counts,
  }));
}

interface TooltipArgs {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: Row }>;
}

function OutcomeTooltip({ active, payload }: TooltipArgs) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <ChartTooltip
      title={row.label}
      rows={FINISHED_OUTCOMES.map((o) => {
        const Icon = ROLE_ICON[OUTCOME_META[o].role];
        return {
          key: o,
          label: OUTCOME_META[o].label,
          value: `${formatCount(row[o])}${row.total ? ` (${formatPercent(row[o] / row.total)})` : ''}`,
          icon: <Icon className="status-icon" data-role={OUTCOME_META[o].role} />,
        };
      })}
      footer={`${formatCount(row.total)} finished. Click a segment to list its instances.`}
    />
  );
}

export function OutcomesChart({ query, filters }: { query: MetricsQuery; filters: Filters }) {
  const series = useOutcomeSeries(query);
  const theme = useChartTheme();
  const navigate = useNavigate();
  const rows = useMemo(() => toOutcomeRows(series.data ?? []), [series.data]);
  const isEmpty = rows.length > 0 && rows.every((r) => r.total === 0);

  const hrefFor = (row: Row, outcome: FinishedOutcome) =>
    instancesHref({
      range: rangeForBucket(row.start, row.end),
      process: filters.process,
      version: filters.version,
      outcome,
    });

  const legend = (
    <Legend
      label="Outcomes"
      items={FINISHED_OUTCOMES.map((o) => {
        const role = OUTCOME_META[o].role;
        const Icon = ROLE_ICON[role];
        return {
          key: o,
          label: OUTCOME_META[o].label,
          color: theme.status[role],
          shape: 'rect' as const,
          icon: <Icon className="status-icon" data-role={role} />,
        };
      })}
    />
  );

  const chart = (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="20%">
        <CartesianGrid vertical={false} stroke={theme.chrome.grid} />
        <XAxis
          dataKey="label"
          tick={{ fill: theme.chrome.textSecondary, fontSize: 12 }}
          tickLine={false}
          axisLine={{ stroke: theme.chrome.axis }}
          minTickGap={16}
        />
        <YAxis
          allowDecimals={false}
          tick={{ fill: theme.chrome.textSecondary, fontSize: 12 }}
          tickLine={false}
          axisLine={false}
          width={44}
          tickFormatter={(v: number) => formatCompact(v)}
        />
        <Tooltip
          cursor={{ fill: theme.chrome.grid, opacity: 0.5 }}
          content={(props) => <OutcomeTooltip {...(props as unknown as TooltipArgs)} />}
          isAnimationActive={false}
        />
        {FINISHED_OUTCOMES.map((o, i) => (
          <Bar
            key={o}
            dataKey={o}
            name={OUTCOME_META[o].label}
            stackId="outcomes"
            fill={theme.status[OUTCOME_META[o].role]}
            // 2px surface gap between stacked segments; rounded data-end on the top segment only.
            stroke={theme.chrome.surface}
            strokeWidth={2}
            maxBarSize={24}
            radius={i === FINISHED_OUTCOMES.length - 1 ? [4, 4, 0, 0] : 0}
            isAnimationActive={false}
            cursor="pointer"
            onClick={(data: unknown) => {
              const row = (data as { payload?: Row })?.payload;
              if (row) void navigate(hrefFor(row, o));
            }}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );

  const table = (
    <div className="table-wrap" role="region" aria-label="Outcomes over time, table" tabIndex={0}>
      <table className="data-table" data-testid="outcomes-table">
        <caption className="visually-hidden">Finished instances per period by outcome</caption>
        <thead>
          <tr>
            <th scope="col">Period</th>
            {FINISHED_OUTCOMES.map((o) => (
              <th scope="col" key={o} className="num">
                {OUTCOME_META[o].label}
              </th>
            ))}
            <th scope="col" className="num">
              Finished
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <th scope="row">{r.label}</th>
              {FINISHED_OUTCOMES.map((o) => (
                <td key={o} className="num">
                  {r[o] > 0 ? <Link to={hrefFor(r, o)}>{formatCount(r[o])}</Link> : formatCount(r[o])}
                </td>
              ))}
              <td className="num">{formatCount(r.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <ChartFrame
      title="Outcomes over time"
      description="Finished instances per period, by how they ended. Counted by end time."
      chart={chart}
      table={table}
      legend={legend}
      isLoading={series.isPending}
      isRefetching={series.isPlaceholderData || (series.isFetching && !series.isPending)}
      error={series.error}
      onRetry={() => void series.refetch()}
      isEmpty={isEmpty}
      emptyMessage="No instances finished in this period."
      testId="outcomes-chart"
    />
  );
}
