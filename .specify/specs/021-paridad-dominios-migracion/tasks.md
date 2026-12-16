# Tasks: Paridad de dominios y migración sin pérdida (021)

- [x] T001 `src/services/sync/syncTables.ts`: agregar `hydrationBottleLogs`, `hydrationBottles`, `customFoods` a `SYNC_TABLES`; quitar de `PENDING_SYNC_TABLES`; `hydrationBottleLogs` en `APPEND_ONLY`.
- [x] T002 `src/services/firebase/sync.ts`: agregar `hydrationBottleLogs` a `ADD_ONLY`; llamar `bootstrapUserBackup(uid)` best-effort en `autoRestore` también con throttle activo y en `new-account`.
- [x] T003 `src/services/firebase/backupManifest.ts`: bumpear `SCHEMA_VERSION` de 30 a 31.
- [x] T004 `src/services/recovery/hydrationBottles.ts`: encolar `hydrationBottleLogs` + `hydrationLogs` en `writeHydrationLog`; encolar `hydrationBottles` en `saveBottleConfigs`; defaults con `updatedAt` fijo antiguo.
- [x] T005 `src/services/recovery/recoveryService.ts`: quitar encolado duplicado de `hydrationLogs` (lo hace la fuente canónica).
- [x] T006 `src/services/storage/customFoodStore.ts`: encolar `customFoods` en crear y editar.
- [x] T007 Tests: cola de hidratación/botellas/alimentos; migración Netlify → Firestore → dispositivo nuevo con todos los dominios; bootstrap con throttle + esquema viejo; defaults no pisan config remota; LWW/append-only; actualizar mocks/expectativas existentes.
- [x] T008 Verificación local: `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`, `npm run check:release`.
- [x] T009 Commit y push a `main`; esperar CI y verificar `https://altheafit.pages.dev/` con el bundle nuevo.
- [ ] T010 Desplegar `dist` actual a Netlify por API/CLI manual y verificar paridad de `index.html`/assets y `verify:deploy`. **BLOQUEADO** (2026-12-15): Netlify responde `403 Account credit usage exceeded - new deploys are blocked until credits are added` a Git auto-deploy, CLI y API en la cuenta `Candiote` (plan Free; próximo período 2026-12-29). El sitio sigue sirviendo el bundle viejo `assets/index-D_BQr1Ev.js`. No se usó Snippets ni redirección porque el service worker viejo precachea `index.html` y una redirección dejaría datos locales atrapados en el origen Netlify.
- [x] T011 Documentar pasos de migración para usuarios con y sin cuenta y verificación final.

## Verificación final (2026-12-15)

- `https://altheafit.pages.dev/`: CI run `49677621840` sobre `af71ea0` en verde; sirve `assets/index-DHo_YHBG.js` (incluye `hydrationBottleLogs`, `hydrationBottles`, `customFoods` y bootstrap con manifiesto 31); `npm run verify:deploy -- https://altheafit.pages.dev/` OK.
- `https://altheafit.netlify.app/`: sigue sirviendo `assets/index-D_BQr1Ev.js` (commit `3875815`); paridad pendiente hasta desbloquear créditos de Netlify o desplegar manualmente cuando se pueda. `verify:deploy` da OK sobre el bundle viejo porque solo verifica coherencia interna, no paridad entre dominios.
- Verificación local: `tsc`, lint, 2108 tests (256 archivos), Playwright emulador `grupos-resultados-emulator.spec.ts` 4/4, build y `check:release` OK.
- No verificado en dispositivo real: flujo manual Netlify (viejo) → actualizado → pages.dev con la misma cuenta y export/import JSON para anónimos. Riesgo residual: usuarios Netlify no reciben la app nueva hasta desbloquear el deploy; sus datos locales quedan intactos mientras tanto.
