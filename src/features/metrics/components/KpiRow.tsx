import { Link } from 'react-router';
import { describeError } from '@/api/errors';
import { RetryIcon } from '@/components/icons';
import { ROLE_ICON } from '@/components/roleIcons';
import { OUTCOME_META, type Outcome } from '@/config/outcomes';
import { formatCompact, formatDuration, formatPercent, formatSignedPercent } from '@/lib/format';
import { instancesHref } from '@/lib/links';
import { previousPeriodLabel, type Filters } from '../filters';
import { useKpiComparison } from '../hooks';
import type { Kpis, MetricsQuery } from '../MetricsSource';
import { ratio, relativeChange } from '../stats';

/** 'none': a snapshot with no period comparison. */
type Direction = 'up-good' | 'up-bad' | 'neutral' | 'none';

interface TileSpec {
  id: keyof Kpis;
  label: string;
  value: (k: Kpis) => string;
  /** Raw value used for the delta. */
  raw: (k: Kpis) => number | null;
  sub?: (k: Kpis) => string | null;
  direction: Direction;
  outcome?: Outcome | 'all';
  linkLabel?: string;
}

const TILES: TileSpec[] = [
  {
    id: 'started',
    label: 'Started',
    value: (k) => formatCompact(k.started),
    raw: (k) => k.started,
    direction: 'neutral',
    outcome: 'all',
    linkLabel: 'instances started in this period',
  },
  {
    id: 'succeeded',
    label: 'Succeeded',
    value: (k) => formatCompact(k.succeeded),
    raw: (k) => k.succeeded,
    sub: (k) => (k.finished ? `${formatPercent(ratio(k.succeeded, k.finished))} of finished` : null),
    direction: 'up-good',
    outcome: 'SUCCESS',
    linkLabel: 'successful instances',
  },
  {
    id: 'businessErrors',
    label: 'Business errors',
    value: (k) => formatCompact(k.businessErrors),
    raw: (k) => k.businessErrors,
    sub: (k) => (k.finished ? `${formatPercent(ratio(k.businessErrors, k.finished))} of finished` : null),
    direction: 'up-bad',
    outcome: 'BUSINESS_ERROR',
    linkLabel: 'instances with business errors',
  },
  {
    id: 'technicalFailures',
    label: 'Technical failures',
    value: (k) => formatCompact(k.technicalFailures),
    raw: (k) => k.technicalFailures,
    sub: (k) => (k.finished ? `${formatPercent(ratio(k.technicalFailures, k.finished))} of finished` : null),
    direction: 'up-bad',
    outcome: 'TECHNICAL_FAILURE',
    linkLabel: 'instances with technical failures',
  },
  {
    id: 'avgDurationMs',
    label: 'Avg duration',
    value: (k) => formatDuration(k.avgDurationMs),
    raw: (k) => k.avgDurationMs,
    sub: (k) => `${formatCompact(k.finished)} finished`,
    direction: 'up-bad',
  },
  {
    id: 'openIncidents',
    label: 'Open incidents',
    value: (k) => formatCompact(k.openIncidents),
    raw: (k) => k.openIncidents,
    sub: () => 'open now, any start date',
    direction: 'none',
    outcome: 'STUCK',
    linkLabel: 'stuck instances',
  },
];

const OUTCOME_FOR_TILE: Partial<Record<keyof Kpis, Outcome>> = {
  succeeded: 'SUCCESS',
  businessErrors: 'BUSINESS_ERROR',
  technicalFailures: 'TECHNICAL_FAILURE',
  openIncidents: 'STUCK',
};

function Delta({
  change,
  direction,
  against,
}: {
  change: number | null;
  direction: Direction;
  against: string;
}) {
  if (change === null) {
    return <p className="stat__delta stat__delta--none">No comparison with {against}</p>;
  }
  const up = change > 0;
  const flat = Math.abs(change) < 0.0005;
  const tone =
    flat || direction === 'neutral' ? 'neutral' : up === (direction === 'up-good') ? 'good' : 'bad';
  return (
    <p className="stat__delta" data-tone={tone}>
      <span aria-hidden="true">{flat ? '■' : up ? '▲' : '▼'}</span> {formatSignedPercent(change)}{' '}
      <span className="stat__against">vs {against}</span>
    </p>
  );
}

export function KpiRow({ query, filters }: { query: MetricsQuery; filters: Filters }) {
  const { current, previous } = useKpiComparison(query);
  const k = current.data;
  const prev = previous.data;
  const against = previousPeriodLabel(filters.range);

  if (current.error && !k) {
    const info = describeError(current.error);
    return (
      <section className="panel kpi-row kpi-row--error" aria-label="Key figures" role="alert">
        <p className="panel-state__title">{info.title}</p>
        <p className="panel-state__hint">{info.hint}</p>
        <button type="button" className="button" onClick={() => void current.refetch()}>
          <RetryIcon /> Retry
        </button>
      </section>
    );
  }

  return (
    <section
      className="panel kpi-row"
      aria-label="Key figures"
      aria-busy={current.isFetching ? true : undefined}
      data-refetching={current.isPlaceholderData ? '' : undefined}
      data-testid="kpi-row"
    >
      <ul className="kpi-row__list">
        {TILES.map((t) => {
          const outcome = OUTCOME_FOR_TILE[t.id];
          const Icon = outcome ? ROLE_ICON[OUTCOME_META[outcome].role] : null;
          const content = (
            <>
              <p className="stat__label">
                {Icon && <Icon className="stat__icon" data-role={OUTCOME_META[outcome!].role} />}
                {t.label}
              </p>
              <p className="stat__value" data-testid={`kpi-${t.id}-value`}>
                {k ? t.value(k) : <span className="stat__placeholder">–</span>}
              </p>
              <p className="stat__sub">{k && t.sub ? (t.sub(k) ?? ' ') : ' '}</p>
              {k && prev && t.direction !== 'none' ? (
                <Delta
                  change={relativeChange(t.raw(k), t.raw(prev))}
                  direction={t.direction}
                  against={against}
                />
              ) : (
                <p className="stat__delta stat__delta--none"> </p>
              )}
            </>
          );
          return (
            <li key={t.id} className="stat" data-testid={`kpi-${t.id}`}>
              {t.outcome ? (
                <Link
                  className="stat__link"
                  to={instancesHref({
                    range: filters.range,
                    process: filters.process,
                    version: filters.version,
                    outcome: t.outcome,
                  })}
                  title={`Show ${t.linkLabel}`}
                >
                  {content}
                </Link>
              ) : (
                <div className="stat__link">{content}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
