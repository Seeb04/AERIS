import { expect, test } from '@playwright/test';

async function openNav(page, group, link) {
  const navigation = page.getByRole('navigation');
  const toggle = navigation.getByRole('button', { name: group });
  if ((await toggle.getAttribute('aria-expanded')) === 'false') {
    await toggle.click();
  }
  await navigation.getByRole('link', { name: link }).click();
}

// Facility-time (Asia/Karachi, UTC+05:00) inputs for datetime-local fields.
function pktInput(dayOffset, hour, minute = 0) {
  const pad = (value) => String(value).padStart(2, '0');
  const nowPkt = new Date(Date.now() + 5 * 60 * 60 * 1000);
  const day = new Date(
    Date.UTC(nowPkt.getUTCFullYear(), nowPkt.getUTCMonth(), nowPkt.getUTCDate() + dayOffset),
  );
  return `${day.getUTCFullYear()}-${pad(day.getUTCMonth() + 1)}-${pad(day.getUTCDate())}T${pad(hour)}:${pad(minute)}`;
}

function pktDayKey(dayOffset) {
  return pktInput(dayOffset, 0).slice(0, 10);
}

test('login to reports through the complete maintenance workflow', async ({ page }) => {
  const stamp = Date.now();
  const clientName = `E2E Client ${stamp}`;
  const registration = `PK-E${String(stamp).slice(-4)}`;
  const workOrderTitle = `E2E Inspection ${stamp}`;
  const taskTitle = `E2E Task ${stamp}`;

  await page.goto('/login');
  await page.getByLabel('Email').fill('admin@aeris.example');
  await page.getByLabel('Password').fill('ChangeMe-12345');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Operations overview' })).toBeVisible();

  // Client and aircraft
  await openNav(page, 'MANAGEMENT', 'Clients & Aircraft');
  await page.getByRole('button', { name: 'Register client' }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Display name').fill(clientName);
  await dialog.getByRole('button', { name: 'Register client' }).click();
  await expect(page.getByText(clientName).first()).toBeVisible();

  await page.getByRole('button', { name: 'Register aircraft' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Client').selectOption({ label: clientName });
  await dialog.getByLabel('Registration').fill(registration);
  await dialog.getByLabel('Manufacturer').fill('ATR');
  await dialog.getByLabel('Model').fill('ATR 72-600');
  await dialog.getByRole('button', { name: 'Register aircraft' }).click();
  await page.getByRole('tab', { name: 'Aircraft' }).click();
  await expect(page.getByText(registration)).toBeVisible();

  // Work order with one task and a part requirement
  await openNav(page, 'MAINTENANCE', 'Work Orders');
  await page.getByRole('button', { name: 'New work order' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Client').selectOption({ label: clientName });
  await dialog.getByLabel('Aircraft').selectOption({ label: `${registration} · ATR 72-600` });
  await dialog.getByLabel('Title').fill(workOrderTitle);
  await dialog.getByRole('button', { name: 'Add task' }).click();
  const taskCard = dialog.locator('.task-draft-card').first();
  await taskCard.getByLabel('Task title').fill(taskTitle);
  await taskCard.getByLabel('Duration (minutes)').fill('60');
  await taskCard.getByLabel('Qualification 1').selectOption('General');
  await taskCard.getByRole('button', { name: 'Add part' }).click();
  const partSelect = taskCard.getByLabel('Part 1', { exact: true });
  const partValue = await partSelect
    .locator('option')
    .filter({ hasText: 'P-118' })
    .getAttribute('value');
  await partSelect.selectOption(partValue);
  await expect(taskCard.getByLabel('Task title')).toHaveValue(taskTitle);
  await dialog.getByRole('button', { name: 'Create work order' }).click();

  await expect(page.getByRole('heading', { name: workOrderTitle })).toBeVisible();
  await expect(page.getByText(taskTitle)).toBeVisible();
  await page.getByRole('button', { name: 'Open work order' }).click();

  // Schedule proposal and approval
  await openNav(page, 'MAINTENANCE', 'Scheduling');
  await page.getByRole('button', { name: 'Generate proposal' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: new RegExp(workOrderTitle) }).check();
  await dialog.getByRole('button', { name: 'Generate proposal' }).click();
  await expect(page.getByRole('button', { name: 'Approve' }).first()).toBeVisible({
    timeout: 45_000,
  });
  await page.getByRole('button', { name: 'Approve' }).first().click();
  await page.getByRole('button', { name: 'Confirm approve' }).first().click();
  await expect(page.getByText(/approved — \d+ bookings? (is|are) live/)).toBeVisible();

  await page.getByRole('tab', { name: 'Assign staff' }).click();
  await expect(page.getByText('Schedule calendar')).toBeVisible();
  await expect(page.locator('.calendar-day')).toHaveCount(7);
  await page.getByRole('button', { name: '3 days' }).click();
  await expect(page.locator('.calendar-day')).toHaveCount(3);
  await page.getByRole('button', { name: '30 days' }).click();
  await expect(page.locator('.month-cell')).toHaveCount(30);

  await page.getByRole('tab', { name: 'Approved' }).click();
  await expect(page.getByText('Request repair').first()).toBeVisible();

  // Start the task, issue its reserved part before completion, then finish the job
  await openNav(page, 'MAINTENANCE', 'Work Orders');
  await page.getByText(workOrderTitle).first().click();
  await page.getByText(taskTitle).first().click();
  await page.getByRole('button', { name: 'Start work' }).click();
  await expect(page.getByText('In progress').first()).toBeVisible();

  await openNav(page, 'MANAGEMENT', 'Inventory');
  await page.getByRole('tab', { name: 'Demand & Reservations' }).click();
  const demandRow = page.getByRole('row').filter({ hasText: 'P-118' });
  await demandRow.getByRole('button', { name: 'Issue' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Issue parts' }).click();

  await openNav(page, 'MAINTENANCE', 'Work Orders');
  await page.getByText(workOrderTitle).first().click();
  await page.getByText(taskTitle).first().click();
  await page.getByRole('button', { name: 'Complete task' }).click();
  await page.getByRole('button', { name: 'Back to tasks' }).click();
  await page.getByRole('button', { name: 'Complete work order' }).click();
  await expect(page.getByText('Completed').first()).toBeVisible();

  // Invoice and payment
  await openNav(page, 'FINANCE & INSIGHTS', 'Finance');
  await page.getByRole('button', { name: 'New invoice' }).click();
  dialog = page.getByRole('dialog');
  const orderSelect = dialog.getByLabel('Completed work order');
  const orderValue = await orderSelect
    .locator('option')
    .filter({ hasText: workOrderTitle })
    .getAttribute('value');
  await orderSelect.selectOption(orderValue);
  await expect(dialog.getByLabel('Line 1 description')).toHaveValue(
    'Hydraulic Filter (P-118)',
  );
  await dialog.getByLabel('Line 1 description').fill('E2E inspection labor');
  await dialog.getByLabel('Line 1 rate').fill('5000');
  await dialog.getByRole('button', { name: 'Save draft' }).click();

  const invoiceRow = page
    .getByRole('row')
    .filter({ hasText: clientName })
    .filter({ hasText: 'INV-' });
  await invoiceRow.getByRole('button', { name: 'Issue' }).click();
  await expect(invoiceRow.getByText('Unpaid')).toBeVisible();
  await invoiceRow.getByRole('button', { name: 'Payment' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Record payment' }).click();
  await expect(invoiceRow.getByText('Paid')).toBeVisible();

  const downloadPromise = page.waitForEvent('download');
  await invoiceRow.getByRole('link', { name: 'PDF' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toContain('INV-');

  await invoiceRow.getByRole('link', { name: /INV-/ }).click();
  await page.waitForURL(/\/finance\/invoices\/[a-f0-9]{24}$/);
  await expect(page.getByRole('heading', { name: /INV-/ })).toBeVisible();
  await expect(page.getByText('E2E inspection labor')).toBeVisible();
  await expect(page.getByText('Payment history')).toBeVisible();
  await page.reload();
  await expect(page.getByText('E2E inspection labor')).toBeVisible();

  // Reports reflect the invoice and client
  await openNav(page, 'FINANCE & INSIGHTS', 'Reports');
  await expect(page.getByText(clientName).first()).toBeVisible();
  await expect(page.getByText('PKR 5,000').first()).toBeVisible();
  const reportInvoice = page
    .getByRole('row')
    .filter({ hasText: clientName })
    .filter({ hasText: 'INV-' });
  await expect(reportInvoice.getByRole('link', { name: 'PDF' })).toBeVisible();

  await page.getByRole('button', { name: 'Inventory' }).click();
  await expect(page.getByText('Historical stock at period end')).toBeVisible();
  await expect(page.getByText('On hand then')).toBeVisible();

  // Archive the demo client after the cash workflow is complete
  await openNav(page, 'MANAGEMENT', 'Clients & Aircraft');
  const clientRow = page.getByRole('row').filter({ hasText: clientName });
  await clientRow.getByRole('button', { name: 'Archive' }).click();
  const archiveDialog = page.getByRole('dialog');
  await expect(archiveDialog.getByRole('heading', { name: 'Archive client' })).toBeVisible();
  await archiveDialog.getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByRole('row').filter({ hasText: clientName })).toHaveCount(0);
});

test('creates a manual technician assignment proposal from Resources', async ({ page }) => {  await page.goto('/login');
  await page.getByLabel('Email').fill('admin@aeris.example');
  await page.getByLabel('Password').fill('ChangeMe-12345');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Operations overview' })).toBeVisible();

  await openNav(page, 'MANAGEMENT', 'Resources');
  await page.getByRole('link', { name: 'Ayesha Khan' }).first().click();
  await expect(page).toHaveURL(/\/resources\/[a-f0-9]{24}$/);
  await expect(page.getByRole('heading', { name: 'Ayesha Khan' })).toBeVisible();
  await expect(page.getByText('Availability calendar')).toBeVisible();
  await page.getByLabel('Calendar date').fill(pktDayKey(1));
  await expect(page.getByText(/WO-1001/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Assign to task' }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Candidate preview' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).first().click();
  await page.getByRole('button', { name: '← All resources' }).click();

  const calendarRow = page.getByRole('row').filter({ hasText: 'Ayesha Khan' });
  await calendarRow.getByRole('button', { name: 'Calendar' }).click();
  const calendarDialog = page.getByRole('dialog');
  await calendarDialog.getByLabel('Calendar date').fill(pktDayKey(1));
  await expect(calendarDialog.getByText(/T-03/)).toBeVisible();
  await expect(calendarDialog.getByText(/WO-1001/)).toBeVisible();
  await calendarDialog.getByRole('button', { name: 'Close' }).first().click();

  await page.getByLabel('Window start').fill(pktInput(1, 9));
  await page.getByLabel('Window end').fill(pktInput(1, 11));

  const row = page.getByRole('row').filter({ hasText: 'Ayesha Khan' });
  await expect(row.getByRole('button', { name: 'Preview' })).toBeVisible();
  await row.getByRole('button', { name: 'Preview' }).click();

  let dialog = page.getByRole('dialog');
  const taskSelect = dialog.getByLabel('Pending task');
  await expect(
    taskSelect.locator('option').filter({ hasText: 'T-02' }),
  ).toHaveCount(0);
  const taskValue = await taskSelect
    .locator('option')
    .filter({ hasText: 'T-04' })
    .getAttribute('value');
  await taskSelect.selectOption(taskValue);
  await dialog.getByLabel('Activity category').selectOption({ label: 'Inspection · General' });
  await dialog.getByRole('button', { name: 'Save proposal' }).click();

  await expect(page.getByText(/Proposal saved for Ayesha Khan/)).toBeVisible();

  await openNav(page, 'MAINTENANCE', 'Scheduling');
  await page.getByRole('tab', { name: 'Proposals' }).click();
  await expect(page.getByText('Manual')).toBeVisible();
});

test('technician sees and completes an assigned task', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('tech@aeris.example');
  await page.getByLabel('Password').fill('ChangeMe-12345');
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page.getByRole('heading', { name: 'My tasks' })).toBeVisible();
  await expect(page.getByText(/Final review/)).toBeVisible();

  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByRole('button', { name: 'Complete' })).toBeVisible();
  await page.getByRole('button', { name: 'Complete' }).click();
  await expect(page.getByText('No tasks assigned')).toBeVisible();

  await openNav(page, 'MANAGEMENT', 'Inventory');
  await expect(page.getByRole('heading', { name: 'Inventory' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New part' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Receive' })).toHaveCount(0);
});

test('inventory/finance staff land in finance without maintenance routes', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('finance@aeris.example');
  await page.getByLabel('Password').fill('ChangeMe-12345');
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page.getByRole('heading', { name: 'Finance', exact: true })).toBeVisible();

  const navigation = page.getByRole('navigation');
  await expect(navigation.getByRole('link', { name: 'Finance' })).toBeVisible();
  await expect(navigation.getByRole('link', { name: 'Dashboard' })).toHaveCount(0);
  await expect(navigation.getByRole('link', { name: 'Scheduling' })).toHaveCount(0);
  await expect(navigation.getByRole('link', { name: 'Administration' })).toHaveCount(0);

  await page.goto('/scheduling');
  await expect(page.getByText('Access denied')).toBeVisible();

  await page.goto('/inventory');
  await expect(page.getByRole('heading', { name: 'Inventory' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New part' })).toBeVisible();
});

test('work orders and tasks are record-addressable', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('admin@aeris.example');
  await page.getByLabel('Password').fill('ChangeMe-12345');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Operations overview' })).toBeVisible();

  await openNav(page, 'MAINTENANCE', 'Work Orders');
  const workOrderStrip = page.locator('.flight-strip').filter({ hasText: 'WO-1001' });
  await expect(workOrderStrip.locator('.strip-alert')).toContainText(/tasks? not scheduled/);
  await page.locator('.flight-strip').first().click();
  await page.waitForURL(/\/work-orders\/[a-f0-9]{24}$/);
  const workOrderUrl = page.url();
  await page.reload();
  await expect(page.getByText('Maintenance tasks')).toBeVisible();

  const task = page.locator('.task-row').first();
  const taskHref = await task.getAttribute('href');
  await task.click();
  await page.waitForURL(new RegExp(`${taskHref}$`));
  await page.reload();
  await expect(page.getByText('Task information')).toBeVisible();

  await page.goto(workOrderUrl);
  await expect(page.getByText('Maintenance tasks')).toBeVisible();

  await openNav(page, 'MANAGEMENT', 'Clients & Aircraft');
  await page.getByRole('button', { name: 'Northstar Aviation' }).first().click();
  await page.getByRole('button', { name: 'PK-ABC' }).first().click();
  await page.getByRole('link', { name: 'View work order' }).first().click();
  await page.waitForURL(/\/work-orders\/[a-f0-9]{24}$/);
  await expect(page.getByText('Maintenance tasks')).toBeVisible();
});

test('scheduling capsules open task and conflict detail popups', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('admin@aeris.example');
  await page.getByLabel('Password').fill('ChangeMe-12345');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Operations overview' })).toBeVisible();

  await openNav(page, 'MAINTENANCE', 'Scheduling');
  await expect(page.getByRole('tab', { name: 'Assign staff' })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  await page.locator('.calendar-head-button').first().click();
  let dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Day schedule')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).last().click();

  await page
    .locator('.capsule')
    .filter({ hasText: 'T-03' })
    .first()
    .locator('.capsule-task-button')
    .click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Scheduling state')).toBeVisible();
  await expect(dialog.getByText('Ayesha Khan')).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'Open work order' })).toHaveAttribute(
    'href',
    /\/work-orders\/[a-f0-9]{24}$/,
  );
  await dialog.getByRole('button', { name: 'Close' }).last().click();

  await page.getByRole('button', { name: /Electrical: 0 of 1 available/ }).first().click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByText('T-04 · conflict details')).toBeVisible();
  await expect(dialog.getByText('No feasible slot inside the requested window')).toBeVisible();
  await expect(dialog.getByText(/booked by WO-1002/).first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).last().click();

  await page.getByRole('tab', { name: 'Conflicts' }).click();
  const conflictAlert = page.locator('.alert-list .alert').filter({ hasText: 'T-04' }).first();
  await conflictAlert.getByRole('button', { name: 'Conflict details' }).click();
  await expect(page.getByRole('dialog').getByText('T-04 · conflict details')).toBeVisible();
});

test('staff accounts are record-addressable', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('admin@aeris.example');
  await page.getByLabel('Password').fill('ChangeMe-12345');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Operations overview' })).toBeVisible();

  await page.getByRole('link', { name: 'Administration' }).click();
  await page.getByRole('link', { name: 'Ayesha Khan' }).click();
  await page.waitForURL(/\/administration\/users\/[a-f0-9]{24}$/);
  await expect(page.getByRole('heading', { name: 'Ayesha Khan' })).toBeVisible();
  await expect(page.getByText('Staff overview')).toBeVisible();
  await expect(page.getByRole('link', { name: /TEC-01/ })).toBeVisible();

  await page.reload();
  await expect(page.getByText('Staff overview')).toBeVisible();

  await page.getByRole('button', { name: 'Edit account' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Edit staff account' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('Staff overview')).toBeVisible();
});

test('administrator self-edit and disable controls are blocked', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('admin@aeris.example');
  await page.getByLabel('Password').fill('ChangeMe-12345');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Operations overview' })).toBeVisible();

  await page.getByRole('link', { name: 'Administration' }).click();
  await expect(page.getByText('Current account')).toBeVisible();
  await page.getByRole('main').getByRole('link', { name: 'AERIS Administrator' }).click();
  await page.waitForURL(/\/administration\/users\/[a-f0-9]{24}$/);

  await expect(
    page.getByText('This is your signed-in administrator account'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit account' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Disable account' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Reset password' })).toBeVisible();

  await page.reload();
  await expect(
    page.getByText('This is your signed-in administrator account'),
  ).toBeVisible();
});

test('theme select switches themes and persists across reloads', async ({ page }) => {
  await page.goto('/login');

  const trigger = page.getByRole('button', { name: 'Theme' });
  await expect(trigger).toHaveText('Dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await trigger.click();
  await page.getByRole('option', { name: 'Dark mode (legacy)' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'legacy');
  await expect(trigger).toHaveText('Dark mode (legacy)');

  await page.reload();
  await expect(trigger).toHaveText('Dark mode (legacy)');

  await trigger.click();
  await page.getByRole('option', { name: 'Light', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(trigger).toHaveText('Light');

  await trigger.click();
  await page.getByRole('option', { name: 'Dark', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('manual scheduling uses drag, confirmation, and cancelling a dragged booking', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('admin@aeris.example');
  await page.getByLabel('Password').fill('ChangeMe-12345');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Operations overview' })).toBeVisible();

  await openNav(page, 'MAINTENANCE', 'Scheduling');
  await expect(page.getByRole('tab', { name: 'Assign staff' })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  await expect(page.getByText(/Pick an unscheduled task/)).toBeVisible();
  const manualTask = page.locator('.manual-task-item').first();
  await expect(manualTask).toBeVisible();
  await manualTask.evaluate((source, index) => {
    const dataTransfer = new DataTransfer();
    source.dispatchEvent(
      new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer }),
    );
    const target = document.querySelectorAll('.calendar-day')[index];
    target.dispatchEvent(
      new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer }),
    );
    target.dispatchEvent(
      new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }),
    );
  }, 0);

  let dialog = page.getByRole('dialog', { name: 'Schedule task' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/Schedule WO-/)).toBeVisible();
  await dialog.getByLabel('Start').fill(pktInput(1, 10));
  await dialog.getByLabel('End').fill(pktInput(1, 12));
  await expect(dialog.getByRole('checkbox', { name: /Ayesha Khan/ })).toBeChecked();
  await dialog.getByRole('button', { name: 'Review proposed schedule' }).click();
  dialog = page.getByRole('dialog', { name: 'Proposed schedule' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Approve schedule' }).click();
  await expect(page.getByText(/T-02 scheduled for/)).toBeVisible();

  const capsule = page.locator('.capsule.is-draggable').first();
  await expect(capsule).toBeVisible();
  await capsule.evaluate((source, index) => {
    const dataTransfer = new DataTransfer();
    source.dispatchEvent(
      new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer }),
    );
    const target = document.querySelectorAll('.calendar-day')[index];
    target.dispatchEvent(
      new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer }),
    );
    target.dispatchEvent(
      new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }),
    );
  }, 2);
  const moveDialog = page.getByRole('dialog');
  await expect(moveDialog.getByRole('heading', { name: 'Confirm reschedule' })).toBeVisible();
  await expect(moveDialog.getByText(/Move /)).toBeVisible();
  await moveDialog.getByRole('button', { name: 'Cancel' }).click();
});


test('a signup must verify its email before signing in', async ({ page }) => {
  const stamp = Date.now();
  const email = `e2e-signup-${stamp}@aeris.test`;

  await page.goto('/signup');
  await page.getByLabel('Full name').fill(`E2E Signup ${stamp}`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel(/Password \(at least/).fill('Long-Password-1');
  await page.getByLabel('Confirm password').fill('Long-Password-1');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('Long-Password-1');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText(/Verify your email address before signing in/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Resend verification email' })).toBeVisible();
});