// Size budget of the first load: the entry script plus every chunk index.html preloads.
// Run after `npm run build`. Fails (exit 1) when the gzip total goes over the budget.
import { readFileSync } from 'node:fs';
import { gzipSync, brotliCompressSync } from 'node:zlib';

// 160 → 165 (v0.7, guía rápida): el piso de librerías es ~116 KB y el texto en español viaja con la
// primera carga (se pinta sin esperar). Sube solo con una razón anotada aquí.
// 165 → 175 (v0.7, Finanzas y Mercado): el texto en español de las funciones nuevas (~1 KB por fase) va
// en la primera carga por la misma razón. Si Lighthouse (fase 7) baja de 90, partir es.ts por secciones.
// Sebastián (2026-12-21): no subir más este límite. Lo que no quepa se carga aparte (lazy). Ver docs/QUALITY.md.
const BUDGET_KB = 175;

const html = readFileSync('dist/index.html', 'utf8');
const files = [...new Set([...html.matchAll(/\/assets\/[^"]+\.js/g)].map((m) => m[0]))];
let gzip = 0;
let brotli = 0;
const rows = files.map((f) => {
  const data = readFileSync(`dist${f}`);
  const gz = gzipSync(data, { level: 9 }).length;
  gzip += gz;
  brotli += brotliCompressSync(data).length;
  return [f.replace('/assets/', ''), gz];
});
rows.sort((a, b) => b[1] - a[1]);
for (const [name, gz] of rows.slice(0, 6)) console.log(`  ${(gz / 1024).toFixed(1).padStart(6)} KB  ${name}`);
const kb = gzip / 1024;
console.log(`Initial JS: ${files.length} files, ${kb.toFixed(1)} KB gzip (${(brotli / 1024).toFixed(1)} KB brotli). Budget ${BUDGET_KB} KB gzip.`);
if (kb > BUDGET_KB) {
  console.error(`Over budget by ${(kb - BUDGET_KB).toFixed(1)} KB: check what entered the first load (lazy-load it).`);
  process.exit(1);
}
