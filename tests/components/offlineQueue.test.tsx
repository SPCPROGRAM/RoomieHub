import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/App';
import i18n from '@/i18n';
import { routes } from '@/router/routes';
import { DemoRepository } from '@/services/demoRepository';
import { DEMO_USERS } from '@/services/demoSeed';

/** The demo backend posing as the real one, so offline rules apply (the demo never goes offline). */
function realLike() {
  const repo = new DemoRepository(localStorage);
  repo.reset();
  repo.signInAs(DEMO_USERS[0]!.id);
  Object.defineProperty(repo, 'mode', { value: 'supabase' });
  return repo;
}

function setOnline(value: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value);
  window.dispatchEvent(new Event(value ? 'online' : 'offline'));
}

afterEach(() => vi.restoreAllMocks());

describe('offline queue on screen (v0.7)', () => {
  it('a turn marked offline shows as done at once and is sent when the connection returns', async () => {
    await i18n.changeLanguage('es');
    localStorage.clear();
    const repo = realLike();
    const complete = vi.spyOn(repo, 'completeAssignment');
    const router = createMemoryRouter(routes, { initialEntries: ['/chores?mine=1'] });
    render(
      <AppProviders repository={repo} withServiceWorker={false}>
        <RouterProvider router={router} />
      </AppProviders>,
    );
    const first = (await screen.findAllByRole('button', { name: 'Marcar como hecha' }))[0]!;
    const row = first.closest('li')!;

    act(() => setOnline(false));
    expect(await screen.findByText(/puedes marcar tareas/i)).toBeInTheDocument();
    await userEvent.click(first);
    expect(await screen.findByText(/Guardado en el teléfono/)).toBeInTheDocument();
    expect(complete).not.toHaveBeenCalled();
    expect(within(row).getByRole('button', { name: 'Desmarcar' })).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByText('1 cambio por enviar.')).toBeInTheDocument();

    act(() => setOnline(true));
    await waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/Se envió 1 cambio/)).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Desmarcar' })).toBeInTheDocument();
  });
});
