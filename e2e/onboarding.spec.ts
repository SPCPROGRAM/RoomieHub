import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// First visit of a brand-new person: the demo household, with its profiles reset to "never saw the guide".
test('first visit: the quick guide walks through and does not come back', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/login');
  await page.getByRole('button', { name: 'Explorar la demo' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Valentina/ }).click();
  await expect(page.getByRole('heading', { name: /(Buenos días|Buenas tardes|Buenas noches), Valentina/ })).toBeVisible();
  await page.evaluate(() => {
    const db = JSON.parse(localStorage.getItem('rh.demo.db')!);
    for (const p of db.profiles) Object.assign(p, { onboarding_version: null, onboarding_completed_at: null });
    localStorage.setItem('rh.demo.db', JSON.stringify(db));
    for (const k of Object.keys(localStorage)) if (k.startsWith('rh.tour.')) localStorage.removeItem(k);
  });
  await page.reload();

  const tour = page.getByRole('dialog', { name: 'Te damos la bienvenida a RoomieHub' });
  await expect(tour).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).include('[data-testid="tour"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);

  for (const title of ['Tus turnos de la semana', 'Tareas con hora exacta', 'Calendario y daños', 'Para quien administra', 'Avisos y app']) {
    await page.getByRole('button', { name: 'Siguiente' }).click();
    await expect(page.getByRole('dialog', { name: title })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Listo' }).click();
  await expect(page.getByTestId('tour')).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole('heading', { name: /(Buenos días|Buenas tardes|Buenas noches), Valentina/ })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByTestId('tour')).toHaveCount(0);
});
