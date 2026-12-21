# Tasks — 027 Ranking general en Inicio (prompt SPEC 026)

- [x] T001 Crear artefactos spec-kit en `.specify/specs/027-ranking-inicio/` (nota de numeración por 025 ocupado).
- [x] T002 `rankingPolicy.ts`: constantes, reserva/posición y elegibilidad pura de 28 días.
- [x] T003 Snapshot en `streakData.ts` + `rankingEligibility.ts` (`loadRankingEligibility`, `streakDays` acotado).
- [x] T004 `publicRanking.ts`: campos `eligible`/`streakDays`, publicación aditiva, lectura filtrada por elegibles y puesto con offset.
- [x] T005 `rankingStatus.ts`: conteos agregados, reserva, podio, caché sin totales y fallback offline.
- [x] T006 `firestore.rules` + `firestore.indexes.json` + `firebase.json` (aditivo/retrocompatible).
- [x] T007 UI `RankingCard.tsx` + montaje en `Inicio.tsx`; ajustar `PublicRankingCard` para no mostrar total y mostrar reserva.
- [x] T008 Tests: política, elegibilidad local, status/caché, publicRanking, reglas emulador y componente.
- [x] T009 Verificación local: lint, tsc, test:ci, build, check:release, verify-build-env.
- [x] T010 Informe de fase en `report.md` (archivos, impacto, rollback, resultados, no verificado y riesgos).
