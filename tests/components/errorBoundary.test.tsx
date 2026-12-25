import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from '@/components/feedback/ErrorBoundary';
import { clearErrors, errorsAsText, logError, readErrors, sanitize } from '@/lib/errorLog';
import i18n from '@/i18n';
import { renderApp } from '../helpers/renderApp';

let broken = true;
function Flaky() {
  const [n] = useState(0);
  if (broken) throw new Error(`boom ${n}`);
  return <p>Pantalla bien</p>;
}

describe('errors (v0.7)', () => {
  beforeEach(() => {
    clearErrors();
    broken = true;
  });

  it('cleans private data out of messages', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijk';
    const s = sanitize(`fail ${jwt} for ana@mail.com at https://x.supabase.co/rest/v1/chores?apikey=secret#frag sb_secret_abcdefghijklmnop`);
    expect(s).not.toMatch(/eyJ|ana@mail|apikey|secret_abc/);
    expect(s).toContain('https://x.supabase.co/rest/v1/chores');
  });

  it('keeps the newest 30 entries', () => {
    for (let i = 0; i < 35; i++) logError(new Error(`e${i}`), '/chores');
    const list = readErrors();
    expect(list).toHaveLength(30);
    expect(list[0]!.message).toBe('Error: e34');
    expect(errorsAsText(list)).toContain('/chores');
  });

  it('a crashing screen shows a way out, is logged, and retry renders it again', async () => {
    await i18n.changeLanguage('es');
    const user = userEvent.setup();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <ErrorBoundary>
        <Flaky />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Esta pantalla tuvo un problema');
    expect(readErrors()[0]!.message).toBe('Error: boom 0');
    broken = false;
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(screen.getByText('Pantalla bien')).toBeInTheDocument();
  });

  it('lists the log in Ajustes → Información and clears it', async () => {
    logError(new Error('algo falló'), '/stats');
    const user = userEvent.setup();
    await renderApp('/about');
    expect(await screen.findByText('Error: algo falló')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Borrar registro' }));
    expect(screen.getByText('Sin errores registrados.')).toBeInTheDocument();
    expect(readErrors()).toEqual([]);
  });
});
