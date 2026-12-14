/** P8.I2 and the P8 definition of done: the drill-down for every process against the real stack. */
import { expect, test } from '@playwright/test';
import { between, count, parseCount, presetWindow, technicalFailures } from './support/engine';

test('P8.I2 order-fulfillment: diagram with overlays; "Technical failure" filter total equals the engine count', async ({ page }) => {
  await page.goto('/processes/order-fulfillment');
  await expect(page.getByRole('heading', { level: 1, name: 'Order fulfillment' })).toBeVisible();

  // diagram rendered by bpmn-js with heat markers and overlays on the work activities
  const heatmap = page.getByTestId('bpmn-heatmap');
  await expect(heatmap.locator('.bpmn-diagram__canvas[data-ready]')).toBeVisible();
  await expect(heatmap.locator('.activity-overlay').first()).toBeVisible();
  const overlays = await heatmap.locator('.activity-overlay').count();
  expect(overlays).toBeGreaterThanOrEqual(3); // Check stock, Charge payment, Ship order
  for (const id of ['Task_CheckStock', 'Task_ChargePayment', 'Task_ShipOrder']) {
    await expect(heatmap.locator(`g.djs-element[data-element-id="${id}"]`)).toHaveClass(/heat-\d/);
  }
  // the slowest task carries the darkest step
  await expect(heatmap.locator('g.djs-element.heat-4')).toHaveCount(1);
  await expect(page.getByTestId('bottleneck-bars').getByRole('listitem')).toHaveCount(overlays);

  // selecting a bottleneck highlights it in the diagram
  const first = page.getByTestId('bottleneck-bars').getByRole('button').first();
  await first.click();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(heatmap.locator('g.djs-element.is-selected')).toHaveCount(1);

  // filter the instance table to technical failures
  const w = presetWindow(30);
  const before = await technicalFailures(w, 'order-fulfillment');
  await page.getByRole('search').getByLabel('Outcome').selectOption('TECHNICAL_FAILURE');
  await expect(page).toHaveURL(/outcome=TECHNICAL_FAILURE/);
  const list = page.getByTestId('instance-list');
  // the previous page stays on screen while the filtered one loads: wait for the new basis
  await expect(list.getByText('Technical failures, finished in the period.')).toBeVisible();
  await expect(list).not.toHaveAttribute('data-refetching', '');
  const total = parseCount((await list.getByTestId('instance-total').textContent()) ?? '');
  const check = await between(before, total, () => technicalFailures(w, 'order-fulfillment'));
  expect(check, JSON.stringify(check)).toMatchObject({ ok: true });

  const rows = list.getByTestId('instance-table').locator('tbody tr');
  await expect(rows).toHaveCount(Math.min(total, 25));
  // every row wears the Technical failure badge
  await expect(rows.locator('[data-outcome="TECHNICAL_FAILURE"]')).toHaveCount(Math.min(total, 25));
  // the KPI tile and the list agree
  expect(parseCount((await page.getByTestId('kpi-technicalFailures-value').textContent()) ?? '')).toBe(total);
});

for (const [key, name] of [
  ['order-fulfillment', 'Order fulfillment'],
  ['loan-approval', 'Loan approval'],
  ['invoice-approval', 'Invoice approval'],
] as const) {
  test(`P8 drill-down works for ${key}`, async ({ page }) => {
    const w = presetWindow(30);
    const startedBefore = await count('/history/process-instance/count', { processDefinitionKey: key, startedAfter: w.start, startedBefore: w.last });
    await page.goto(`/processes/${key}`);
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await expect(page.getByTestId('version-select')).toHaveValue('all');
    await expect(page.getByTestId('kpi-started-value')).not.toHaveText('–');
    const ui = parseCount((await page.getByTestId('kpi-started-value').textContent()) ?? '');
    const check = await between(startedBefore, ui, () =>
      count('/history/process-instance/count', { processDefinitionKey: key, startedAfter: w.start, startedBefore: w.last }),
    );
    expect(check, JSON.stringify(check)).toMatchObject({ ok: true });
    await expect(page.getByTestId('outcomes-chart').locator('.recharts-bar-rectangle').first()).toBeVisible();
    await expect(page.getByTestId('bpmn-heatmap').locator('.activity-overlay').first()).toBeVisible();
    await expect(page.getByTestId('bottleneck-bars').getByRole('listitem').first()).toBeVisible();
    await expect(page.getByTestId('instance-table').locator('tbody tr')).toHaveCount(25);
    // the version selector scopes the page to one definition version
    await page.getByTestId('version-select').selectOption('1');
    await expect(page).toHaveURL(/version=1/);
    await expect(page.getByTestId('kpi-started-value')).not.toHaveText('–');
  });
}

test('P8 loan-approval: Manual review tops the bottleneck list', async ({ page }) => {
  await page.goto('/processes/loan-approval?range=90d');
  const first = page.getByTestId('bottleneck-bars').getByRole('listitem').first();
  await expect(first).toContainText('Manual review');
});
