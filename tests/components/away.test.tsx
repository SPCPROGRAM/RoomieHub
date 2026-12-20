import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { addDays, todayISO } from '@/domain/dates';
import { DEMO_APARTMENT_ID, DEMO_USERS } from '@/services/demoSeed';
import { renderApp } from '../helpers/renderApp';

describe('away from home', () => {
  it('the admin marks a roomie as away and their pending turns are covered by the others', async () => {
    const user = userEvent.setup();
    const { repo } = await renderApp('/chores');
    await screen.findByRole('heading', { level: 1, name: 'Tareas y obligaciones' });
    const mateo = DEMO_USERS[1].id;
    const snapBefore = await repo.loadSnapshot(DEMO_APARTMENT_ID);
    const today = todayISO();
    const mateoPending = snapBefore.assignments.filter((a) => a.assignee_id === mateo && a.status === 'pending' && a.due_date >= today && a.due_date <= addDays(today, 6));

    await user.click(screen.getByRole('button', { name: 'Marcar ausencia' }));
    const dialog = await screen.findByRole('dialog', { name: 'Fuera de casa' });
    await user.selectOptions(within(dialog).getByLabelText('¿Quién estará fuera?'), mateo);
    expect(within(dialog).getByText(mateoPending.length > 0 ? /pasar(á|án) a otro/ : /No hay turnos pendientes/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    expect(await screen.findByText(/Mateo está fuera hasta el/)).toBeInTheDocument();
    const after = await repo.loadSnapshot(snapBefore.apartment.id);
    for (const a of mateoPending) {
      const now = after.assignments.find((x) => x.id === a.id)!;
      expect(now.assignee_id).not.toBe(mateo);
      expect(now.original_assignee_id).toBe(mateo);
    }
    if (mateoPending.length > 0) expect(screen.getAllByText('Cubre a Mateo (demo)').length).toBeGreaterThan(0);

    // removing the absence gives the pending turns back
    await user.click(screen.getByRole('button', { name: 'Quitar ausencia' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Confirmar|Aceptar|Quitar ausencia/ }));
    await waitFor(async () => {
      const back = await repo.loadSnapshot(snapBefore.apartment.id);
      for (const a of mateoPending) expect(back.assignments.find((x) => x.id === a.id)!.assignee_id).toBe(mateo);
    });
  });

  it('a regular roomie can only say that they themselves are away', async () => {
    const user = userEvent.setup();
    await renderApp('/chores', { signedInAs: DEMO_USERS[1].id });
    await screen.findByRole('heading', { level: 1, name: 'Tareas y obligaciones' });
    await user.click(screen.getByRole('button', { name: 'Estoy fuera de casa' }));
    const dialog = await screen.findByRole('dialog', { name: 'Fuera de casa' });
    expect(within(dialog).queryByLabelText('¿Quién estará fuera?')).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: '1 semana' }));
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText(/Estás fuera hasta el/)).toBeInTheDocument();
  });
});
