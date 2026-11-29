# Tasks: 009 — Etapa 4A — Co-entrenadores y ACL por grupo

**Estado:** SDD aprobado; T1-T10 ejecutadas localmente. Pendiente de revisión y aceptación del propietario. Esta lista es el desglose aprobado; el registro de ejecución está al final.
**Entrada:** `spec.md` y `plan.md` de esta carpeta; fuente canónica `docs/ETAPA4_DISENO.md` §3, §8, §9, §12, §13, §15, §16 D1/D2/D10.
**Convención:** cada tarea termina en un commit local revisable; sin push, merge de PR #5, despliegue ni publicación de reglas. Las pruebas se escriben antes del código que las satisface.

## Orden por dependencia

1. **T1 — Tipos y helpers de rol (base de todo)**
   - Archivos: `src/services/crossfit/groups/types.ts` (`CfGroupRole` en 13), `src/services/crossfit/groups/groupAccess.ts` (`groupRoleFor` 4-8, `canRemoveMember` 14-18).
   - Acción: tipo del documento `coaches/{uid}` y helpers de cliente `isGroupCoach`/`isGroupStaff` con pertenencia actual + documento vigente; sin cambiar `owner`/`member` ni `CfGroupRole`.
   - Validación: unitarias en `groups.test.ts:20-108` y nuevo test de roles con miembro vigente, sin documento, documento huérfano, revocación y rol en otro grupo; `tsc --noEmit`.
   - Depende de: nada. Bloquea: T2, T6, T7, T8.

2. **T2 — Servicio de nombramiento y revocación**
   - Archivos: nuevo `src/services/crossfit/groups/coachesService.ts`, siguiendo `groupsService.ts` (invitaciones 204-235, aprobación 283-312, baja 325-357).
   - Acción: listar coaches, crear con `uid` = miembro vigente y `addedBy` = uid autenticado, revocar con `delete`; `update` nunca; errores visibles sin cola nueva.
   - Validación: unitarias de payload/lista blanca y de validación de miembro; rechazo de nombrarse a sí mismo y de uid ajeno al grupo.
   - Depende de: T1. Bloquea: T4, T7.

3. **T3 — Reglas Firestore y baja atómica**
   - Archivos: `firestore.rules` (helpers 144-211, grupo 213-263, programación 371-466, resultados 472-591); nueva spec de emulador de 4A siguiendo `tests/grupos-programacion-emulator.spec.ts` y `tests/grupos-resultados-emulator.spec.ts` (Auth REST, siembra `Bearer owner`, 403 directo en 444-450).
   - Acción: `coachPath`, `isGroupCoach`, `isGroupStaff`; bloque `coaches/{coachUid}` con create owner-only, `update: false`, delete owner; guarda `!existsAfter(coachPath(...))` en el `update` de `cfGroups` (241-260); ampliar por operación `weekDrafts` (383-402), `programWeeks`/`versions` (404-466), `results`/`resultDetails` (485-573) y `attendance` (576-591); dejar owner-only propiedad, miembros, invitaciones y solicitudes (299-363).
   - Validación: emulador con propietario, coach, atleta, otro grupo y anónimo; coach lee versión no vigente y atleta recibe `403`; denegación directa tras revocar; baja atómica sin huérfanos; patrones de `scripts/firestore-{groups,groups-transaction,programming,results}-e2e.mjs`; reglas cargadas solo en emulador, nunca publicadas.
   - Depende de: T1, T2. Bloquea: T5, T6, T9, T10.

4. **T4 — Publicación con autor real**
   - Archivos: `src/services/crossfit/groups/programmingService.ts` (`saveWeekDraft` 280-292, `publishWeekDraft` 296-353, `copyWeekToDraft` 384-452); tests `programming-save.test.ts`, `programming-copy.test.ts`, `programming-version.test.ts`.
   - Acción: conservar la transacción puntero + versión; sustituir los checks de propietario (284, 317-319, 415-421) por `isGroupStaff`; `publishedBy` y versión creada usan el UID de quien publica (337, 345); `ownerId` del borrador sigue siendo el del grupo, nunca se deriva de `publishedBy`.
   - Validación: emulador con publicación de propietario y de coach; `publishedBy` distinto en cada caso y coincide con `request.auth.uid`; atleta publicando → `403`; unitarias de guardado, copia y versión.
   - Depende de: T1, T3. Bloquea: T8, T9.

5. **T5 — Lecturas y ausencias por rol en cliente**
   - Archivos: `src/services/crossfit/groups/resultsService.ts` (`listWeekResults` 216-230, `markAbsence`/`clearAbsence` 232-247) y `resultsService.test.ts`.
   - Acción: usar `isGroupStaff` solo para lectura de resultados/detalle y altas/bajas de ausencia; mantener el filtro obligatorio `athleteId == uid` para atletas; no tocar outbox ni payloads.
   - Validación: unitarias de selección de rol (91-208); emulador con atleta sin filtro → `403` y coach vigente → permitido; sin tocar `notes`/`rpe`.
   - Depende de: T1, T3. Bloquea: T8, T9.

6. **T6 — UI de «Entrenadores» e insignia**
   - Archivos: `src/pages/crossfit/CrossfitGrupoDetalle.tsx` (badge 241-243, gates 256/313/372/430/432/444, lista 434-458), `src/pages/crossfit/CrossfitGrupos.tsx` (181-200) y `groupAccess.ts` si hace falta el label.
   - Acción: pantalla visible solo para propietario; lista de miembros vigentes; marcar/desmarcar; insignia derivada del documento; refresco local tras nombrar/revocar; sin listeners; mantener los gateos de invitaciones, solicitudes y «Quitar» como owner-only.
   - Validación: Playwright 390×844 y 1440×900: nombrar, revocar, insignia sin recarga; coach no ve la pantalla ni controles de propiedad; `CrossfitGrupoDetalle` cargo de solicitudes/invitaciones sigue tras `ownerId === uid` (62).
   - Depende de: T2, T3. Bloquea: T9.

7. **T7 — UI de programación y resultados para staff**
   - Archivos: `src/pages/crossfit/CrossfitGrupoProgramacion.tsx` (52-60, 128-130, 169-181, 412-446) y `src/pages/crossfit/CrossfitGrupoResultados.tsx` (49-85); tests `CrossfitGrupoResultados.test.tsx:86-142`.
   - Acción: mostrar edición/publicación, lectura de resultados y ausencias a `isGroupStaff`; ocultarlas a atletas; corregir el borrador sintético que deriva `ownerId`/`updatedBy` de `version.publishedBy` (128-130); sin transferencia ni gestión de miembros.
   - Validación: Playwright con tres roles; publicación del coach queda con su UID y el borrador conserva el `ownerId` del grupo; atleta no ve controles de staff; sin `pageerror`/`console.error`.
   - Depende de: T4, T5, T6. Bloquea: T9.

8. **T8 — Medición del presupuesto 10/20 en emulador**
   - Archivos: `tests/fixtures/firestore.rules.limits` + `tests/fixtures/firebase.limits.json` y `scripts/firestore-limits-e2e.mjs` (5 checks actuales, genéricos), ampliados con un escenario específico de 4A; no reemplazar el fixture existente.
   - Acción: instrumentar accesos de `isGroupOwner`, `isGroupMember`, `isGroupCoach` en `get`, `list`, transacción de publicación y revocación; comparar con 10/20; usar series disjuntas porque el emulador desduplica `get()` repetidos.
   - Validación: medición registrada con reglas reales; si excede, ajustar diseño antes de cerrar; no presentar la estimación teórica como verificada.
   - Depende de: T3, T4, T5. Bloquea: T10.

9. **T9 — Playwright, capturas y regresión multi-grupo**
   - Archivos: spec Playwright de 4A, `playwright.emulator.config.ts:15` (añadir el spec nuevo; `playwright.config.ts:10` lo ignora) y galería de evidencias equivalente a `qa-evidencias/etapa3/`.
   - Acción: usuario con roles distintos en dos grupos; revocación en B sin afectar A; capturas por rol y ancho; actualización manual sin listeners.
   - Validación: suites en verde en 390×844 y 1440×900; sin desbordamiento; botones ≥44 px; sin push ni notificaciones.
   - Depende de: T6, T7, T8. Bloquea: T10.

10. **T10 — Cierre y puertas locales**
    - Archivos: `.github/workflows/ci.yml` (63-77, solo si hace falta incluir la nueva suite) e informe de aceptación de 4A.
    - Acción: `tsc --noEmit`, lint, build, `vitest run`, `check:release`, `npm audit --audit-level=low`, emulador y Playwright; verificar Dexie v29, sin escrituras en `users/{uid}`, reglas solo en emulador/commits locales.
    - Validación: todas las puertas verdes; matriz §4 de `spec.md` completa; sin push, PR, merge, deploy ni publicación de reglas; informe pendiente de aprobación del propietario.
    - Depende de: T3-T9.

## Notas de ejecución

- Las tareas T1 y T2 tocan archivos distintos y podrían paralelizarse solo con aprobación; T3 bloquea toda verificación de permisos.
- T8 no es opcional: sin medición real, el presupuesto 10/20 sigue siendo estimación y 4A no puede cerrarse.
- Ninguna tarea crea colecciones de 4B/4C/4D ni modifica el documento congelado `docs/ETAPA4_DISENO.md`.

## Registro de ejecución (evidencia local)

| Tarea | Estado | Commit | Evidencia |
|---|---|---|---|
| T1 | ✅ | `1b52699` | Tipos `CfGroupCoach` y helpers `isGroupCoach`/`isGroupStaff`; `groups.test.ts` + roles; `tsc --noEmit` verde. |
| T2 | ✅ | `8abb891` | `coachesService.ts` con `validateCoachTarget`, alta y revocación por delete; `coachesService.test.ts` verde. |
| T3 | ✅ | `d63f474` | Reglas 4A, baja atómica y `scripts/firestore-coaches-e2e.mjs`: `PASS=67 FAIL=0` en el emulador en `1263b02` (recuento histórico de ese commit); tras el SDD 010 el mismo script registró `PASS=79 FAIL=0` con los checks nuevos de `updatedBy`, B6 y B7; reglas no publicadas. |
| T4 | ✅ | `fea235b` | Borradores/publicaciones por staff; `publishedBy` = UID real; unitarias de guardado, copia y staff en verde. |
| T5 | ✅ | `f67d06d` | Lecturas de resultados y ausencias por staff; filtro `athleteId == uid` intacto; `resultsService.test.ts` en verde. |
| T6 | ✅ | `3faab3d` | UI «Entrenadores» owner-only, insignia derivada del documento, sin listeners; `CrossfitGrupoDetalle`/`CrossfitGrupos`. |
| T7 | ✅ | `3faab3d` | Programación y resultados por staff; borrador sintético usa `ownerId` del grupo y `updatedBy` real; `CrossfitGrupoResultados.test.tsx`: 5/5. |
| T8 | ✅ | `c22d2d1` | `scripts/firestore-4a-budget-e2e.mjs`: medición real 13/13 escenarios con reglas instrumentadas; máximos 13 ≤ 20 transacciones y 5 ≤ 10 get simples; sin rebasar límites. |
| T9 | ✅ | `711cb42` | `tests/etapa4a-coentrenadores-emulator.spec.ts` + config del emulador: **8 pruebas totales** de 3 specs (`grupos-programacion-emulator` 2, `grupos-resultados-emulator` 4, `etapa4a-coentrenadores-emulator` 2), de las cuales **2 son específicas de 4A** (390×844 y 1440×900); 12 capturas en `qa-evidencias/etapa4a/galeria.html`. La altura ≥44 px se comprobó **solo** en `Nombrar`, `Publicar semana` y `Revocar`; sin desbordamiento ni `pageerror`; el único `console.error` observado es el mensaje conocido del service worker (`The script has an unsupported MIME type ('text/html')`), filtrado en el test. Roles distintos por grupo y revocación en B sin afectar A. |
| T10 | ✅ | — | `tsc --noEmit`, lint, build y `check:release` verdes (129 archivos sin claves embebidas); en `1263b02`: Vitest 215/215 archivos y 1838/1838 tests con `--maxWorkers=4` (recuento histórico). Tras el SDD 010: **1840/1840** en dos corridas consecutivas de `npm run test:ci` (2 pruebas unitarias nuevas), estabilidad observada sin afirmar determinismo absoluto. `npm audit --audit-level=low`: 0 vulnerabilidades; emulador: aislamiento 33/33, grupos 79/79, transacción 15/15, programación 36/36, resultados 50/50, coaches **79/79** (antes 67/67); Playwright **8 pruebas totales, 2 de 4A**; presupuesto `MEDICIÓN 4A = PASS (13 escenarios)` con máximos 13 ≤ 20 y 5 ≤ 10; Dexie v29 intacto; sin escrituras en `users/{uid}`; reglas solo en emulador; sin push/PR/deploy. Para regenerar logs y artifacts, seguir el protocolo de `.specify/specs/010-etapa4a-cierre-correctivo/plan.md §5.5`; `qa-evidencias/etapa4a/` está ignorado por Git. |

**Nota:** la medición T8 proviene del emulador local; no se presenta como cifra de producción. `tests/fixtures/firestore.rules.4a-budget` es un artefacto generado e ignorado por Git; nunca se despliega. `validacion-local.log` es diagnóstico histórico (falló por paralelismo); la evidencia de cierre local es `validacion-local-estabilizada.log` (`npm run test:ci`). `coachLinksCleared` sigue admitiendo solo 0 o 1 baja por actualización; con dos bajas la operación se deniega y ambos documentos de coach permanecen. Ver `SR-08`/`SC-06` en `spec.md`.
