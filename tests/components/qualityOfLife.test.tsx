import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DemoDB } from '@/services/demoSeed';
import type { DemoRepository } from '@/services/demoRepository';
import { renderApp, VALENTINA } from '../helpers/renderApp';

const dbOf = (repo: DemoRepository) => (repo as unknown as { db: DemoDB }).db;

afterEach(() => vi.restoreAllMocks());

describe('Fase 5 (v0.7): history, search and shortcuts', () => {
  it('searches the chore history and exports it to CSV', async () => {
    const user = userEvent.setup();
    const blobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
      blobs.push(b as Blob);
      return 'blob:x';
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await renderApp('/chores');
    await screen.findByRole('heading', { level: 1, name: 'Tareas y obligaciones' });
    await user.click(screen.getByRole('tab', { name: 'Historial' }));
    const search = await screen.findByLabelText('Buscar tarea, persona o nota');
    await user.type(search, 'basura');
    const list = await screen.findAllByText('Sacar basura y reciclaje');
    expect(list.length).toBeGreaterThan(0);
    expect(screen.queryByText('Limpiar cocina y estufa')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'CSV' }));
    expect(blobs).toHaveLength(1);
    const csv = await blobs[0]!.text();
    expect(csv.replace(/^\uFEFF/, '').split('\r\n')[0]).toBe('Fecha;Hora;Tarea;Hecha por;Estado;Nota');
    expect(csv).toContain('Sacar basura y reciclaje');
    expect(csv).not.toContain('Limpiar cocina y estufa');

    await user.clear(search);
    await user.type(search, 'xyz no existe');
    expect(await screen.findByText('Nada coincide con la búsqueda.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'CSV' })).toBeDisabled();
  });

  it('searches the task catalog', async () => {
    const user = userEvent.setup();
    await renderApp('/chores');
    await screen.findByRole('heading', { level: 1, name: 'Tareas y obligaciones' });
    await user.click(screen.getByRole('tab', { name: /^Catálogo/ }));
    await user.type(await screen.findByLabelText('Buscar tarea'), 'nevera');
    expect(await screen.findByText('Limpiar nevera')).toBeInTheDocument();
    expect(screen.queryByText('Limpiar baño')).not.toBeInTheDocument();
  });

  it('"Mis tareas de hoy" opens this week with only my turns', async () => {
    await renderApp('/chores?mine=1');
    await screen.findByRole('heading', { level: 1, name: 'Tareas y obligaciones' });
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Mías' })).toHaveAttribute('aria-selected', 'true'));
    expect(screen.getAllByRole('tab', { name: 'Esta semana' })[0]).toHaveAttribute('aria-selected', 'true');
  });

  it('"Reportar daño" opens the new report form', async () => {
    await renderApp('/maintenance?new=1');
    expect(await screen.findByRole('dialog', { name: 'Reportar daño' })).toBeInTheDocument();
  });
});

describe('new apartment with typical chores (v0.7)', () => {
  it('creates the ticked chores (Cocina, Baños, Basura) so the week is not empty', async () => {
    const user = userEvent.setup();
    const { repo } = await renderApp('/onboarding');
    await user.type(await screen.findByLabelText('Nombre del apartamento'), 'Apto nuevo');
    const group = screen.getByRole('group', { name: 'Empezar con tareas típicas' });
    for (const name of ['Cocina', 'Baños', 'Basura']) expect(within(group).getByRole('checkbox', { name: new RegExp(`^${name}`) })).toBeChecked();
    await user.click(within(group).getByRole('checkbox', { name: /^Baños/ }));
    await user.click(screen.getByRole('button', { name: 'Crear' }));
    await waitFor(() => {
      const apt = dbOf(repo).apartments.find((a) => a.name === 'Apto nuevo');
      expect(apt).toBeTruthy();
      const titles = dbOf(repo).chores.filter((c) => c.apartment_id === apt!.id).map((c) => c.title);
      expect(titles).toEqual(['Cocina', 'Basura']);
    });
    const apt = dbOf(repo).apartments.find((a) => a.name === 'Apto nuevo')!;
    expect(dbOf(repo).chores.find((c) => c.apartment_id === apt.id && c.title === 'Basura')).toMatchObject({ frequency: 'twice_weekly', created_by: VALENTINA.id });
  });
});
