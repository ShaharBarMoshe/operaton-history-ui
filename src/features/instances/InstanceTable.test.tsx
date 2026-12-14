/**
 * P8.U2: instance table paging / sorting builds the right engine query (URL state -> firstResult,
 * maxResults, sorting), and the outcome badge per class.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import { http } from 'msw';
import { describe, expect, it } from 'vitest';
import { OutcomeBadge } from '@/components/OutcomeBadge';
import { OUTCOME_META, OUTCOMES } from '@/config/outcomes';
import { useFilters } from '@/features/metrics/useFilters';
import { IDS, TEST_ENGINE } from '@/test/fixtures';
import { fixtureResponse } from '@/test/msw/engine';
import { server } from '@/test/msw/server';
import { locationOf, renderWithProviders } from '@/test/render';
import { InstanceTable } from './InstanceTable';
import { DEFAULT_TABLE_STATE, nextSort, pageWindow, parseTableState, serializeTableState } from './tableParams';

describe('tableParams', () => {
  it('parses sort / order / page / size with fallbacks', () => {
    expect(parseTableState(new URLSearchParams(''))).toEqual(DEFAULT_TABLE_STATE);
    expect(parseTableState(new URLSearchParams('sort=duration&order=asc&page=3&size=50'))).toEqual({
      sortBy: 'duration',
      sortOrder: 'asc',
      page: 3,
      pageSize: 50,
    });
    expect(parseTableState(new URLSearchParams('sort=evil&order=up&page=0&size=7'))).toEqual(DEFAULT_TABLE_STATE);
    expect(parseTableState(new URLSearchParams('page=1.5'))).toEqual(DEFAULT_TABLE_STATE);
  });

  it('serialises only non-defaults and keeps other params', () => {
    const out = serializeTableState({ sortBy: 'startTime', sortOrder: 'desc', page: 2, pageSize: 25 }, new URLSearchParams('range=7d'));
    expect(out.toString()).toBe('range=7d&page=2');
  });

  it('maps a page to firstResult / maxResults', () => {
    expect(pageWindow({ ...DEFAULT_TABLE_STATE, page: 1 })).toEqual({ firstResult: 0, maxResults: 25 });
    expect(pageWindow({ ...DEFAULT_TABLE_STATE, page: 3, pageSize: 100 })).toEqual({ firstResult: 200, maxResults: 100 });
  });

  it('nextSort flips the order of the same column, starts a new column desc for times and asc for text, and goes to page 1', () => {
    const s = { ...DEFAULT_TABLE_STATE, page: 4 };
    expect(nextSort(s, 'startTime')).toMatchObject({ sortBy: 'startTime', sortOrder: 'asc', page: 1 });
    expect(nextSort(s, 'duration')).toMatchObject({ sortBy: 'duration', sortOrder: 'desc', page: 1 });
    expect(nextSort(s, 'businessKey')).toMatchObject({ sortBy: 'businessKey', sortOrder: 'asc', page: 1 });
  });
});

describe('OutcomeBadge', () => {
  it.each(OUTCOMES)('%s shows icon + label with its status role', (outcome) => {
    const { container } = render(<OutcomeBadge outcome={outcome} />);
    const badge = container.firstElementChild!;
    expect(badge).toHaveTextContent(OUTCOME_META[outcome].label);
    expect(badge).toHaveAttribute('data-outcome', outcome);
    expect(badge).toHaveAttribute('data-role', OUTCOME_META[outcome].role);
    expect(badge.querySelector('svg')).not.toBeNull();
  });
});

function Harness({ routeKey }: { routeKey?: string }) {
  const state = useFilters(routeKey);
  return <InstanceTable state={state} showProcess={!routeKey} />;
}

/** Record the instance list requests (POST /history/process-instance with paging in the query). */
function recordListRequests() {
  const seen: Array<{ query: Record<string, string>; body: Record<string, unknown> }> = [];
  server.use(
    http.post(`${TEST_ENGINE}/history/process-instance`, async ({ request }) => {
      const body = (await request.clone().json()) as Record<string, unknown>;
      // page requests carry sorting; the id lookups for classification do not
      if (body.sorting) seen.push({ query: Object.fromEntries(new URL(request.url).searchParams), body });
      return fixtureResponse(request);
    }),
  );
  return seen;
}

describe('InstanceTable', () => {
  it('requests the first page sorted by start time desc and renders a badge per row', async () => {
    const seen = recordListRequests();
    renderWithProviders(<Harness />, { path: '/instances' });
    const table = await screen.findByTestId('instance-table');
    expect(seen[0]!.query).toEqual({ firstResult: '0', maxResults: '25' });
    expect(seen[0]!.body.sorting).toEqual([{ sortBy: 'startTime', sortOrder: 'desc' }]);
    expect(seen[0]!.body).toMatchObject({ startedAfter: '2026-11-15T00:00:00.000+0200', startedBefore: '2026-12-14T23:59:59.999+0200' });

    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(25);
    for (const row of rows) {
      const outcome = row.getAttribute('data-outcome')!;
      expect(within(row).getByText(OUTCOME_META[outcome as keyof typeof OUTCOME_META].label)).toBeInTheDocument();
    }
    const stuck = rows.find((r) => within(r).queryByText(IDS.stuckOrder));
    expect(stuck).toHaveAttribute('data-outcome', 'STUCK');
    expect(within(stuck!).getByText('Open')).toBeInTheDocument();
    expect(within(stuck!).getByRole('link', { name: IDS.stuckOrder })).toHaveAttribute('href', `/instances/${IDS.stuckOrder}`);
    // the fake engine's pool holds 38 recorded instances
    expect(screen.getByTestId('instance-total')).toHaveTextContent('38 instances');
    expect(screen.getByRole('status')).toHaveTextContent('Rows 1 to 25 of 38, sorted by started descending');
    // start times are descending, as requested
    const times = rows.map((r) => r.querySelector('time')!.getAttribute('datetime')!);
    expect(times).toEqual([...times].sort().reverse());
  });

  it('sort headers set aria-sort and send the engine sort field; paging sends firstResult', async () => {
    const seen = recordListRequests();
    const { user, router } = renderWithProviders(<Harness />, { path: '/instances?size=50' });
    const table = await screen.findByTestId('instance-table');
    const header = (name: string) => within(table).getByRole('columnheader', { name: new RegExp(`^${name}`) });
    expect(header('Started')).toHaveAttribute('aria-sort', 'descending');
    expect(header('Duration')).not.toHaveAttribute('aria-sort');

    await user.click(within(header('Duration')).getByRole('button'));
    await waitFor(() => expect(locationOf(router)).toBe('/instances?size=50&sort=duration'));
    await waitFor(() => expect(seen.at(-1)!.body.sorting).toEqual([{ sortBy: 'duration', sortOrder: 'desc' }]));
    expect(header('Duration')).toHaveAttribute('aria-sort', 'descending');

    await user.click(within(header('Duration')).getByRole('button'));
    await waitFor(() => expect(seen.at(-1)!.body.sorting).toEqual([{ sortBy: 'duration', sortOrder: 'asc' }]));
    expect(header('Duration')).toHaveAttribute('aria-sort', 'ascending');

    await user.click(within(header('Instance')).getByRole('button'));
    await waitFor(() => expect(seen.at(-1)!.body.sorting).toEqual([{ sortBy: 'instanceId', sortOrder: 'asc' }]));

    // the rendered rows really are sorted by id
    await waitFor(() => {
      const ids = within(screen.getByTestId('instance-table'))
        .getAllByRole('row')
        .slice(1)
        .map((r) => within(r).getByRole('rowheader').textContent!);
      expect(ids).toEqual([...ids].sort());
    });

    expect(seen.at(-1)!.query).toEqual({ firstResult: '0', maxResults: '50' });
    await user.selectOptions(screen.getByLabelText('Rows per page'), '25');
    await waitFor(() => expect(seen.at(-1)!.query).toEqual({ firstResult: '0', maxResults: '25' }));
    expect(locationOf(router)).toBe('/instances?sort=instanceId&order=asc');
  });

  it('pages through results with Next / Previous', async () => {
    const seen = recordListRequests();
    const { user, router } = renderWithProviders(<Harness />, { path: '/instances' });
    await screen.findByTestId('instance-table');
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(seen.at(-1)!.query).toEqual({ firstResult: '25', maxResults: '25' }));
    expect(locationOf(router)).toBe('/instances?page=2');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Rows 26 to 38 of 38'));
    expect(within(screen.getByTestId('instance-table')).getAllByRole('row')).toHaveLength(1 + 13);
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();

    // page 1 is still fresh in the cache: going back shows it without a new request
    const requests = seen.length;
    await user.click(screen.getByRole('button', { name: 'Previous' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Rows 1 to 25 of 38'));
    expect(locationOf(router)).toBe('/instances');
    expect(seen).toHaveLength(requests);

    // a deep link past the end shows the empty row, not an error
    await router.navigate('/instances?page=9');
    expect(await screen.findByText(/No instances match these filters/)).toBeInTheDocument();
  });

  it('an outcome filter maps to the engine filters, and every row carries that badge', async () => {
    const seen = recordListRequests();
    renderWithProviders(<Harness routeKey="order-fulfillment" />, { path: '/processes/order-fulfillment?outcome=STUCK' });
    const table = await screen.findByTestId('instance-table');
    expect(seen[0]!.body).toMatchObject({ processDefinitionKey: 'order-fulfillment', unfinished: true, incidentStatus: 'open' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.getAttribute('data-outcome') === 'STUCK')).toBe(true);
    expect(table).toHaveAccessibleName('Stuck, still unfinished, started before the period ended');
  });

  it('TECHNICAL_FAILURE lists the id union of terminated + completed-with-incidents', async () => {
    const seen = recordListRequests();
    renderWithProviders(<Harness />, { path: '/instances?outcome=TECHNICAL_FAILURE' });
    const table = await screen.findByTestId('instance-table');
    expect(seen[0]!.body).toMatchObject({ finished: true, finishedAfter: '2026-11-15T00:00:00.000+0200' });
    expect(Array.isArray(seen[0]!.body.processInstanceIds)).toBe(true);
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.length).toBe((seen[0]!.body.processInstanceIds as string[]).length);
    expect(rows.every((r) => r.getAttribute('data-outcome') === 'TECHNICAL_FAILURE')).toBe(true);
  });

  it('BUSINESS_ERROR for a process without error end events is empty without asking for rows', async () => {
    const seen = recordListRequests();
    renderWithProviders(<Harness routeKey="invoice-approval" />, { path: '/processes/invoice-approval?outcome=BUSINESS_ERROR' });
    expect(await screen.findByText(/No instances match these filters/)).toBeInTheDocument();
    expect(seen).toHaveLength(0);
    expect(screen.getByTestId('instance-total')).toHaveTextContent('0 instances');
  });
});
