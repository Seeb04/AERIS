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

  // Tasks 2-4 add their phone tests here.
});

test.describe('desktop', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test('keeps the sidebar and hides the mobile menu', async ({ page }) => {
    await signIn(page);
    await expect(page.getByRole('button', { name: 'Open menu' })).toBeHidden();
    await expect(page.locator('#app-sidebar')).toBeVisible();
  });
});
