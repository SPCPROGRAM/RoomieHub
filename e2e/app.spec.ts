import { expect, test, type Page } from '@playwright/test';

async function enterDemo(page: Page) {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Explorar la demo' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Valentina/ }).click();
  await expect(page.getByRole('heading', { name: /(Buenos días|Buenas tardes|Buenas noches), Valentina/ })).toBeVisible();
}

/** Ajustes → Módulos (v0.7): new apartments, the demo included, start with both off. */
async function enableModule(page: Page, name: 'Finanzas' | 'Mercado') {
  await page.goto('/settings');
  const toggle = page.getByRole('switch', { name: new RegExp(name) });
  await toggle.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Activar' }).click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}

test('serves a valid web app manifest and service worker', async ({ page, request }) => {
  await page.goto('/login');
  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(manifestHref).toBeTruthy();
  const manifest = await (await request.get(manifestHref!)).json();
  expect(manifest).toMatchObject({ name: 'RoomieHub', display: 'standalone', start_url: '/' });
  expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === 'maskable')).toBe(true);
  expect((await request.get('/sw.js')).ok()).toBe(true);
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration()) !== undefined), { timeout: 10_000 }).toBe(true);
});

test('demo walkthrough across every module without layout overflow', async ({ page }) => {
  test.setTimeout(90_000); // every screen, plus switching both modules on
  await enterDemo(page);
  await expectNoHorizontalOverflow(page);
  const isMobile = (page.viewportSize()?.width ?? 1000) < 1024;
  const nav = page.getByRole('navigation', { name: 'Navegación principal' }).filter({ visible: true });
  await expect(nav).toHaveCount(1);

  const go = async (label: string, heading: string | RegExp) => {
    const link = nav.getByRole('link', { name: label });
    if (await link.count()) {
      await link.click();
    } else {
      // secondary sections live under "Más" in the Android bottom bar
      await nav.getByRole('button', { name: 'Más' }).click();
      await page.getByRole('dialog').getByRole('link', { name: label }).click();
    }
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  };

  await go('Tareas', 'Tareas y obligaciones');
  await go('Calendario', 'Calendario');
  await go('Daños', 'Reportes de daños');
  await go('Estadísticas', 'Estadísticas');
  await go('Ajustes', 'Ajustes');
  await go('Inicio', /(Buenos días|Buenas tardes|Buenas noches), Valentina/);

  if (isMobile) await expect(page.locator('aside')).toBeHidden();
  else await expect(page.locator('aside')).toBeVisible();

  // optional modules: off by default (no menu entry, the URL leads home), then on
  await expect(nav.getByRole('link', { name: 'Finanzas' })).toHaveCount(0);
  await page.goto('/shopping');
  await expect(page).toHaveURL(/\/$/);
  await enableModule(page, 'Finanzas');
  await enableModule(page, 'Mercado');
  await go('Finanzas', 'Finanzas');
  await go('Mercado', 'Lista de mercado');
});

test('records an expense end to end and updates balances', async ({ page }) => {
  await enterDemo(page);
  await enableModule(page, 'Finanzas');
  await page.goto('/finances?new=1');
  const dialog = page.getByRole('dialog', { name: 'Nuevo gasto' });
  await dialog.getByLabel('Descripción').fill('Gas natural E2E');
  await dialog.getByLabel('Monto').fill('90.000');
  await expect(dialog.getByText('$ 30.000').first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Gas natural E2E')).toBeVisible();
  await page.getByRole('tab', { name: 'Saldos' }).click();
  await expect(page.getByText('Pagos sugeridos para quedar a paz y salvo')).toBeVisible();
});

test('Finanzas 0.7: splits an expense by parts and exports the month', async ({ page }) => {
  await enterDemo(page);
  await enableModule(page, 'Finanzas');
  await page.goto('/finances?new=1');
  const dialog = page.getByRole('dialog', { name: 'Nuevo gasto' });
  await dialog.getByLabel('Descripción').fill('Cena por partes E2E');
  await dialog.getByLabel('Monto').fill('80.000');
  await dialog.getByRole('tab', { name: 'Partes' }).click();
  // 2 + 1 + 1 parts: the first person pays half
  await dialog.getByLabel(/^Parte de /).first().fill('2');
  await expect(dialog.getByText('$ 40.000').first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Cena por partes E2E')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSV' }).click();
  expect((await download).suggestedFilename()).toMatch(/^roomiehub-\d{4}-\d{2}\.csv$/);
  await expectNoHorizontalOverflow(page);
});

test('Mercado: add an item and tick it, after switching the module on', async ({ page }) => {
  await enterDemo(page);
  await enableModule(page, 'Mercado');
  await page.goto('/shopping');
  await page.getByLabel('Agregar rápido').first().fill('Café E2E');
  await page.keyboard.press('Enter');
  const row = page.getByRole('listitem').filter({ hasText: 'Café E2E' });
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: 'Marcar como comprado' }).click();
  // bought items move to the purchase history
  await expect(row).toHaveCount(0);
  await page.getByRole('tab', { name: /Historial de compras/ }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Café E2E' }).getByRole('button', { name: 'Devolver a la lista' })).toHaveAttribute('aria-pressed', 'true');
});

test('Mercado 0.7: a whole line at once, store mode, and the purchase becomes an expense', async ({ page }) => {
  await enterDemo(page);
  await enableModule(page, 'Mercado');
  await enableModule(page, 'Finanzas');
  await page.goto('/shopping');
  await page.getByLabel(/^Agregar rápido/).fill('yuca x2, panela E2E');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Panela E2E')).toBeVisible();
  await page.getByRole('button', { name: 'Estoy en la tienda' }).click();
  const store = page.getByRole('region', { name: 'Modo tienda' });
  await store.getByRole('button', { name: /Panela E2E/ }).click();
  await expect(store.getByRole('button', { name: /Panela E2E/ })).toHaveAttribute('aria-pressed', 'true');
  await expectNoHorizontalOverflow(page);
  await store.getByRole('button', { name: 'Salir' }).click();
  await page.getByRole('tab', { name: /Historial de compras/ }).click();
  await page.getByRole('button', { name: 'Convertir compras en gasto' }).click();
  const dialog = page.getByRole('dialog', { name: 'Convertir compras en gasto' });
  await dialog.getByLabel('Cuánto pagaste').fill('12.000');
  await dialog.getByRole('button', { name: 'Crear gasto' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('En un gasto').first()).toBeVisible();
});

test('keeps demo data after a reload (persisted locally)', async ({ page }) => {
  await enterDemo(page);
  await page.goto('/chores?new=1');
  const dialog = page.getByRole('dialog', { name: 'Nueva tarea' });
  await dialog.getByLabel('Nombre de la tarea').fill('Tarea persistente');
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('Tarea persistente').first()).toBeVisible();
  await page.reload();
  await expect(page.getByText('Tarea persistente').first()).toBeVisible();
});

test('runs under the production Content-Security-Policy without violations', async ({ page }) => {
  const violations: string[] = [];
  page.on('console', (msg) => {
    if (/Content Security Policy|Refused to/i.test(msg.text())) violations.push(msg.text());
  });
  const response = await page.goto('/login');
  expect(response?.headers()['content-security-policy']).toContain("script-src 'self'");
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => console.error(`Refused to load ${e.blockedURI} (${e.violatedDirective})`));
  });
  await enterDemo(page);
  for (const path of ['/chores', '/calendar', '/maintenance', '/house', '/stats', '/settings', '/about']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
  }
  // dark theme comes from /theme-init.js, which must run under script-src 'self'
  await page.evaluate(() => localStorage.setItem('rh.theme', 'dark'));
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/dark/);
  expect(violations).toEqual([]);
});

test('marks a task with an exact time and completes it from home', async ({ page }) => {
  await enterDemo(page);
  await page.getByRole('button', { name: 'Marcar tarea' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Marcar tarea' });
  await dialog.getByLabel('¿Qué?').fill('Sacar la ropa al sol');
  // "Ahora" keeps it on today even when the test runs close to midnight ("En 30 min" would be tomorrow)
  await dialog.getByRole('button', { name: 'Ahora', exact: true }).click();
  await dialog.getByRole('button', { name: 'Marcar tarea' }).click();
  await expect(dialog).toBeHidden();
  const card = page.locator('[data-section="chores"]').filter({ has: page.getByRole('heading', { name: 'Mis tareas de hoy' }) });
  await expect(card.getByText('Sacar la ropa al sol')).toBeVisible();
  await card.getByRole('button', { name: 'Hecho: Sacar la ropa al sol' }).click();
  await expect(page.getByText('Tarea hecha').first()).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('a task with an exact time closes the turn it covers when it is marked done', async ({ page }) => {
  await enterDemo(page);
  await page.goto('/chores');
  // a pending turn of this week (anyone's): its row has the round "Marcar como hecha" button not pressed
  const pendingRows = (title?: string) =>
    page.locator('li').filter({ has: page.getByRole('button', { name: 'Marcar como hecha', exact: true }) }).filter(title ? { hasText: title } : {});
  await expect(pendingRows().first()).toBeVisible();
  const title = (await pendingRows().first().locator('[data-done]').textContent())!.trim();
  const before = await pendingRows(title).count();

  await page.getByRole('button', { name: 'Marcar tarea' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Marcar tarea' });
  await dialog.getByLabel('¿Qué?').fill(title);
  await dialog.getByRole('button', { name: 'Ahora', exact: true }).click();
  // the form recognises the turn and offers to close it (on by default)
  await expect(dialog.getByText(/turno de/).first()).toBeVisible();
  await expect(dialog.getByRole('switch', { name: 'Al terminarla, marcar ese turno como hecho' })).toHaveAttribute('aria-checked', 'true');
  await dialog.getByRole('button', { name: 'Marcar tarea' }).click();
  await expect(dialog).toBeHidden();

  await page.goto('/');
  await page.getByRole('button', { name: `Hecho: ${title}` }).first().click();
  await expect(page.getByText('Tarea hecha').first()).toBeVisible();

  await page.goto('/chores');
  await expect(page.getByRole('heading', { level: 1, name: 'Tareas y obligaciones' })).toBeVisible();
  await expect(pendingRows(title)).toHaveCount(before - 1);
});
