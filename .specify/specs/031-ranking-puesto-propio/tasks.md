# Tasks 031 — Ranking: solo tu puesto, reserva muda y puntaje con días de uso

- [x] T001 `rankingPolicy.ts`: `RANKING_DAYS_CAP` + `rankingScore(ip, días)` con tests (suma, tope 100, días nulos, IP acotada).
- [x] T002 `progressData.ts`: `loadDaysActive()` con tests (sin sesiones → nulo; primera sesión → días inclusive; sesiones futuras excluidas).
- [x] T003 `publicRanking.ts`: publish escribe el puntaje (test con días simulados); `loadPublicRanking` sin query de filas y conteo contra el puntaje propio.
- [x] T004 `rankingStatus.ts`: conteo de posición contra `rankingScore(myIp, días)`.
- [x] T005 UI: `PublicRanking.tsx` solo "Tu puesto" (quita podio/lista/reserva/fila propia); `RankingCard.tsx` sin `ReservedPodium` ni párrafo de reserva; `Social.tsx` sin props huérfanos. Tests de ambos cards actualizados (sin "Reservado", sin totales, copy de sin puesto).
- [ ] T006 Verificación: `tsc --noEmit`, lint 0 warnings, `test:ci`, `build`, `check:release`.
- [ ] T007 Report + commit con impacto/rollback/riesgo + push + CI + deploy + verificación en producción (bundle sin reservas, "Tu puesto" presente).
