import { useCallback, useMemo, useState } from 'react';
import { ChartFrame } from '@/components/ChartFrame';
import { RankedBars, type RankedBarItem } from '@/components/RankedBars';
import { processColor } from '@/config/processes';
import { formatCount, formatDuration } from '@/lib/format';
import { useChartTheme } from '@/lib/useChartTheme';
import { isWorkActivity } from '../metrics/aggregate';
import { useActivityStats, useDiagramXml } from '../metrics/hooks';
import type { ActivityStat, MetricsQuery, ProcessDefinitionInfo } from '../metrics/MetricsSource';
import { BpmnDiagram, type DiagramInfo, type DiagramOverlay } from './BpmnDiagram';
import { buildActivityOverlays, heatBins } from './overlays';

function overlayElement(avgText: string, countText: string, openIncidents: number): HTMLElement {
  const root = document.createElement('div');
  root.className = 'activity-overlay';
  root.setAttribute('aria-hidden', 'true');
  if (avgText) {
    const avg = document.createElement('span');
    avg.className = 'activity-overlay__avg';
    avg.textContent = avgText;
    root.append(avg);
  }
  const count = document.createElement('span');
  count.className = 'activity-overlay__count';
  count.textContent = `n ${countText}`;
  root.append(count);
  if (openIncidents > 0) {
    const inc = document.createElement('span');
    inc.className = 'activity-overlay__incidents';
    inc.textContent = `${openIncidents} open incident${openIncidents === 1 ? '' : 's'}`;
    root.append(inc);
  }
  return root;
}

function activityName(s: ActivityStat): string {
  return s.activityName ?? s.activityId;
}

export interface ActivityPanelsProps {
  query: MetricsQuery;
  /** Definition whose diagram is drawn (selected version, or latest). */
  definition: ProcessDefinitionInfo | undefined;
  processName: string;
}

/** BPMN heatmap (P8.3) and bottleneck bars (P8.4) sharing one selection. */
export function ActivityPanels({ query, definition, processName }: ActivityPanelsProps) {
  const stats = useActivityStats(query);
  const xml = useDiagramXml(definition?.id);
  const theme = useChartTheme();
  const [diagram, setDiagram] = useState<DiagramInfo | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const color = query.processKey ? processColor(query.processKey, theme.scheme) : theme.categorical[0]!;

  const data = useMemo(() => stats.data ?? [], [stats.data]);
  const overlaySpecs = useMemo(
    // Heat and badges only on work activities: events and gateways take no time and would add noise.
    () =>
      diagram
        ? buildActivityOverlays(
            data.filter((s) => isWorkActivity(s.activityType)),
            diagram.ids,
          )
        : [],
    [data, diagram],
  );
  const overlays: DiagramOverlay[] = useMemo(
    () =>
      overlaySpecs.map((o) => ({
        activityId: o.activityId,
        render: () => overlayElement(o.avgText, o.countText, o.openIncidents),
      })),
    [overlaySpecs],
  );
  const markers = useMemo(() => {
    const m: Record<string, string[]> = {};
    for (const o of overlaySpecs) {
      if (o.heatStep !== null) (m[`heat-${o.heatStep}`] ??= []).push(o.activityId);
      if (o.openIncidents > 0) (m['has-incident'] ??= []).push(o.activityId);
    }
    return m;
  }, [overlaySpecs]);

  const work = useMemo(() => data.filter((s) => isWorkActivity(s.activityType) && s.count > 0), [data]);
  const maxAvg = Math.max(
    0,
    ...overlaySpecs.map((o) => data.find((s) => s.activityId === o.activityId)?.avgMs ?? 0),
  );
  const onSelect = useCallback((id: string) => setSelected((cur) => (cur === id ? null : id)), []);

  const scaleLegend = (
    <div className="scale-legend" aria-label="Average duration scale">
      <span className="scale-legend__label">Avg duration</span>
      <ol className="scale-legend__steps">
        {heatBins(maxAvg).map((bin, i) => (
          <li key={i}>
            <span
              className="scale-legend__swatch"
              style={{ background: theme.sequential[i] }}
              aria-hidden="true"
            />
            <span>{i === 0 ? `under ${formatDuration(bin.to)}` : `${formatDuration(bin.from)}+`}</span>
          </li>
        ))}
      </ol>
    </div>
  );

  // Each table twin needs its own region name (axe landmark-unique): both panels can show one at once.
  const statsTable = (testId: string, label: string) => (
    <div className="table-wrap" role="region" aria-label={label} tabIndex={0}>
      <table className="data-table" data-testid={testId}>
        <caption className="visually-hidden">Finished executions and duration per activity</caption>
        <thead>
          <tr>
            <th scope="col">Activity</th>
            <th scope="col">Type</th>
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
              Slowest
            </th>
            <th scope="col" className="num">
              Open incidents
            </th>
          </tr>
        </thead>
        <tbody>
          {data.map((s) => (
            <tr key={s.activityId} aria-selected={selected === s.activityId ? true : undefined}>
              <th scope="row">{activityName(s)}</th>
              <td>{s.activityType}</td>
              <td className="num">{formatCount(s.count)}</td>
              <td className="num">{formatDuration(s.avgMs)}</td>
              <td className="num">{formatDuration(s.p95Ms)}</td>
              <td className="num">{formatDuration(s.maxMs)}</td>
              <td className="num">{formatCount(s.openIncidents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const items: RankedBarItem[] = work.map((s) => ({
    key: s.activityId,
    name: activityName(s),
    label: activityName(s),
    value: s.avgMs,
    display: formatDuration(s.avgMs),
    color,
    marker: s.p95Ms !== null ? { value: s.p95Ms, display: formatDuration(s.p95Ms), label: 'p95' } : null,
    detail: `${formatCount(s.count)} finished`,
  }));

  const refetching = stats.isPlaceholderData || (stats.isFetching && !stats.isPending);

  return (
    <>
      <ChartFrame
        className="span-2"
        title="Where time goes"
        description="Average duration per activity for executions finished in the period. Darker means slower. Select an activity to highlight it."
        legend={scaleLegend}
        chart={
          xml.data ? (
            <BpmnDiagram
              xml={xml.data}
              label={`${processName} diagram with average duration per activity`}
              markers={markers}
              overlays={overlays}
              selectedId={selected}
              onSelect={onSelect}
              onImported={setDiagram}
              testId="bpmn-heatmap"
            />
          ) : null
        }
        table={statsTable('activity-table', 'Where time goes, table')}
        isLoading={stats.isPending || xml.isPending}
        isRefetching={refetching}
        error={stats.error ?? xml.error}
        onRetry={() => {
          void stats.refetch();
          void xml.refetch();
        }}
        isEmpty={!definition}
        emptyMessage="This process has no deployed definition."
        minHeight={420}
        testId="heatmap-panel"
      />
      <ChartFrame
        className="span-2"
        title="Bottlenecks"
        description="Tasks ranked by average duration; the tick marks the 95th percentile. Select one to find it in the diagram."
        chart={
          <RankedBars
            items={items}
            label="Tasks by average duration"
            selectedKey={selected}
            onSelect={onSelect}
            markerColor={theme.chrome.textPrimary}
            testId="bottleneck-bars"
          />
        }
        table={statsTable('bottleneck-table', 'Bottlenecks, table')}
        isLoading={stats.isPending}
        isRefetching={refetching}
        error={stats.error}
        onRetry={() => void stats.refetch()}
        isEmpty={stats.isSuccess && work.length === 0}
        emptyMessage="No tasks finished in this period."
        minHeight={160}
        testId="bottleneck-panel"
      />
    </>
  );
}
