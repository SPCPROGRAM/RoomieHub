import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { DemoRepository } from '@/services/demoRepository';
import { DEMO_USERS, type DemoDB } from '@/services/demoSeed';
import { renderApp } from '../helpers/renderApp';

const [VALENTINA, MATEO] = DEMO_USERS;
const dbOf = (repo: DemoRepository) => (repo as unknown as { db: DemoDB }).db;
/** As if these people had just signed up (no guide seen yet). */
const asNew = (repo: DemoRepository) => dbOf(repo).profiles.forEach((p) => Object.assign(p, { onboarding_version: null, onboarding_completed_at: null }));

describe('quick guide (v0.7)', () => {
  it('opens on the first visit, "Saltar" saves it and it does not come back', async () => {
    localStorage.clear();
    const { repo, router, unmount } = await renderApp('/', { setup: asNew });
    const tour = await screen.findByRole('dialog', { name: 'Te damos la bienvenida a RoomieHub' });
    expect(within(tour).getByText('Paso 1 de 6')).toBeInTheDocument(); // owner: includes the admin step
    await userEvent.click(within(tour).getByRole('button', { name: 'Siguiente' }));
    expect(await screen.findByRole('dialog', { name: 'Tus turnos de la semana' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Saltar' }));
    await waitFor(() => expect(screen.queryByTestId('tour')).not.toBeInTheDocument());
    await waitFor(() => expect(dbOf(repo).profiles.find((p) => p.id === VALENTINA!.id)).toMatchObject({ onboarding_version: 1 }));
    expect(dbOf(repo).profiles.find((p) => p.id === VALENTINA!.id)!.onboarding_completed_at).toBeTruthy();

    await act(() => router.navigate('/chores'));
    await act(() => router.navigate('/'));
    expect(screen.queryByTestId('tour')).not.toBeInTheDocument();
    unmount();
  });

  it('members see the steps for them (no admin step), and Escape closes it', async () => {
    localStorage.clear();
    await renderApp('/', { signedInAs: MATEO!.id, setup: asNew });
    const tour = await screen.findByRole('dialog', { name: 'Te damos la bienvenida a RoomieHub' });
    expect(within(tour).getByText('Paso 1 de 5')).toBeInTheDocument();
    for (let i = 0; i < 4; i++) await userEvent.click(within(screen.getByTestId('tour')).getByRole('button', { name: 'Siguiente' }));
    expect(screen.getByRole('dialog', { name: 'Avisos y app' })).toBeInTheDocument();
    expect(screen.queryByText('Para quien administra')).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('tour')).not.toBeInTheDocument());
  });

  it('people who used RoomieHub before get a card once, never the guide by surprise', async () => {
    localStorage.clear();
    const { repo } = await renderApp('/');
    expect(await screen.findByText('Guía rápida')).toBeInTheDocument();
    expect(screen.queryByTestId('tour')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ahora no' }));
    await waitFor(() => expect(screen.queryByText('Guía rápida')).not.toBeInTheDocument());
    expect(dbOf(repo).profiles.find((p) => p.id === VALENTINA!.id)!.onboarding_completed_at).toBeTruthy();
  });

  it('comes back for an apartment joined after seeing it, and can be replayed from Ajustes', async () => {
    localStorage.clear();
    await renderApp('/', {
      setup: (repo) => {
        const db = dbOf(repo);
        db.profiles.forEach((p) => Object.assign(p, { onboarding_version: 1, onboarding_completed_at: '2026-01-01T00:00:00.000Z' }));
        const me = db.members.find((m) => m.user_id === VALENTINA!.id)!;
        me.joined_at = '2026-02-01T00:00:00.000Z';
      },
    });
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Te damos la bienvenida a RoomieHub' })).getByRole('button', { name: 'Saltar' }));
    await waitFor(() => expect(screen.queryByTestId('tour')).not.toBeInTheDocument());
  });

  it('Ajustes → Ayuda replays the guide', async () => {
    localStorage.clear();
    await renderApp('/settings');
    await userEvent.click(await screen.findByRole('button', { name: /Ayuda e información/ }));
    expect(await screen.findByText('¿Qué pasa si no tengo conexión?')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Ver guía rápida otra vez' }));
    expect(await screen.findByRole('dialog', { name: 'Te damos la bienvenida a RoomieHub' })).toBeInTheDocument();
  });
});
