import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { DemoDB } from '@/services/demoSeed';
import type { DemoRepository } from '@/services/demoRepository';
import { MATEO, renderApp, VALENTINA } from '../helpers/renderApp';

const APT = 'de300000-0000-4000-8000-000000000001';
const dbOf = (repo: DemoRepository) => (repo as unknown as { db: DemoDB }).db;

describe('finances 0.7', () => {
  it('splits an expense by percentages, says what is missing and saves the exact parts', { timeout: 20_000 }, async () => {
    const user = userEvent.setup();
    const { repo } = await renderApp('/finances', { modules: true });
    await screen.findByRole('heading', { level: 1, name: 'Finanzas' });
    await user.click(screen.getByRole('button', { name: 'Nuevo gasto' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nuevo gasto' });
    await user.type(within(dialog).getByLabelText('Descripción'), 'Gas por consumo');
    await user.type(within(dialog).getByLabelText('Monto'), '100000');
    await user.click(within(dialog).getByRole('tab', { name: '%' }));

    const inputs = within(dialog).getAllByLabelText(/^Parte de /);
    expect(inputs).toHaveLength(3);
    await user.type(inputs[0]!, '50');
    await user.type(inputs[1]!, '30');
    expect(within(dialog).getByText('Faltan 20 % por repartir.')).toBeInTheDocument();
    // saving with the wrong total is refused with a clear message
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(await within(dialog).findByText('Cada parte debe ser un número mayor que cero.')).toBeInTheDocument();
    await user.type(inputs[2]!, '30');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(await within(dialog).findByText('Las partes no suman el total.')).toBeInTheDocument();
    await user.clear(inputs[2]!);

    await user.type(inputs[2]!, '20');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Nuevo gasto' })).not.toBeInTheDocument());

    const snap = await repo.loadSnapshot(APT);
    const expense = snap.expenses.find((e) => e.description === 'Gas por consumo')!;
    expect(expense.split_mode).toBe('percent');
    expect(snap.shares.filter((s) => s.expense_id === expense.id).map((s) => s.amount).sort((a, b) => b - a)).toEqual([50000, 30000, 20000]);
  });

  it('lets the receiver confirm a pending payment, and only then it counts', async () => {
    const user = userEvent.setup();
    const { repo } = await renderApp('/finances', {
      modules: true,
      setup: (r) =>
        dbOf(r).settlements.push({
          id: 'se700000-0000-4000-8000-000000000001',
          apartment_id: APT,
          from_user: MATEO.id,
          to_user: VALENTINA.id,
          amount: 10000,
          settled_on: '2026-12-20',
          note: null,
          created_by: MATEO.id,
          created_at: '2026-12-20T12:00:00Z',
          status: 'pending',
        }),
    });
    await screen.findByRole('heading', { level: 1, name: 'Finanzas' });
    await user.click(screen.getByRole('tab', { name: /Pagos entre roomies/ }));
    expect(await screen.findByText(/Tienes 1 pago por confirmar/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(async () => {
      const snap = await repo.loadSnapshot(APT);
      expect(snap.settlements.find((s) => s.id === 'se700000-0000-4000-8000-000000000001')?.status).toBe('confirmed');
    });
    await waitFor(() => expect(screen.queryByText(/por confirmar/)).not.toBeInTheDocument());
  });

  it('creates a recurring expense that records today\'s expense and shows the next dates', async () => {
    const user = userEvent.setup();
    const { repo } = await renderApp('/finances', { modules: true });
    await screen.findByRole('heading', { level: 1, name: 'Finanzas' });
    await user.click(screen.getByRole('tab', { name: /Recurrentes/ }));
    await user.click(await screen.findByRole('button', { name: 'Nuevo recurrente' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nuevo recurrente' });
    await user.type(within(dialog).getByLabelText('Descripción'), 'Plan de datos');
    await user.type(within(dialog).getByLabelText('Monto'), '45000');
    expect(within(dialog).getByText(/Próximas fechas:/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Nuevo recurrente' })).not.toBeInTheDocument());

    expect(await screen.findByText('Plan de datos')).toBeInTheDocument();
    const snap = await repo.loadSnapshot(APT);
    const template = snap.recurring!.find((r) => r.description === 'Plan de datos')!;
    expect(snap.expenses.filter((e) => e.recurring_id === template.id)).toHaveLength(1);

    // pause: no more dates
    await user.click(screen.getByRole('button', { name: 'Pausar' }));
    expect(await screen.findByText('En pausa: no se crearán gastos.')).toBeInTheDocument();
  });

  it('shows a soft warning when a category goes over its monthly budget', async () => {
    await renderApp('/finances', {
      modules: true,
      setup: (r) => {
        const db = dbOf(r);
        const rent = [...db.expenses].reverse().find((e) => e.description === 'Arriendo')!;
        Object.assign(db.categories.find((c) => c.id === rent.category_id)!, { monthly_budget: 2_000_000 });
      },
    });
    await screen.findByRole('heading', { level: 1, name: 'Finanzas' });
    expect(await screen.findByText(/Te pasaste del presupuesto por/)).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: /^Presupuesto de / })).toHaveAttribute('aria-valuenow', '100');
  });
});
