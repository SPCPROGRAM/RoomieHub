import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DemoDB } from '@/services/demoSeed';
import { DEMO_APARTMENT_ID } from '@/services/demoSeed';
import { renderApp, VALENTINA } from '../helpers/renderApp';

const dbOf = (repo: unknown) => (repo as { db: DemoDB }).db;

describe('tasks with an exact time (v0.7)', () => {
  // Monday 10:00 in Bogotá (15:00 UTC): the same weekday in the CI's UTC and on a Colombian phone
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-21T15:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('marks a task from home in a few taps and lists it in "Mis tareas de hoy"', async () => {
    const user = userEvent.setup();
    const { repo } = await renderApp('/');
    await screen.findByRole('heading', { name: /Valentina/ });
    await user.click(screen.getAllByRole('button', { name: 'Marcar tarea' })[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Marcar tarea' });
    await user.type(within(dialog).getByLabelText('¿Qué?'), 'Sacar la basura orgánica');
    // default: in 30 minutes, for me, planned
    expect(within(dialog).getByRole('button', { name: 'En 30 min' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(dialog).getByRole('button', { name: 'Marcar tarea' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const task = dbOf(repo).adhoc!.find((x) => x.title === 'Sacar la basura orgánica')!;
    expect(task).toMatchObject({ assignee_id: VALENTINA.id, created_by: VALENTINA.id, status: 'planned', scheduled_at: '2026-12-21T15:30:00.000Z' });
    const card = screen.getByRole('heading', { name: 'Mis tareas de hoy' }).closest('div[data-section]') as HTMLElement;
    expect(within(card).getByText('Sacar la basura orgánica')).toBeInTheDocument();
  });

  it('offers to close a pending turn of the same chore; "ya la hice" closes it', async () => {
    const user = userEvent.setup();
    const { repo } = await renderApp('/');
    await screen.findByRole('heading', { name: /Valentina/ });
    const db = dbOf(repo);
    const turn = db.assignments.find((a) => a.assignee_id === VALENTINA.id && a.status === 'pending' && a.week_start === '2026-12-21')!;
    const title = db.chores.find((c) => c.id === turn.chore_id)!.title;

    await user.click(screen.getAllByRole('button', { name: 'Marcar tarea' })[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Marcar tarea' });
    await user.type(within(dialog).getByLabelText('¿Qué?'), title.slice(0, 6));
    await user.click(within(dialog).getByRole('button', { name: title }));
    await user.click(within(dialog).getByRole('tab', { name: 'Ya la hice' }));
    expect(within(dialog).getByText(/¿Es tu turno de/)).toBeInTheDocument();
    await user.click(within(dialog).getAllByRole('button', { name: 'Ya la hice' }).at(-1)!);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const after = await repo.loadSnapshot(DEMO_APARTMENT_ID);
    expect(after.assignments.find((a) => a.id === turn.id)!.status).toBe('done');
    const task = after.adhoc!.find((x) => x.linked_assignment_id === turn.id)!;
    expect(task).toMatchObject({ status: 'done', done_by: VALENTINA.id });
  });

  it('warns about a clash with another task at the same time', async () => {
    const user = userEvent.setup();
    const { repo } = await renderApp('/');
    await screen.findByRole('heading', { name: /Valentina/ });
    await repo.createAdhocTask(DEMO_APARTMENT_ID, { title: 'Llamada con el arrendador', chore_id: null, assignee_id: VALENTINA.id, scheduled_at: '2026-12-21T15:40:00Z', duration_min: 30, note: null, linked_assignment_id: null });
    act(() => document.dispatchEvent(new Event('visibilitychange'))); // the app refreshes its snapshot
    expect((await screen.findAllByText('Llamada con el arrendador')).length).toBeGreaterThan(0);
    await user.click(screen.getAllByRole('button', { name: 'Marcar tarea' })[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Marcar tarea' });
    expect(within(dialog).getByText(/Choca con: Llamada con el arrendador/)).toBeInTheDocument();
  });

  it('runs the push buttons: ?action=done completes, ?action=snooze moves it 30 min', async () => {
    const DONE_ID = 'ad000000-0000-4000-8000-000000000001';
    const SNOOZE_ID = 'ad000000-0000-4000-8000-000000000002';
    const pin = (r: unknown) => {
      const db = dbOf(r);
      const [a, b] = db.adhoc!.filter((x) => x.status === 'planned');
      Object.assign(a!, { id: DONE_ID, assignee_id: VALENTINA.id, scheduled_at: '2026-12-21T14:55:00.000Z' });
      Object.assign(b!, { id: SNOOZE_ID, assignee_id: VALENTINA.id, scheduled_at: '2026-12-21T14:55:00.000Z' });
    };
    // the app is opened from the notification's "Hecho" button
    const first = await renderApp(`/?task=${DONE_ID}&action=done`, { setup: pin });
    await waitFor(() => expect(dbOf(first.repo).adhoc!.find((x) => x.id === DONE_ID)!.status).toBe('done'));
    expect(await screen.findByText('Tarea hecha')).toBeInTheDocument();
    await waitFor(() => expect(first.router.state.location.search).toBe(`?task=${DONE_ID}`));
    first.unmount();

    const second = await renderApp(`/?task=${SNOOZE_ID}&action=snooze`, { setup: pin });
    await waitFor(() => expect(dbOf(second.repo).adhoc!.find((x) => x.id === SNOOZE_ID)!.scheduled_at).toBe('2026-12-21T15:30:00.000Z'));
  });

  it('shows the task detail with its actions (?task=<id>)', async () => {
    const user = userEvent.setup();
    const ID = 'ad000000-0000-4000-8000-000000000003';
    await renderApp(`/?task=${ID}`, {
      setup: (r) => Object.assign(dbOf(r).adhoc!.find((x) => x.assignee_id === null)!, { id: ID }),
    });
    const dialog = await screen.findByRole('dialog', { name: 'Recibir el domicilio del mercado' });
    expect(within(dialog).getByText('Disponible')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Tomar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText('Te quedaste con la tarea')).toBeInTheDocument();
  });
});
