/**
 * P9.I1: start an order with forceOutcome=paymentFailure via REST, drive its async job to an incident
 * (the job executor is off in the seed profile), then open /instances/:id and see the incident on
 * Charge payment. Leaves one STUCK instance behind, as a real payment failure would.
 */
import { expect, test } from '@playwright/test';
import { engine } from './support/engine';

interface Job {
  id: string;
  retries: number;
}

async function startPaymentFailure(): Promise<string> {
  const { body } = await engine<{ id: string; ended: boolean }>(
    '/process-definition/key/order-fulfillment/start',
    {},
    {
      method: 'POST',
      body: {
        businessKey: `E2E-PAYFAIL-${Date.now()}`,
        variables: { forceOutcome: { value: 'paymentFailure', type: 'String' } },
      },
    },
  );
  expect(body.ended).toBe(false);
  return body.id;
}

async function driveToIncident(processInstanceId: string) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const incidents = (await engine<unknown[]>('/incident', { processInstanceId })).body;
    if (incidents.length > 0) return incidents;
    const jobs = (await engine<Job[]>('/job', { processInstanceId })).body;
    expect(jobs.length, 'the async job before Charge payment').toBeGreaterThan(0);
    for (const job of jobs.filter((j) => j.retries > 0)) {
      // a failing execution answers 500: expected, it decrements the retries
      const res = await engine(`/job/${job.id}/execute`, {}, { method: 'POST', allowError: true });
      expect([204, 500]).toContain(res.status);
    }
  }
  throw new Error('no incident after executing the job');
}

test('P9.I1 a payment failure shows its incident on Charge payment', async ({ page }) => {
  const id = await startPaymentFailure();
  const incidents = await driveToIncident(id);
  expect(incidents).toHaveLength(1);

  await page.goto(`/instances/${id}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(id);

  const summary = page.getByTestId('instance-summary');
  await expect(summary.locator('[data-outcome]')).toHaveAttribute('data-outcome', 'STUCK');
  await expect(summary).toContainText('Order fulfillment, version');
  await expect(summary).toContainText('E2E-PAYFAIL-');

  const panel = page.getByTestId('incidents-panel');
  const incident = panel.locator('.incident');
  await expect(incident).toHaveCount(1);
  await expect(incident).toHaveAttribute('data-state', 'open');
  await expect(incident).toContainText('Open');
  await expect(incident).toContainText('failedJob');
  await expect(incident).toContainText('at Task_ChargePayment');

  // Charge payment is async-before: its failing job rolls back before the activity starts, so history
  // has no activity instance for it. The timeline lists what ran, up to the gateway in front of it.
  const timeline = page.getByTestId('activity-timeline');
  await expect(timeline.locator('tbody tr th')).toHaveText(['Order received', 'Check stock', 'In stock?']);
  await expect(timeline.locator('tbody tr', { hasText: 'Charge payment' })).toHaveCount(0);

  // the diagram marks the failing activity and the executed path
  const diagram = page.getByTestId('instance-diagram');
  await expect(diagram.locator('.bpmn-diagram__canvas[data-ready]')).toBeVisible();
  await expect(diagram.locator('g.djs-element[data-element-id="Task_ChargePayment"]')).toHaveClass(/path-failed/);
  await expect(diagram.locator('g.djs-element[data-element-id="Task_CheckStock"]')).toHaveClass(/path-done/);
  await expect(diagram.locator('g.djs-element[data-element-id="Task_ShipOrder"]')).not.toHaveClass(/path-(done|active)/);

  await expect(page.getByTestId('variables-panel')).toContainText('forceOutcome');
  await expect(page.getByTestId('variables-panel')).toContainText('paymentFailure');
  await expect(page.getByTestId('cockpit-link')).toHaveAttribute('href', new RegExp(`/process-instance/${id}$`));
});

test('an unknown instance id shows the not-found page', async ({ page }) => {
  await page.goto('/instances/00000000-0000-0000-0000-000000000000');
  await expect(page.getByTestId('not-found')).toContainText('No historic process instance');
});
