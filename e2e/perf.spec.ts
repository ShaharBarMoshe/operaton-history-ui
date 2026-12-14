/**
 * P10.3: LCP / INP and "data rendered" time on the seeded dataset, with a Playwright trace per page.
 * Budget: every page renders its data in < 2 s; LCP < 2 s; INP of a filter change < 200 ms.
 * Runs as the `perf` project against `vite preview` of a fresh build (see playwright.config.ts).
 * Results go to test-results/perf.json and the test output.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { engine } from './support/engine';

const BUDGET_MS = 2000;
const INP_BUDGET_MS = 200;
const results: Record<string, unknown> = {};

/** Collect LCP and event timings from the start of the navigation. */
async function instrument(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __lcp: number; __events: Array<{ name: string; duration: number }> };
    w.__lcp = 0;
    w.__events = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.__lcp = Math.max(w.__lcp, e.startTime);
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.__events.push({ name: e.name, duration: e.duration });
    }).observe({ type: 'event', buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
  });
}

/** Wait (checking every animation frame) until `selectors` are all present and nothing is loading. */
async function readyAt(page: Page, selectors: string[]): Promise<number> {
  const handle = await page.waitForFunction(
    (sel) => {
      const kpi = document.querySelector('[data-testid="kpi-started-value"]');
      const ok =
        sel.every((s) => document.querySelector(s)) &&
        !document.querySelector('progress') &&
        !document.querySelector('[aria-busy="true"]') &&
        (!kpi || kpi.textContent !== '–');
      return ok ? performance.now() : null;
    },
    selectors,
    { polling: 'raf', timeout: 20_000 },
  );
  return (await handle.jsonValue()) as number;
}

async function measure(page: Page, name: string, path: string, ready: (page: Page) => Promise<void>, selectors: string[]) {
  await instrument(page);
  // tracing is already on (playwright.config trace option): record this page load as its own chunk
  await page.context().tracing.startChunk({ title: name });
  await page.goto(path);
  const renderedMs = await readyAt(page, selectors);
  await ready(page);
  // LCP is final once the user interacts; a short pause lets late candidates land
  await page.waitForTimeout(300);
  const lcpMs = await page.evaluate(() => (window as unknown as { __lcp: number }).__lcp);
  await page.context().tracing.stopChunk({ path: test.info().outputPath(`${name}-trace.zip`) });
  await page.context().tracing.startChunk(); // hand tracing back to the runner (trace: retain-on-failure)
  results[name] = { renderedMs: Math.round(renderedMs), lcpMs: Math.round(lcpMs) };
  console.log(`[perf] ${name}: data rendered ${Math.round(renderedMs)} ms, LCP ${Math.round(lcpMs)} ms`);
  expect(renderedMs, `${name} renders its data within ${BUDGET_MS} ms`).toBeLessThan(BUDGET_MS);
  expect(lcpMs).toBeGreaterThan(0);
  expect(lcpMs, `${name} LCP`).toBeLessThan(BUDGET_MS);
}

const noSpinners = async (page: Page) => {
  await expect(page.locator('progress')).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 20_000 });
};

test.describe.configure({ mode: 'serial' });

test.afterAll(() => {
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/perf.json', `${JSON.stringify(results, null, 2)}\n`);
});

test('P10.3 overview (30 d, all processes)', async ({ page }) => {
  await measure(page, 'overview', '/', async (p) => {
    await expect(p.getByTestId('kpi-started-value')).not.toHaveText('–');
    await expect(p.getByTestId('outcomes-chart').locator('.recharts-bar-rectangle').first()).toBeVisible();
    await expect(p.getByTestId('duration-chart').locator('.recharts-line').first()).toBeVisible();
    await expect(p.getByTestId('comparison-bars').getByRole('listitem')).toHaveCount(3);
    await noSpinners(p);
  }, ['[data-testid="outcomes-chart"] .recharts-bar-rectangle', '[data-testid="duration-chart"] .recharts-line', '[data-testid="comparison-bars"] li:nth-child(3)']);
});

test('P10.3 process drill-down (order-fulfillment, 30 d, diagram + activity stats)', async ({ page }) => {
  await measure(page, 'process', '/processes/order-fulfillment', async (p) => {
    await expect(p.getByTestId('bpmn-heatmap').locator('.activity-overlay').first()).toBeVisible();
    await expect(p.getByTestId('instance-table').locator('tbody tr').first()).toBeVisible();
    await noSpinners(p);
  }, ['[data-testid="bpmn-heatmap"] .activity-overlay', '[data-testid="instance-table"] tbody tr', '[data-testid="bottleneck-bars"] li']);
});

test('P10.3 instance page', async ({ page }) => {
  const { body } = await engine<Array<{ id: string }>>('/history/process-instance', {
    processDefinitionKey: 'loan-approval',
    finished: true,
    sortBy: 'endTime',
    sortOrder: 'desc',
    maxResults: 1,
  });
  await measure(page, 'instance', `/instances/${body[0]!.id}`, async (p) => {
    await expect(p.getByTestId('instance-diagram').locator('.bpmn-diagram__canvas[data-ready]')).toBeVisible();
    await expect(p.getByTestId('activity-timeline').locator('tbody tr').first()).toBeVisible();
    await noSpinners(p);
  }, ['[data-testid="instance-diagram"] .bpmn-diagram__canvas[data-ready]', '[data-testid="activity-timeline"] tbody tr', '[data-testid="variables-panel"] tbody tr']);
});

test('P10.3 INP: changing the date range and opening a table stay responsive', async ({ page }) => {
  await instrument(page);
  await page.goto('/');
  await noSpinners(page);
  await page.getByRole('radio', { name: 'Last 90 days' }).click();
  await expect(page).toHaveURL(/range=90d/);
  await page.getByTestId('outcomes-chart').getByRole('button', { name: 'View as table' }).click();
  await page.getByRole('radio', { name: 'Last 7 days' }).click();
  await noSpinners(page);
  await page.waitForTimeout(300);
  const events = await page.evaluate(() => (window as unknown as { __events: Array<{ name: string; duration: number }> }).__events);
  const interactions = events.filter((e) => /pointer|click|key/.test(e.name));
  const inp = Math.max(0, ...interactions.map((e) => e.duration));
  results.inp = { inpMs: Math.round(inp), interactions: interactions.length };
  console.log(`[perf] INP (worst interaction): ${Math.round(inp)} ms over ${interactions.length} slow event entries`);
  expect(inp).toBeLessThan(INP_BUDGET_MS);
});
