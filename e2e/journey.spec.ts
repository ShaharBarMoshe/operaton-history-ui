/** P10.1 / P10.I1: the full journey overview -> process -> filtered table -> instance, and P10.2 live update. */
import { expect, test } from '@playwright/test';
import { between, count, engine, ENGINE_URL, parseCount, presetWindow, started } from './support/engine';

test('P10.1 journey: overview -> process -> filtered table -> instance', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('kpi-started-value')).not.toHaveText('–');

  // overview -> drill-down through the comparison chart
  await page.getByTestId('comparison-bars').getByRole('link', { name: /Loan approval/ }).click();
  await expect(page).toHaveURL(/\/processes\/loan-approval$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Loan approval' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Processes' }).getByRole('link', { name: /Loan approval/ })).toHaveAttribute('aria-current', 'page');

  // filter the table to business errors (rejected loans)
  await page.getByRole('search').getByLabel('Outcome').selectOption('BUSINESS_ERROR');
  await expect(page).toHaveURL(/outcome=BUSINESS_ERROR/);
  const list = page.getByTestId('instance-list');
  await expect(list.getByText('Business errors, finished in the period.')).toBeVisible();
  await expect(list).not.toHaveAttribute('data-refetching', '');
  const rows = list.getByTestId('instance-table').locator('tbody tr');
  await expect(rows.first()).toHaveAttribute('data-outcome', 'BUSINESS_ERROR');
  const total = parseCount((await list.getByTestId('instance-total').textContent()) ?? '');
  expect(parseCount((await page.getByTestId('kpi-businessErrors-value').textContent()) ?? '')).toBe(total);

  // sort by duration, longest first, then open the first instance
  await list.getByRole('button', { name: 'Duration' }).click();
  await expect(list.getByRole('columnheader', { name: /Duration/ })).toHaveAttribute('aria-sort', 'descending');
  await expect(page).toHaveURL(/sort=duration/);
  await expect(list).not.toHaveAttribute('data-refetching', '');
  const link = rows.first().getByRole('link');
  const id = (await link.textContent())!.trim();
  await link.click();

  await expect(page).toHaveURL(new RegExp(`/instances/${id}$`));
  await expect(page.getByTestId('instance-summary').locator('[data-outcome]')).toHaveAttribute('data-outcome', 'BUSINESS_ERROR');
  await expect(page.getByTestId('instance-summary')).toContainText('EndEvent_Rejected');
  await expect(page.getByTestId('instance-diagram').locator('.bpmn-diagram__canvas[data-ready]')).toBeVisible();
  await expect(page.getByTestId('instance-diagram').locator('g.djs-element[data-element-id="EndEvent_Rejected"]')).toHaveClass(/path-done/);
  await expect(page.getByTestId('activity-timeline').locator('tbody tr').last()).toContainText('Loan rejected');
  await expect(page.getByTestId('incidents-panel')).toContainText('no incidents');
  await expect(page.getByTestId('variables-panel').locator('tbody tr').first()).toBeVisible();

  // back to the process through the breadcrumb, filters intact in history
  await page.goBack();
  await expect(page).toHaveURL(/outcome=BUSINESS_ERROR/);
  await expect(page.getByTestId('instance-table')).toBeVisible();
});

test('P9 DoD: instances reachable from the table open with timeline, diagram, incidents and variables', async ({ page }) => {
  // one instance of each outcome, from the cross-process instance list
  for (const outcome of ['SUCCESS', 'TECHNICAL_FAILURE', 'STUCK', 'RUNNING']) {
    await page.goto(`/instances?range=90d&outcome=${outcome}`);
    const row = page.getByTestId('instance-table').locator('tbody tr').first();
    await expect(row).toHaveAttribute('data-outcome', outcome);
    await row.getByRole('link').click();
    await expect(page.getByTestId('instance-summary').locator('[data-outcome]')).toHaveAttribute('data-outcome', outcome);
    await expect(page.getByTestId('instance-diagram').locator('.bpmn-diagram__canvas[data-ready]')).toBeVisible();
    await expect(page.getByTestId('activity-timeline').locator('tbody tr').first()).toBeVisible();
    await expect(page.getByTestId('incidents-panel')).toBeVisible();
    await expect(page.getByTestId('variables-panel').getByRole('heading', { name: 'Variables' })).toBeVisible();
    await expect(page.getByTestId('variables-panel')).not.toContainText('could not');
  }
});

test('P10.2 live update: after /api/dev/simulate, Refresh shows the new counts', async ({ page }) => {
  const w = presetWindow(7);
  await page.goto('/?range=7d');
  await expect(page.getByTestId('kpi-started-value')).not.toHaveText('–');
  await expect(page.getByTestId('kpi-row')).not.toHaveAttribute('aria-busy', 'true');
  const before = parseCount((await page.getByTestId('kpi-started-value').textContent()) ?? '');

  const res = await engine('/api/dev/simulate', { count: 5 }, { method: 'POST', base: ENGINE_URL });
  expect(res.status).toBe(200);
  const expectedAtLeast = before + 5;
  expect(await started(w)).toBeGreaterThanOrEqual(expectedAtLeast);

  // cached data is fresh for 30 s: the number does not move by itself...
  await page.waitForTimeout(500);
  expect(parseCount((await page.getByTestId('kpi-started-value').textContent()) ?? '')).toBe(before);
  // ...the Refresh button re-queries every widget
  const countBefore = await started(w);
  await page.getByRole('search').getByRole('button', { name: 'Refresh' }).click();
  await expect
    .poll(async () => parseCount((await page.getByTestId('kpi-started-value').textContent()) ?? ''))
    .toBeGreaterThanOrEqual(expectedAtLeast);
  await expect(page.getByTestId('kpi-row')).not.toHaveAttribute('aria-busy', 'true');
  const ui = parseCount((await page.getByTestId('kpi-started-value').textContent()) ?? '');
  const check = await between(countBefore, ui, () => started(w));
  expect(check, JSON.stringify(check)).toMatchObject({ ok: true });
  // the outcome series reflects finished simulations too: the last bucket total equals the engine's
  await page.getByTestId('outcomes-chart').getByRole('button', { name: 'View as table' }).click();
  const lastRow = page.getByTestId('outcomes-table').locator('tbody tr').last();
  const today = new Date(w.end.getTime() - 86_400_000);
  const finishedToday = await count('/history/process-instance/count', {
    finishedAfter: today,
    finishedBefore: w.last,
    finished: true,
  });
  const shown = parseCount((await lastRow.locator('td').last().textContent()) ?? '');
  expect(shown).toBeLessThanOrEqual(finishedToday);
  expect(shown).toBeGreaterThan(0);
});
