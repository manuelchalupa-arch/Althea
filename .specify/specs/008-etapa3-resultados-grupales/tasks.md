# Tasks: Etapa 3 — Ejecución de sesiones grupales y resultados

**Fuente canónica:** `docs/ETAPA3_DISENO.md` §15 (secuencia de 10 tareas). Cada tarea se implementa en un commit local; sin push ni merge.

- [x] T1 (§15.1): tipos, ids, payload y helpers de formulario — unitarias 1-6, 20 (commit `0f9506c`).
- [x] T2 (§15.2): `resultsService` con transacción, `operationId`, `baseRevision`, conflicto e `integrity-mismatch` — unitarias 10-14, 22-23, 27; commit `acb42d8`.
- [x] T3 (§15.3): reglas Firestore + `firestore-results-e2e.mjs` + fixture de límites — 47 checks + 5 de límites, 0 fallos; commits `ebccf59`, `4f72f5f`. La fixture usa series disjuntas porque el emulador desduplica `get()` dentro de una solicitud.
- [x] T4 (§15.4): `resultOutbox`, `weekCache`, `executionPin` — unitarias 7-9, 16, 24-26 y §12.6 (23 pruebas); commit `a99559f`.
- [x] T5 (§15.5): condición `gr__` en `applyDownloadPolicy` y prefijos en `accountWipe` — unitaria 15 (13 pruebas); commit `20c7843`.
- [x] T6 (§15.6): `CrossfitGrupoEjecucion` y CTA del día — fijado, cronómetro, cola y cache; commit `3c9cbc9` (QA en T9).
- [x] T7 (§15.7): ver/editar resultado, edición bloqueada en conflicto y resolución — commit `3c9cbc9` (QA en T9).
- [x] T8 (§15.8): panel del entrenador y ausencias — etiquetas, porcentaje, `Actualizar` y hora; commit `02bdff2` (QA en T9).
- [x] T9 (§15.9): spec Playwright, capturas, galería y prueba de volumen; commit `7b1a2ae`. Emulador: 4/4 tests (2 anchos, offline y volumen ≤310 lecturas); galería en `qa-evidencias/etapa3/galeria.html`.
- [x] T10 (§15.10): CI con E2E de resultados, límites y navegador en emulador; puertas locales tras correcciones: `npm audit --audit-level=low` (0), `tsc --noEmit`, `lint`, `build`, 1820 unitarias, `check:release`, 74 Playwright Chromium, 5 suites de reglas (33/79/15/36/50 checks, 0 fallos), límites 5/5 y spec grupal 6/6. Sin push, PR, merge ni despliegue; informe pendiente de revisión del propietario.

## Correcciones post-auditoría (hallazgos H-1, M-1, M-2, B-1)

- [x] T11 (H-1): persistir `revision` en el espejo `cfResults` desde `writeMirror()` → `cfStore.saveResult()`; regresiones por la ruta real (Dexie + cola + `applyDownloadPolicy`), dos dispositivos, actualización grupal, compatibilidad de filas sin `revision` y registros UUID intactos. Sin cambios de Dexie v29 ni de esquema.
- [x] T12 (M-1): completar el panel del entrenador según §2.3 — selector de día, lista alfabética, marcador resumido, estados, detalle con snapshot autorizado; sin notas/RPE ni listeners. Pruebas de presentación y permisos por estado.
- [x] T13 (M-2): incluir `althea:cfGroupExec:v1:{uid}` y `althea:cfGroupWeek:v1:{uid}:…` solo en la eliminación definitiva de esa cuenta, con alcance por UID; tests de login, cambio de cuenta, borrado y UID ajeno.
- [x] T14 (B-1): distinguir marcador calculado de personalizado para que un cambio estructurado (tiempo/rondas/reps) reemplace al marcador derivado antiguo sin borrar texto personalizado. Regresiones de carga, cambio de tiempo, guardado y otros campos estructurados.
