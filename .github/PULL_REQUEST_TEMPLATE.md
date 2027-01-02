## Resumen

- Qué cambia y por qué:

## Lista de verificación

- [ ] `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` y `npm run size` (≤ 175 KB gzip)
- [ ] Textos visibles actualizados en `src/i18n/locales/es.ts` y `src/i18n/locales/en.ts`
- [ ] Probado en móvil (claro y oscuro) y escritorio
- [ ] Si hay cambio visible para los roomies: entrada en `src/config/changelog.ts` y versión en `package.json`
- [ ] Si hay migración SQL: archivo nuevo e idempotente en `supabase/migrations/` y `npm run db:bundle` ejecutado
