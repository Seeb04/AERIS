import { expect, test } from '@playwright/test';

const PHONE = { width: 390, height: 844 };

async function signIn(page) {
  await page.goto('/login');
  await page.getByLabel('Email').fill('admin@aeris.example');
  await page.getByLabel('Password').fill('ChangeMe-12345');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Operations overview' })).toBeVisible();
}

async function expectNoPageOverflow(page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

test.describe('phone', () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true });

  test('drawer opens, navigates, closes and leaves no horizontal overflow', async ({ page }) => {
    await signIn(page);
    const menu = page.getByRole('button', { name: 'Open menu' });
    const drawer = page.locator('#app-sidebar');

    await expect(menu).toBeVisible();
    await expect(drawer).toBeHidden();
    await expectNoPageOverflow(page);

    await menu.click();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await expect(drawer).toBeVisible();
    await expect(page.locator('.sidebar-backdrop')).toBeVisible();

    await page.getByRole('navigation').getByRole('link', { name: 'Scheduling' }).click();
    await expect(page.getByRole('heading', { name: 'Scheduling' })).toBeVisible();
    await expect(drawer).toBeHidden();
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await expectNoPageOverflow(page);

    await menu.click();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(menu).toBeFocused();
  });

  test('collapsed desktop sidebar preference does not shrink the phone layout', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('aeris.sidebar', 'collapsed'));
    await signIn(page);

    const menu = page.getByRole('button', { name: 'Open menu' });
    await expect(menu).toBeVisible();
    const box = await menu.boundingBox();
    expect(box.x).toBeLessThan(32);
    await expectNoPageOverflow(page);

    await menu.click();
    await expect(page.locator('#app-sidebar')).toBeVisible();
  });

  test('headers, action bars and tabs fit the phone width with 44px targets', async ({ page }) => {
    await signIn(page);

    const opsLinkBox = await page.locator('.ops-link').first().boundingBox();
    expect(opsLinkBox.height).toBeGreaterThanOrEqual(44);

    await page.goto('/work-orders');
    await expect(page.getByRole('heading', { name: 'Work orders' })).toBeVisible();
    await expectNoPageOverflow(page);
    const newWorkOrder = page.getByRole('button', { name: 'New work order' });
    const actionBox = await newWorkOrder.boundingBox();
    expect(actionBox.x).toBeGreaterThanOrEqual(0);
    expect(actionBox.x + actionBox.width).toBeLessThanOrEqual(390);
    expect(actionBox.height).toBeGreaterThanOrEqual(44);

    await page.goto('/inventory');
    await expect(page.getByRole('heading', { name: 'Inventory' })).toBeVisible();
    await expectNoPageOverflow(page);
    const tabBox = await page.getByRole('tab').first().boundingBox();
    expect(tabBox.height).toBeGreaterThanOrEqual(44);

    await page.goto('/scheduling');
    const chipBox = await page.getByRole('button', { name: '7 days', exact: true }).boundingBox();
    expect(chipBox.height).toBeGreaterThanOrEqual(44);

    await page.getByRole('button', { name: 'Open menu' }).click();
    const groupBox = await page
      .getByRole('navigation')
      .getByRole('button', { name: 'Maintenance' })
      .boundingBox();
    expect(groupBox.height).toBeGreaterThanOrEqual(44);
  });

  test('a tall modal opens as a bottom sheet that stays inside the viewport', async ({ page }) => {
    await signIn(page);
    await page.goto('/work-orders');
    await page.getByRole('button', { name: 'New work order' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    // The sheet slides up over 220ms; poll until its bottom edge has settled.
    await expect
      .poll(async () => {
        const current = await dialog.boundingBox();
        return Math.round(current.y + current.height);
      })
      .toBeLessThanOrEqual(844);
    const box = await dialog.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(Math.round(box.x + box.width)).toBeLessThanOrEqual(390);
    expect(box.y).toBeGreaterThan(0);
    expect(Math.round(box.y + box.height)).toBeLessThanOrEqual(844);

    const create = dialog.getByRole('button', { name: 'Create work order' });
    await create.scrollIntoViewIfNeeded();
    await expect(create).toBeInViewport();

    const close = dialog.locator('.modal-close');
    const closeBox = await close.boundingBox();
    expect(closeBox.width).toBeGreaterThanOrEqual(44);
    expect(closeBox.height).toBeGreaterThanOrEqual(44);
    await close.click();
    await expect(dialog).toBeHidden();
    await expectNoPageOverflow(page);
  });

  test('scheduling opens on a one-day view and the tap-to-schedule dialog fits the phone', async ({ page }) => {
    await signIn(page);

    // Create a pending task through the phone UI so this spec does not depend on
    // which seeded tasks earlier desktop specs have already scheduled.
    await page.goto('/work-orders');
    await page.getByRole('button', { name: 'New work order' }).click();
    const form = page.getByRole('dialog');
    await form.getByLabel('Client').selectOption({ label: 'Northstar Aviation' });
    await form.getByLabel('Aircraft').selectOption({ index: 1 });
    await form.getByLabel('Title').fill('Phone layout check');
    await form.getByRole('button', { name: 'Add task' }).click();
    const taskCard = form.locator('.task-draft-card').first();
    await taskCard.getByLabel('Task title').fill('Phone check task');
    await taskCard.getByLabel('Duration (minutes)').fill('60');
    await taskCard
      .getByLabel('Qualification slots (name:count, comma separated)')
      .fill('General:1');
    await form.getByRole('button', { name: 'Create work order' }).click();
    await expect(page.getByRole('heading', { name: 'Phone layout check' })).toBeVisible();

    await page.goto('/scheduling');
    await expect(page.getByRole('heading', { name: 'Scheduling' })).toBeVisible();

    await expect(page.getByRole('button', { name: '1 day', exact: true })).toHaveClass(/is-active/);
    await expect(page.locator('.calendar-day')).toHaveCount(1);
    await expectNoPageOverflow(page);

    const schedule = page
      .locator('.manual-task-item')
      .filter({ hasText: 'Phone check task' })
      .getByRole('button', { name: 'Schedule…' });
    await expect(schedule).toBeVisible();
    const scheduleBox = await schedule.boundingBox();
    expect(scheduleBox.height).toBeGreaterThanOrEqual(44);

    await schedule.click();
    const dialog = page.getByRole('dialog', { name: 'Confirm manual schedule' });
    await expect(dialog).toBeVisible();
    await expect
      .poll(async () => {
        const current = await dialog.boundingBox();
        return Math.round(current.y + current.height);
      })
      .toBeLessThanOrEqual(844);
    const box = await dialog.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(Math.round(box.x + box.width)).toBeLessThanOrEqual(390);
    expect(Math.round(box.y + box.height)).toBeLessThanOrEqual(844);
    await dialog.locator('.modal-close').click();
    await expect(dialog).toBeHidden();

    await page.getByRole('button', { name: '7 days', exact: true }).click();
    await expect(page.locator('.calendar-day')).toHaveCount(7);
    await expectNoPageOverflow(page);

    await page.getByRole('button', { name: '30 days', exact: true }).click();
    await expect(page.locator('.month-cell')).toHaveCount(30);
    await expectNoPageOverflow(page);
  });

  test('every main route fits 390px and 360px without page-level horizontal scrolling', async ({ page }) => {
    test.setTimeout(180_000);
    await signIn(page);
    const routes = [
      '/',
      '/queue',
      '/work-orders',
      '/scheduling',
      '/clients',
      '/resources',
      '/inventory',
      '/finance',
      '/reports',
      '/administration',
      '/account',
    ];

    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 800 });
      for (const route of routes) {
        await page.goto(route);
        await expect(page.locator('h1').first()).toBeVisible();
        await expectNoPageOverflow(page);
        if (process.env.MOBILE_AUDIT === '1') {
          const name = route === '/' ? 'dashboard' : route.slice(1).replaceAll('/', '-');
          // Let the 280ms page-enter animation finish so screenshots are not faded.
          await page.waitForTimeout(350);
          await page.screenshot({
            path: `test-results/mobile-audit-${width}-${name}.png`,
            fullPage: true,
          });
        }
      }
    }
  });
});

test.describe('desktop', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test('keeps the sidebar and hides the mobile menu', async ({ page }) => {
    await signIn(page);
    await expect(page.getByRole('button', { name: 'Open menu' })).toBeHidden();
    await expect(page.locator('#app-sidebar')).toBeVisible();
  });
});
