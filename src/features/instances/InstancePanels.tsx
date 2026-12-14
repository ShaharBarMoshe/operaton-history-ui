import { useMemo, useState, type CSSProperties } from 'react';
import { describeError } from '@/api/errors';
import { RetryIcon } from '@/components/icons';
import { formatDateTime, formatDuration } from '@/lib/format';
import { useChartTheme } from '@/lib/useChartTheme';
import { processColor } from '@/config/processes';
import { useDiagramXml, useInstanceActivities, useInstanceVariables } from '../metrics/hooks';
import type { InstanceDetail } from '../metrics/MetricsSource';
import { BpmnDiagram, type DiagramInfo } from '../processes/BpmnDiagram';
import { pathMarkers, takenFlows } from '../processes/overlays';
import { buildTimeline, timelineExtent } from './timeline';
import { renderVariable } from './variables';

function PanelError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const info = describeError(error);
  return (
    <div className="panel-state panel-state--error" role="alert">
      <p className="panel-state__title">{info.title}</p>
      <p className="panel-state__hint">{info.hint}</p>
      <button type="button" className="button" onClick={onRetry}>
        <RetryIcon /> Retry
      </button>
    </div>
  );
}

function Loading({ label }: { label: string }) {
  return (
    <div className="panel-state">
      <progress className="panel-state__progress" aria-label={label} />
    </div>
  );
}

/** Executed path, active and failing activities on the diagram (P9.3). */
export function InstanceDiagram({ instance }: { instance: InstanceDetail }) {
  const xml = useDiagramXml(instance.processDefinitionId);
  const activities = useInstanceActivities(instance.id);
  const [diagram, setDiagram] = useState<DiagramInfo | null>(null);

  const markers = useMemo(() => {
    const m = pathMarkers(activities.data ?? [], instance.incidents);
    const executed = new Set([...m.done, ...m.active]);
    const flows = diagram ? takenFlows(diagram.flows, executed) : [];
    return { 'path-done': m.done, 'path-active': m.active, 'path-failed': m.failed, 'path-flow': flows };
  }, [activities.data, instance.incidents, diagram]);

  return (
    <section className="panel span-2" aria-labelledby="instance-diagram-h" data-testid="instance-diagram">
      <header className="panel__header">
        <div className="panel__titles">
          <h2 className="panel__title" id="instance-diagram-h">
            Path through the process
          </h2>
          <p className="panel__description">
            Executed activities are outlined; a running activity is marked, and an activity with an incident
            shows a failure marker. The timeline below lists the same steps.
          </p>
        </div>
        <ul className="legend" aria-label="Diagram markers">
          <li className="legend__item">
            <span className="legend__swatch legend__swatch--path-done" aria-hidden="true" />
            Executed
          </li>
          <li className="legend__item">
            <span className="legend__swatch legend__swatch--path-active" aria-hidden="true" />
            Running now
          </li>
          <li className="legend__item">
            <span className="legend__swatch legend__swatch--path-failed" aria-hidden="true" />
            Incident
          </li>
        </ul>
      </header>
      {xml.error ? (
        <PanelError error={xml.error} onRetry={() => void xml.refetch()} />
      ) : !xml.data ? (
        <Loading label="Loading diagram" />
      ) : (
        <BpmnDiagram
          xml={xml.data}
          label={`Diagram of ${instance.processDefinitionName ?? instance.processDefinitionKey} with this instance's path`}
          markers={markers}
          onImported={setDiagram}
          height={380}
          testId="instance-bpmn"
        />
      )}
    </section>
  );
}

/** Ordered activity history with durations and a Gantt column (P9.2). */
export function ActivityTimeline({ instance }: { instance: InstanceDetail }) {
  const activities = useInstanceActivities(instance.id);
  const theme = useChartTheme();
  const entries = useMemo(() => buildTimeline(activities.data ?? []), [activities.data]);
  const extent = timelineExtent(entries);
  const failed = new Set(instance.incidents.map((i) => i.failedActivityId || i.activityId).filter(Boolean));
  const color = processColor(instance.processDefinitionKey, theme.scheme);

  return (
    <section className="panel span-2" aria-labelledby="timeline-h" data-testid="activity-timeline">
      <header className="panel__header">
        <div className="panel__titles">
          <h2 className="panel__title" id="timeline-h">
            Timeline
          </h2>
          <p className="panel__description">
            Every activity this instance executed, in start order. Bars show when each ran relative to the
            instance start.
          </p>
        </div>
      </header>
      {activities.error ? (
        <PanelError error={activities.error} onRetry={() => void activities.refetch()} />
      ) : !activities.data ? (
        <Loading label="Loading timeline" />
      ) : (
        <div
          className="table-wrap table-wrap--tall"
          role="region"
          aria-label="Activity timeline"
          tabIndex={0}
        >
          <table className="data-table timeline">
            <caption className="visually-hidden">Activities in start order</caption>
            <thead>
              <tr>
                <th scope="col" className="num">
                  Step
                </th>
                <th scope="col">Activity</th>
                <th scope="col">Type</th>
                <th scope="col">Started</th>
                <th scope="col" className="num">
                  Duration
                </th>
                <th scope="col" className="timeline__gantt-h">
                  When
                </th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e, i) => (
                <tr
                  key={e.id}
                  data-running={e.running ? '' : undefined}
                  data-failed={failed.has(e.activityId) ? '' : undefined}
                >
                  <td className="num">{i + 1}</td>
                  <th scope="row">
                    {e.activityName ?? e.activityId}
                    {failed.has(e.activityId) && <span className="tag tag--critical">Incident</span>}
                    {e.canceled && <span className="tag">Canceled</span>}
                    {e.running && <span className="tag tag--active">Running</span>}
                  </th>
                  <td className="muted">{e.activityType}</td>
                  <td>
                    <time dateTime={e.startTime.toISOString()}>{formatDateTime(e.startTime)}</time>
                  </td>
                  <td className="num">
                    {e.running ? `${formatDuration(e.spanMs)} so far` : formatDuration(e.durationMs)}
                  </td>
                  <td className="timeline__gantt" aria-hidden="true">
                    <span
                      className="timeline__bar"
                      style={
                        {
                          '--left': `${(e.offsetMs / extent) * 100}%`,
                          '--width': `${(e.spanMs / extent) * 100}%`,
                          background: color,
                        } as CSSProperties
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function IncidentsPanel({ instance }: { instance: InstanceDetail }) {
  return (
    <section className="panel" aria-labelledby="incidents-h" data-testid="incidents-panel">
      <header className="panel__header">
        <div className="panel__titles">
          <h2 className="panel__title" id="incidents-h">
            Incidents
          </h2>
          <p className="panel__description">Failed jobs and external tasks recorded for this instance.</p>
        </div>
      </header>
      {instance.incidents.length === 0 ? (
        <p className="panel-state__hint panel__body">This instance has no incidents.</p>
      ) : (
        <ul className="incident-list">
          {instance.incidents.map((i) => (
            <li key={i.id} className="incident" data-state={i.state}>
              <p className="incident__head">
                <span className={`tag ${i.state === 'open' ? 'tag--critical' : ''}`}>
                  {i.state === 'open' ? 'Open' : i.state === 'resolved' ? 'Resolved' : 'Deleted'}
                </span>
                <span className="incident__type">{i.incidentType}</span>
                <span className="muted">at {i.failedActivityId ?? i.activityId ?? 'unknown activity'}</span>
              </p>
              {i.message && <p className="incident__message">{i.message}</p>}
              <p className="incident__times muted">
                Created {formatDateTime(i.createTime)}
                {i.endTime && `, closed ${formatDateTime(i.endTime)}`}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function VariablesPanel({ instance }: { instance: InstanceDetail }) {
  const variables = useInstanceVariables(instance.id);
  return (
    <section className="panel" aria-labelledby="variables-h" data-testid="variables-panel">
      <header className="panel__header">
        <div className="panel__titles">
          <h2 className="panel__title" id="variables-h">
            Variables
          </h2>
          <p className="panel__description">
            Latest value of each process variable. Long values are shortened; open a row to see all of it.
          </p>
        </div>
      </header>
      {variables.error ? (
        <PanelError error={variables.error} onRetry={() => void variables.refetch()} />
      ) : !variables.data ? (
        <Loading label="Loading variables" />
      ) : variables.data.length === 0 ? (
        <p className="panel-state__hint panel__body">No variables were recorded.</p>
      ) : (
        <div className="table-wrap" role="region" aria-label="Variables, table" tabIndex={0}>
          <table className="data-table variables">
            <caption className="visually-hidden">Process variables</caption>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Type</th>
                <th scope="col">Value</th>
              </tr>
            </thead>
            <tbody>
              {variables.data.map((v) => {
                const r = renderVariable(v.type, v.value, v.valueInfo);
                return (
                  <tr key={v.id}>
                    <th scope="row">{v.name}</th>
                    <td className="muted">{v.type ?? 'unknown'}</td>
                    <td className="variables__value" data-kind={r.kind}>
                      {v.errorMessage ? (
                        <span className="muted">Could not read: {v.errorMessage}</span>
                      ) : r.truncated ? (
                        <details>
                          <summary>{r.short}</summary>
                          <pre>{r.full}</pre>
                        </details>
                      ) : (
                        r.short
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
