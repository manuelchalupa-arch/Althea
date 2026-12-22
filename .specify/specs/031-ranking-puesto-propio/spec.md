# Spec 031 — Ranking: solo tu puesto, reserva muda y puntaje con días de uso

**Fecha**: 2026-12-22 · **Estado**: aprobada por el propietario (respuestas a las preguntas de alcance)

## Input

- Dueño: "Hay un apartado en el ranking que no se entiende. He guardado 20 lugares que quiero que estén ocultos de todos, que no se diga, que no se marque, que estén guardados. Además quiero saber la ocupación de las personas dentro del ranking actualmente. Por más que no estén en el podio que diga el número que ocupan dentro del ranking con la comparativa de todos. Y los 20 lugares tienen que estar ocultos hasta el nuevo aviso. Si bien se tienen que guardar, no se tiene que decir que están guardados."
- Q1 (números): "el ranking va a seguir el orden correspondiente. Pero los números que se van a visualizar son a partir del veintiuno en adelante. Cuando yo dé la nueva orden, esto se va a restablecer a niveles normales."
- Q2 (alcance): "Se van a quitar todos los puestos, solamente va a aparecer el puesto en el ranking del usuario, nada más. El puesto que le corresponde de acuerdo a su progreso y de su actividad. Desde que inició hasta ahora. […] el ranking tiene que contemplar días de uso. Y progreso en esos días de uso, no solamente progreso, porque se puede generar que un usuario en dos días tenga mayor progreso que un usuario que viene hace mucho tiempo trabajando. […] Progreso sobre tiempo de actividad."
- Q3 (visibilidad): "Solo «Tu puesto»" (se quita podio y lista de los demás).
- Q4 (fórmula): "Sumar días con tope" → puntaje = IP + días de uso (máx. 100 días).

## Requisitos funcionales

- **FR-001 Reserva muda**: desaparece TODO indicio de la reserva en la UI de las dos tarjetas (página Ranking e Inicio): el texto "Los puestos 1 a 20 están reservados por ahora.", las filas "Reservado" (podio reservado de `PublicRanking` y `ReservedPodium` de `RankingCard`). El mecanismo NO se toca: `RESERVED_TOP_COUNT = 20`, `RESERVED_TOP_RELEASE_AT = 100`, `isTopReserved`, `positionForAbove(+20)` siguen vigentes → los números se siguen viendo **desde el 21** en adelante, hasta la nueva orden del propietario.
- **FR-002 Solo el puesto del usuario**: `PublicRankingCard` muestra únicamente "Tu puesto: #N" (sin podio 1º-3º, sin lista de otras personas, sin fila propia destacada). La tarjeta de Inicio conserva sus estados (cargando, offline, no elegible con motivos, calculando) pero ya no renderiza podio ni reserva.
- **FR-003 Puntaje con días de uso**: `rankingScore(ip, días) = IP (0-100) + min(días, 100)`. Los días se cuentan de la **primera sesión entrenada hasta hoy (inclusive)**. El puntaje se publica en el campo `progressIndex` de `publicRanking` (mismo campo e índice compuesto ya desplegado — cero cambios de infraestructura); las posiciones se calculan por conteo contra el puntaje propio. Ejemplo del propietario: 300 días con IP 60 → 160 pts; 2 días con IP 80 → 82 pts.
- **FR-004 Sin totales**: se mantiene la regla de la 027 — nunca se muestra la cantidad de participantes.
- **FR-005 Sin puesto**: quien no tiene puesto (no elegible) ve "Tu puesto en el ranking se construye cumpliendo tu rutina." (copy existente); sin IP local, "Entrená y abrí la app para entrar al ranking general." (existente).
- **FR-006 Cero pérdida de datos**: aditivo; nada se borra ni se resetea. Los documentos existentes sin puntaje publicado puntúan con su IP cruda (equivalente a 0 días de bonus) y se actualizan solos en la próxima publicación. Sin migraciones, sin tocar Dexie/sync/auth/restore/reglas.

## Fuera de alcance

- No se muestra el total de participantes. No se renumera desde el 1. No se tocan los rankings de grupos (gym/crossfit), la elegibilidad, la reserva (solo su expresión visual) ni `firestore.rules`/`firestore.indexes.json`.
- La caché de filas (`rows`) queda como compatibilidad de lectura (hoy siempre vacía en lo fresco); no se elimina el formato.

## Criterios de aceptación

1. Bundle sin "reservados por ahora" ni "Reservado" en las dos tarjetas; sin podio ni lista en la página Ranking.
2. `rankingScore` probado: suma, tope de 100 días, días nulos → IP sola, IP acotada 0-100.
3. `loadDaysActive` probado: sin sesiones → nulo; con primera sesión → días inclusive.
4. Publish escribe `progressIndex = puntaje`; el conteo de posición compara contra el puntaje propio.
5. `tsc`, lint 0 warnings, `test:ci` completo y `check:release` en verde; cero pérdida de datos (nada nuevo en rutas de datos).
