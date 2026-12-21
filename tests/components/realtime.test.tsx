import { act, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/App';
import i18n from '@/i18n';
import { routes } from '@/router/routes';
import { DemoRepository } from '@/services/demoRepository';
import { DEMO_USERS, type DemoDB } from '@/services/demoSeed';
import { partsForTables } from '@/services/repository';
import type { Snapshot } from '@/domain/types';

/** A demo backend whose realtime says which table changed, like Supabase does. */
class TableAwareDemo extends DemoRepository {
  emit: ((table?: string) => void) | null = null;
  override subscribe(_apartmentId: string, onChange: (table?: string) => void) {
    this.emit = onChange;
    return () => {
      this.emit = null;
    };
  }
  override async loadParts(apartmentId: string, tables: readonly string[]): Promise<Partial<Snapshot>> {
    const full = await this.loadSnapshot(apartmentId);
    const keys = partsForTables(tables) ?? [];
    return Object.fromEntries(keys.map((k) => [k, full[k]]));
  }
}

describe('incremental realtime (v0.7)', () => {
  it('maps changed tables to the parts to reload; unknown ones mean everything', () => {
    expect(partsForTables(['house_notes', 'comments'])).toEqual(['notes', 'comments']);
    expect(partsForTables(['expenses'])).toEqual(['expenses', 'shares']);
    expect(partsForTables(['apartment_members'])).toBeNull();
    expect(partsForTables([])).toBeNull();
  });

  it('a note added by another roomie shows up reloading only the board', async () => {
    await i18n.changeLanguage('es');
    localStorage.setItem('rh.mode', 'demo');
    const repo = new TableAwareDemo(localStorage);
    repo.reset();
    repo.signInAs(DEMO_USERS[0]!.id);
    const router = createMemoryRouter(routes, { initialEntries: ['/house'] });
    render(
      <AppProviders repository={repo} withServiceWorker={false}>
        <RouterProvider router={router} />
      </AppProviders>,
    );
    await screen.findByText('Chapinero-301');
    const full = vi.spyOn(repo, 'loadSnapshot');
    const parts = vi.spyOn(repo, 'loadParts');

    const db = (repo as unknown as { db: DemoDB }).db;
    const apt = db.apartments[0]!.id;
    db.notes!.push({ id: 'n-new', apartment_id: apt, kind: 'notice', title: 'Llega el técnico del gas', body: null, pinned: false, expires_on: null, created_by: DEMO_USERS[1]!.id, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    act(() => repo.emit?.('house_notes'));
    await act(async () => {
      vi.advanceTimersByTime(450);
    });
    vi.useRealTimers();
    expect(await screen.findByText('Llega el técnico del gas')).toBeInTheDocument();
    expect(parts).toHaveBeenCalledWith(apt, ['house_notes']);
    // loadParts of this fake reads through loadSnapshot once; no extra full reload happened
    expect(full).toHaveBeenCalledTimes(1);
  });
});
