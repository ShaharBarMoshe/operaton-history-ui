/**
 * P6.I1 / P6.I2: MetricsSource against the real, seeded engine. Every expected number comes from direct
 * REST calls made in the same test (docs/metrics.md formulas), never from fixed totals.
 */
import { describe, expect, it } from 'vitest';
import { durationSeries } from './aggregate';
import { finishedWindow, startedWindow } from './engineQueries';
import { previousRange, resolveRange } from './filters';
import type { MetricsQuery } from './MetricsSource';
import { count, engineSource, rest, settled } from '@/test/it/engine';
import { businessErrorEndEvents } from '@/config/outcomes';

const PI_COUNT = '/history/process-instance/count';
const SCOPES = [undefined, 'order-fulfillment', 'loan-approval', 'invoice-approval'] as const;

function last30(): MetricsQuery {
  return { ...resolveRange({ kind: 'preset', preset: '30d' }, new Date()), granularity: 'day' };
}

/** Outcome counts for a window straight from the engine, with the formulas of docs/metrics.md. */
async function directKpis(processKey: string | undefined, w: { start: Date; end: Date }) {
  const P = processKey ? { processDefinitionKey: processKey } : {};
  const F = { ...P, ...finishedWindow(w) };
  const ERR = businessErrorEndEvents(processKey);
  const [started, finished, completed, ext, int, completedWithIncidents, err, errWithIncidents, openIncidents] =
    await Promise.all([
      count(PI_COUNT, { ...P, ...startedWindow(w) }),
      count(PI_COUNT, { ...F, finished: true }),
      count(PI_COUNT, { ...F, completed: true }),
      count(PI_COUNT, { ...F, externallyTerminated: true }),
      count(PI_COUNT, { ...F, internallyTerminated: true }),
      count(PI_COUNT, { ...F, completed: true, withIncidents: true }),
      ERR.length ? count(PI_COUNT, { ...F, completed: true, executedActivityIdIn: ERR }) : 0,
      ERR.length ? count(PI_COUNT, { ...F, completed: true, executedActivityIdIn: ERR, withIncidents: true }) : 0,
      count('/history/incident/count', { ...P, open: true }),
    ]);
  const technicalFailures = ext + int + completedWithIncidents;
  const businessErrors = err - errWithIncidents;
  return {
    started,
    finished,
    technicalFailures,
    businessErrors,
    succeeded: finished - businessErrors - technicalFailures,
    openIncidents,
    terminated: ext + int,
    completed,
  };
}

/** Average duration of finished instances in a window, paged directly (sorted differently from the app). */
async function directAverage(processKey: string | undefined, w: { start: Date; end: Date }): Promise<number | null> {
  const params = { ...(processKey ? { processDefinitionKey: processKey } : {}), ...finishedWindow(w), finished: true };
  const total = await count(PI_COUNT, params);
  let sum = 0;
  let n = 0;
  for (let first = 0; first < total; first += 500) {
    const rows = await rest<Array<{ durationInMillis: number | null }>>('/history/process-instance', {
      ...params,
      sortBy: 'endTime',
      sortOrder: 'desc',
      firstResult: first,
      maxResults: 500,
    });
    for (const r of rows) {
      if (typeof r.durationInMillis === 'number') {
        sum += r.durationInMillis;
        n += 1;
      }
    }
  }
  return n ? sum / n : null;
}

describe('P6.I1 getKpis(last 30 d) equals independent /count calls', () => {
  it.each(SCOPES.map((s) => [s ?? 'all processes', s] as const))('%s', async (_, processKey) => {
    const q = { ...last30(), processKey };
    await settled(
      async () => {
        const source = engineSource();
        const [kpis, direct] = await Promise.all([source.getKpis(q), directKpis(processKey, q)]);
        return { kpis, direct, peak: source.limiter.peak };
      },
      ({ kpis, direct, peak }) => {
        expect(kpis).toMatchObject({
          started: direct.started,
          finished: direct.finished,
          succeeded: direct.succeeded,
          businessErrors: direct.businessErrors,
          technicalFailures: direct.technicalFailures,
          openIncidents: direct.openIncidents,
        });
        // the app derives "terminated" as finished - completed; the docs count the two states
        expect(direct.terminated).toBe(direct.finished - direct.completed);
        expect(kpis.succeeded + kpis.businessErrors + kpis.technicalFailures).toBe(kpis.finished);
        expect(peak).toBeLessThanOrEqual(6);
      },
    );
    // a seeded engine has data in the last 30 days for every process
    const kpis = await engineSource().getKpis(q);
    expect(kpis.started).toBeGreaterThan(0);
    expect(kpis.finished).toBeGreaterThan(0);
  });

  it('the average duration equals the mean of durationInMillis over a direct paged fetch', async () => {
    for (const processKey of SCOPES) {
      const q = { ...last30(), processKey };
      await settled(
        async () => ({ app: (await engineSource({ pageSize: 300 }).getKpis(q)).avgDurationMs, direct: await directAverage(processKey, q) }),
        ({ app, direct }) => {
          expect(direct).not.toBeNull();
          expect(app).toBeCloseTo(direct!, 3);
        },
      );
    }
  });

  it('the previous period differs from the current one (the window filter is really applied)', async () => {
    const q = last30();
    const source = engineSource();
    const [cur, prev, all] = await Promise.all([
      source.getKpis(q),
      source.getKpis({ ...q, ...previousRange(q) }),
      count(PI_COUNT, {}),
    ]);
    expect(cur.started).toBeLessThan(all);
    expect(prev.started).toBeLessThan(all);
    expect(cur.started + prev.started).toBeLessThanOrEqual(all);
  });
});

describe('P6.I1 outcome series buckets sum to the KPI totals', () => {
  it.each(SCOPES.map((s) => [s ?? 'all processes', s] as const))('%s, daily buckets over 30 days', async (_, processKey) => {
    const q = { ...last30(), processKey };
    await settled(
      async () => {
        const source = engineSource();
        const [series, kpis] = await Promise.all([source.getOutcomeSeries(q), source.getKpis(q)]);
        return { series, kpis, peak: source.limiter.peak };
      },
      ({ series, kpis, peak }) => {
        expect(series).toHaveLength(30);
        const sum = (f: (b: (typeof series)[number]) => number) => series.reduce((n, b) => n + f(b), 0);
        expect(sum((b) => b.total)).toBe(kpis.finished);
        expect(sum((b) => b.counts.SUCCESS)).toBe(kpis.succeeded);
        expect(sum((b) => b.counts.BUSINESS_ERROR)).toBe(kpis.businessErrors);
        expect(sum((b) => b.counts.TECHNICAL_FAILURE)).toBe(kpis.technicalFailures);
        for (const b of series) expect(b.counts.SUCCESS + b.counts.BUSINESS_ERROR + b.counts.TECHNICAL_FAILURE).toBe(b.total);
        // 30 buckets x 5 counts, never more than 6 in flight
        expect(peak).toBe(6);
      },
    );
  });

  it('weekly buckets also partition the period (no gaps or overlaps at bucket edges)', async () => {
    const q = { ...resolveRange({ kind: 'preset', preset: '90d' }, new Date()), granularity: 'week' as const };
    await settled(
      async () => {
        const source = engineSource();
        return { series: await source.getOutcomeSeries(q), finished: await count(PI_COUNT, { ...finishedWindow(q), finished: true }) };
      },
      ({ series, finished }) => {
        expect(series.reduce((n, b) => n + b.total, 0)).toBe(finished);
        expect(series[0]!.start).toEqual(q.start);
        expect(series.at(-1)!.end).toEqual(q.end);
      },
    );
  });
});

describe('P6.I2 paged duration averages agree with /report?periodUnit=month within 1 %', () => {
  // Verified on Operaton 2.2.2 (2026-12-14): the duration report groups finished instances by START month
  // (docs/research/history-api.md says end month; that is wrong). The dashboard attributes durations by
  // END time, so both are compared like for like: the app's paged aggregation over instances started in
  // the month must equal the report, and the app's end-time series must equal a direct end-time mean.
  const months = (() => {
    const now = new Date();
    return [1, 2].map((back) => {
      const start = new Date(now.getFullYear(), now.getMonth() - back, 1);
      const end = new Date(now.getFullYear(), now.getMonth() - back + 1, 1);
      return { start, end, period: start.getMonth() + 1 };
    });
  })();
  const cases = SCOPES.flatMap((s) =>
    months.map((m) => [s ?? 'all processes', m.start.toISOString().slice(0, 7), s, m] as const),
  );

  /** Finished instances started in [start, end), paged like the app does (maxResults per page). */
  async function finishedStartedIn(processKey: string | undefined, w: { start: Date; end: Date }) {
    const params = { ...(processKey ? { processDefinitionKey: processKey } : {}), ...startedWindow(w), finished: true };
    const total = await count(PI_COUNT, params);
    const rows: Array<{ startTime: string; durationInMillis: number | null }> = [];
    for (let first = 0; first < total; first += 1000) {
      rows.push(
        ...(await rest<typeof rows>('/history/process-instance', { ...params, sortBy: 'instanceId', sortOrder: 'asc', firstResult: first, maxResults: 1000 })),
      );
    }
    expect(rows).toHaveLength(total);
    return rows;
  }

  it.each(cases)('%s, %s: app aggregation of the month\'s instances = report row', async (_, __, processKey, month) => {
    const source = engineSource();
    const [rows, report] = await Promise.all([
      finishedStartedIn(processKey, month),
      source.getDurationReport({ processKey }, month, 'month'),
    ]);
    // attribute by start time through the app's bucketing + summary code
    const [bucket] = durationSeries(
      rows.map((r) => ({ endTime: r.startTime, durationInMillis: r.durationInMillis })),
      month.start,
      month.end,
      'month',
    );
    const row = report.find((r) => r.period === month.period);
    if (rows.length === 0) {
      expect(row).toBeUndefined();
      return;
    }
    expect(row, `report row for month ${month.period}`).toBeDefined();
    expect(bucket!.count).toBe(rows.length);
    expect(Math.abs(bucket!.avgMs! - row!.average) / row!.average).toBeLessThan(0.01);
    expect(Math.abs(bucket!.avgMs! - row!.average)).toBeLessThanOrEqual(1); // the engine truncates to whole ms
    expect(bucket!.minMs).toBe(row!.minimum);
    expect(bucket!.maxMs).toBe(row!.maximum);
  });

  it.each(cases)('%s, %s: app end-time series = direct mean of instances finished in the month', async (_, __, processKey, month) => {
    await settled(
      async () => {
        const [series, direct, finished] = await Promise.all([
          engineSource().getDurationSeries({ start: month.start, end: month.end, granularity: 'month', processKey }),
          directAverage(processKey, month),
          count(PI_COUNT, { ...(processKey ? { processDefinitionKey: processKey } : {}), ...finishedWindow(month) }),
        ]);
        return { series, direct, finished };
      },
      ({ series, direct, finished }) => {
        expect(series).toHaveLength(1);
        expect(series[0]!.count).toBe(finished);
        if (finished > 0) expect(series[0]!.avgMs).toBeCloseTo(direct!, 3);
      },
    );
  });
});
