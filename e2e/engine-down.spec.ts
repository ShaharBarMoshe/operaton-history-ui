/**
 * P10.I2: the engine goes away and comes back. The shared engine is never stopped: the browser's
 * /engine-rest calls are aborted with page.route (as if :8080 were down), then the route is removed.
 */
import { expect, test } from '@playwright/test';

test('P10.I2 engine down -> banner; engine back -> the next probe recovers by itself', async ({ page }) => {
  await page.route('**/engine-rest/**', (route) => route.abort('connectionrefused'));
  await page.goto('/');
  const banner = page.getByTestId('engine-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toHaveAttribute('role', 'alert');
  await expect(banner).toHaveAttribute('data-kind', 'unreachable');
  await expect(banner).toContainText('The process engine is not reachable');
  await expect(page.getByRole('alert', { name: 'Key figures' })).toBeVisible();

  // while down, the 5 s re-check keeps the same banner on screen (no flicker / re-announcement)
  const handle = await banner.elementHandle();
  await page.waitForTimeout(6_000);
  expect(await handle!.evaluate((el) => el.isConnected)).toBe(true);

  await page.unroute('**/engine-rest/**');
  // no click: the 5 s re-check notices and reloads the failed widgets
  await expect(banner).toHaveCount(0, { timeout: 12_000 });
  await expect(page.getByTestId('kpi-started-value')).not.toHaveText('–', { timeout: 15_000 });
  await expect(page.getByTestId('outcomes-chart').locator('.recharts-bar-rectangle').first()).toBeVisible();
});

test('P10.I2 Retry button recovers at once', async ({ page }) => {
  await page.route('**/engine-rest/**', (route) => route.abort('connectionrefused'));
  await page.goto('/processes/order-fulfillment');
  const banner = page.getByTestId('engine-banner');
  await expect(banner).toBeVisible();
  await page.unroute('**/engine-rest/**');
  await banner.getByRole('button', { name: 'Retry' }).click();
  await expect(banner).toHaveCount(0);
  await expect(page.getByTestId('kpi-started-value')).not.toHaveText('–');
  await expect(page.getByTestId('bpmn-heatmap').locator('.activity-overlay').first()).toBeVisible();
});

test('proxy 502 (engine process down behind Vite) -> unreachable banner; 401 -> credentials hint', async ({ page }) => {
  await page.route('**/engine-rest/**', (route) => route.fulfill({ status: 502, body: '' }));
  await page.goto('/');
  await expect(page.getByTestId('engine-banner')).toHaveAttribute('data-kind', 'unreachable');

  await page.unroute('**/engine-rest/**');
  await page.route('**/engine-rest/**', (route) => route.fulfill({ status: 401, body: '' }));
  await page.reload();
  const banner = page.getByTestId('engine-banner');
  await expect(banner).toHaveAttribute('data-kind', 'auth');
  await expect(banner).toContainText('ENGINE_USER and ENGINE_PASSWORD');
});
