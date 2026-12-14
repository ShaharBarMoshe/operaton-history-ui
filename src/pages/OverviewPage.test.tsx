/**
 * P7.U1-U3: the overview with the MSW fixture engine: tiles, chart / table twins, empty and error
 * states, filter changes rewriting the URL and every widget's query key, and axe.
 */
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { axe } from 'vitest-axe';
import { describe, expect, it } from 'vitest';
import { FIXTURE_NOW, fixture, TEST_ENGINE } from '@/test/fixtures';
import { server } from '@/test/msw/server';
import { createTestSource, locationOf, renderApp, renderWithProviders } from '@/test/render';
import { previousRange, resolveRange } from '@/features/metrics/filters';
import { KpiRow } from '@/features/metrics/components/KpiRow';
import { OutcomesChart } from '@/features/metrics/components/OutcomesChart';
import { DurationChart } from '@/features/metrics/components/DurationChart';
import { DEFAULT_FILTERS } from '@/features/metrics/filters';
import { metricsKeys } from '@/features/metrics/queryKeys';
import type { MetricsQuery } from '@/features/metrics/MetricsSource';
import { formatCount, formatDuration, formatSignedPercent } from '@/lib/format';
import { relativeChange } from '@/features/metrics/stats';

const range30 = resolveRange({ kind: 'preset', preset: '30d' }, FIXTURE_NOW);
const q30: MetricsQuery = { ...range30, granularity: 'day' };
const range7 = resolveRange({ kind: 'preset', preset: '7d' }, FIXTURE_NOW);
const q7: MetricsQuery = { ...range7, granularity: 'day' };

const tileValue = (id: string) => screen.getByTestId(`kpi-${id}-value`);

async function waitForKpis() {
  await waitFor(() => expect(tileValue('started')).not.toHaveTextContent('–'), { timeout: 5000 });
}

describe('KpiRow', () => {
  it('renders formatted values from the engine and deltas against the previous period', async () => {
    const source = createTestSource();
    renderWithProviders(<KpiRow query={q30} filters={DEFAULT_FILTERS} />, { source });
    await waitForKpis();

    const [cur, prev] = await Promise.all([
      createTestSource().getKpis(q30),
      createTestSource().getKpis({ ...q30, ...previousRange(q30) }),
    ]);
    const started = fixture<{ count: number }>('history-process-instance-count/started-30d.json').count;
    expect(cur.started).toBe(started);
    expect(tileValue('started')).toHaveTextContent(formatCount(started)); // "2,212", full under 10k
    expect(tileValue('succeeded')).toHaveTextContent(formatCount(cur.succeeded));
    expect(tileValue('businessErrors')).toHaveTextContent(formatCount(cur.businessErrors));
    expect(tileValue('technicalFailures')).toHaveTextContent(formatCount(cur.technicalFailures));
    expect(tileValue('avgDurationMs')).toHaveTextContent(formatDuration(cur.avgDurationMs));
    expect(tileValue('openIncidents')).toHaveTextContent('9');

    const startedTile = screen.getByTestId('kpi-started');
    await waitFor(() =>
      expect(startedTile).toHaveTextContent(
        `${formatSignedPercent(relativeChange(cur.started, prev.started))} vs prior 30 days`,
      ),
    );
    // a snapshot has no delta
    expect(screen.getByTestId('kpi-openIncidents')).toHaveTextContent('open now, any start date');
    expect(screen.getByTestId('kpi-openIncidents')).not.toHaveTextContent('vs prior');
    // success share of finished
    expect(screen.getByTestId('kpi-succeeded')).toHaveTextContent(/% of finished/);
  });

  it('colours a delta by whether up is good or bad', async () => {
    // current period: more technical failures than before -> bad; more successes -> good
    server.use(
      http.get(`${TEST_ENGINE}/history/process-instance/count`, ({ request }) => {
        const p = new URL(request.url).searchParams;
        const current = p.get('finishedAfter') === '2026-11-15T00:00:00.000+0200' || p.get('startedAfter') === '2026-11-15T00:00:00.000+0200';
        const scale = current ? 2 : 1;
        if (p.get('withIncidents')) return HttpResponse.json({ count: p.get('executedActivityIdIn') ? 0 : 5 * scale });
        if (p.get('executedActivityIdIn')) return HttpResponse.json({ count: 10 });
        if (p.get('completed')) return HttpResponse.json({ count: 80 * scale });
        return HttpResponse.json({ count: 100 * scale });
      }),
    );
    renderWithProviders(<KpiRow query={q30} filters={DEFAULT_FILTERS} />);
    await waitFor(() => expect(screen.getByTestId('kpi-technicalFailures').querySelector('[data-tone]')).not.toBeNull());
    expect(screen.getByTestId('kpi-technicalFailures').querySelector('[data-tone]')).toHaveAttribute('data-tone', 'bad');
    expect(screen.getByTestId('kpi-succeeded').querySelector('[data-tone]')).toHaveAttribute('data-tone', 'good');
    expect(screen.getByTestId('kpi-started').querySelector('[data-tone]')).toHaveAttribute('data-tone', 'neutral');
    // technical failures now: (200 - 160) terminated + 10 with incidents = 50; before: 20 + 5 = 25 -> +100 %
    expect(screen.getByTestId('kpi-technicalFailures-value')).toHaveTextContent('50');
    expect(screen.getByTestId('kpi-technicalFailures')).toHaveTextContent('+100% vs prior 30 days');
  });

  it('tiles link to the instance list with matching filters', async () => {
    renderWithProviders(<KpiRow query={q30} filters={{ ...DEFAULT_FILTERS, process: 'loan-approval' }} />);
    await waitForKpis();
    expect(within(screen.getByTestId('kpi-technicalFailures')).getByRole('link')).toHaveAttribute(
      'href',
      '/instances?process=loan-approval&outcome=TECHNICAL_FAILURE',
    );
    expect(within(screen.getByTestId('kpi-avgDurationMs')).queryByRole('link')).toBeNull();
  });

  it('shows an error with a working Retry when the engine fails', async () => {
    let fail = true;
    server.use(
      http.get(`${TEST_ENGINE}/history/process-instance/count`, () =>
        fail ? HttpResponse.json({ type: 'ProcessEngineException', message: 'db down' }, { status: 500 }) : HttpResponse.json({ count: 4 }),
      ),
    );
    const { user } = renderWithProviders(<KpiRow query={q30} filters={DEFAULT_FILTERS} />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The engine returned an error (500)');
    expect(alert).toHaveTextContent('db down');
    fail = false;
    await user.click(within(alert).getByRole('button', { name: /retry/i }));
    await waitFor(() => expect(tileValue('started')).toHaveTextContent('4'));
  });
});

describe('OutcomesChart / DurationChart', () => {
  it('table view equals the series the chart plots, and links each count to its instances', async () => {
    const { user } = renderWithProviders(<OutcomesChart query={q7} filters={DEFAULT_FILTERS} />);
    const panel = await screen.findByTestId('outcomes-chart');
    await waitFor(() => expect(panel.querySelector('.recharts-surface')).not.toBeNull());
    // stacked bars: one rectangle per non-zero segment
    const series = await createTestSource().getOutcomeSeries(q7);
    const nonZero = series.flatMap((b) => Object.values(b.counts)).filter((n) => n > 0).length;
    await waitFor(() => expect(panel.querySelectorAll('.recharts-bar-rectangle path').length).toBe(nonZero));

    const toggle = within(panel).getByRole('button', { name: /view as table/i });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    const table = within(panel).getByTestId('outcomes-table');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => within(r).getAllByRole('cell').map((c) => c.textContent))).toEqual(
      series.map((b) => [
        formatCount(b.counts.SUCCESS),
        formatCount(b.counts.BUSINESS_ERROR),
        formatCount(b.counts.TECHNICAL_FAILURE),
        formatCount(b.total),
      ]),
    );
    expect(rows.map((r) => within(r).getByRole('rowheader').textContent)).toEqual(series.map((b) => b.label));
    const firstSuccess = within(rows[0]!).getAllByRole('link')[0]!;
    expect(firstSuccess).toHaveAttribute('href', '/instances?from=2026-12-08&to=2026-12-08&outcome=SUCCESS');
  });

  it('shows the empty state when nothing finished', async () => {
    server.use(http.get(`${TEST_ENGINE}/history/process-instance/count`, () => HttpResponse.json({ count: 0 })));
    renderWithProviders(<OutcomesChart query={q7} filters={DEFAULT_FILTERS} />);
    expect(await screen.findByText('No instances finished in this period.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /view as table/i })).toBeDisabled();
  });

  it('shows the error state and recovers on Retry', async () => {
    let fail = true;
    server.use(
      http.get(`${TEST_ENGINE}/history/process-instance`, () =>
        fail ? new HttpResponse('', { status: 502 }) : HttpResponse.json([]),
      ),
      http.get(`${TEST_ENGINE}/history/process-instance/count`, () => HttpResponse.json({ count: fail ? 3 : 0 })),
    );
    const { user } = renderWithProviders(<DurationChart query={q7} />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The process engine is not reachable');
    fail = false;
    await user.click(within(alert).getByRole('button', { name: /retry/i }));
    expect(await screen.findByText('No instances finished in this period.')).toBeInTheDocument();
  });

  it('duration table lists every bucket with avg / p95 / min / max', async () => {
    const { user } = renderWithProviders(<DurationChart query={q30} />);
    const panel = await screen.findByTestId('duration-chart');
    const toggle = within(panel).getByRole('button', { name: /view as table/i });
    await waitFor(() => expect(toggle).toBeEnabled());
    await user.click(toggle);
    const series = await createTestSource().getDurationSeries(q30);
    const rows = within(within(panel).getByTestId('duration-table')).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(30);
    expect(rows.map((r) => within(r).getAllByRole('cell').map((c) => c.textContent))).toEqual(
      series.map((b) => [
        formatCount(b.count),
        formatDuration(b.avgMs),
        formatDuration(b.p95Ms),
        formatDuration(b.minMs),
        formatDuration(b.maxMs),
      ]),
    );
  });
});

describe('Overview page', () => {
  it('changing the date range updates the URL and every widget query key (P7.U2)', async () => {
    const { user, router, queryClient } = renderApp('/');
    await waitForKpis();
    expect(within(screen.getByRole('search')).getByRole('radio', { name: 'Last 30 days' })).toBeChecked();

    await user.click(within(screen.getByRole('search')).getByRole('radio', { name: 'Last 7 days' }));
    await waitFor(() => expect(locationOf(router)).toBe('/?range=7d'));
    expect(screen.getByRole('radio', { name: 'Last 7 days' })).toBeChecked();

    const has = (key: readonly unknown[]) => Boolean(queryClient.getQueryCache().find({ queryKey: key, exact: true }));
    await waitFor(() => {
      expect(has(metricsKeys.kpis(q7))).toBe(true);
      expect(has(metricsKeys.kpis({ ...q7, ...previousRange(q7) }))).toBe(true);
      expect(has(metricsKeys.outcomeSeries(q7))).toBe(true);
      expect(has(metricsKeys.durationSeries(q7))).toBe(true);
      for (const key of ['order-fulfillment', 'loan-approval', 'invoice-approval']) {
        expect(has(metricsKeys.kpis({ ...q7, processKey: key }))).toBe(true);
      }
    });
    // the tile now shows the 7-day number
    const kpis7 = await createTestSource().getKpis(q7);
    await waitFor(() => expect(tileValue('started')).toHaveTextContent(formatCount(kpis7.started)));

    // granularity is part of every series key too
    await user.selectOptions(screen.getByLabelText('Group by'), 'week');
    await waitFor(() => expect(locationOf(router)).toBe('/?range=7d&granularity=week'));
    await waitFor(() => expect(has(metricsKeys.outcomeSeries({ ...q7, granularity: 'week' }))).toBe(true));
  });

  it('a custom range is validated and written to the URL', async () => {
    const { user, router } = renderApp('/');
    await user.click(screen.getByRole('radio', { name: 'Custom' }));
    const from = screen.getByLabelText('From');
    const to = screen.getByLabelText('to');
    await user.clear(from);
    await user.type(from, '2026-12-10');
    await user.clear(to);
    await user.type(to, '2026-12-01');
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(await screen.findByText('The start date must be on or before the end date.')).toBeInTheDocument();
    await user.clear(to);
    await user.type(to, '2026-12-12');
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(locationOf(router)).toBe('/?from=2026-12-10&to=2026-12-12'));
    expect(screen.getByRole('heading', { level: 1, name: 'All processes' })).toBeInTheDocument();
    expect(screen.getByText('10 Dec to 12 Dec 2026')).toBeInTheDocument();
  });

  it('picking a process in the filter opens its drill-down, keeping the range', async () => {
    const { user, router } = renderApp('/?range=7d');
    const select = screen.getByLabelText('Process');
    await waitFor(() => expect(within(select).getAllByRole('option')).toHaveLength(4));
    await user.selectOptions(select, 'loan-approval');
    await waitFor(() => expect(locationOf(router)).toBe('/processes/loan-approval?range=7d'));
  });

  it('the process comparison ranks processes and switches metric', async () => {
    const { user } = renderApp('/');
    const panel = await screen.findByTestId('process-comparison');
    const bars = await within(panel).findByTestId('comparison-bars');
    await waitFor(() => expect(within(bars).getAllByRole('listitem')).toHaveLength(3));
    await user.click(within(panel).getByRole('radio', { name: 'Avg duration' }));
    expect(within(panel).getByRole('list')).toHaveAccessibleName('Processes by Avg duration');
    await user.click(within(panel).getByRole('button', { name: /view as table/i }));
    const rows = within(within(panel).getByTestId('comparison-table')).getAllByRole('row').slice(1);
    expect(rows.map((r) => within(r).getByRole('link').textContent)).toEqual([
      'Order fulfillment',
      'Loan approval',
      'Invoice approval',
    ]);
  });

  it('has no axe violations once loaded, in chart and in table view (P7.U3)', async () => {
    const { container, user } = renderApp('/');
    await waitForKpis();
    await waitFor(() => expect(screen.getByTestId('outcomes-chart').querySelector('.recharts-surface')).not.toBeNull());
    await waitFor(() => expect(within(screen.getByTestId('comparison-bars')).getAllByRole('listitem')).toHaveLength(3));
    expect(await axe(container)).toHaveNoViolations();

    for (const button of screen.getAllByRole('button', { name: /view as table/i })) await user.click(button);
    expect(screen.getByTestId('outcomes-table')).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('the axe check is live: it reports a seeded violation', async () => {
    const div = document.createElement('div');
    div.innerHTML = '<img src="x.png"><button></button>';
    document.body.append(div);
    const results = await axe(div);
    div.remove();
    expect(results.violations.map((v) => v.id).sort()).toEqual(['button-name', 'image-alt']);
  });

  it('unknown routes show the not-found page', async () => {
    renderApp('/nope/really');
    expect(await screen.findByTestId('not-found')).toHaveTextContent('This address does not match any page.');
  });
});
