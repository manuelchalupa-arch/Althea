# Tasks — 022 Rutinas por UID, copia local y completitud

- [x] T001 Especificar y documentar el análisis (spec 022).
- [x] T002 Dexie v32: tabla `accountSnapshots` + tipo `AccountSnapshotRow`.
- [x] T003 `accountSnapshot.ts`: crear snapshot, obtener último, recuperar solo mismo UID (tombstones, cola, rutinas, perfil).
- [x] T004 `accountWipe.ts`: preservar snapshots en cambio de cuenta; limpiar por UID en borrado de cuenta o todos en factory reset.
- [x] T005 `routineStore.ts`: `getAllRoutineRows`, `mergeRoutineRows`, guard de migración legacy.
- [x] T006 `sync.ts`: lectura servidor de `meta/routines`; unión con archivadas; `routinesError`; `localUserDataEmpty`; recuperación en `autoRestore`; re-export `mergeRoutines`.
- [x] T007 `backupManifest.ts`: schema 32, resumen de rutinas, verificación de completitud.
- [x] T008 `bootstrapUserBackup.ts`: verificación de rutinas contra servidor y resumen en manifiesto.
- [x] T009 `originMigration.ts`: verificar rutinas archivadas.
- [x] T010 `auth.ts`: mensaje `account-exists-with-different-credential`.
- [x] T011 `App.tsx`: snapshot antes del wipe; abortar cambio de cuenta si falla copia o wipe.
- [x] T012 Tests: `accountSnapshot.test.ts`, `sync.parity.test.ts`, `auth.test.ts`, `sync.borrados.test.ts`.
- [x] T013 Ejecutar tests afectados y `tsc`.
- [x] T014 Ejecutar suite completa, lint, build y `check:release`.
- [x] T015 Actualizar `docs/RELEASE_REPORT.md` y commit.
- [ ] T016 Desplegar a Netlify/Pages y verificar `verify:deploy` + E2E de cambio de cuenta (pendiente).
