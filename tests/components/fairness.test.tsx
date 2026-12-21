import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { DemoDB } from '@/services/demoSeed';
import { MATEO, renderApp } from '../helpers/renderApp';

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

  it('tells Mateo on home who owes him', async () => {
    await renderApp('/', { signedInAs: MATEO.id });
    expect(await screen.findByText('Valentina te debe 1 turno')).toBeInTheDocument();
  });
});
