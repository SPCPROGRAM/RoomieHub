import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { DemoDB } from '@/services/demoSeed';
import type { DemoRepository } from '@/services/demoRepository';
import { renderApp, SOFIA, VALENTINA } from '../helpers/renderApp';

const APT = 'de300000-0000-4000-8000-000000000001';
const dbOf = (repo: DemoRepository) => (repo as unknown as { db: DemoDB }).db;

const purchased = (repo: DemoRepository, name: string, extra: Record<string, unknown> = {}) =>
  dbOf(repo).shopping.push({
    id: `5a700000-0000-4000-8000-${String(dbOf(repo).shopping.length).padStart(12, '0')}`,
    apartment_id: APT,
    name,
    quantity: 1,
    unit: null,
    category_id: null,
    status: 'purchased',
    assigned_to: null,
    estimated_price: 10000,
    notes: null,
    added_by: VALENTINA.id,
    purchased_by: VALENTINA.id,
    purchased_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    ...extra,
  });

describe('Mercado 0.7', () => {
  it('adds a whole line at once, with quantities and units', async () => {
    const user = userEvent.setup();
    const { repo } = await renderApp('/shopping', { modules: true });
    await screen.findByRole('heading', { level: 1, name: 'Lista de mercado' });
    await user.type(screen.getByLabelText(/^Agregar rápido/), 'leche x2, arroz 2 kg y pan');
    expect(screen.getByText(/Se agregarán: Leche ×2 · Arroz 2 kg · Pan ×1/)).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(await screen.findByText('Arroz')).toBeInTheDocument();
    const snap = await repo.loadSnapshot(APT);
    expect(snap.shopping.find((i) => i.name === 'Leche')).toMatchObject({ quantity: 2, status: 'pending' });
    expect(snap.shopping.find((i) => i.name === 'Arroz')).toMatchObject({ quantity: 2, unit: 'kg' });
  });

  it('applies a ready-made template adding only what is missing', async () => {
    const user = userEvent.setup();
    const { repo } = await renderApp('/shopping', { modules: true });
    await screen.findByRole('heading', { level: 1, name: 'Lista de mercado' });
    const before = (await repo.loadSnapshot(APT)).shopping.filter((i) => i.status === 'pending').length;
    await user.click(screen.getByRole('button', { name: 'Plantillas' }));
    const dialog = await screen.findByRole('dialog', { name: 'Plantillas' });
    await user.click(within(dialog).getByRole('button', { name: 'Usar la plantilla Aseo' }));
    await waitFor(async () => expect((await repo.loadSnapshot(APT)).shopping.filter((i) => i.status === 'pending').length).toBe(before + 6));
    // using it again adds nothing new
    await user.click(within(dialog).getByRole('button', { name: 'Usar la plantilla Aseo' }));
    expect(await screen.findByText('Todo eso ya estaba en la lista')).toBeInTheDocument();
    expect((await repo.loadSnapshot(APT)).shopping.filter((i) => i.status === 'pending').length).toBe(before + 6);
  });

  it('turns my purchases into one expense, and they cannot be counted twice', async () => {
    const user = userEvent.setup();
    const { repo } = await renderApp('/shopping', {
      modules: true,
      setup: (r) => {
        purchased(r, 'Queso');
        purchased(r, 'Champú de Sofía', { owner_id: SOFIA.id, estimated_price: 20000 });
      },
    });
    await screen.findByRole('heading', { level: 1, name: 'Lista de mercado' });
    await user.click(screen.getByRole('tab', { name: /Historial de compras/ }));
    await user.click(await screen.findByRole('button', { name: 'Convertir compras en gasto' }));
    const dialog = await screen.findByRole('dialog', { name: 'Convertir compras en gasto' });
    expect(within(dialog).getByText('2 compras elegidas')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Cuánto pagaste')).toHaveValue('30.000');
    await user.click(within(dialog).getByRole('button', { name: 'Crear gasto' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Convertir compras en gasto' })).not.toBeInTheDocument());

    const snap = await repo.loadSnapshot(APT);
    const expense = snap.expenses.find((e) => e.description === 'Mercado' && e.amount === 30000)!;
    expect(snap.shopping.filter((i) => i.expense_id === expense.id)).toHaveLength(2);
    expect(snap.shares.filter((s) => s.expense_id === expense.id)).toHaveLength(3);
    await expect(repo.shoppingToExpense(APT, { items: snap.shopping.filter((i) => i.expense_id === expense.id).map((i) => i.id), description: 'x', amount: 1, paid_by: VALENTINA.id, participants: [VALENTINA.id], category_id: null })).rejects.toMatchObject({ code: 'already_converted' });
    expect(screen.getAllByText('En un gasto').length).toBeGreaterThanOrEqual(2);
  });

  it('hides "turn into an expense" while Finanzas is off', async () => {
    const user = userEvent.setup();
    await renderApp('/shopping', {
      setup: (r) => {
        Object.assign(dbOf(r).apartments[0]!, { shopping_enabled: true, finances_enabled: false });
        purchased(r, 'Queso');
      },
    });
    await screen.findByRole('heading', { level: 1, name: 'Lista de mercado' });
    await user.click(screen.getByRole('tab', { name: /Historial de compras/ }));
    expect(await screen.findByText('Queso')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Convertir compras en gasto' })).not.toBeInTheDocument();
  });

  it('store mode: big list, what was just bought moves to the bottom', async () => {
    const user = userEvent.setup();
    await renderApp('/shopping', { modules: true });
    await screen.findByRole('heading', { level: 1, name: 'Lista de mercado' });
    await user.click(screen.getByRole('button', { name: 'Estoy en la tienda' }));
    const section = await screen.findByRole('region', { name: 'Modo tienda' });
    const buttons = within(section).getAllByRole('button', { pressed: false });
    const first = buttons[0]!;
    const name = first.textContent ?? '';
    await user.click(first);
    await waitFor(() => {
      const all = within(section).getAllByRole('button', { pressed: true });
      expect(all.at(-1)?.textContent).toBe(name);
    });
    await user.click(within(section).getByRole('button', { name: 'Salir' }));
    expect(screen.queryByRole('region', { name: 'Modo tienda' })).not.toBeInTheDocument();
  });
});
