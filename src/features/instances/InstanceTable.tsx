import { useId, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { describeError } from '@/api/errors';
import { OutcomeBadge } from '@/components/OutcomeBadge';
import { RetryIcon } from '@/components/icons';
import { OUTCOME_META } from '@/config/outcomes';
import { processColor, processLabel } from '@/config/processes';
import { formatCount, formatDateShort, formatDuration } from '@/lib/format';
import { instanceHref } from '@/lib/links';
import { useChartTheme } from '@/lib/useChartTheme';
import { useInstances } from '../metrics/hooks';
import type { InstanceListQuery, InstanceSortField } from '../metrics/MetricsSource';
import type { UseFiltersResult } from '../metrics/useFilters';
import {
  nextSort,
  PAGE_SIZES,
  pageWindow,
  parseTableState,
  serializeTableState,
  type TableState,
} from './tableParams';

interface Column {
  id: string;
  label: string;
  sort?: InstanceSortField;
  numeric?: boolean;
}

const BASIS_TEXT = {
  started: 'started in the period',
  finished: 'finished in the period',
  unfinished: 'still unfinished, started before the period ended',
} as const;

/**
 * Server-paged, server-sorted instance list (P8.5). Sorting uses header buttons with aria-sort on the
 * <th> (modern-web-guidance "sortable-table"); the table scrolls inside a labelled, focusable region.
 */
export function InstanceTable({
  state,
  showProcess = false,
}: {
  state: UseFiltersResult;
  showProcess?: boolean;
}) {
  const [params, setParams] = useSearchParams();
  const table = parseTableState(params);
  const theme = useChartTheme();
  const captionId = useId();
  const statusId = useId();

  const query: InstanceListQuery = useMemo(
    () => ({
      start: state.range.start,
      end: state.range.end,
      processKey: state.query.processKey,
      version: state.query.version,
      outcome: state.filters.outcome,
      sortBy: table.sortBy,
      sortOrder: table.sortOrder,
      ...pageWindow(table),
    }),
    [state.range, state.query.processKey, state.query.version, state.filters.outcome, table],
  );
  const result = useInstances(query);
  const page = result.data;

  const update = (next: TableState) =>
    setParams((prev) => serializeTableState(next, prev), { replace: true });

  const columns: Column[] = [
    { id: 'id', label: 'Instance', sort: 'instanceId' },
    { id: 'businessKey', label: 'Business key', sort: 'businessKey' },
    ...(showProcess ? [{ id: 'process', label: 'Process' }] : []),
    { id: 'start', label: 'Started', sort: 'startTime' },
    { id: 'end', label: 'Ended', sort: 'endTime' },
    { id: 'duration', label: 'Duration', sort: 'duration', numeric: true },
    { id: 'outcome', label: 'Outcome' },
    { id: 'incidents', label: 'Incidents' },
  ];

  const total = page?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / table.pageSize));
  const from = total === 0 ? 0 : (table.page - 1) * table.pageSize + 1;
  const to = Math.min(total, table.page * table.pageSize);
  const outcomeText =
    state.filters.outcome === 'all' ? 'All instances' : OUTCOME_META[state.filters.outcome].plural;
  const sortedCol = columns.find((c) => c.sort === table.sortBy);

  let body;
  if (result.error && !page) {
    const info = describeError(result.error);
    body = (
      <div className="panel-state panel-state--error" role="alert">
        <p className="panel-state__title">{info.title}</p>
        <p className="panel-state__hint">{info.hint}</p>
        <button type="button" className="button" onClick={() => void result.refetch()}>
          <RetryIcon /> Retry
        </button>
      </div>
    );
  } else if (!page) {
    body = (
      <div className="panel-state" style={{ minHeight: 200 }}>
        <progress className="panel-state__progress" aria-label="Loading instances" />
      </div>
    );
  } else {
    body = (
      <div className="table-wrap table-wrap--tall" role="region" aria-labelledby={captionId} tabIndex={0}>
        <table className="data-table data-table--instances" data-testid="instance-table">
          <caption id={captionId} className="visually-hidden">
            {outcomeText}, {BASIS_TEXT[page.basis]}
          </caption>
          <thead>
            <tr>
              {columns.map((c) => (
                <th
                  key={c.id}
                  scope="col"
                  className={c.numeric ? 'num' : undefined}
                  aria-sort={
                    c.sort && c.sort === table.sortBy
                      ? table.sortOrder === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : undefined
                  }
                >
                  {c.sort ? (
                    <button
                      type="button"
                      className="sort-button"
                      aria-description="Sortable"
                      onClick={() => update(nextSort(table, c.sort!))}
                    >
                      {c.label}
                      <span className="sort-button__icon" aria-hidden="true" />
                    </button>
                  ) : (
                    c.label
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {page.rows.length === 0 && (
              <tr>
                <td colSpan={columns.length} className="data-table__empty">
                  No instances match these filters. Try a wider date range or another outcome.
                </td>
              </tr>
            )}
            {page.rows.map((r) => (
              <tr key={r.id} data-outcome={r.outcome}>
                <th scope="row">
                  <Link to={instanceHref(r.id)} className="id-link" title={r.id}>
                    {r.id}
                  </Link>
                </th>
                <td className="truncate" title={r.businessKey ?? undefined}>
                  {r.businessKey ?? <span className="muted">none</span>}
                </td>
                {showProcess && (
                  <td>
                    <span
                      className="lane-key"
                      style={{ background: processColor(r.processDefinitionKey, theme.scheme) }}
                      aria-hidden="true"
                    />
                    {processLabel(r.processDefinitionKey, r.processDefinitionName)}
                    {r.version !== null && <span className="muted"> v{r.version}</span>}
                  </td>
                )}
                <td>
                  <time dateTime={r.startTime.toISOString()}>{formatDateShort(r.startTime)}</time>
                </td>
                <td>
                  {r.endTime ? (
                    <time dateTime={r.endTime.toISOString()}>{formatDateShort(r.endTime)}</time>
                  ) : (
                    <span className="muted">running</span>
                  )}
                </td>
                <td className="num">{formatDuration(r.durationMs)}</td>
                <td>
                  <OutcomeBadge outcome={r.outcome} />
                </td>
                <td>
                  {r.incidents === 'open' ? (
                    'Open'
                  ) : r.incidents === 'resolved' ? (
                    'Resolved'
                  ) : (
                    <span className="muted">none</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <section
      className="panel instance-list span-2"
      aria-labelledby={`${captionId}-h`}
      aria-busy={result.isFetching ? true : undefined}
      data-refetching={result.isPlaceholderData ? '' : undefined}
      data-testid="instance-list"
      id="instances"
    >
      <header className="panel__header">
        <div className="panel__titles">
          <h2 className="panel__title" id={`${captionId}-h`}>
            Instances
          </h2>
          <p className="panel__description">
            {outcomeText}, {page ? BASIS_TEXT[page.basis] : 'loading'}.
            {page?.approximate &&
              ' The engine cannot filter this outcome exactly, so a few rows may carry another outcome.'}
          </p>
        </div>
        <p className="instance-list__count" data-testid="instance-total">
          {page ? `${formatCount(total)} instance${total === 1 ? '' : 's'}` : ''}
        </p>
      </header>
      {body}
      {page && total > 0 && (
        <nav className="pager" aria-label="Instance pages">
          <p id={statusId} className="pager__status" role="status">
            Rows {formatCount(from)} to {formatCount(to)} of {formatCount(total)}
            {sortedCol
              ? `, sorted by ${sortedCol.label.toLowerCase()} ${table.sortOrder === 'asc' ? 'ascending' : 'descending'}`
              : ''}
          </p>
          <label className="pager__size">
            Rows per page{' '}
            <select
              value={table.pageSize}
              onChange={(e) => update({ ...table, pageSize: Number(e.target.value), page: 1 })}
            >
              {PAGE_SIZES.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="button"
            disabled={table.page <= 1}
            onClick={() => update({ ...table, page: table.page - 1 })}
          >
            Previous
          </button>
          <span className="pager__page">
            Page {formatCount(table.page)} of {formatCount(pages)}
          </span>
          <button
            type="button"
            className="button"
            disabled={table.page >= pages}
            onClick={() => update({ ...table, page: table.page + 1 })}
          >
            Next
          </button>
        </nav>
      )}
    </section>
  );
}
