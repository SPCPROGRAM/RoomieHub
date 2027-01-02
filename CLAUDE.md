# RoomieHub: guía para la IA que trabaje en este proyecto

RoomieHub es una PWA para organizar un apartamento compartido (2 a 20 roomies):
tareas con rotación justa, tareas con hora exacta, tablero del hogar, calendario,
reportes de daños con fotos, comentarios y reacciones, estadísticas, modo sin conexión
con cola y (activables por apartamento) Finanzas y Mercado.
Stack: React 19, TypeScript estricto, Vite, Tailwind 4, Supabase (Auth, Postgres con RLS,
Storage, Realtime, Edge Functions), Vercel. Dueño: Sebastián (Skain_Dev), que NO es
programador experto: explica cada cambio en español sencillo y en pocas líneas.

## Reglas que NUNCA se rompen
1. Antes de terminar cualquier cambio, correr typecheck, lint, test, build y `npm run size`
   (límite de 175 KB gzip en primera carga). Si algo falla, arreglarlo o avisar.
2. Cambios pequeños y mínimos. No reescribir ni "mejorar" cosas que no se pidieron.
3. Migraciones: archivos NUEVOS en supabase/migrations/ (fecha posterior a la última), nunca editar los
   ya aplicados, siempre idempotentes, solo cambios aditivos (no borrar ni renombrar columnas).
   Al añadir una migración, correr `npm run db:bundle` para regenerar `supabase/setup_all.sql`.
4. NUNCA aplicar migraciones, borrar datos, rotar secretos ni cambiar variables de entorno en producción
   sin preguntarme antes y sin haber hecho una copia de seguridad.
   ⚠️ NUNCA ejecutar `supabase db push` en producción (no hay historial remoto de migraciones).
5. Nunca mostrar ni guardar en el repo claves, secretos ni la service_role key.
6. Todo texto visible va en es.ts y en.ts (las dos, con las mismas claves).
7. La lógica de cálculo vive en src/domain (funciones puras con pruebas). Los datos pasan por la interfaz
   Repository (SupabaseRepository y DemoRepository deben comportarse igual).
8. Fechas y horas en la zona del apartamento (America/Bogota por defecto).
9. Trabajar en una rama y abrir un Pull Request; no subir directo a main sin mi aprobación.
10. Si hay un cambio visible para los roomies: entrada al tope de src/config/changelog.ts (es y en)
    y subir la versión en package.json.
11. Nunca agregar líneas `Co-Authored-By` (ni mencionar IAs) en mensajes de commit ni en créditos visibles;
    los créditos de RoomieHub son únicamente «SPC Labs (Sebastián Prieto)».
12. Al publicar cada versión nueva (por ejemplo 0.8.0 y siguientes), actualizar siempre GitHub:
    subir `main`, crear el Release con notas, actualizar versión en `README.md` y banners SVG
    (`docs/assets/banner-*.svg`), refrescar capturas si hubo cambios visuales (`docs/screenshots/after/`),
    actualizar `docs/ROADMAP.md` y borrar ramas ya fusionadas.

## Cómo responderme
- Primero 2 líneas de qué vas a hacer; luego hazlo; al final, resumen de máximo 5 líneas:
  qué cambió, en qué archivos y cómo lo pruebo yo en el celular.
- Incluye siempre un apartado corto de **Explicación sencilla** (en palabras cotidianas, sin jerga).
- Si algo es riesgoso o ambiguo, pregúntame en lugar de adivinar.
