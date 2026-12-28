import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { addDays, todayISO } from '@/domain/dates';
import type { DemoDB } from '@/services/demoSeed';
import { DEMO_APARTMENT_ID } from '@/services/demoSeed';
import { MATEO, renderApp, VALENTINA } from '../helpers/renderApp';

const dbOf = (repo: unknown) => (repo as { db: DemoDB }).db;

describe('convivencia (v0.6)', () => {
  it('creates a one-off task for someone, with its single turn', async () => {
    const user = userEvent.setup();
    const { repo } = await renderApp('/chores');
    await screen.findByRole('heading', { level: 1, name: 'Tareas y obligaciones' });

    await user.click(screen.getByRole('button', { name: 'Tarea puntual' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nueva tarea puntual' });
    expect(within(dialog).queryByText('Frecuencia')).toBeNull();
    await user.type(within(dialog).getByLabelText('Nombre de la tarea'), 'Llamar al plomero');
    await user.click(within(dialog).getByRole('button', { name: 'En una semana' }));
    await user.selectOptions(within(dialog).getByLabelText('¿Quién se encarga?'), MATEO.id);
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const snap = await repo.loadSnapshot(DEMO_APARTMENT_ID);
    const created = snap.chores.find((c) => c.title === 'Llamar al plomero')!;
    expect(created).toMatchObject({ frequency: 'once', due_on: addDays(todayISO(), 7), rotation_mode: 'fixed', fixed_assignee_id: MATEO.id });
    const turns = snap.assignments.filter((a) => a.chore_id === created.id);
    expect(turns).toEqual([expect.objectContaining({ assignee_id: MATEO.id, due_date: addDays(todayISO(), 7), status: 'pending' })]);

    await user.click(screen.getByRole('tab', { name: /Catálogo/ }));
    const section = await screen.findByRole('heading', { name: 'Tareas puntuales' });
    expect(within(section.closest('section')!).getByText('Llamar al plomero')).toBeInTheDocument();
  });

  it('reminds a roomie of their turn once a day', async () => {
    const user = userEvent.setup();
    const { repo } = await renderApp('/chores');
    await screen.findByRole('heading', { level: 1, name: 'Tareas y obligaciones' });
    const snap = await repo.loadSnapshot(DEMO_APARTMENT_ID);
    const target = snap.assignments.find((a) => a.assignee_id === MATEO.id && a.status === 'pending' && a.week_start === snap.assignments.find((x) => x.due_date >= todayISO())?.week_start)!;
    const title = snap.chores.find((c) => c.id === target.chore_id)!.title;

    const row = screen.getAllByRole('listitem').find((li) => within(li).queryByText(title) && within(li).queryByText('MA'))!;
    await user.click(within(row).getByRole('button', { name: 'Acciones' }));
    await user.click(screen.getByRole('menuitem', { name: /Recordarle a Mateo/ }));
    expect(await screen.findByText(/en la app real Mateo recibiría una notificación/)).toBeInTheDocument();
    expect(dbOf(repo).nudges).toHaveLength(1);

    await user.click(within(row).getByRole('button', { name: 'Acciones' }));
    expect(screen.getByRole('menuitem', { name: 'Recordado hoy' })).toBeDisabled();
  });

  it('house board: shows the WiFi, adds a notice, and only the author or admin can edit', async () => {
    const user = userEvent.setup();
    const { repo, unmount } = await renderApp('/house');
    await screen.findByRole('heading', { level: 1, name: 'Tablero del hogar' });
    expect(screen.getByText('Chapinero-301')).toBeInTheDocument();
    expect(screen.queryByText('casa301demo')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Ver clave' }));
    expect(screen.getByText('casa301demo')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Llamar a Administración del edificio/ })).toHaveAttribute('href', 'tel:6015550123');

    await user.click(screen.getByRole('button', { name: 'Agregar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Agregar al tablero' });
    await user.type(within(dialog).getByLabelText('Aviso'), 'Llega el técnico del gas');
    await user.click(within(dialog).getByRole('button', { name: 'Mañana' }));
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Llega el técnico del gas')).toBeInTheDocument();
    const saved = dbOf(repo).notes!.find((n) => n.title === 'Llega el técnico del gas')!;
    expect(saved).toMatchObject({ kind: 'notice', expires_on: addDays(todayISO(), 1), created_by: VALENTINA.id });
    unmount();

    // Mateo sees everything but may only edit his own note
    await renderApp('/house', { signedInAs: MATEO.id });
    await screen.findByRole('heading', { level: 1, name: 'Tablero del hogar' });
    expect(screen.queryByRole('button', { name: 'Editar: Chapinero-301' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Editar: Lo que se usa, se lava el mismo día' })).toBeInTheDocument();
  });

  it('offers to give back covered turns after coming back, when the household uses it', async () => {
    const user = userEvent.setup();
    const { repo } = await renderApp('/chores');
    await screen.findByRole('heading', { level: 1, name: 'Tareas y obligaciones' });
    const today = todayISO();
    const db = dbOf(repo);

    // Valentina was away last week; Mateo did one of her turns
    const covered = db.assignments.find((a) => a.status === 'done' && a.assignee_id === MATEO.id && a.due_date < today)!;
    covered.original_assignee_id = VALENTINA.id;
    const upcoming = db.assignments.filter((a) => a.assignee_id === MATEO.id && a.original_assignee_id === MATEO.id && a.status === 'pending' && a.due_date >= today);
    await repo.addAbsence(DEMO_APARTMENT_ID, { user_id: VALENTINA.id, starts_on: addDays(covered.due_date, -1), ends_on: addDays(today, -1) < covered.due_date ? covered.due_date : addDays(today, -1), note: null });

    // off by default: no question
    expect(screen.queryByText(/te cubrió 1 turno/)).toBeNull();
    await user.click(screen.getByRole('tab', { name: 'Rotación' }));
    await user.click(screen.getByRole('switch', { name: /Compensar turnos cubiertos/ }));
    await user.click(screen.getByRole('tab', { name: 'Esta semana' }));

    expect(await screen.findByText(/Mateo te cubrió 1 turno mientras no estabas/)).toBeInTheDocument();
    if (upcoming.length > 0) {
      await user.click(screen.getByRole('button', { name: 'Devolver 1 turno' }));
      expect(await screen.findByText('¡Gracias! Tomaste 1 turno.')).toBeInTheDocument();
      const given = db.assignments.filter((a) => a.assignee_id === VALENTINA.id && a.original_assignee_id === MATEO.id && a.swapped_at !== null);
      expect(given).toHaveLength(1);
    } else {
      await user.click(screen.getByRole('button', { name: 'Ahora no' }));
    }
    await waitFor(() => expect(screen.queryByText(/te cubrió 1 turno/)).toBeNull());
    expect(db.absences!.at(-1)!.settled_at).toBeTruthy();
  });

  it('home-alone mode: shows banner, Solo badge, hides swap, and skips/restores solo turns', async () => {
    const user = userEvent.setup();
    const { repo } = await renderApp('/chores');
    await screen.findByRole('heading', { level: 1, name: 'Tareas y obligaciones' });
    const today = todayISO();
    const endsOn = addDays(today, 6);
    const db = dbOf(repo);

    // Every roomie except Valentina is away for 7 days
    const others = db.members.filter((m) => m.left_at === null && m.user_id !== VALENTINA.id);
    for (const m of others) {
      await repo.addAbsence(DEMO_APARTMENT_ID, { user_id: m.user_id, starts_on: today, ends_on: endsOn, note: null });
    }
    for (const a of db.assignments) {
      if (a.status === 'pending' && a.due_date >= today && a.due_date <= endsOn && a.assignee_id !== VALENTINA.id) {
        a.assignee_id = VALENTINA.id;
      }
    }
    await user.click(screen.getByRole('tab', { name: 'Rotación' }));
    await user.click(screen.getByRole('tab', { name: 'Esta semana' }));

    expect(await screen.findByText(/Estás solo en casa hasta el/)).toBeInTheDocument();
    expect(screen.queryByText(/^Cubre a /)).toBeNull();
    expect(screen.getAllByText('Solo en casa').length).toBeGreaterThan(0);

    const soloRow = screen.getAllByText('Solo en casa')[0]!.closest('li')!;
    await user.click(within(soloRow).getByRole('button', { name: 'Acciones' }));
    expect(screen.queryByRole('menuitem', { name: 'Intercambiar turno' })).toBeNull();
    await user.click(within(soloRow).getByRole('button', { name: 'Acciones' }));

    const skipBtn = screen.getByRole('button', { name: /Omitir .* de estos días/ });
    await user.click(skipBtn);
    const confirmDialog = await screen.findByRole('dialog', { name: '¿Omitir los turnos de estos días?' });
    await user.click(within(confirmDialog).getByRole('button', { name: 'Confirmar' }));

    const restoreBtn = await screen.findByRole('button', { name: /Restaurar .* omitid/ });
    await user.click(restoreBtn);
    expect(await screen.findByRole('button', { name: /Omitir .* de estos días/ })).toBeInTheDocument();
  });
});
