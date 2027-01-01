// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script without type declarations
import { buildSetupAll, migrationFiles } from '../../scripts/build-setup-all.mjs';

const current = readFileSync('supabase/setup_all.sql', 'utf8').replace(/\r\n/g, '\n');

describe('supabase/setup_all.sql', () => {
  it('includes every migration', () => {
    for (const file of migrationFiles() as string[]) expect(current, `falta ${file}: corre npm run db:bundle`).toContain(`-- ===== ${file} =====`);
  });

  it('is exactly what npm run db:bundle generates', () => {
    expect(current === buildSetupAll(), 'setup_all.sql desactualizado: corre npm run db:bundle').toBe(true);
  });
});
