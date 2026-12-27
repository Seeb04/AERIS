import { expect, test } from '@playwright/test';

async function signInAsViewer(page) {
  await page.goto('/login');
  await page.getByLabel('Email').fill('aeris.demo@aeris.test');
  await page.getByLabel('Password').fill('aeris.demo.test');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Operations overview' })).toBeVisible();
}

test('the read-only viewer browses every workspace area with no edit controls', async ({ page }) => {
  await signInAsViewer(page);

  const nav = page.getByRole('navigation');
  for (const label of ['Dashboard', 'Queue', 'Work Orders', 'Scheduling', 'Administration']) {
    await expect(nav.getByRole('link', { name: label })).toBeVisible();
  }
  await nav.getByRole('button', { name: 'Management' }).click();
  await expect(nav.getByRole('link', { name: 'Clients & Aircraft' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Inventory' })).toBeVisible();
  await nav.getByRole('button', { name: 'Finance & Insights' }).click();
  await expect(nav.getByRole('link', { name: 'Finance' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Reports' })).toBeVisible();

  await page.goto('/clients');
  await expect(page.getByRole('heading', { name: 'Clients & aircraft' })).toBeVisible();
  await expect(page.getByText('Northstar Aviation').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Register client' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Register aircraft' })).toHaveCount(0);

  await page.goto('/resources');
  await expect(page.getByRole('heading', { name: 'Resources' })).toBeVisible();
  await expect(page.getByText('Ayesha Khan').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add resource' })).toHaveCount(0);

  await page.goto('/inventory');
  await expect(page.getByRole('heading', { name: 'Inventory' })).toBeVisible();
  await expect(page.getByText('Seal Kit B').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'New part' })).toHaveCount(0);

  await page.goto('/work-orders');
  await expect(page.getByRole('heading', { name: 'Work orders' })).toBeVisible();
  await expect(page.getByText('WO-1001').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'New work order' })).toHaveCount(0);

  await page.goto('/finance');
  await expect(page.getByRole('heading', { name: 'Finance' })).toBeVisible();
  await expect(page.getByText('INV-1001').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'New invoice' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Issue' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Payment' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'PDF' }).first()).toBeVisible();

  await page.goto('/scheduling');
  await expect(page.getByRole('heading', { name: 'Scheduling' })).toBeVisible();
  await expect(page.getByText('Schedule calendar')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Generate proposal' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Schedule…' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Proposals' }).click();
  await expect(page.getByText(/SCH-/).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Reject' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Approved' }).click();
  await expect(page.getByRole('button', { name: 'Request repair' })).toHaveCount(0);

  await page.goto('/administration');
  await expect(page.getByRole('heading', { name: 'Administration' })).toBeVisible();
  await expect(page.getByText('Sana Malik').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add staff' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Reset password' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Disable' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Reference Data' }).click();
  await expect(page.getByText('Viewer (read-only)').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Activity History' }).click();
  await expect(page.getByText(/auth\.login|staff accounts|Administration/i).first()).toBeVisible();

  await page.goto('/account');
  await expect(page.getByRole('heading', { name: 'My account' })).toBeVisible();
  await expect(page.getByText('Viewer (read-only)').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Change email' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Change password' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Request role change' })).toHaveCount(0);
});

test('the server rejects writes from the viewer even when called directly', async ({ page }) => {
  await signInAsViewer(page);

  const result = await page.evaluate(async () => {
    const csrfResponse = await fetch('/api/v1/auth/csrf');
    const { data } = await csrfResponse.json();
    const headers = { 'content-type': 'application/json', 'x-csrf-token': data.token };

    const client = await fetch('/api/v1/clients', {
      method: 'POST',
      headers,
      body: JSON.stringify({ type: 'organization', displayName: 'Viewer Blocked Client' }),
    });
    const clientBody = await client.json();

    const part = await fetch('/api/v1/parts', {
      method: 'POST',
      headers,
      body: JSON.stringify({ sku: 'VIEWER-1', name: 'Blocked part' }),
    });
    const partBody = await part.json();

    const proposal = await fetch('/api/v1/schedules/proposals', {
      method: 'POST',
      headers,
      body: JSON.stringify({ workOrderIds: [] }),
    });

    const password = await fetch('/api/v1/auth/password', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        currentPassword: 'aeris.demo.test',
        newPassword: 'Another-Password-123',
      }),
    });

    const read = await fetch('/api/v1/users');
    const readBody = await read.json();

    return {
      writeStatuses: [client.status, part.status, proposal.status, password.status],
      writeCodes: [clientBody.error?.code, partBody.error?.code],
      readStatus: read.status,
      userCount: readBody.data?.length ?? 0,
    };
  });

  expect(result.writeStatuses).toEqual([403, 403, 403, 403]);
  expect(result.writeCodes).toEqual(['FORBIDDEN', 'FORBIDDEN']);
  expect(result.readStatus).toBe(200);
  expect(result.userCount).toBeGreaterThan(0);
});
