# Report 031 — Ranking: solo tu puesto, reserva muda y puntaje con días de uso

**Fecha**: 2026-12-22 · **Commit**: `97a378c` → `origin/main` · **CI**: run #498 success · **Producción**: verificada

## Qué cambió

- **UI solo "Tu puesto"**: `PublicRanking.tsx` (sin podio, sin lista de personas, sin filas "Reservado", sin totales de participantes), `RankingCard.tsx` (sin `ReservedPodium`/`PodiumSection` ni el copy "Los puestos 1 a 20 están reservados"), `Social.tsx` sin props huérfanos. El único `<Podio>` restante es el de grupos gym/crossfit (`Social.tsx`), fuera de alcance.
- **Reserva intacta**: `RESERVED_TOP_COUNT=20` y `positionForAbove(+20)` no se tocaron; la numeración visible sigue desde el 21.
- **Puntaje**: `rankingScore(ip, días) = IP(0–100) + min(días_desde_primera_sesión, 100)` en `rankingPolicy.ts`; `loadDaysActive()` en `progressData.ts`; se publica en el campo `progressIndex` existente (cero cambios de índices/reglas Firestore); docs viejos puntúan con IP cruda y se recalculan en el próximo publish.
- **Lectura sin filas**: `loadPublicRanking` ya no consulta filas (rows siempre `[]`); `rankingStatus` sin `getDocs/orderBy/limit/parsePublicRow/sortPublicRows`; caché de tarjeta solo `{eligible, reasons, position, reserved, updatedAt}` (docs viejos con `podium` se leen ignorando el campo extra).

## Impacto en datos (regla 10)

- **Aditivo**: no se borra ni resetea nada. El campo `progressIndex` pasa a guardar el puntaje compuesto (los docs viejos conservan su IP cruda hasta la próxima publicación). No toca Dexie, schema, sync, restore ni reglas.
- **Rollback**: `git revert` (los docs se re-publican con la fórmula anterior en el próximo publish).
- **Tests**: fórmula, días, publicación, lectura sin lista, ausencia de reservados/totales en ambos cards.

## Verificación

- `tsc --noEmit` ✓ · lint 0 warnings ✓ · `test:ci` **270 archivos / 2225 tests verdes** (un intento previo tuvo 1 test flaky por carga — `ExerciseSeriesTable.restLocked`, pasó 4/4 en aislamiento y la corrida completa siguiente verde) · `build` ✓ · `check:release` ✓.
- **CI**: run #498 (`97a378c`) success.
- **Producción** (`altheafit.pages.dev`): chunks `Inicio-Dmr-qg3b.js` y `Social-CibVXTIy.js` contienen "Tu puesto"; 93 chunks escaneados sin "reservados por ahora" ni "Reservado"; sin `podiumEntries`; el único "Podio" del bundle es el de grupos ("Podio del grupo"), fuera de alcance.

## Qué no verificó / riesgo residual

- Sin smoke manual en dispositivo físico (solo inspección de bundle desplegado) ni métricas CrUX post-deploy.
- Hasta que cada usuario publique de nuevo, su puesto se calcula con el puntaje viejo (IP sola) — se replica solo en la próxima publicación.
- Primera visita tras el deploy instala ~371 KB nuevos en el SW (cache nueva, no datos).
