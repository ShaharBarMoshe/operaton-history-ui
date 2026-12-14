import { useId, useMemo, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartFrame } from '@/components/ChartFrame';
import { ChartTooltip } from '@/components/ChartTooltip';
import { Legend } from '@/components/Legend';
import { processColor } from '@/config/processes';
import { durationAxisUnit, formatCount, formatDuration } from '@/lib/format';
import { useChartTheme } from '@/lib/useChartTheme';
import { useDurationSeries } from '../hooks';
import type { DurationBucket, MetricsQuery } from '../MetricsSource';

interface Row {
  key: string;
  label: string;
  count: number;
  avg: number | null;
  p95: number | null;
  band: [number, number] | null;
  raw: DurationBucket;
}

interface TooltipArgs {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: Row }>;
}

export function DurationChart({ query }: { query: MetricsQuery }) {
  const series = useDurationSeries(query);
  const theme = useChartTheme();
  const buckets = useMemo(() => series.data ?? [], [series.data]);
  // The min-max range often spans days while the average is hours; it is opt-in so it does not
  // flatten the lines the reader came for.
  const [showRange, setShowRange] = useState(false);
  const rangeToggleId = useId();
  const isEmpty = buckets.length > 0 && buckets.every((b) => b.count === 0);

  // One unit for the whole axis so ticks are clean numbers (e.g. 0 / 2 / 4 h).
  const maxMs = Math.max(0, ...buckets.map((b) => (showRange ? b.maxMs : b.p95Ms) ?? 0));
  const { unit, size } = durationAxisUnit(maxMs);
  const rows: Row[] = useMemo(
    () =>
      buckets.map((b) => ({
        key: b.key,
        label: b.label,
        count: b.count,
        avg: b.avgMs === null ? null : b.avgMs / size,
        p95: b.p95Ms === null ? null : b.p95Ms / size,
        band: b.minMs === null || b.maxMs === null ? null : [b.minMs / size, b.maxMs / size],
        raw: b,
      })),
    [buckets, size],
  );

  // Color follows the process; across all processes the average is drawn in primary ink.
  const avgColor = query.processKey ? processColor(query.processKey, theme.scheme) : theme.chrome.textPrimary;
  const p95Color = theme.chrome.muted;

  const legend = (
    <Legend
      label="Duration series"
      items={[
        { key: 'avg', label: 'Average', color: avgColor, shape: 'line' },
        { key: 'p95', label: '95th percentile', color: p95Color, shape: 'line' },
        ...(showRange
          ? [{ key: 'band', label: 'Fastest to slowest', color: avgColor, shape: 'band' as const }]
          : []),
      ]}
    />
  );

  const renderTooltip = ({ active, payload }: TooltipArgs) => {
    const row = payload?.[0]?.payload;
    if (!active || !row) return null;
    const b = row.raw;
    return (
      <ChartTooltip
        title={row.label}
        rows={[
          { key: 'avg', label: 'Average', value: formatDuration(b.avgMs), color: avgColor },
          { key: 'p95', label: '95th percentile', value: formatDuration(b.p95Ms), color: p95Color },
          { key: 'min', label: 'Fastest', value: formatDuration(b.minMs) },
          { key: 'max', label: 'Slowest', value: formatDuration(b.maxMs) },
        ]}
        footer={`${formatCount(b.count)} finished`}
      />
    );
  };

  const chart = (
    <ResponsiveContainer width="100%" height={260}>
      <ComposedChart data={rows} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke={theme.chrome.grid} />
        <XAxis
          dataKey="label"
          tick={{ fill: theme.chrome.textSecondary, fontSize: 12 }}
          tickLine={false}
          axisLine={{ stroke: theme.chrome.axis }}
          minTickGap={16}
        />
        <YAxis
          tick={{ fill: theme.chrome.textSecondary, fontSize: 12 }}
          tickLine={false}
          axisLine={false}
          width={52}
          tickFormatter={(v: number) => `${Number(v.toFixed(1))} ${unit}`}
        />
        <Tooltip
          cursor={{ stroke: theme.chrome.axis, strokeWidth: 1 }}
          content={(props) => renderTooltip(props as unknown as TooltipArgs)}
          isAnimationActive={false}
        />
        {showRange && (
          <Area
            dataKey="band"
            name="Fastest to slowest"
            stroke="none"
            fill={avgColor}
            fillOpacity={0.1}
            connectNulls={false}
            isAnimationActive={false}
            activeDot={false}
          />
        )}
        <Line
          dataKey="p95"
          name="95th percentile"
          stroke={p95Color}
          strokeWidth={2}
          dot={false}
          activeDot={{ r: 4, stroke: theme.chrome.surface, strokeWidth: 2, fill: p95Color }}
          connectNulls={false}
          isAnimationActive={false}
        />
        <Line
          dataKey="avg"
          name="Average"
          stroke={avgColor}
          strokeWidth={2}
          dot={false}
          activeDot={{ r: 4, stroke: theme.chrome.surface, strokeWidth: 2, fill: avgColor }}
          connectNulls={false}
          isAnimationActive={false}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );

  const table = (
    <div className="table-wrap" role="region" aria-label="Duration over time, table" tabIndex={0}>
      <table className="data-table" data-testid="duration-table">
        <caption className="visually-hidden">Duration of finished instances per period</caption>
        <thead>
          <tr>
            <th scope="col">Period</th>
            <th scope="col" className="num">
              Finished
            </th>
            <th scope="col" className="num">
              Average
            </th>
            <th scope="col" className="num">
              95th percentile
            </th>
            <th scope="col" className="num">
              Fastest
            </th>
            <th scope="col" className="num">
              Slowest
            </th>
          </tr>
        </thead>
        <tbody>
          {buckets.map((b) => (
            <tr key={b.key}>
              <th scope="row">{b.label}</th>
              <td className="num">{formatCount(b.count)}</td>
              <td className="num">{formatDuration(b.avgMs)}</td>
              <td className="num">{formatDuration(b.p95Ms)}</td>
              <td className="num">{formatDuration(b.minMs)}</td>
              <td className="num">{formatDuration(b.maxMs)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <ChartFrame
      title="Duration over time"
      description="Start-to-end time of instances finished in each period. Counted by end time."
      chart={chart}
      table={table}
      legend={legend}
      isLoading={series.isPending}
      isRefetching={series.isPlaceholderData || (series.isFetching && !series.isPending)}
      error={series.error}
      onRetry={() => void series.refetch()}
      isEmpty={isEmpty}
      emptyMessage="No instances finished in this period."
      actions={
        <label className="check" htmlFor={rangeToggleId}>
          <input
            id={rangeToggleId}
            type="checkbox"
            checked={showRange}
            onChange={(e) => setShowRange(e.target.checked)}
          />
          Show fastest to slowest
        </label>
      }
      testId="duration-chart"
    />
  );
}
