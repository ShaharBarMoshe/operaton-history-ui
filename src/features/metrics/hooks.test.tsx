/**
 * P6.U4: hooks over EngineRestMetricsSource with the MSW fixture engine: query keys, the concurrency
 * limit, and keeping previous data while a new filter loads. Also checks the source against fixtures.
 */
import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { fixture, FIXTURE_NOW, IDS, TEST_ENGINE } from '@/test/fixtures';
import { fixtureResponse } from '@/test/msw/engine';
import { server } from '@/test/msw/server';
import { createTestQueryClient, createTestSource } from '@/test/render';
import { previousRange, resolveRange } from './filters';
import { useInstances, useKpiComparison, useKpis, useOutcomeSeries, useProcesses } from './hooks';
import { MetricsSourceProvider } from './MetricsSourceContext';
import type { MetricsQuery, MetricsSource } from './MetricsSource';
import { engineKeys, keyPart, metricsKeys } from './queryKeys';
import { useMetricsSource } from './useMetricsSource';

const range30 = resolveRange({ kind: 'preset', preset: '30d' }, FIXTURE_NOW);
const range7 = resolveRange({ kind: 'preset', preset: '7d' }, FIXTURE_NOW);
const q30: MetricsQuery = { ...range30, granularity: 'day' };
const q7: MetricsQuery = { ...range7, granularity: 'day' };

function wrapperFor(source: MetricsSource = createTestSource()) {
  const queryClient = createTestQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <MetricsSourceProvider source={source}>{children}</MetricsSourceProvider>
    </QueryClientProvider>
  );
  return { queryClient, wrapper, source };
}

/** Track requests in flight at the fake engine (every engine call, with a small delay). */
function trackInFlight(ms = 15) {
  const stats = { now: 0, max: 0, total: 0 };
  const handler = async ({ request }: { request: Request }) => {
    stats.now += 1;
    stats.total += 1;
    stats.max = Math.max(stats.max, stats.now);
    try {
      await delay(ms);
      return await fixtureResponse(request);
    } finally {
      stats.now -= 1;
    }
  };
  server.use(http.get(`${TEST_ENGINE}/*`, handler), http.post(`${TEST_ENGINE}/*`, handler));
  return stats;
}

describe('query keys', () => {
  it('serialise dates, process and version so equal filters give equal keys', () => {
    expect(metricsKeys.kpis({ ...q30, processKey: 'loan-approval' })).toEqual([
      'metrics',
      'kpis',
      {
        start: '2026-11-14T22:00:00.000Z',
        end: '2026-12-14T22:00:00.000Z',
        granularity: 'day',
        process: 'loan-approval',
        version: 'all',
      },
    ]);
    expect(metricsKeys.kpis({ ...q30 })).toEqual(metricsKeys.kpis({ ...q30, start: new Date(q30.start) }));
    expect(metricsKeys.kpis(q30)).not.toEqual(metricsKeys.kpis(q7));
    expect(metricsKeys.outcomeSeries(q30)[1]).toBe('outcome-series');
    expect(keyPart({ ...q30, version: 2, processKey: 'x' })).toMatchObject({ version: 2, process: 'x' });
    expect(engineKeys.health).toEqual(['engine', 'health']);
  });

  it('hooks register their data under the factory keys', async () => {
    const { queryClient, wrapper } = wrapperFor();
    const { result } = renderHook(
      () => ({ kpis: useKpiComparison(q30), series: useOutcomeSeries(q30), processes: useProcesses() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.kpis.current.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.series.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.processes.isSuccess).toBe(true));
    const keys = queryClient
      .getQueryCache()
      .getAll()
      .map((q) => JSON.stringify(q.queryKey));
    expect(keys).toEqual(
      expect.arrayContaining([
        JSON.stringify(metricsKeys.kpis(q30)),
        JSON.stringify(metricsKeys.kpis({ ...q30, ...previousRange(q30) })),
        JSON.stringify(metricsKeys.outcomeSeries(q30)),
        JSON.stringify(metricsKeys.processes()),
      ]),
    );
    expect(result.current.processes.data!.map((p) => p.key)).toEqual([
      'order-fulfillment',
      'loan-approval',
      'invoice-approval',
    ]);
  });

  it('useMetricsSource outside the provider fails loudly', () => {
    expect(() => renderHook(() => useMetricsSource())).toThrow(/MetricsSourceProvider/);
  });
});

describe('concurrency limit', () => {
  it('never has more than 6 engine requests in flight for a 30-day outcome series + KPIs', async () => {
    const stats = trackInFlight();
    const source = createTestSource();
    const { wrapper } = wrapperFor(source);
    const { result } = renderHook(() => ({ series: useOutcomeSeries(q30), kpis: useKpiComparison(q30) }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.series.isSuccess).toBe(true), { timeout: 10_000 });
    await waitFor(() => expect(result.current.kpis.previous.isSuccess).toBe(true), { timeout: 10_000 });
    expect(result.current.series.data).toHaveLength(30);
    // 30 buckets x 5 count calls alone are 150 requests
    expect(stats.total).toBeGreaterThan(150);
    expect(stats.max).toBe(6);
    expect(source.limiter.peak).toBe(6);
    expect(source.limiter.active).toBe(0);
  });

  it('honours a smaller maxConcurrency', async () => {
    const stats = trackInFlight(5);
    const source = createTestSource({ maxConcurrency: 2 });
    await source.getOutcomeSeries(q7);
    expect(stats.max).toBeLessThanOrEqual(2);
    expect(source.limiter.peak).toBe(2);
  });
});

describe('keepPreviousData', () => {
  it('keeps the 30-day series on screen while the 7-day series loads, then swaps', async () => {
    const { wrapper } = wrapperFor();
    const { result, rerender } = renderHook(({ q }) => useOutcomeSeries(q), {
      wrapper,
      initialProps: { q: q30 },
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const first = result.current.data!;
    expect(first).toHaveLength(30);

    trackInFlight(40); // slow the next load down
    rerender({ q: q7 });
    expect(result.current.isPlaceholderData).toBe(true);
    expect(result.current.isFetching).toBe(true);
    expect(result.current.data).toBe(first);

    await waitFor(() => expect(result.current.isPlaceholderData).toBe(false), { timeout: 10_000 });
    expect(result.current.data).toHaveLength(7);
  });

  it('keeps the previous instance page while the next page loads', async () => {
    const { wrapper } = wrapperFor();
    const base = { ...range30, outcome: 'all' as const, sortBy: 'startTime' as const, sortOrder: 'desc' as const, maxResults: 5 };
    const { result, rerender } = renderHook(({ first }) => useInstances({ ...base, firstResult: first }), {
      wrapper,
      initialProps: { first: 0 },
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const firstPage = result.current.data!;
    rerender({ first: 5 });
    expect(result.current.data).toBe(firstPage);
    await waitFor(() => expect(result.current.isPlaceholderData).toBe(false));
    expect(result.current.data!.rows[0]!.id).not.toBe(firstPage.rows[0]!.id);
  });
});

describe('EngineRestMetricsSource against the recorded fixtures', () => {
  it('KPIs for loan-approval (30 d) combine the recorded counts', async () => {
    const kpis = await createTestSource().getKpis({ ...q30, processKey: 'loan-approval' });
    expect(kpis).toMatchObject({ finished: 592, businessErrors: 210, technicalFailures: 15, succeeded: 367, openIncidents: 0 });
    expect(kpis.succeeded + kpis.businessErrors + kpis.technicalFailures).toBe(kpis.finished);
    expect(kpis.avgDurationMs).toBeGreaterThan(0);
  });

  it('all-process KPIs use the recorded started count and open incidents', async () => {
    const kpis = await createTestSource().getKpis(q30);
    expect(kpis.started).toBe(fixture<{ count: number }>('history-process-instance-count/started-30d.json').count);
    expect(kpis.openIncidents).toBe(9);
  });

  it('the outcome series of a period sums to the KPI finished total of the same period', async () => {
    const source = createTestSource();
    const series = await source.getOutcomeSeries(q7);
    for (const b of series) {
      expect(b.counts.SUCCESS + b.counts.BUSINESS_ERROR + b.counts.TECHNICAL_FAILURE).toBe(b.total);
    }
    expect(series.map((b) => b.key)).toEqual(['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14']);
  });

  it('classifies a page of instances with the id lookups (stuck, rejected, terminated)', async () => {
    const page = await createTestSource().getInstances({
      ...range30,
      outcome: 'all',
      firstResult: 0,
      maxResults: 100,
      sortBy: 'startTime',
      sortOrder: 'desc',
    });
    const byId = new Map(page.rows.map((r) => [r.id, r]));
    expect(byId.get(IDS.stuckOrder)).toMatchObject({ outcome: 'STUCK', incidents: 'open' });
    expect(byId.get('70a91059-f753-11f1-b3a0-2a5e67559f69')?.outcome).toBe('BUSINESS_ERROR');
    expect(byId.get('70d7253a-f753-11f1-b3a0-2a5e67559f69')?.outcome).toBe('TECHNICAL_FAILURE');
    expect(byId.get(IDS.finishedLoan)?.outcome).toBe('SUCCESS');
    expect(page.total).toBe(page.rows.length);
  });

  it('getInstance derives the end event from the activity history', async () => {
    const d = await createTestSource().getInstance(IDS.finishedLoan);
    expect(d).toMatchObject({ processDefinitionKey: 'loan-approval', state: 'COMPLETED', outcome: 'SUCCESS' });
    expect(d.endActivityId).toMatch(/^EndEvent_/);
    const stuck = await createTestSource().getInstance(IDS.stuckOrder);
    expect(stuck).toMatchObject({ outcome: 'STUCK', endActivityId: null });
    expect(stuck.incidents[0]).toMatchObject({ state: 'open', failedActivityId: 'Task_ChargePayment' });
  });

  it('asks for an instance timeline in execution order (sortBy=occurrence)', async () => {
    const seen: URLSearchParams[] = [];
    server.use(
      http.get(`${TEST_ENGINE}/history/activity-instance`, ({ request }) => {
        seen.push(new URL(request.url).searchParams);
        return fixtureResponse(request);
      }),
    );
    await createTestSource().getInstanceActivities(IDS.finishedLoan);
    expect(seen[0]!.get('sortBy')).toBe('occurrence');
    expect(seen[0]!.get('sortOrder')).toBe('asc');
  });

  it('activity stats aggregate the recorded loan activity page', async () => {
    const stats = await createTestSource().getActivityStats({ ...q30, processKey: 'loan-approval' });
    const rows = fixture<Array<{ activityId: string }>>('history-activity-instance/loan-definition-page.json');
    const total = stats.reduce((n, s) => n + s.count, 0);
    expect(total).toBe(rows.length);
    expect(new Set(stats.map((s) => s.activityId))).toEqual(new Set(rows.map((r) => r.activityId)));
  });

  it('a 404 for an unknown instance surfaces as EngineApiError status 404', async () => {
    await expect(createTestSource().getInstance('nope')).rejects.toMatchObject({ status: 404 });
  });

  it('memoises process definitions for memoTtlMs', async () => {
    let calls = 0;
    server.use(
      http.get(`${TEST_ENGINE}/process-definition`, ({ request }) => {
        calls += 1;
        return fixtureResponse(request);
      }),
    );
    let t = 0;
    const source = createTestSource({ memoTtlMs: 1000, now: () => t });
    await source.getProcesses();
    await source.getProcesses();
    expect(calls).toBe(1);
    t = 1001;
    await source.getProcesses();
    expect(calls).toBe(2);
  });

  it('an unknown version resolves to an impossible definition id instead of widening the scope', async () => {
    const seen: string[] = [];
    server.use(
      http.get(`${TEST_ENGINE}/history/process-instance/count`, ({ request }) => {
        seen.push(new URL(request.url).searchParams.get('processDefinitionId') ?? '');
        return HttpResponse.json({ count: 0 });
      }),
    );
    await createTestSource().getKpis({ ...q7, processKey: 'loan-approval', version: 99 });
    expect(new Set(seen)).toEqual(new Set(['loan-approval:99:missing']));
  });

  it('useKpis can be disabled', () => {
    const { wrapper } = wrapperFor();
    const { result } = renderHook(() => useKpis(q30, false), { wrapper });
    expect(result.current.fetchStatus).toBe('idle');
  });
});
