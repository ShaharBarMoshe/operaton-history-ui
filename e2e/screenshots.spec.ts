/**
 * P7 definition of done: full-page screenshots of the overview (and drill-down / instance) in light and
 * dark mode, for review. Written to $SHOTS_DIR (default test-results/screenshots).
 */
import { expect, test, type Page } from '@playwright/test';
import { engine } from './support/engine';

const DIR = process.env.SHOTS_DIR ?? 'test-results/screenshots';

async function ready(page: Page) {
  await expect(page.locator('progress')).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 20_000 });
}

for (const scheme of ['light', 'dark'] as const) {
  test(`screenshots (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/');
    await ready(page);
    await expect(page.getByTestId('outcomes-chart').locator('.recharts-bar-rectangle').first()).toBeVisible();
    // the rendered scheme really differs
    const bg = await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
    const [r, g, b] = (bg.match(/\d+/g) ?? []).map(Number);
    const luminance = (r! + g! + b!) / 3;
    expect(scheme === 'dark' ? luminance < 80 : luminance > 180, `page background ${bg}`).toBe(true);
    await page.screenshot({ path: `${DIR}/overview-${scheme}.png`, fullPage: true });

    await page.goto('/processes/loan-approval');
    await ready(page);
    await expect(page.getByTestId('bpmn-heatmap').locator('.activity-overlay').first()).toBeVisible();
    await page.screenshot({ path: `${DIR}/process-${scheme}.png`, fullPage: true });

    const { body } = await engine<Array<{ id: string }>>('/history/process-instance', {
      processDefinitionKey: 'order-fulfillment',
      withIncidents: true,
      finished: true,
      sortBy: 'endTime',
      sortOrder: 'desc',
      maxResults: 1,
    });
    await page.goto(`/instances/${body[0]!.id}`);
    await ready(page);
    await expect(page.getByTestId('instance-diagram').locator('.bpmn-diagram__canvas[data-ready]')).toBeVisible();
    await page.screenshot({ path: `${DIR}/instance-${scheme}.png`, fullPage: true });
  });
}
