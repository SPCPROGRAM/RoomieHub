import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../helpers/renderApp';

describe('charts (v0.7)', () => {
  it('every chart can be read as a plain table and back', async () => {
    const user = userEvent.setup();
    await renderApp('/stats', { modules: true });
    await screen.findByRole('heading', { level: 1, name: 'Estadísticas' });
    const toggle = screen.getByRole('button', { name: 'Ver como tabla: Gastos por mes' });
    await user.click(toggle);
    const back = screen.getByRole('button', { name: 'Ver gráfico: Gastos por mes' });
    expect(back).toHaveAttribute('aria-pressed', 'true');
    // the visible table: a header row and one row per month with the amount written out
    const table = back.closest('figure')!.querySelector('table')!;
    expect(table.className).not.toContain('sr-only');
    expect(within(table).getAllByRole('row')).toHaveLength(7);
    await user.click(back);
    expect(screen.getByRole('button', { name: 'Ver como tabla: Gastos por mes' })).toBeInTheDocument();
  });
});
