import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DemoDB } from '@/services/demoSeed';
import type { DemoRepository } from '@/services/demoRepository';
import { MATEO, renderApp, SOFIA, VALENTINA } from '../helpers/renderApp';

const dbOf = (repo: unknown) => (repo as { db: DemoDB }).db;
const WEEK = '2026-12-21';

/** This week's "Limpiar baño" turn, given to `who` (optionally offered by them). */
function bathroomTurn(repo: DemoRepository, who: string, offered = false) {
  const db = dbOf(repo);
  const chore = db.chores.find((c) => c.title === 'Limpiar baño')!;
  const turn = db.assignments.find((a) => a.chore_id === chore.id && a.week_start === WEEK)!;
  Object.assign(turn, {
    assignee_id: who,
    original_assignee_id: who,
    status: 'pending',
    completed_at: null,
    swapped_at: null,
    offered_at: offered ? '2026-12-20T20:00:00.000Z' : null,
    offered_by: offered ? who : null,
    checklist_done: [],
  });
  db.completions = db.completions.filter((c) => c.assignment_id !== turn.id);
  return turn;
}

/** The row of a turn on the chores page (the open sheet repeats its title). */
const rowOf = (title: string) => screen.getAllByText(title).map((n) => n.closest('li')).find((li) => li && !li.closest('[role=dialog]')) as HTMLElement;

describe('large households (v0.7)', () => {
  // Monday 10:00 in Bogotá: the same week in the CI's UTC and on a Colombian phone
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-21T15:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('takes a turn someone offered: it becomes mine and the favor goes to whoever offered it', async () => {
    const user = userEvent.setup();
    let id = '';
    const { repo } = await renderApp('/chores', { signedInAs: MATEO.id, setup: (r) => (id = bathroomTurn(r, SOFIA.id, true).id) });
    await screen.findByText('Limpiar baño');
    await user.click(within(rowOf('Limpiar baño')).getByRole('button', { name: 'Disponible' }));
    const dialog = await screen.findByRole('dialog', { name: 'Limpiar baño' });
    expect(within(dialog).getByText(/Sofía ofrece este turno/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Tomar este turno' }));
    await waitFor(() => expect(dbOf(repo).assignments.find((a) => a.id === id)!.assignee_id).toBe(MATEO.id));
    expect(dbOf(repo).assignments.find((a) => a.id === id)).toMatchObject({ offered_at: null, offered_by: SOFIA.id });
    expect(within(rowOf('Limpiar baño')).queryByRole('button', { name: 'Disponible' })).toBeNull();
  });

  it('offers my turn, ticks its steps and talks about it from the turn sheet', async () => {
    const user = userEvent.setup();
    let id = '';
    const { repo } = await renderApp('/chores', { setup: (r) => (id = bathroomTurn(r, VALENTINA.id).id) });
    await screen.findByText('Limpiar baño');
    expect(within(rowOf('Limpiar baño')).getByLabelText('0 de 4 pasos hechos')).toBeInTheDocument();
    await user.click(within(rowOf('Limpiar baño')).getByRole('button', { name: 'Acciones' }));
    await user.click(screen.getByRole('menuitem', { name: 'Detalles del turno' }));
    const dialog = await screen.findByRole('dialog', { name: 'Limpiar baño' });

    await user.click(within(dialog).getByRole('checkbox', { name: 'Trapear el piso' }));
    await waitFor(() => expect(dbOf(repo).assignments.find((a) => a.id === id)!.checklist_done).toEqual([2]));
    expect(within(rowOf('Limpiar baño')).getByLabelText('1 de 4 pasos hechos')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Ofrecer turno' }));
    await waitFor(() => expect(dbOf(repo).assignments.find((a) => a.id === id)!.offered_by).toBe(VALENTINA.id));
    expect(within(dialog).getByRole('button', { name: 'Ya no lo ofrezco' })).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText('Escribe un comentario…'), '¿Alguien me cambia? Viajo el sábado.');
    await user.click(within(dialog).getByRole('button', { name: 'Enviar' }));
    expect(await within(dialog).findByText('¿Alguien me cambia? Viajo el sábado.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Reaccionar con 🙏' }));
    await waitFor(() => expect(dbOf(repo).reactions!.some((r) => r.entity_id === id && r.emoji === '🙏' && r.user_id === VALENTINA.id)).toBe(true));
    expect(within(dialog).getByRole('button', { name: '🙏: Tú' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(rowOf('Limpiar baño')).getByLabelText('1 comentarios')).toBeInTheDocument();
  });

  it('shows the comments and reactions of a damage report; others cannot delete my comment', async () => {
    const user = userEvent.setup();
    await renderApp('/maintenance', { signedInAs: SOFIA.id });
    await user.click(await screen.findByText('Fuga debajo del lavaplatos'));
    const dialog = await screen.findByRole('dialog', { name: 'Fuga debajo del lavaplatos' });
    expect(within(dialog).getByText('Ya llamé al plomero, viene el jueves en la tarde.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '🙏: Tú' })).toHaveAttribute('aria-pressed', 'true');
    // Sofía is a plain member: she cannot delete Valentina's or Mateo's comments
    expect(within(dialog).queryByRole('button', { name: 'Borrar comentario' })).toBeNull();
  });

  it('the owner names an admin, who can then moderate comments', async () => {
    const user = userEvent.setup();
    const { repo } = await renderApp('/settings');
    await user.click(await screen.findByRole('button', { name: /Miembros y apartamento/ }));
    await screen.findByRole('heading', { name: 'Integrantes' });
    const mateo = screen.getAllByText('Mateo (demo)').map((n) => n.closest('li')).find(Boolean) as HTMLElement;
    await user.click(within(mateo).getByRole('button', { name: 'Hacer administrador' }));
    await waitFor(() => expect(dbOf(repo).members.find((m) => m.user_id === MATEO.id)!.role).toBe('admin'));
    expect(within(mateo).getByText('Administrador')).toBeInTheDocument();
    expect(within(mateo).getByRole('button', { name: 'Quitar administrador' })).toBeInTheDocument();

    // as admin, Mateo may delete Valentina's comment (the server rule is the same)
    repo.signInAs(MATEO.id);
    const mine = dbOf(repo).comments!.find((c) => c.author_id === VALENTINA.id)!;
    await repo.deleteComment(mine.id);
    expect(dbOf(repo).comments!.some((c) => c.id === mine.id)).toBe(false);
  });

  it('a plain member cannot name admins nor delete others’ comments', async () => {
    const user = userEvent.setup();
    const { repo } = await renderApp('/settings', { signedInAs: SOFIA.id });
    await user.click(await screen.findByRole('button', { name: /Miembros y apartamento/ }));
    await screen.findByRole('heading', { name: 'Integrantes' });
    expect(screen.queryByRole('button', { name: 'Hacer administrador' })).toBeNull();
    await expect(repo.setMemberRole(dbOf(repo).apartments[0]!.id, MATEO.id, 'admin')).rejects.toThrow();
    const other = dbOf(repo).comments!.find((c) => c.author_id !== SOFIA.id)!;
    await expect(repo.deleteComment(other.id)).rejects.toThrow();
  });
});
