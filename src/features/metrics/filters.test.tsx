/** P6.U3: filters URL codec round-trip, invalid URLs fall back to defaults, and the useFilters hook. */
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FIXTURE_NOW } from '@/test/fixtures';
import {
  allowedGranularities,
  autoGranularity,
  DEFAULT_FILTERS,
  parseFilters,
  previousRange,
  rangeLabel,
  resolveGranularity,
  resolveRange,
  serializeFilters,
  type Filters,
} from './filters';
import { useFilters, type UseFiltersResult } from './useFilters';

const p = (qs: string) => new URLSearchParams(qs);

describe('parseFilters / serializeFilters', () => {
  const cases: Array<[string, Filters]> = [
    ['defaults', DEFAULT_FILTERS],
    ['preset 7d', { ...DEFAULT_FILTERS, range: { kind: 'preset', preset: '7d' } }],
    ['preset 90d + week', { ...DEFAULT_FILTERS, range: { kind: 'preset', preset: '90d' }, granularity: 'week' }],
    [
      'custom range, process, outcome, version',
      {
        range: { kind: 'custom', from: '2026-10-01', to: '2026-10-31' },
        process: 'loan-approval',
        outcome: 'TECHNICAL_FAILURE',
        granularity: 'month',
        version: 3,
      },
    ],
  ];

  it.each(cases)('round-trips %s', (_, filters) => {
    expect(parseFilters(serializeFilters(filters))).toEqual(filters);
  });

  it('omits defaults so URLs stay short, and keeps unrelated params', () => {
    expect(serializeFilters(DEFAULT_FILTERS).toString()).toBe('');
    const out = serializeFilters({ ...DEFAULT_FILTERS, outcome: 'STUCK' }, p('page=3&range=7d&sort=duration'));
    expect(out.toString()).toBe('page=3&sort=duration&outcome=STUCK');
  });

  it('a custom range wins over a preset in the URL', () => {
    expect(parseFilters(p('range=7d&from=2026-12-01&to=2026-12-02')).range).toEqual({
      kind: 'custom',
      from: '2026-12-01',
      to: '2026-12-02',
    });
  });

  it.each([
    ['unknown preset', 'range=12d'],
    ['bad date', 'from=2026-02-30&to=2026-03-01'],
    ['inverted range', 'from=2026-12-10&to=2026-12-01'],
    ['only one bound', 'from=2026-12-01'],
    ['range longer than 731 days', 'from=2020-01-01&to=2026-01-01'],
    ['bad outcome', 'outcome=WHATEVER'],
    ['bad process key', 'process=%3Cscript%3E'],
    ['bad granularity', 'granularity=hour'],
    ['bad version', 'version=-1'],
    ['version zero', 'version=0'],
    ['garbage', 'range=&process=&outcome=&granularity=&version=abc'],
  ])('%s falls back to defaults', (_, qs) => {
    const f = parseFilters(p(qs));
    const changed = (Object.keys(f) as Array<keyof Filters>).filter(
      (k) => JSON.stringify(f[k]) !== JSON.stringify(DEFAULT_FILTERS[k]),
    );
    expect(changed).toEqual([]);
  });
});

describe('ranges and granularity', () => {
  it('a preset covers N whole local days ending today', () => {
    const r = resolveRange({ kind: 'preset', preset: '30d' }, FIXTURE_NOW);
    expect(r.start).toEqual(new Date('2026-11-15T00:00:00.000+02:00'));
    expect(r.end).toEqual(new Date('2026-12-15T00:00:00.000+02:00'));
    expect(previousRange(r)).toEqual({ start: new Date('2026-10-16T00:00:00.000+03:00'), end: r.start });
  });

  it('a custom range includes its last day', () => {
    const r = resolveRange({ kind: 'custom', from: '2026-12-01', to: '2026-12-01' }, FIXTURE_NOW);
    expect(r.end.getTime() - r.start.getTime()).toBe(86_400_000);
    expect(rangeLabel({ kind: 'custom', from: '2026-12-01', to: '2026-12-03' })).toBe('1 Dec to 3 Dec 2026');
    expect(rangeLabel({ kind: 'preset', preset: '7d' })).toBe('Last 7 days');
  });

  it('auto granularity: day up to 31 days, week up to 180, then month; day is capped at 92 days', () => {
    const days = (n: number) => ({ start: new Date(2026, 0, 1), end: new Date(2026, 0, 1 + n) });
    expect(autoGranularity(days(31))).toBe('day');
    expect(autoGranularity(days(90))).toBe('week');
    expect(autoGranularity(days(400))).toBe('month');
    expect(allowedGranularities(days(90))).toEqual(['day', 'week', 'month']);
    expect(allowedGranularities(days(400))).toEqual(['week', 'month']);
    // an explicit but disallowed choice falls back to auto
    expect(resolveGranularity({ granularity: 'day' }, days(400))).toBe('month');
    expect(resolveGranularity({ granularity: 'month' }, days(7))).toBe('month');
  });
});

describe('useFilters', () => {
  function setup(path: string, routeKey?: string) {
    const ref: { current?: UseFiltersResult } = {};
    function Probe() {
      ref.current = useFilters(routeKey);
      return null;
    }
    const router = createMemoryRouter([{ path: '*', element: <Probe /> }], { initialEntries: [path] });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <>
        <RouterProvider router={router} />
        {children}
      </>
    );
    renderHook(() => null, { wrapper });
    return { router, get: () => ref.current! };
  }

  it('decodes the URL into the query every widget uses', () => {
    const { get } = setup('/?range=7d&process=loan-approval&granularity=day');
    expect(get().query).toEqual({
      start: new Date('2026-12-08T00:00:00.000+02:00'),
      end: new Date('2026-12-15T00:00:00.000+02:00'),
      granularity: 'day',
      processKey: 'loan-approval',
      version: undefined,
    });
  });

  it('an invalid URL yields the default 30-day view', () => {
    const { get } = setup('/?range=nope&outcome=bad&version=x');
    expect(get().filters).toEqual(DEFAULT_FILTERS);
    expect(get().granularity).toBe('day');
  });

  it('setFilters writes the URL (replace), resets the table page, and round-trips', async () => {
    const { router, get } = setup('/?page=4&sort=duration');
    await act(async () => get().setFilters({ range: { kind: 'preset', preset: '90d' }, outcome: 'STUCK' }));
    expect(router.state.location.search).toBe('?sort=duration&range=90d&outcome=STUCK');
    expect(router.state.historyAction).toBe('REPLACE');
    expect(get().filters).toMatchObject({ range: { kind: 'preset', preset: '90d' }, outcome: 'STUCK' });
    expect(get().granularity).toBe('week');
  });

  it('on a drill-down route the route key owns the process and stays out of the URL', async () => {
    const { router, get } = setup('/processes/order-fulfillment?process=loan-approval', 'order-fulfillment');
    expect(get().query.processKey).toBe('order-fulfillment');
    await act(async () => get().setFilters({ version: 2 }));
    expect(router.state.location.search).toBe('?version=2');
    expect(get().query).toMatchObject({ processKey: 'order-fulfillment', version: 2 });
  });

  it('keeps the same query object while the URL does not change', async () => {
    const { get } = setup('/?range=7d');
    const before = get().query;
    await act(async () => get().setFilters({}));
    expect(get().query).toBe(before);
  });
});
