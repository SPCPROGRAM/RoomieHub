#!/usr/bin/env node
// Regenerates supabase/setup_all.sql: every migration, in order, in one file for a NEW, empty project.
// Usage: npm run db:bundle        (writes the file)
//        node scripts/build-setup-all.mjs --check   (exits 1 if the file is out of date)
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const migrationsDir = join(root, 'supabase', 'migrations');
const target = join(root, 'supabase', 'setup_all.sql');

const HEADER =
  '-- RoomieHub: todas las migraciones en un solo archivo (generado). Solo para un proyecto NUEVO y vacío.\n' +
  '-- No lo edites a mano: cambia supabase/migrations/ y corre `npm run db:bundle`.\n';

export function migrationFiles() {
  return readdirSync(migrationsDir).filter((f) => /^\d{14}_.+\.sql$/.test(f)).sort();
}

export function buildSetupAll() {
  const parts = migrationFiles().map((f) => {
    const sql = readFileSync(join(migrationsDir, f), 'utf8').replace(/\r\n/g, '\n').trimEnd();
    return `-- ===== ${f} =====\n${sql}\n`;
  });
  return `${HEADER}\n${parts.join('\n')}`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const next = buildSetupAll();
  if (process.argv.includes('--check')) {
    const current = existsSync(target) ? readFileSync(target, 'utf8').replace(/\r\n/g, '\n') : '';
    if (current !== next) {
      console.error('supabase/setup_all.sql está desactualizado: corre `npm run db:bundle`.');
      process.exit(1);
    }
    console.log('supabase/setup_all.sql al día.');
  } else {
    writeFileSync(target, next);
    console.log(`supabase/setup_all.sql: ${migrationFiles().length} migraciones.`);
  }
}
