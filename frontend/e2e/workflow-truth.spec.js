import { expect, test } from '@playwright/test';

async function openNav(page, group, link) {
  const navigation = page.getByRole('navigation');
  const toggle = navigation.getByRole('button', { name: group });
  if ((await toggle.getAttribute('aria-expanded')) === 'false') {
    await toggle.click();
  }
  await navigation.getByRole('link', { name: link }).click();
}

function pktInput(dayOffset, hour, minute = 0) {
  const pad = (value) => String(value).padStart(2, '0');
  const nowPkt = new Date(Date.now() + 5 * 60 * 60 * 1000);
  const day = new Date(
    Date.UTC(nowPkt.getUTCFullYear(), nowPkt.getUTCMonth(), nowPkt.getUTCDate() + dayOffset),
  );
  return `${day.getUTCFullYear()}-${pad(day.getUTCMonth() + 1)}-${pad(day.getUTCDate())}T${pad(hour)}:${pad(minute)}`;
}

function addMinutes(value, minutes) {
  const [datePart, timePart] = value.split('T');
  const [year, month, day] = datePart.split('-').map(Number);
  const [hours, mins] = timePart.split(':').map(Number);
  const total = hours * 60 + mins + minutes;
  const dayShift = Math.floor(total / (24 * 60));
  const remainder = ((total % (24 * 60)) + 24 * 60) % (24 * 60);
  const date = new Date(Date.UTC(year, month - 1, day + dayShift));
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}T${pad(Math.floor(remainder / 60))}:${pad(remainder % 60)}`;
}

test('work order to completion follows one live assignment story', async ({ page }) => {
  test.setTimeout(240_000);
  const stamp = Date.now();
  const workOrderTitle = `Truth check ${stamp}`;

  await page.goto('/login');
  await page.getByLabel('Email').fill('admin@aeris.example');
  await page.getByLabel('Password').fill('ChangeMe-12345');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Operations overview' })).toBeVisible();

  // 1. Create a work order with one task and watch the inline assignment check.
  await openNav(page, 'MAINTENANCE', 'Work Orders');
  await page.getByRole('button', { name: 'New work order' }).click();
  let dialog = page.getByRole('dialog', { name: 'New work order' });
  await dialog.getByLabel('Client').selectOption({ label: 'Northstar Aviation' });
  await dialog.getByLabel('Aircraft').selectOption({ label: 'PK-ABC · ATR 72-600' });
  await dialog.getByLabel('Title').fill(workOrderTitle);
  await dialog.getByRole('button', { name: 'Add task' }).click();
  const card = dialog.locator('.task-draft-card').first();
  await card.getByLabel('Task title').fill('First visit');
  await card.getByLabel('Duration (minutes)').fill('60');
  await card.getByLabel('Window start').fill(pktInput(2, 10));
  await card.getByLabel('Window end').fill(pktInput(2, 12));
  await card.getByLabel('Qualification 1').selectOption('General');
  await card.getByLabel('Requires a maintenance bay').check();
  await expect(card.getByText('Feasible')).toBeVisible({ timeout: 15_000 });
  await dialog.getByRole('button', { name: 'Create work order' }).click();

  await expect(page.getByRole('heading', { name: workOrderTitle })).toBeVisible();
  await expect(page.getByText(/1 task not scheduled yet/)).toBeVisible();
  await page.getByRole('button', { name: 'Open work order' }).click();
  await expect(page.getByRole('link', { name: 'Generate proposal' })).toBeVisible();
  await expect(page.getByText(/1 task still open/)).toBeVisible();
  await expect(page.getByText(/1 task not scheduled yet/)).toBeVisible();

  // 2. Schedule the task through the work-order deep link, reviewing the proposal first.
  await page.getByRole('link', { name: 'Schedule task' }).click();
  await expect(page).toHaveURL(/\/scheduling\?task=[a-f0-9]{24}&assign=1/);
  dialog = page.getByRole('dialog', { name: 'Schedule task' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Start')).toHaveValue(pktInput(2, 10));
  await expect(dialog.getByLabel('End')).toHaveValue(pktInput(2, 11));
  await expect(dialog.getByRole('checkbox', { name: /Ayesha Khan/ })).toBeChecked();
  await dialog.getByRole('button', { name: 'Review proposed schedule' }).click();
  const proposalDialog = page.getByRole('dialog', { name: 'Proposed schedule' });
  await expect(proposalDialog).toBeVisible();
  await proposalDialog.getByRole('button', { name: 'Approve schedule' }).click();
  await expect(page.getByText(/T-01 scheduled for/)).toBeVisible();
  await expect(page).not.toHaveURL(/assign=1/);

  await openNav(page, 'MAINTENANCE', 'Work Orders');
  const strip = () =>
    page.locator('.flight-strip').filter({ hasText: workOrderTitle }).first();
  await expect(strip().locator('.strip-time')).toHaveText('1/1 booked');
  await expect(strip().locator('.strip-status')).toContainText('Scheduled');
  await strip().click();
  await page.getByText('First visit').first().click();
  await expect(page.getByText('Booked slot')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Reschedule' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to tasks' }).click();

  // 3. Add a second task, generate a CSP proposal from the work order, inspect and approve it.
  await page.getByRole('button', { name: 'Add task' }).click();
  dialog = page.getByRole('dialog', { name: 'Add task' });
  await dialog.getByLabel('Task title').fill('Second check');
  await dialog.getByLabel('Qualification 1').selectOption('General');
  await dialog.getByRole('button', { name: 'Add task' }).click();
  await expect(page.getByText(/T-02 created\./)).toBeVisible();
  await page.getByRole('link', { name: 'Generate proposal' }).click();
  dialog = page.getByRole('dialog', { name: 'Generate proposal' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: new RegExp(workOrderTitle) })).toBeChecked();
  await dialog.getByRole('button', { name: 'Generate proposal' }).click();

  const firstRow = page.locator('table.data-table tbody tr').first();
  await expect(firstRow).toBeVisible({ timeout: 45_000 });
  await firstRow.getByRole('button', { name: 'View' }).click();
  let detail = page.getByRole('dialog');
  await expect(detail.getByText(/Second check/)).toBeVisible();
  await expect(detail.getByText('T-02').first()).toBeVisible();
  await expect(detail.getByText(/Ayesha Khan|Bilal Ahmed/).first()).toBeVisible();
  await detail.getByRole('button', { name: 'Approve proposal' }).click();
  await detail.getByRole('button', { name: 'Confirm approve' }).click();
  await expect(page.getByText(/approved — \d+ bookings? (is|are) live/)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Assign staff' }).click();
  await expect(
    page.locator('.capsule').filter({ hasText: 'Second check' }).first(),
  ).toBeVisible();

  // Cancel the second task so the first one can complete the job.
  await openNav(page, 'MAINTENANCE', 'Work Orders');
  await strip().click();
  await page.getByText('Second check').first().click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Confirm cancel' }).click();
  await expect(page.getByText('Cancelled').first()).toBeVisible();

  // 4. Reschedule from the task popup: a 30-minute end is blocked, a valid slot saves.
  await openNav(page, 'MAINTENANCE', 'Scheduling');
  await page
    .locator('.capsule')
    .filter({ hasText: 'First visit' })
    .first()
    .locator('.capsule-task-button')
    .click();
  const popup = page.getByRole('dialog');
  await popup.getByRole('button', { name: 'Reschedule' }).click();
  dialog = page.getByRole('dialog', { name: 'Confirm reschedule' });
  await expect(dialog).toBeVisible();
  const startValue = await dialog.getByLabel('Start').inputValue();
  await dialog.getByLabel('End').fill(addMinutes(startValue, 30));
  await expect(dialog.getByText('The slot must be exactly 60 minutes long.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Confirm move' })).toBeDisabled();
  await dialog.getByLabel('Start').fill(pktInput(2, 11));
  await dialog.getByLabel('End').fill(pktInput(2, 12));
  await dialog.getByRole('button', { name: 'Confirm move' }).click();
  await expect(page.getByText(/T-01 moved to/)).toBeVisible();

  // Start work, update progress, complete the task and close the work order.
  await openNav(page, 'MAINTENANCE', 'Work Orders');
  await strip().click();
  await page.getByText('First visit').first().click();
  await page.getByRole('button', { name: 'Start work' }).click();
  await expect(page.getByText('In progress').first()).toBeVisible();
  await page.getByLabel('Progress percent').fill('40');
  await page.getByRole('button', { name: 'Update progress' }).click();
  await expect(page.getByText('40%').first()).toBeVisible();
  await page.getByRole('button', { name: 'Complete task' }).click();
  await page.getByRole('button', { name: 'Back to tasks' }).click();
  await expect(page.getByText('In progress').first()).toBeVisible();
  await page.getByRole('button', { name: 'Complete work order' }).click();
  await expect(page.locator('.page-head .tag').first()).toContainText('Completed');

  // 5. Activity feed lists the sequence; the queue has no stale conflict for this work order.
  await page.getByRole('tab', { name: 'Activity' }).click();
  for (const label of [
    'Work order created',
    'Work order opened',
    'T-01 created',
    'Schedule approved',
    'Schedule rescheduled',
    'T-01 started',
    'T-01 progress 40%',
    'T-01 completed',
    'Work order completed',
  ]) {
    await expect(page.getByRole('cell', { name: label, exact: true }).first()).toBeVisible();
  }
  await page.goto('/queue');
  await expect(page.getByRole('heading', { name: 'Queue' })).toBeVisible();
  await expect(
    page.locator('.queue-item').filter({ hasText: /Schedule WO-0001 \// }),
  ).toHaveCount(0);
});
