import type { CSSProperties } from 'react';
import { Link, useParams } from 'react-router';
import { describeError, isEngineApiError } from '@/api/errors';
import { ExternalIcon, RetryIcon } from '@/components/icons';
import { OutcomeBadge } from '@/components/OutcomeBadge';
import { cockpitInstanceUrl } from '@/config/env';
import { processColor, processLabel } from '@/config/processes';
import {
  ActivityTimeline,
  IncidentsPanel,
  InstanceDiagram,
  VariablesPanel,
} from '@/features/instances/InstancePanels';
import { useInstance } from '@/features/metrics/hooks';
import { useColorScheme } from '@/lib/colorScheme';
import { formatDateTime, formatDuration } from '@/lib/format';
import { processHref } from '@/lib/links';
import { usePageTitle } from '@/lib/usePageTitle';
import { NotFoundPage } from './NotFoundPage';

const STATE_LABELS: Record<string, string> = {
  ACTIVE: 'Active',
  SUSPENDED: 'Suspended',
  COMPLETED: 'Completed',
  EXTERNALLY_TERMINATED: 'Terminated externally',
  INTERNALLY_TERMINATED: 'Terminated internally',
};

export function InstancePage() {
  const { id = '' } = useParams();
  const instance = useInstance(id);
  const scheme = useColorScheme();
  usePageTitle(`Instance ${id.slice(0, 8)}`);

  if (instance.error) {
    if (isEngineApiError(instance.error) && instance.error.status === 404) {
      return <NotFoundPage message={`No historic process instance with id "${id}".`} />;
    }
    const info = describeError(instance.error);
    return (
      <div className="panel panel-state panel-state--error" role="alert">
        <h1 className="page__title">This instance could not be loaded</h1>
        <p className="panel-state__title">{info.title}</p>
        <p className="panel-state__hint">{info.hint}</p>
        <button type="button" className="button" onClick={() => void instance.refetch()}>
          <RetryIcon /> Retry
        </button>
      </div>
    );
  }

  const d = instance.data;
  if (!d) {
    return (
      <div className="panel-state">
        <progress className="panel-state__progress" aria-label="Loading instance" />
      </div>
    );
  }

  const name = processLabel(d.processDefinitionKey, d.processDefinitionName);

  return (
    <>
      <header
        className="page__header page__header--lane"
        style={{ '--lane': processColor(d.processDefinitionKey, scheme) } as CSSProperties}
      >
        <div>
          <p className="breadcrumb">
            <Link to={processHref(d.processDefinitionKey)}>{name}</Link>
          </p>
          <h1 className="page__title">
            Instance <span className="id-text">{d.id}</span>
          </h1>
        </div>
        <a
          className="button"
          href={cockpitInstanceUrl(d.id)}
          target="_blank"
          rel="noreferrer"
          data-testid="cockpit-link"
        >
          Open in Cockpit <ExternalIcon />
          <span className="visually-hidden">(opens in a new tab)</span>
        </a>
      </header>

      <section className="panel summary" aria-label="Summary" data-testid="instance-summary">
        <dl className="summary__list">
          <div>
            <dt>Outcome</dt>
            <dd>
              <OutcomeBadge outcome={d.outcome} />
            </dd>
          </div>
          <div>
            <dt>State</dt>
            <dd>{STATE_LABELS[d.state] ?? d.state}</dd>
          </div>
          <div>
            <dt>Process</dt>
            <dd>
              {name}, version {d.version ?? '?'}
            </dd>
          </div>
          <div>
            <dt>Business key</dt>
            <dd>{d.businessKey ?? <span className="muted">none</span>}</dd>
          </div>
          <div>
            <dt>Started</dt>
            <dd>{formatDateTime(d.startTime)}</dd>
          </div>
          <div>
            <dt>Ended</dt>
            <dd>{d.endTime ? formatDateTime(d.endTime) : <span className="muted">still running</span>}</dd>
          </div>
          <div>
            <dt>Duration</dt>
            <dd>
              {d.durationMs !== null ? formatDuration(d.durationMs) : <span className="muted">running</span>}
            </dd>
          </div>
          <div>
            <dt>End event</dt>
            <dd>{d.endActivityId ?? <span className="muted">none</span>}</dd>
          </div>
          {d.deleteReason && (
            <div className="summary__wide">
              <dt>Termination reason</dt>
              <dd>{d.deleteReason}</dd>
            </div>
          )}
        </dl>
      </section>

      <div className="grid">
        <InstanceDiagram instance={d} />
        <IncidentsPanel instance={d} />
        <VariablesPanel instance={d} />
        <ActivityTimeline instance={d} />
      </div>
    </>
  );
}
