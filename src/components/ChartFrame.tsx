import { useId, useState, type ReactNode } from 'react';
import { describeError } from '@/api/errors';
import { RetryIcon, TableIcon } from './icons';

export interface ChartFrameProps {
  title: string;
  /** One sentence: what is plotted and how it is attributed to the period. */
  description?: ReactNode;
  /** The chart; rendered only when there is data. */
  chart: ReactNode;
  /** The table twin of the chart (WCAG-clean equivalent). */
  table: ReactNode;
  legend?: ReactNode;
  /** First load with nothing to show yet. */
  isLoading?: boolean;
  /** Refetching with previous data on screen: shown at reduced opacity, no layout jump. */
  isRefetching?: boolean;
  error?: unknown;
  onRetry?: () => void;
  isEmpty?: boolean;
  emptyMessage?: ReactNode;
  emptyHint?: ReactNode;
  /** Extra actions in the header, e.g. a metric switch. */
  actions?: ReactNode;
  className?: string;
  testId?: string;
  /** Height reserved for the plot area including axis labels. */
  minHeight?: number;
}

/**
 * Container every chart mounts in (dataviz "Chart container"): title, description, a "View as table"
 * toggle, and the loading / refetching / empty / error states.
 */
export function ChartFrame({
  title,
  description,
  chart,
  table,
  legend,
  isLoading,
  isRefetching,
  error,
  onRetry,
  isEmpty,
  emptyMessage,
  emptyHint = 'Widen the date range or pick another process.',
  actions,
  className,
  testId,
  minHeight = 260,
}: ChartFrameProps) {
  const [showTable, setShowTable] = useState(false);
  const headingId = useId();
  const descId = useId();

  let body: ReactNode;
  if (error && !isRefetching && !isLoading) {
    const info = describeError(error);
    body = (
      <div className="panel-state panel-state--error" role="alert">
        <p className="panel-state__title">{info.title}</p>
        {info.hint && <p className="panel-state__hint">{info.hint}</p>}
        {onRetry && (
          <button type="button" className="button" onClick={onRetry}>
            <RetryIcon /> Retry
          </button>
        )}
      </div>
    );
  } else if (isLoading) {
    body = (
      <div className="panel-state" style={{ minHeight }}>
        <progress className="panel-state__progress" aria-label={`Loading ${title}`} />
      </div>
    );
  } else if (isEmpty) {
    body = (
      <div className="panel-state" style={{ minHeight }}>
        <p className="panel-state__title">{emptyMessage ?? 'No data for this period.'}</p>
        <p className="panel-state__hint">{emptyHint}</p>
      </div>
    );
  } else {
    body = (
      <>
        {!showTable && legend}
        <div className="chart-frame__body" style={showTable ? undefined : { minHeight }}>
          {showTable ? table : chart}
        </div>
      </>
    );
  }

  return (
    <section
      className={`panel chart-frame${className ? ` ${className}` : ''}`}
      aria-labelledby={headingId}
      aria-describedby={description ? descId : undefined}
      aria-busy={isRefetching || isLoading ? true : undefined}
      data-refetching={isRefetching ? '' : undefined}
      data-testid={testId}
    >
      <header className="panel__header">
        <div className="panel__titles">
          <h2 id={headingId} className="panel__title">
            {title}
          </h2>
          {description && (
            <p id={descId} className="panel__description">
              {description}
            </p>
          )}
        </div>
        <div className="panel__actions">
          {actions}
          <button
            type="button"
            className="button button--ghost"
            aria-pressed={showTable}
            onClick={() => setShowTable((v) => !v)}
            disabled={Boolean(isLoading || isEmpty || (error && !isRefetching))}
          >
            <TableIcon />
            View as table
          </button>
        </div>
      </header>
      {body}
    </section>
  );
}
