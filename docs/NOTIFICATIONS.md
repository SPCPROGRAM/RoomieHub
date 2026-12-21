# Notificaciones push

| Aviso | Cuándo | A quién |
|---|---|---|
| Resumen diario | 7:00 a. m. (Bogotá) | Quien tenga tareas que vencen hoy o atrasadas (últimos 6 días). Si no hay nada, no llega nada |
| Recordatorio de la noche | 8:00 p. m. | Quien tenga una tarea que vence hoy y sigue pendiente |
| Nuevo daño | Al crear el reporte | Los demás integrantes (no quien lo reportó) |
| Recordar a un roomie (0.6) | Cuando alguien toca «Recordarle» (uno por turno al día) | La persona del turno |
| Te toca cubrir (0.6) | Cuando alguien sale de casa y sus turnos pasan a otra persona | Quien cubre |
| Tarea con hora (0.7) | A la hora exacta (job `slot`, cada 5 min) y un recordatorio 60 min después si sigue sin marcar. Botones *Hecho* / *Posponer 30 min* | Quien la tiene (o todos si está «disponible»). Preferencia `notify_adhoc` |
| Resumen semanal (0.7) | Domingo 6:00 p. m. (job `weekly`) | Cada integrante: sus turnos de la semana, los del hogar y quién le cubrió. Solo en hogares con turnos esa semana. Preferencia `notify_weekly` |

Cada persona activa las notificaciones **en cada dispositivo** (Ajustes → Notificaciones) y elige qué avisos recibir.

## Piezas

- `public/push-sw.js`: el service worker muestra el aviso y abre la app al tocarlo.
- `supabase/migrations/20261126000001_notifications.sql`: suscripciones por dispositivo, preferencias en `profiles`, registro anti-duplicados `notification_deliveries`, trigger de daños (pg_net) y tareas programadas (pg_cron).
- `supabase/functions/notify/`: Edge Function que arma y envía los avisos (`logic.ts` está probado con Vitest).
- Secretos (no están en el repositorio):
  - `supabase/.env.notify.local`: claves VAPID y `CRON_SECRET` → se cargan con `supabase secrets set`.
  - `supabase/notifications_setup.local.sql`: la migración + los secretos en Supabase Vault.
  - `VITE_VAPID_PUBLIC_KEY` (pública) en `.env.local` y en Vercel.

## Puesta en marcha (una vez)

1. Supabase → SQL Editor: pegar y ejecutar `supabase/notifications_setup.local.sql`.
2. `npx supabase login`
3. Cargar secretos y publicar la función:
   ```bash
   npx supabase secrets set --env-file supabase/.env.notify.local --project-ref tsmzvexgtjewrdhnpqxi
   npx supabase functions deploy notify --no-verify-jwt --use-api --project-ref tsmzvexgtjewrdhnpqxi
   ```
   (`--no-verify-jwt`: la función valida por su cuenta el token del usuario o el secreto interno.)
4. Publicar la app: `npx vercel --prod`.

## Comprobar

- En la app: Ajustes → Notificaciones → *Activar en este dispositivo* (llega una de prueba).
- Supabase → Edge Functions → notify → *Logs*.
- Database → Cron Jobs:

| Job | Horario (UTC) | Qué llama |
|---|---|---|
| `roomiehub-daily` | 7:00 a. m. Bogotá | `notify` job `daily` |
| `roomiehub-due` | 8:00 p. m. Bogotá | `notify` job `due` |
| `roomiehub-slot` (0.7) | `*/5 * * * *` (cada 5 min) | `notify` job `slot` (tareas con hora) |
| `roomiehub-weekly` (0.7) | `0 23 * * 0` (domingo 6:00 p. m. Bogotá) | `notify` job `weekly` (resumen) |

Los cuatro llaman a `public.call_notify(job)`, que usa los secretos guardados en Vault.

## Al publicar una versión con jobs nuevos

La función `notify` se despliega **junto con** la versión de la app que trae el job nuevo:

```bash
npx supabase functions deploy notify --no-verify-jwt --use-api --project-ref tsmzvexgtjewrdhnpqxi
```

Hasta entonces el cron recibe `unknown_job` (respuesta 400) y no envía nada. Es a propósito: así, por ejemplo, el resumen semanal de la 0.7 no les llega a quienes aún usan la 0.6.

Otra forma (la usada en la 0.7): desplegar la función antes, con el job nuevo bloqueado hasta la fecha de la versión. El resumen semanal solo se envía desde `WEEKLY_FROM` (2026-12-31, en `supabase/functions/notify/logic.ts`); antes responde `users: 0`.

## Cambiar horarios

Las horas están en UTC (Colombia = UTC−5). Ejemplo para el resumen a las 6:30 a. m.:
```sql
select cron.alter_job((select jobid from cron.job where jobname = 'roomiehub-daily'), schedule := '30 11 * * *');
```
