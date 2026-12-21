import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// Automatic accessibility check (WCAG 2.1 A/AA) of every main screen, in light and dark mode.
const SCREENS = ['/', '/chores', '/calendar', '/maintenance', '/house', '/stats', '/settings', '/about'];

async function scan(page: Page, where: string) {
  // let entrance animations finish so colours are measured at rest
  await page.waitForTimeout(600);
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const report = violations.map((v) => `${where} · ${v.id} (${v.impact}): ${v.help}\n${v.nodes
    .slice(0, 5)
    .map((n) => `   ${n.target.join(" ")} — ${n.failureSummary?.split("\n").slice(1, 2).join("")} ${process.env.AXE_HTML ? n.html.slice(0, 300) : ""}`)
    .join('\n')}`);
  expect.soft(report, report.join("\n")).toEqual([]);
}

async function enterDemo(page: Page) {
  await page.goto('/login');
  await scan(page, '/login');
  await page.getByRole('button', { name: 'Explorar la demo' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Valentina/ }).click();
  await expect(page.getByRole('heading', { name: /(Buenos días|Buenas tardes|Buenas noches), Valentina/ })).toBeVisible();
}

// nine screens with a full scan each: more than the default 30 s when the machine is busy
test.describe.configure({ timeout: 180_000 });

for (const scheme of ['light', 'dark'] as const) {
  test(`main screens pass axe (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await enterDemo(page);
    for (const path of SCREENS) {
      await page.goto(path);
      await expect(page.locator('main')).toBeVisible();
      await scan(page, `${path} (${scheme})`);
    }
    // optional modules (v0.7): switched on from Ajustes → Módulos, then scanned too
    await page.goto('/settings');
    for (const name of ['Finanzas', 'Mercado']) {
      await page.getByRole('switch', { name: new RegExp(name) }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Activar' }).click();
      await expect(page.getByRole('switch', { name: new RegExp(name) })).toHaveAttribute('aria-checked', 'true');
    }
    for (const path of ['/finances', '/shopping']) {
      await page.goto(path);
      await expect(page.locator('main')).toBeVisible();
      await scan(page, `${path} (${scheme})`);
    }
  });
}
