# Plan: Etapa 3 — Ejecución de sesiones grupales y resultados

**Fuente canónica:** `docs/ETAPA3_DISENO.md` (§0-§16). No duplicar decisiones aquí.

## Arquitectura

1. **Servicios puros** (`resultTypes`, `resultIds`, `resultPayload`, `resultForm`): identidad validada, `newOperationId`, lista blanca de campos y serialización sin `undefined`.
2. **Servicio Firestore** (`resultsService`): una sola lectura por transacción, idempotencia por `operationId`, control de `baseRevision`, conflicto explícito, `integrity-mismatch`, lecturas de semana y altas/bajas de ausencias.
3. **Estado local** (`resultOutbox`, `weekCache`, `executionPin`): `localStorage` versionado, namespace por uid, payload congelado, estados `pending|inflight|blocked|conflict|resolving`, backoff sin TTL.
4. **Reglas** (`firestore.rules`): tres bloques nuevos dentro de `match /cfGroups/{groupId}` según §9, sin publicar.
5. **UI** (`CrossfitGrupoEjecucion`, `CrossfitGrupoResultados`, CTA en `CrossfitGrupoProgramacion`): reutiliza `CfWodDetail`, `useWodTimer` y componentes Althea; mobile-first.
6. **Contrato de sync**: condición `gr__` en `applyDownloadPolicy` y prefijos nuevos en `accountWipe`.

## Decisiones técnicas

- Orden de escritura: outbox → espejo Dexie → Firestore → reconciliación → borrado de outbox (§4.2).
- `updatedAt` es informativo; nunca identifica operaciones.
- Sin persistencia de Firestore, sin Dexie v30 y sin migraciones.
- Los tests de reglas usan emulador y datos sintéticos; el fixture de límites vive en un proyecto aparte y nunca se despliega.

## Verificación

§12 del diseño: unitarias, emulador, Playwright, volumen 60 × 5 y nueve escenarios de idempotencia/conflictos. El presupuesto de lecturas se mide en emulador antes de presentarlo como verificado.
