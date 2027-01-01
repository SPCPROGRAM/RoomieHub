import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { startOfWeek, todayISO } from '@/domain/dates';
import type { DemoDB } from '@/services/demoSeed';
import { MATEO, renderApp, VALENTINA } from '../helpers/renderApp';

const dbOf = (repo: unknown) => (repo as { db: DemoDB }).db;

describe('fairness (v0.7)', () => {
  it('shows the workload per person and the favors owed in stats', async () => {
    await renderApp('/stats');
    const card = (await screen.findByRole('heading', { name: /Reparto de la carga/ })).closest('div[data-section]') as HTMLElement;
    for (const name of ['Valentina', 'Mateo', 'Sofía']) expect(within(card).getAllByText(new RegExp(name)).length).toBeGreaterThan(0);
    expect(within(card).getAllByText(/Parejo|Carga de más|Carga de menos/).length).toBe(3);
    // the demo has one favor: Mateo did one of Valentina's turns last week
    expect(within(card).getByText('Le debes 1 turno a Mateo')).toBeInTheDocument();
    // streaks are off by default
    expect(within(card).queryByText('Rachas y logros')).toBeNull();
  });

  it('shows streaks and achievements when the household turns them on', async () => {
    await renderApp('/stats', { setup: (r) => Object.assign(dbOf(r).rotation[0]!, { streaks_enabled: true }) });
    const card = (await screen.findByRole('heading', { name: /Reparto de la carga/ })).closest('div[data-section]') as HTMLElement;
    expect(within(card).getByText('Rachas y logros')).toBeInTheDocument();
    expect(within(card).getAllByText('Primer turno').length).toBeGreaterThan(0);
  });

  it('tells Mateo on home who owes him, explains why, and lets him forgive it', async () => {
    const user = userEvent.setup();
    await renderApp('/', { signedInAs: MATEO.id });
    const row = await screen.findByRole('button', { name: /Valentina te debe 1 turno/ });
    await user.click(row);
    const dialog = await screen.findByRole('dialog', { name: 'Valentina te debe 1 turno' });
    expect(within(dialog).getByText(/Marcaste hecho el turno de Valentina/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Perdonar' }));
    await waitFor(() => expect(screen.queryByText('Valentina te debe 1 turno')).toBeNull());
  });

  it('asks who did it when marking someone else’s turn done, and offers/takes turns from the menu', async () => {
    const user = userEvent.setup();
    const { repo } = await renderApp('/chores');
    await screen.findByRole('heading', { level: 1, name: 'Tareas y obligaciones' });
    const db = dbOf(repo);
    const week = startOfWeek(todayISO());
    const mateoTurn = db.assignments.find((a) => a.assignee_id === MATEO.id && a.status === 'pending' && a.week_start === week)!;
    const choreTitle = db.chores.find((c) => c.id === mateoTurn.chore_id)!.title;

    // Clicking check on Mateo's turn asks who actually did it
    const row = screen.getAllByRole('listitem').find((li) => within(li).queryByText(choreTitle) && within(li).queryByText('MA'))!;
    await user.click(within(row).getByRole('button', { name: 'Marcar como hecha' }));
    const ask = await screen.findByRole('dialog', { name: `¿Quién hizo «${choreTitle}»?` });
    await user.click(within(ask).getByRole('button', { name: /Lo hizo Mateo/ }));
    await waitFor(() => expect(db.completions.find((c) => c.assignment_id === mateoTurn.id)?.completed_by).toBe(MATEO.id));

    // My own pending turn has "Ofrecer turno" right in the ⋮ menu
    const myTurn = db.assignments.find((a) => a.assignee_id === VALENTINA.id && a.status === 'pending' && a.week_start === mateoTurn.week_start);
    if (myTurn) {
      const myTitle = db.chores.find((c) => c.id === myTurn.chore_id)!.title;
      const myRow = screen.getAllByRole('listitem').find((li) => within(li).queryByText(myTitle) && within(li).queryByText('VA'))!;
      await user.click(within(myRow).getByRole('button', { name: 'Acciones' }));
      await user.click(screen.getByRole('menuitem', { name: 'Ofrecer turno' }));
      await waitFor(() => expect(db.assignments.find((a) => a.id === myTurn.id)?.offered_by).toBe(VALENTINA.id));
    }
  });
});
