# Mantenimiento mensual (sin IA)

Una revisión de unos 30 minutos, el primer fin de semana de cada mes. No hace falta saber programar: son clics en paneles web y, como mucho, comandos para copiar y pegar en la terminal de VS Code (dentro de la carpeta `RoomieHub`).

> Regla de oro: si algo de esta lista se ve raro, **no lo arregles a ciegas**. Anota qué viste (captura de pantalla) y pide ayuda. Nada de esta lista borra datos.

## Lista del mes

### 1. Dependencias (GitHub · 10 min)

- [ ] Entra a https://github.com/SPCPROGRAM/RoomieHub/pulls y filtra por la etiqueta **dependencias** (los abre Dependabot una vez al mes).
- [ ] En cada PR, mira abajo que la CI esté en verde ✅.
  - **Verde y el título dice «npm-menores» o «acciones»** (parches y versiones menores): *Merge pull request*.
  - **Verde pero es una versión mayor** (por ejemplo `react 19 → 20`): no lo fusiones; déjalo con un comentario para revisarlo con calma.
  - **Rojo** ❌: no lo fusiones. Ciérralo; el mes siguiente Dependabot lo vuelve a intentar.
- [ ] Revisa https://github.com/SPCPROGRAM/RoomieHub/security/dependabot: si hay alertas **Critical** o **High**, normalmente ya hay un PR de seguridad abierto: aplícale la misma regla de la CI en verde.

### 2. Base de datos (Supabase · 10 min)

Panel: https://supabase.com/dashboard/project/tsmzvexgtjewrdhnpqxi

- [ ] **¿Está activo?** Si dice *Paused*, pulsa *Restore project* (el plan gratis pausa tras 7 días sin uso).
- [ ] **Usage**: base de datos por debajo de ~400 MB (límite 500 MB) y fotos (*Storage*) por debajo de ~800 MB (límite 1 GB). Si se acerca, avisa: hay que borrar fotos viejas o subir de plan.
- [ ] **Advisors → Security**: no debe haber avisos rojos (*ERROR*). Los amarillos anótalos.
- [ ] **Avisos programados funcionando**: *SQL Editor* → pega y ejecuta:
  ```sql
  select jobname, schedule, active from cron.job order by 1;
  select status_code, count(*) from net._http_response
   where created > now() - interval '7 days' group by 1 order by 1;
  ```
  Esperado: los trabajos `roomiehub-…` con `active = true`, y casi todas las respuestas con `status_code` **200**. Muchos 401 o 500 = avisar.
- [ ] **Logs → Edge Functions → notify**: sin errores repetidos en los últimos días.

### 3. Copia de seguridad (5 min)

- [ ] Supabase → *Table Editor* → en cada tabla importante (`apartments`, `apartment_members`, `chores`, `chore_assignments`, `chore_completions`, `house_notes`, `maintenance_reports`, y `expenses`/`settlements` si usan Finanzas) → *Export → CSV*.
- [ ] Guarda los archivos en una carpeta **fuera** de `RoomieHub` y fuera de carpetas compartidas, con la fecha en el nombre: `RoomieHub-backups/AAAA-MM-DD/`. Contienen datos personales.
- [ ] Conserva al menos las 3 últimas copias.

(Con Docker Desktop instalado también sirve `npx supabase db dump --data-only -f ../RoomieHub-backups/datos-AAAA-MM-DD.sql`.)

### 4. Publicación (Vercel · 3 min)

Panel: https://vercel.com/roomie-hub/roomiehub

- [ ] *Deployments*: el de **Production** está *Ready* y es el último que publicaste.
- [ ] No hay despliegues fallidos (*Error*) recientes sin explicación.

### 5. Prueba rápida de la app (5 min, desde el celular)

- [ ] Abre https://roomiehub-drab.vercel.app e inicia sesión.
- [ ] Inicio carga, y **Tareas** muestra la semana actual con sus turnos.
- [ ] Marca y desmarca un turno.
- [ ] **Ajustes → Notificaciones → Enviar prueba**: llega la notificación.
- [ ] **Ajustes → Información**: anota la versión que aparece.

### 6. Orden en la casa (2 min)

- [ ] **Ajustes → Invitar roomies**: revoca las invitaciones que ya no se usen.
- [ ] **Ajustes → Integrantes**: si alguien se mudó, **Quitar** (su historial se conserva).

## Cada 3 meses (además de lo anterior)

- [ ] Terminal: `npm outdated` y `npm audit`. Copia el resultado y guárdalo: sirve para planear la siguiente actualización grande.
- [ ] Revisa los PR de versiones mayores que quedaron abiertos.
- [ ] Haz una restauración de prueba: abre un CSV de la última copia y confirma que tiene datos.

## Si algo sale mal

| Problema | Qué hacer |
|---|---|
| La app publicada falla después de un cambio | Vercel → *Deployments* → la versión anterior buena → **⋯ → Promote to Production** (vuelve atrás en segundos) |
| La app no carga datos | Supabase pausado (punto 2) o caído: revisa https://status.supabase.com |
| No llegan notificaciones | Punto 2 (cron y logs de `notify`) y que el celular tenga el permiso activado |
| Un PR de Dependabot rompió algo | GitHub → el PR fusionado → **Revert** → fusiona el PR de reversión |
| Se filtró una clave secreta | No la publiques más; Supabase → *Settings → API Keys* → rotarla, y pide ayuda para actualizar Vercel |

## Registro

| Fecha | Quién | Todo OK | Notas |
|---|---|---|---|
| | | | |
