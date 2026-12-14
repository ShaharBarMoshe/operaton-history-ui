/**
 * P10.4 (test part): axe-core on the overview, process, instance list and instance pages in light and
 * dark mode, chart and table views; a keyboard-only walk; charts' accessible names; forced colors.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { engine } from './support/engine';

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

async function axe(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(WCAG)
    // the TanStack Query devtools toggle exists only in `npm run dev`, not in the app's build
    .exclude('.tsqd-parent-container')
    .analyze();
  const summary = results.violations.map(
    (v) => `${v.id} (${v.impact}): ${v.help}\n${v.nodes.map((n) => `  ${n.target.join(' ')} -> ${n.failureSummary}`).join('\n')}`,
  );
  return { violations: results.violations, summary: summary.join('\n\n'), passes: results.passes.length };
}

async function settle(page: Page) {
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator('progress')).toHaveCount(0, { timeout: 20_000 });
}

async function anInstanceWithIncident(): Promise<string> {
  const { body } = await engine<Array<{ id: string }>>('/history/process-instance', {
    processDefinitionKey: 'order-fulfillment',
    withIncidents: true,
    finished: true,
    sortBy: 'endTime',
    sortOrder: 'desc',
    maxResults: 1,
  });
  return body[0]!.id;
}

const PAGES: Array<[string, () => Promise<string>]> = [
  ['overview', async () => '/'],
  ['process drill-down', async () => '/processes/order-fulfillment'],
  ['instance list', async () => '/instances?outcome=TECHNICAL_FAILURE'],
  ['instance', async () => `/instances/${await anInstanceWithIncident()}`],
];

for (const scheme of ['light', 'dark'] as const) {
  for (const [name, path] of PAGES) {
    test(`axe: ${name} (${scheme}) has no violations, in chart and in table view`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(await path());
      await settle(page);
      const chart = await axe(page);
      expect(chart.violations, chart.summary).toEqual([]);
      expect(chart.passes).toBeGreaterThan(20);

      const toggles = page.getByRole('button', { name: 'View as table' });
      for (const t of await toggles.all()) await t.click();
      if ((await toggles.count()) > 0) {
        await settle(page);
        const table = await axe(page);
        expect(table.violations, table.summary).toEqual([]);
      }
    });
  }
}

test('axe: forced colors (Windows high contrast) on overview and drill-down', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  for (const path of ['/', '/processes/loan-approval']) {
    await page.goto(path);
    await settle(page);
    const r = await axe(page);
    expect(r.violations, r.summary).toEqual([]);
  }
  // bars keep a visible edge without author colors
  const bar = page.getByTestId('bottleneck-bars').locator('.ranked-bars__bar').first();
  const border = await bar.evaluate((el) => getComputedStyle(el).borderStyle + ' ' + getComputedStyle(el).borderWidth);
  expect(border).not.toMatch(/^none|0px$/);
});

test('charts have accessible names, descriptions and a table twin', async ({ page }) => {
  await page.goto('/processes/loan-approval');
  await settle(page);
  for (const id of ['outcomes-chart', 'duration-chart', 'heatmap-panel', 'bottleneck-panel']) {
    const section = page.getByTestId(id);
    await expect(section).toHaveAttribute('aria-labelledby', /.+/);
    await expect(section).toHaveAttribute('aria-describedby', /.+/);
    const name = await section.evaluate((el) => document.getElementById(el.getAttribute('aria-labelledby')!)?.textContent);
    expect(name).toBeTruthy();
    await expect(section.getByRole('button', { name: 'View as table' })).toHaveAttribute('aria-pressed', 'false');
  }
  await expect(page.getByTestId('bpmn-heatmap').getByRole('group')).toHaveAccessibleName(/Loan approval diagram with average duration per activity/);
  await expect(page.getByTestId('bottleneck-bars')).toHaveAccessibleName('Tasks by average duration');
  await expect(page.getByRole('region', { name: 'Key figures' })).toBeVisible();
});

test('keyboard only: skip link, filters, table toggle, drill-down and back, all with a visible focus ring', async ({ page }) => {
  await page.goto('/');
  await settle(page);

  // 1st Tab: the skip link, which moves focus to the main content
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('main#content')).toBeFocused();

  // walk forward and record what gets focus
  const seen: string[] = [];
  for (let i = 0; i < 40; i += 1) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      // the TanStack Query devtools toggle exists only in `npm run dev`
      if (!el || el === document.body || el.closest('.tsqd-parent-container')) return null;
      const style = getComputedStyle(el);
      const label =
        el.getAttribute('aria-label') ||
        (el as HTMLInputElement).labels?.[0]?.textContent ||
        el.textContent?.trim().slice(0, 40) ||
        el.tagName;
      return { label: `${el.tagName.toLowerCase()}:${label}`, ring: style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2 };
    });
    if (!info) continue;
    expect(info.ring, `visible focus ring on ${info.label}`).toBe(true);
    seen.push(info.label);
  }
  const text = seen.join(' | ');
  // date range first, then process, granularity, refresh, KPI tiles, chart controls
  expect(text).toMatch(/input:Last 30 days.*select:Process.*select:Group by.*button:Refresh.*a:Started.*button:View as table/);

  // operate the range with arrow keys (radio group)
  await page.getByRole('radio', { name: 'Last 30 days' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/range=90d/);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(page).toHaveURL(/range=7d/);

  // toggle a chart to its table with the keyboard
  const toggle = page.getByTestId('outcomes-chart').getByRole('button', { name: 'View as table' });
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('outcomes-table')).toBeVisible();

  // drill down from the comparison with Enter, sort the instance table with Space
  await page.getByTestId('comparison-bars').getByRole('link', { name: /Invoice approval/ }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/processes\/invoice-approval/);
  await settle(page);
  const sort = page.getByTestId('instance-table').getByRole('button', { name: 'Duration' });
  await sort.focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('instance-table').getByRole('columnheader', { name: /Duration/ })).toHaveAttribute('aria-sort', 'descending');
  // open an instance from the keyboard and come back
  await page.getByTestId('instance-table').locator('tbody tr').first().getByRole('link').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/instances\//);
  await page.goBack();
  await expect(page).toHaveURL(/\/processes\/invoice-approval/);
});

test('theme toggle switches scheme and has an accessible name', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  const toggle = page.getByTestId('theme-toggle');
  await expect(toggle).toHaveAccessibleName('Switch to dark theme');
  await toggle.click();
  await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', 'dark');
  await expect(toggle).toHaveAccessibleName('Switch to light theme');
  await toggle.click();
  await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', 'light dark');
});
