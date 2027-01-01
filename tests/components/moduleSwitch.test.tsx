import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { DemoRepository } from '@/services/demoRepository';
import { DEMO_APARTMENT_ID, DEMO_USERS, type DemoDB } from '@/services/demoSeed';
import { renderApp } from '../helpers/renderApp';

const [VALENTINA, MATEO] = DEMO_USERS;
const navLinks = () => screen.getAllByRole('navigation', { name: 'Navegación principal' }).flatMap((n) => within(n).queryAllByRole('link'));
const hasLink = (name: string) => navLinks().some((l) => l.textContent?.includes(name));

describe('Finanzas y Mercado por apartamento (v0.7)', () => {
  it('a new apartment has both off: hidden from the menu and the URL leads home', async () => {
    const { router } = await renderApp('/finances');
    await screen.findByRole('heading', { name: /(Buenos días|Buenas tardes|Buenas noches), Valentina/ });
    expect(router.state.location.pathname).toBe('/');
    expect(hasLink('Finanzas')).toBe(false);
    expect(hasLink('Mercado')).toBe(false);
  });

  it('the owner switches Finanzas on (with an explanation) and off (nothing is deleted)', async () => {
    const user = userEvent.setup();
    const { repo } = await renderApp('/settings');
    const finances = await screen.findByRole('switch', { name: /Finanzas/ });
    expect(finances).toHaveAttribute('aria-checked', 'false');

    await user.click(finances);
    const on = await screen.findByRole('dialog', { name: '¿Activar Finanzas?' });
    expect(within(on).getByText(/registrar gastos/)).toBeInTheDocument();
    await user.click(within(on).getByRole('button', { name: 'Activar' }));
    await waitFor(() => expect(screen.getByRole('switch', { name: /Finanzas/ })).toHaveAttribute('aria-checked', 'true'));
    expect(hasLink('Finanzas')).toBe(true);
    const before = (repo as unknown as { db: DemoDB }).db.expenses.length;

    await user.click(screen.getByRole('switch', { name: /Finanzas/ }));
    const off = await screen.findByRole('dialog', { name: '¿Desactivar Finanzas?' });
    expect(within(off).getByText(/No se borra nada/)).toBeInTheDocument();
    await user.click(within(off).getByRole('button', { name: 'Desactivar' }));
    await waitFor(() => expect(hasLink('Finanzas')).toBe(false));
    expect((repo as unknown as { db: DemoDB }).db.expenses.length).toBe(before);
  });

  it('members see the switches but cannot change them; the demo refuses writes while off', async () => {
    await renderApp('/settings', { signedInAs: MATEO!.id });
    expect(await screen.findByRole('switch', { name: /Mercado/ })).toBeDisabled();
    expect(screen.getByText('Solo el propietario o un administrador puede cambiarlos.')).toBeInTheDocument();

    const repo = new DemoRepository(localStorage);
    repo.reset();
    repo.signInAs(MATEO!.id);
    await expect(repo.createShoppingItem(DEMO_APARTMENT_ID, { name: 'Leche', quantity: 1, unit: null, category_id: null, assigned_to: null, estimated_price: null, notes: null })).rejects.toThrow('module_off');
    await expect(repo.setApartmentModules(DEMO_APARTMENT_ID, { shopping: true })).rejects.toThrow('forbidden');
    repo.signInAs(VALENTINA!.id);
    await repo.setApartmentModules(DEMO_APARTMENT_ID, { shopping: true });
    repo.signInAs(MATEO!.id);
    await repo.createShoppingItem(DEMO_APARTMENT_ID, { name: 'Leche', quantity: 1, unit: null, category_id: null, assigned_to: null, estimated_price: null, notes: null });
  });

  it('a change made by an admin elsewhere reaches this phone live', async () => {
    let emit: ((table?: string) => void) | null = null;
    const { repo } = await renderApp('/', {
      setup: (r) => {
        r.subscribe = (_apt, onChange) => {
          emit = onChange;
          return () => undefined;
        };
      },
    });
    await screen.findByRole('heading', { name: /(Buenos días|Buenas tardes|Buenas noches), Valentina/ });
    expect(hasLink('Mercado')).toBe(false);
    await repo.setApartmentModules(DEMO_APARTMENT_ID, { shopping: true });
    await act(async () => {
      emit?.('apartments');
      await new Promise((r) => setTimeout(r, 500));
    });
    await waitFor(() => expect(hasLink('Mercado')).toBe(true));
  });
});
