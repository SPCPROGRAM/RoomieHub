# RoomieHub · guía para asistentes de IA

<!-- BORRADOR: reemplazar por el «Kit de mantenimiento» del dueño del proyecto cuando lo comparta. -->

PWA para roomies (tareas con rotación, tareas con hora, tablero, daños, calendario; Finanzas y Mercado opcionales).
Stack: React 19 + TypeScript + Vite + Tailwind v4, Supabase (Postgres + RLS + Edge Function `notify`), Vercel.
Idioma del producto y de la documentación: español (con traducción al inglés).

## Comandos

| Para | Comando |
|---|---|
| Desarrollo | `npm run dev` |
| Verificar todo (antes de cada commit) | `npm run typecheck && npm run lint && npm test && npm run build` |
| Solo base de datos (PGlite, sin Docker) | `npm run test:db` |
| E2E (Playwright) | `npm run test:e2e` |
| Regenerar `supabase/setup_all.sql` tras tocar migraciones | `npm run db:bundle` |

La CI corre en Linux con zona UTC: si una prueba depende de la fecha, córrela también con `TZ=UTC npx vitest run`.

## Arquitectura (dónde va cada cosa)

- `src/domain/`: lógica pura (rotación, dinero, fechas, equidad, social). Sin React ni Supabase. Siempre con pruebas en `tests/unit/`.
- `src/services/repository.ts`: contrato de datos. Dos implementaciones con **las mismas reglas**: `supabaseRepository.ts` (real) y `demoRepository.ts` (modo demo en el navegador). La UI nunca llama a Supabase directamente.
- `src/features/<módulo>/`: pantallas. `useHousehold()` da el snapshot, permisos (`isOwner`, `isAdmin`, `canWrite`) y `h.run(...)` para escribir con aviso.
- Textos: toda cadena nueva va en `src/i18n/locales/es.ts` **y** `en.ts`.
- Fechas y horas: usar la zona del apartamento (`apartments.timezone`, por defecto `America/Bogota`).

## Base de datos: reglas que no se negocian

- Cada cambio es una migración **nueva** en `supabase/migrations/` con fecha posterior. Nunca editar una ya aplicada en producción.
- Migraciones idempotentes (`if not exists`, `drop policy if exists`…) y **aditivas**: no borrar, renombrar ni cambiar tipos de columnas mientras haya una versión anterior de la app en uso.
- RLS en toda tabla nueva; FKs compuestas `(apartment_id, id)`; `revoke ... from public, anon` en funciones nuevas.
- Los permisos de tabla son amplios (migración de grants): para proteger columnas usar triggers o RPC, no `revoke` por columna.
- **Nunca** `supabase db push` (el proyecto no tiene historial de migraciones). Se aplican una a una con `npx supabase db query --remote --file <archivo>`, previo respaldo y seguido de una consulta de comprobación.

## Seguridad

- Nunca poner la `service_role` key en el cliente ni imprimir/registrar secretos (VAPID privada, `CRON_SECRET`, claves) en consola, commits o resúmenes.
- Los secretos viven solo en archivos ignorados: `.env.local`, `supabase/.env.notify.local`, `supabase/notifications_setup.local.sql`.
- Los respaldos de producción contienen datos personales: fuera del repositorio.

## Preguntar antes de

- Fusionar a `main` o desplegar a producción.
- Borrar datos, tablas o columnas; `force push`; rotar secretos; cambiar variables de entorno existentes.
- Cualquier cosa que pueda dejar caída la versión en producción.

## Flujo de trabajo

- Ramas por versión (`release/x.y.z`), PR a `main`; la CI (`.github/workflows/ci.yml`) corre en cada push y cada PR.
- Commits por tema con prefijo `feat:`, `fix:`, `perf:`, `docs:`, `chore:`.
- Mantenimiento mensual sin IA: [docs/MANTENIMIENTO-SIN-IA.md](docs/MANTENIMIENTO-SIN-IA.md). Detalles de despliegue y Supabase: `docs/DEPLOYMENT.md`, `docs/SUPABASE.md`, `docs/MAINTENANCE.md`.
