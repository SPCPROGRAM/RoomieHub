import { expect, test } from '@playwright/test';
const SCREENS = ['/', '/chores', '/calendar', '/finances', '/shopping', '/stats', '/maintenance', '/settings', '/house', '/about'];
// v0.7 (Phase 7): every control can be tapped with a finger: at least 44 × 44 px, or a 44 px
// invisible tap area (.touch-target). Phone only: with a mouse, controls stay compact.
test('every control on every screen is at least 44 px on a phone', async ({ page }, info) => {
  test.skip(info.project.name !== 'android');
  test.setTimeout(180_000);
  await page.goto('/login');
  await page.getByRole('button', { name: 'Explorar la demo' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Valentina/ }).click();
  await expect(page.getByRole('heading', { name: /Valentina/ })).toBeVisible();
  const out: string[] = [];
  for (const name of ['Finanzas', 'Mercado']) {
    await page.goto('/settings');
    const toggle = page.getByRole('switch', { name: new RegExp(name) });
    if ((await toggle.getAttribute('aria-checked')) !== 'true') { await toggle.click(); await page.getByRole('dialog').getByRole('button', { name: 'Activar' }).click(); }
  }
  for (const path of SCREENS) {
    await page.goto(path);
    await page.waitForTimeout(800);
    const small = await page.evaluate(() => {
      const res: string[] = [];
      for (const el of document.querySelectorAll<HTMLElement>('button, a[href], [role=switch], [role=tab], input[type=checkbox], select, input:not([type=hidden])')) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const after = getComputedStyle(el, '::after');
        const hit = after.content !== 'none' && after.position === 'absolute' && el.classList.contains('touch-target');
        if (!hit && (r.width < 43.5 || r.height < 43.5)) res.push(`${el.tagName.toLowerCase()} ${Math.round(r.width)}x${Math.round(r.height)} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)}" .${el.className.toString().slice(0, 60)}`);
      }
      return res;
    });
    out.push(...small.map((x) => `${path}: ${x}`));
  }
  expect(out).toEqual([]);
});
