# Tasks: Etapa 3 — Ejecución de sesiones grupales y resultados

**Fuente canónica:** `docs/ETAPA3_DISENO.md` §15 (secuencia de 10 tareas). Cada tarea se implementa en un commit local; sin push ni merge.

- [x] T1 (§15.1): tipos, ids, payload y helpers de formulario — unitarias 1-6, 20 (commit `0f9506c`).
- [x] T2 (§15.2): `resultsService` con transacción, `operationId`, `baseRevision`, conflicto e `integrity-mismatch` — unitarias 10-14, 22-23, 27.
- [x] T3 (§15.3): reglas Firestore + `firestore-results-e2e.mjs` + fixture de límites — emulador 1-30 (47 checks + 5 de límites, 0 fallos).
- [x] T4 (§15.4): `resultOutbox`, `weekCache`, `executionPin` — unitarias 7-9, 16, 24-26 y §12.6 (23 pruebas).
- [x] T5 (§15.5): condición `gr__` en `applyDownloadPolicy` y prefijos en `accountWipe` — unitaria 15 (13 pruebas).
- [ ] T6 (§15.6): `CrossfitGrupoEjecucion` y CTA del día — Playwright 1-2.
- [ ] T7 (§15.7): ver/editar resultado, edición bloqueada en conflicto y resolución — Playwright 5, 10 y §12.6 (6-9).
- [ ] T8 (§15.8): panel del entrenador y ausencias — Playwright 7-8.
- [ ] T9 (§15.9): spec Playwright, capturas, galería y prueba de volumen.
- [ ] T10 (§15.10): CI, puertas completas, revisión e informe final al propietario.
