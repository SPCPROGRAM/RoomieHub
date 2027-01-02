import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DemoDB } from '@/services/demoSeed';
import { MATEO, renderApp, SOFIA, VALENTINA } from '../helpers/renderApp';

const dbOf = (repo: unknown) => (repo as { db: DemoDB }).db;

describe('swap requests with confirmation, reason and first-accept-wins (v0.8)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-21T15:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('sends a swap request to two roomies with a reason; first accept swaps turns and hides it for the other', async () => {
    const user = userEvent.setup();
    const first = await renderApp('/chores', { signedInAs: VALENTINA.id });
    await screen.findByRole('heading', { level: 1, name: 'Tareas y obligaciones' });

    const db = dbOf(first.repo);
    const valTurn = db.assignments.find((a) => a.week_start === '2026-12-21' && a.assignee_id === VALENTINA.id && a.status === 'pending')!;
    const matTurn = db.assignments.find((a) => a.week_start === '2026-12-21' && a.assignee_id === MATEO.id && a.status === 'pending')!;
    const sofTurn = db.assignments.find((a) => a.week_start === '2026-12-21' && a.assignee_id === SOFIA.id && a.status === 'pending')!;
    const valTitle = db.chores.find((c) => c.id === valTurn.chore_id)!.title;
    const matTitle = db.chores.find((c) => c.id === matTurn.chore_id)!.title;
    const sofTitle = db.chores.find((c) => c.id === sofTurn.chore_id)!.title;

    // Open swap sheet on Valentina's turn
    const valRow = screen.getAllByText(valTitle).map((n) => n.closest('li')).find((li) => li && within(li).queryByText('Tú'))!;
    await user.click(within(valRow).getByRole('button', { name: 'Pedir cambio' }));
    const dialog = await screen.findByRole('dialog', { name: 'Pedir cambio de turno' });

    // Select both Mateo's and Sofía's turns + type reason
    await user.click(within(dialog).getAllByRole('button', { name: new RegExp(matTitle) })[0]!);
    await user.click(within(dialog).getAllByRole('button', { name: new RegExp(sofTitle) })[0]!);
    await user.type(within(dialog).getByLabelText(/¿Por qué pides el cambio/), 'Tengo cita médica');
    await user.click(within(dialog).getByRole('button', { name: /Enviar a 2 personas/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // Turns are NOT swapped yet!
    expect(db.assignments.find((a) => a.id === valTurn.id)!.assignee_id).toBe(VALENTINA.id);
    expect(db.assignments.find((a) => a.id === matTurn.id)!.assignee_id).toBe(MATEO.id);
    expect(db.swapRequests?.filter((r) => r.status === 'pending')).toHaveLength(2);
    first.unmount();

    // Mateo opens Home -> sees banner with reason and accepts
    const second = await renderApp('/', { signedInAs: MATEO.id, preserveState: true });
    expect(await screen.findByText(/Valentina te pidió cambiar turno/)).toBeInTheDocument();
    expect(screen.getByText('«Tengo cita médica»')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Aceptar cambio' }));
    expect(await screen.findByText(/Cambio aceptado/)).toBeInTheDocument();

    const db2 = dbOf(second.repo);
    expect(db2.assignments.find((a) => a.id === valTurn.id)!.assignee_id).toBe(MATEO.id);
    expect(db2.assignments.find((a) => a.id === matTurn.id)!.assignee_id).toBe(VALENTINA.id);
    second.unmount();

    // Sofía opens Home -> the superseded swap request has completely disappeared
    const third = await renderApp('/', { signedInAs: SOFIA.id, preserveState: true });
    await screen.findByRole('heading', { name: /Sofía/ });
    expect(screen.queryByText(/Valentina te pidió cambiar turno/)).toBeNull();
    third.unmount();
  });
});
