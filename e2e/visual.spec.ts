import { expect, test, type Page } from '@playwright/test';

// v0.7 (Phase 7): screenshots compared against saved references, light and dark, phone and desktop.
// The references depend on the operating system's font rendering, so they are kept for Windows
// (where they are made, e2e/visual.spec.ts-snapshots/*-win32.png) and skipped on the Linux CI.
// After an intended visual change: npx playwright test e2e/visual.spec.ts --update-snapshots
test.skip(process.platform !== 'win32', 'references are made on Windows');

const MONDAY_10AM_BOGOTA = new Date('2026-12-21T15:00:00Z');
const SCREENS = [
  ['home', '/'],
  ['chores', '/chores'],
  ['finances', '/finances'],
  ['shopping', '/shopping'],
  ['stats', '/stats'],
  ['settings', '/settings'],
] as const;

async function open(page: Page, theme: 'light' | 'dark') {
  await page.clock.setFixedTime(MONDAY_10AM_BOGOTA);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/login');
  await page.evaluate((t) => {
    localStorage.setItem('rh.theme', t);
    localStorage.setItem('rh.lang', 'es');
  }, theme);
  await page.getByRole('button', { name: 'Explorar la demo' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Valentina/ }).click();
  await expect(page.getByRole('heading', { name: /Valentina/ })).toBeVisible();
  for (const name of ['Finanzas', 'Mercado']) {
    await page.goto('/settings');
    const toggle = page.getByRole('switch', { name: new RegExp(name) });
    await toggle.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Activar' }).click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
  }
}

for (const theme of ['light', 'dark'] as const) {
  test(`screens look as designed (${theme})`, async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, theme);
    for (const [name, path] of SCREENS) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      await page.evaluate(() => document.fonts.ready);
      await expect(page).toHaveScreenshot(`${name}-${theme}.png`, { maxDiffPixelRatio: 0.01, animations: 'disabled', caret: 'hide' });
    }
  });
}
