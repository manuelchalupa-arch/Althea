# Tasks: Podio entre grupos (019)

- [x] T001 `src/services/social/groupPodium.ts`: tipos `GroupPodiumRow` y `summarizeGroup` (promedio de IP calibrados, redondeo, elegibilidad).
- [x] T002 `publishGroupSummary(group, entries)`: `setDoc` en `socialGroupStats/{groupId}` con semana actual.
- [x] T003 `loadGroupPodium()`: query por `weekStart`, orden, filtro de elegibles, top 3, cachÃ© en localStorage y fallback offline.
- [x] T004 `groupPodium.test.ts`: promedio con IP null, redondeo, elegibilidad, orden, empate, cachÃ©.
- [x] T005 `firestore.rules`: bloque `socialGroupStats/{groupId}` (lectura autenticada, escritura solo integrante, campos acotados).
- [x] T006 `src/components/social/GroupPodium.tsx`: podio de 3, resaltado del grupo propio, estado vacÃ­o y etiqueta offline.
- [x] T007 `src/pages/Social.tsx`: cargar podio al montar, publicar resumen al abrir grupo, render de la secciÃ³n.
- [x] T008 `docs/RACHA_RANKING_IP.md`: secciÃ³n corta del podio y su medida (IP).
- [x] T009 VerificaciÃ³n: `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`.
