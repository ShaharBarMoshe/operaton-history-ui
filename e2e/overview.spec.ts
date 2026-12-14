/** P7.I1 / P7.I2: the overview against the real stack, checked with direct /count calls. */
import { expect, test, type Page } from '@playwright/test';
import { between, parseCount, presetWindow, started, technicalFailures } from './support/engine';

async function tile(page: Page, id: string): Promise<number> {
  const value = page.getByTestId(`kpi-${id}-value`);
  await expect(value).not.toHaveText('–');
  await expect(page.getByTestId('kpi-row')).not.toHaveAttribute('aria-busy', 'true');
  return parseCount((await value.textContent()) ?? '');
}

test('P7.I1 overview loads; KPI "Started (30d)" equals a direct /count call', async ({ page }) => {
  const w = presetWindow(30);
  const before = await started(w);
  const tfBefore = await technicalFailures(w);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'All processes' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Last 30 days' })).toBeChecked();
  const ui = await tile(page, 'started');
  const check = await between(before, ui, () => started(w));
  expect(check, JSON.stringify(check)).toMatchObject({ ok: true });

  // every widget rendered
  await expect(page.getByTestId('outcomes-chart').locator('.recharts-bar-rectangle').first()).toBeVisible();
  await expect(page.getByTestId('duration-chart').locator('.recharts-line').first()).toBeVisible();
  await expect(page.getByTestId('comparison-bars').getByRole('listitem')).toHaveCount(3);
  await expect(page.getByTestId('engine-banner')).toHaveCount(0);

  // technical failures (finished in the window) too
  const tf = await between(tfBefore, await tile(page, 'technicalFailures'), () => technicalFailures(w));
  expect(tf, JSON.stringify(tf)).toMatchObject({ ok: true });
});

test('P7.I2 switch 30d -> 7d: URL changes, tiles change and match /count, reload restores the view', async ({ page }) => {
  await page.goto('/');
  const started30 = await tile(page, 'started');

  const w7 = presetWindow(7);
  const before = await started(w7);
  const tfBefore = await technicalFailures(w7);
  await page.getByRole('search').getByRole('radio', { name: 'Last 7 days' }).click();
  await expect(page).toHaveURL(/\/\?range=7d$/);
  await expect(page.getByTestId('kpi-started-value')).not.toHaveText(String(started30.toLocaleString('en-US')));
  const started7 = await tile(page, 'started');
  expect(started7).toBeLessThan(started30);
  const check = await between(before, started7, () => started(w7));
  expect(check, JSON.stringify(check)).toMatchObject({ ok: true });
  const tf = await between(tfBefore, await tile(page, 'technicalFailures'), () => technicalFailures(w7));
  expect(tf, JSON.stringify(tf)).toMatchObject({ ok: true });
  // the chart now has 7 daily buckets
  await page.getByTestId('outcomes-chart').getByRole('button', { name: 'View as table' }).click();
  await expect(page.getByTestId('outcomes-table').locator('tbody tr')).toHaveCount(7);

  await page.reload();
  await expect(page).toHaveURL(/\/\?range=7d$/);
  await expect(page.getByRole('radio', { name: 'Last 7 days' })).toBeChecked();
  await expect(page.getByText('Last 7 days', { exact: true }).last()).toBeVisible();
  const afterReload = await tile(page, 'started');
  const check2 = await between(before, afterReload, () => started(w7));
  expect(check2, JSON.stringify(check2)).toMatchObject({ ok: true });
});
