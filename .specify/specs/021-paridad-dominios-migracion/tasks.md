# Tasks: Paridad de dominios y migración sin pérdida (021)

- [ ] T001 `src/services/sync/syncTables.ts`: agregar `hydrationBottleLogs`, `hydrationBottles`, `customFoods` a `SYNC_TABLES`; quitar de `PENDING_SYNC_TABLES`; `hydrationBottleLogs` en `APPEND_ONLY`.
- [ ] T002 `src/services/firebase/sync.ts`: agregar `hydrationBottleLogs` a `ADD_ONLY`; llamar `bootstrapUserBackup(uid)` best-effort en `autoRestore` también con throttle activo y en `new-account`.
- [ ] T003 `src/services/firebase/backupManifest.ts`: bumpear `SCHEMA_VERSION` de 30 a 31.
- [ ] T004 `src/services/recovery/hydrationBottles.ts`: encolar `hydrationBottleLogs` + `hydrationLogs` en `writeHydrationLog`; encolar `hydrationBottles` en `saveBottleConfigs`; defaults con `updatedAt` fijo antiguo.
- [ ] T005 `src/services/recovery/recoveryService.ts`: quitar encolado duplicado de `hydrationLogs` (lo hace la fuente canónica).
- [ ] T006 `src/services/storage/customFoodStore.ts`: encolar `customFoods` en crear y editar.
- [ ] T007 Tests: cola de hidratación/botellas/alimentos; migración Netlify → Firestore → dispositivo nuevo con todos los dominios; bootstrap con throttle + esquema viejo; defaults no pisan config remota; LWW/append-only; actualizar mocks/expectativas existentes.
- [ ] T008 Verificación local: `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`, `npm run check:release`.
- [ ] T009 Commit y push a `main`; esperar CI y verificar `https://altheafit.pages.dev/` con el bundle nuevo.
- [ ] T010 Desplegar `dist` actual a Netlify por API/CLI manual y verificar paridad de `index.html`/assets y `verify:deploy`.
- [ ] T011 Documentar pasos de migración para usuarios con y sin cuenta y verificación final.
