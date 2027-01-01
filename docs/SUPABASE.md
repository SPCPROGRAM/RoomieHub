# Configuración de Supabase

Necesitas una cuenta gratuita en <https://supabase.com>. Todo lo demás está preparado en el repositorio.

## 1. Crear el proyecto

1. *New project* → elige nombre (ej. `roomiehub`), contraseña de base de datos (guárdala tú; **no** va en la app) y región cercana (ej. `South America (São Paulo)`).
2. En **Project Settings → API** copia:
   - **Project URL** → `VITE_SUPABASE_URL`
   - **anon public key** (o *publishable key*) → `VITE_SUPABASE_ANON_KEY`
3. Pégalas en `.env.local` (local) y en las variables de entorno de Vercel (producción).

## 2. Aplicar las migraciones

**Proyecto nuevo y vacío:** en *SQL Editor → New query* pega y ejecuta `supabase/setup_all.sql` (todas las migraciones juntas, en orden; se regenera con `npm run db:bundle`).

**Proyecto que ya existe (como producción):** aplica **solo los archivos nuevos**, uno por uno y en orden, después de una copia de seguridad. Con la CLI:

```bash
npx supabase db query --remote --yes --file supabase/migrations/<archivo>.sql
```

o pegando el archivo en *SQL Editor*. Todas las migraciones son idempotentes (se pueden repetir sin daño) y aditivas.

> ⚠️ **No uses `npx supabase db push` en producción.** El proyecto no tiene historial de migraciones de la CLI, así que `db push` intentaría aplicar todo desde el principio.

Orden de los archivos de `supabase/migrations/`:

1. `20261124000001_schema.sql`
2. `20261124000002_functions.sql`
3. `20261124000003_rls.sql`
4. `20261124000004_storage_realtime.sql`
5. `20261125000001_grants.sql`
6. `20261126000001_notifications.sql`
7. `20261126000002_service_role_grants.sql`
8. `20261126000003_chore_scheduling.sql`
9. `20261212000001_more_roomies.sql`
10. `20261219000001_member_absences.sql`
11. `20261225000001_convivencia.sql`
12. `20261227000001_adhoc_tasks.sql`
13. `20261227000002_fairness.sql`
14. `20261227000003_large_households.sql`
15. `20261227000004_performance_indexes.sql`
16. `20261227000005_onboarding.sql`
17. `20261227000006_modules.sql`
18. `20261227000007_finances.sql`
19. `20261227000008_shopping.sql`

No hay datos de ejemplo en las migraciones: la base de producción empieza vacía. Los datos ficticios existen solo en el modo demo del navegador.

## 3. Autenticación

En **Authentication → URL Configuration**:

- **Site URL**: la URL pública de la app (ej. `https://roomiehub.vercel.app`; en local `http://localhost:5173`).
- **Redirect URLs**: añade `https://TU-DOMINIO/login`, `https://TU-DOMINIO/reset-password` y las mismas con `http://localhost:5173`.

En **Authentication → Providers → Email**: deja activo *Email*. Con *Confirm email* activado, cada roomie confirma su correo antes de entrar (recomendado). El servicio de correo incluido de Supabase tiene un límite bajo de envíos por hora; para uso continuo configura un SMTP propio en *Authentication → SMTP Settings*.

## 4. Storage y Realtime

La migración 4 crea el bucket privado `maintenance-photos` (5 MB por archivo, JPEG/PNG/WebP) con políticas que solo permiten a los integrantes del apartamento leer, subir y borrar sus fotos, y añade las tablas a la publicación `supabase_realtime`. Compruébalo en *Storage* y en *Database → Publications*.

## 5. Módulos opcionales (Finanzas y Mercado)

- Cada apartamento tiene dos interruptores: `apartments.finances_enabled` y `apartments.shopping_enabled`.
- La migración `20261227000006_modules.sql` dejó **encendidos** los dos en los apartamentos que ya existían. Los apartamentos nuevos nacen con ambos **apagados**.
- Se cambian desde la app (Ajustes → Módulos, solo propietario o administrador). Apagar un módulo **no borra datos**: el servidor bloquea las escrituras y la app lo oculta; al encenderlo todo reaparece.
- Para cambiarlos a mano en un caso de emergencia (SQL Editor):
  ```sql
  update public.apartments set finances_enabled = true, shopping_enabled = true where id = '<id del apartamento>';
  ```

## 6. Verificación rápida

1. `npm run dev`, abre la app, regístrate y crea el apartamento.
2. En *Table Editor* deberías ver tu fila en `profiles`, `apartments`, `apartment_members`, `rotation_settings`, categorías por defecto y, si dejaste marcadas las tareas típicas, `chores` (Cocina, Baños, Basura).
3. Sigue [ROOMIES.md](ROOMIES.md) para invitar a los otros dos.

## Seguridad

- Nunca uses la `service_role` key en el frontend ni en Vercel como variable `VITE_*`.
- Todas las tablas tienen RLS activado; las políticas base están en `20261124000003_rls.sql` y cada migración nueva activa RLS en sus tablas.
- Las funciones nuevas quitan el permiso de ejecución a `public` y `anon`.
