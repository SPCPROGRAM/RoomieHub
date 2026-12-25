import { act, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderApp } from '../helpers/renderApp';
import type { DemoDB } from '@/services/demoSeed';
import { startOfWeek, todayISO } from '@/domain/dates';

describe('automatic week generation', () => {
  it('retries on the next refresh when the first insert fails', async () => {
    const week = startOfWeek(todayISO());
    let insert: ReturnType<typeof vi.fn> | undefined;
    await renderApp('/', {
      setup: (repo) => {
        const db = (repo as unknown as { db: DemoDB }).db;
        db.assignments = db.assignments.filter((a) => a.week_start !== week);
        const real = repo.insertAssignments.bind(repo);
        insert = vi.fn(real).mockRejectedValueOnce(new Error('offline'));
        repo.insertAssignments = insert as unknown as typeof repo.insertAssignments;
      },
    });
    await screen.findAllByText(/Valentina/);
    await waitFor(() => expect(insert).toHaveBeenCalledTimes(1));
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(insert).toHaveBeenCalledTimes(2));
  });
});
