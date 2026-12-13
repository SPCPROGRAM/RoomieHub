import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../helpers/renderApp';

describe('chore participants', () => {
  it('rotates a chore among only some roomies and shows it in the catalog', async () => {
    const user = userEvent.setup();
    await renderApp('/chores?new=1');
    const dialog = await screen.findByRole('dialog', { name: 'Nueva tarea' });
    await user.type(within(dialog).getByLabelText('Nombre de la tarea'), 'Baño de arriba');
    expect(within(dialog).getByText('¿Quiénes participan?')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Todos' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(within(dialog).getByRole('button', { name: /Mateo/ }));
    await user.click(within(dialog).getByRole('button', { name: /Sofía/ }));
    expect(within(dialog).getByText('2 de 3')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Todos' })).toHaveAttribute('aria-pressed', 'false');

    // the live preview only uses the chosen people
    const preview = within(dialog).getByText('Así queda esta semana').parentElement!;
    expect(within(preview).queryByText(/Valentina|^Tú$/)).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('tab', { name: /Catálogo/ }));
    expect(await screen.findByText('2 de 3')).toBeInTheDocument();
  });

  it('hides the participant picker for a fixed person', async () => {
    const user = userEvent.setup();
    await renderApp('/chores?new=1');
    const dialog = await screen.findByRole('dialog', { name: 'Nueva tarea' });
    await user.click(within(dialog).getByRole('radio', { name: /Persona fija/ }));
    expect(within(dialog).queryByText('¿Quiénes participan?')).not.toBeInTheDocument();
  });
});
