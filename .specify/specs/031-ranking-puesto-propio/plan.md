# Plan 031 — Ranking: solo tu puesto, reserva muda y puntaje con días de uso

## Enfoque

Cambio de UI (esconder reserva, dejar solo "Tu puesto") + fórmula de puntaje
(IP + días de uso con tope 100) **sin tocar infraestructura**: el puntaje se
guarda en el campo `progressIndex` existente, así siguen vigentes el índice
compuesto ya desplegado `(eligible, progressIndex)` y las consultas de conteo.

| Archivo                                   | Cambio                                                                                                                                                                                                                        |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/services/social/rankingPolicy.ts`    | + `RANKING_DAYS_CAP = 100` y `rankingScore(ip, días)` pura (IP 0-100 + días con tope).                                                                                                                                        |
| `src/services/social/progressData.ts`     | + `loadDaysActive()`: de la primera sesión entrenada hasta hoy (inclusive) con `daysBetween`; nulo sin sesiones.                                                                                                              |
| `src/services/social/publicRanking.ts`    | `publishPublicRanking` escribe `progressIndex: rankingScore(ip, días)` (lee días con `loadDaysActive`); `loadPublicRanking` deja de borrar filas (la lista no existe) y el conteo de puesto compara contra el puntaje propio. |
| `src/services/social/rankingStatus.ts`    | El conteo de "arriba de mí" pasa de `clampIp(myIp)` a `rankingScore(myIp, días)`. El resto del estado (reserva interna, podio dormido) queda intacto.                                                                         |
| `src/components/social/PublicRanking.tsx` | Solo "Tu puesto: #N" + estados (cargando, sin IP, sin puesto, offline). Se quitan podio, lista, reserva y fila propia; props `myUid/myName/myInitials` fuera; subtítulo menciona días.                                        |
| `src/components/home/RankingCard.tsx`     | Se quitan `ReservedPodium`, `PodiumSection`, el párrafo de reserva y el import de `Podium`.                                                                                                                                   |
| `src/pages/Social.tsx`                    | Deja de pasar `myUid/myName/myInitials` al card.                                                                                                                                                                              |

## Riesgos y mitigaciones

- **Transición de puntajes**: documentos viejos conservan su IP cruda como
  `progressIndex` (se leen como puntaje con 0 días de bonus) y se recalculan en
  la próxima publicación (Social/Racha los publican al abrir). Sin exclusiones
  de consulta, sin `failed-precondition`, sin pérdida.
- **Orden temporal**: mientras no todos publiquen, un veterano con IP baja puede
  verse por debajo de su realidad; se corrige solo al publicar.
- **Sin cambios de datos**: no se toca Dexie, schema, sync, reglas ni índices.
  Rollback: `git revert` (los documentos se re-publican con la fórmula vieja).

## Verificación

`tsc --noEmit` · `lint` (0 warnings) · `test:ci` · `build` · `check:release`;
grep del bundle desplegado sin "reservados por ahora"/"Reservado" y con
"Tu puesto"; smoke Playwright de la página Ranking en producción.
