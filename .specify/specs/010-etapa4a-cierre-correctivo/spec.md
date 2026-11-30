# Spec: 010 — Etapa 4A — Cierre correctivo (gate, trazabilidad y `updatedBy`)

**Estado:** borrador SDD. Análisis y preparación documental completados; **implementación, pruebas, commits, push y GitHub Actions NO ejecutados**. La aprobación de este SDD **no autoriza** publicar la rama ni ejecutar CI remoto: `SC-C02` requiere autorización de push independiente y expresa.
**Rama obligatoria:** `feat/crossfit-weekly-programming-stage-2`. No crear ramas.
**Entrada:** auditoría independiente de cierre de Etapa 4A (hallazgos `A1`, `M2`, `M3`, `M4`, `M5`, `B6`, `B7`, `I8`), SDD `009-etapa4a-co-entrenadores` y árbol local en `1263b02c8049f058f4fe9703ff8efce2724ebcad`.
**Fuente canónica:** `docs/ETAPA4_DISENO.md`, SHA256 verificado `822382A4BE16AED0CA7CB7FE753DD3CF76F9296002C25ED60872EC7DD61B7838`. No se modifica, reinterpreta ni reemplaza.
**Convención:** `[SEGURIDAD]` = corrección funcional/de seguridad; `[PRUEBA]` = corrección de pruebas; `[DOC]` = corrección documental/de trazabilidad; `[GH]` = verificación que solo puede completarse en GitHub Actions tras autorización expresa.

## 1. Objetivo y alcance

Cerrar las observaciones de la auditoría independiente sin alterar el alcance funcional aprobado de Etapa 4A y sin afectar Etapas 1, 2 y 3.

Incluye:

- Estabilizar el gate de Vitest con paralelismo controlado y una orden compartida entre local y CI (`A1`). Dos corridas locales consecutivas son criterio de estabilidad observada, no garantía de determinismo absoluto en cualquier entorno.
- Atar `updatedBy` de `weekDrafts` al UID autenticado en las reglas, con pruebas positivas y negativas (`M4`).
- Precisar el alcance real de la spec de Playwright y de sus comprobaciones de interfaz (`M3`).
- Hacer reproducible la evidencia ignorada por Git sin versionar capturas ni logs pesados (`M2`, `M5`).
- Corregir la etiqueta del escenario E2E de revocación y añadir el caso «otro coach» (`B6`).
- Documentar y probar el comportamiento fail-closed de una sola baja por actualización (`B7`).
- Corregir el recuento de commits a diez (`I8`).

Fuera de alcance: cambiar `docs/ETAPA4_DISENO.md`; modificar Dexie v29, `db.ts`, `sync.ts`, `messaging.ts`, datos individuales, historial, rutinas ni contratos de resultados de Etapa 3; crear `firestore.indexes.json`; escribir en `users/{uid}`; ampliar la baja múltiple de coaches; iniciar 4B; publicar reglas; acceder a producción; abrir/modificar/fusionar PR; ejecutar `workflow_dispatch`; hacer commits o push durante esta preparación.

---

## 2. User stories

### US1 — Gate de Vitest estabilizado y verificable (P1) 🎯

Como mantenedor, quiero una orden de gate con paralelismo controlado, compartida entre local y CI, para reducir los timeouts observados sin cambiar el script local existente.

**Why this priority:** `A1` es el único hallazgo alto: el gate remoto no se ha ejecutado y usa la forma de comando que falló localmente por timeouts.

**Independent Test:** ejecutar dos veces `npm run test:ci` en local y, solo en una fase posterior con autorización independiente de push, ver el job `build-and-test` de GitHub Actions completarse con esa misma orden.

**Acceptance Scenarios:**

1. **Given** los scripts actuales de `package.json` (`test` = `vitest run`, `test:watch` = `vitest`, sin `test:ci`) y `.github/workflows/ci.yml:51` = `npx vitest run`, **when** se aplica la corrección, **then** se añade `test:ci` = `vitest run --maxWorkers=4`, `npm test` queda intacto y CI invoca `npm run test:ci`. Justificación: `npm test` ya existe y se usa localmente; sobrescribirlo no es necesario para estabilizar el gate de CI.
2. **Given** la orden de gate estabilizado, **when** se ejecuta dos veces seguidas en local, **then** ambas terminan con 215/215 archivos y 1840/1840 tests en verde (1838 antes de las 2 pruebas nuevas de `updatedBy`), sin los timeouts de `Biblioteca.favorites` ni `Biblioteca.purpose`. Esto acredita estabilidad en esas dos corridas, no determinismo universal.
3. **Given** la aprobación de este SDD, **when** no hay autorización de push independiente y expresa, **then** no se publica la rama, no se ejecuta CI remoto, no se afirma que GitHub Actions está verde y `SC-C02` permanece pendiente.
4. **Given** esa autorización independiente de push, **when** el job `build-and-test` termina, **then** se registra el URL del run y el resultado real, sin usar `workflow_dispatch`.

### US2 — `updatedBy` corresponde a quien edita (P1) [SEGURIDAD]

Como propietario del grupo, quiero que la auditoría del borrador no pueda atribuir una edición a otro UID mediante acceso directo a Firestore.

**Why this priority:** `M4`: el cliente escribe `user.uid`, pero la regla no lo exige; un cliente directo puede falsificar `updatedBy`.

**Independent Test:** con un coach vigente, una edición legítima con `updatedBy = uid del coach` debe pasar y una edición con `updatedBy = uid del propietario` debe ser denegada; la creación con `updatedBy` ajeno también debe ser denegada.

**Acceptance Scenarios:**

1. **Given** un borrador de `cfGroups/{g}/weekDrafts/{week}`, **when** el propietario o coach vigente guarda con `updatedBy == request.auth.uid`, **then** la regla permite la creación o actualización y conserva `ownerId == ownerId del grupo`.
2. **Given** el mismo borrador, **when** un coach escribe `updatedBy` con el UID del propietario o cualquier otro UID, **then** la regla devuelve `permission-denied`.
3. **Given** un documento sin `updatedBy`, **when** se intenta crear, **then** la regla deniega por lista incompleta; no queda un registro sin autor.
4. **Given** `copyWeekToDraft` desde una versión publicada por otro UID, **when** se crea el borrador de destino, **then** el servicio sobrescribe `updatedBy` con el UID actual y `ownerId` con el del grupo destino; no se deriva `ownerId` de `publishedBy`.
5. **Given** la corrección de reglas, **when** se regenera la copia instrumentada y se mide el presupuesto, **then** los accesos reales siguen dentro de 10 para `get` y 20 para `list`/transacciones; la igualdad nueva no añade `get`.
6. **Given** la tarea de inventario de escritores (`C2a`), **when** se revisan cliente, UI, scripts E2E y operaciones pendientes, **then** todo writer autenticado legítimo incluye `updatedBy` igual al UID del autor (directamente o conservando el valor previo en actualizaciones parciales) y se documenta que un cliente antiguo sin el campo recibe `permission-denied`, sin migración de datos ni cambio de contrato de Etapas 1-3.

### US3 — Pruebas E2E honestas para revocación ajena y baja única (P1) [PRUEBA]

Como revisor, quiero que las etiquetas de las pruebas describan exactamente el escenario ejecutado y que la limitación de baja múltiple quede comprobada como fail-closed.

**Why this priority:** `B6` y `B7`: una etiqueta afirma «otro coach» pero se borra a sí mismo, y la limitación de `coachLinksCleared` solo vive en un comentario de regla.

**Independent Test:** en el emulador, un coach intenta revocar a un segundo coach nombrado temporalmente; el propietario limpia el nombramiento; después se intenta una actualización que quita dos miembros y se comprueba `permission-denied` con el grupo intacto.

**Acceptance Scenarios:**

1. **Given** A propietario, B coach y C miembro, **when** A nombra temporalmente a C como coach y B intenta borrar `coaches/{C}`, **then** B recibe `permission-denied` y el documento sigue existiendo.
2. **Given** el mismo estado, **when** A elimina el nombramiento temporal de C, **then** C vuelve a ser solo atleta y no quedan documentos de coach temporales.
3. **Given** B coach, **when** B intenta autorrevocarse, **then** recibe `permission-denied`; la etiqueta del check dice expresamente «autorrevocación».
4. **Given** B y C como coaches temporales, **when** A intenta quitar dos miembros en una sola actualización, **then** la operación completa se deniega con `permission-denied`, `memberIds`/`memberNames` no cambian y **ninguno de los documentos `coaches/{B}` ni `coaches/{C}` queda eliminado**; no hay baja parcial. El comportamiento fail-closed se mantiene: no se amplía la capacidad a dos bajas por actualización.
5. **Given** una baja individual de un miembro coach, **when** A la ejecuta, **then** se borra el documento de coach en la misma operación y no queda huérfano.

### US4 — Evidencias, informe y trazabilidad reproducibles (P2) [DOC]

Como propietario, quiero que el informe de cierre distinga pruebas nuevas de totales, enlace evidencias regenerables y use el recuento correcto de commits.

**Why this priority:** `M2`, `M3`, `M5`, `I8`: las evidencias viven solo en este checkout; «Playwright 8/8» no significa 8 pruebas de 4A; el log principal contiene un fallo; el informe previo habló de nueve commits.

**Independent Test:** desde un checkout limpio, seguir el protocolo documentado y obtener los mismos nombres de artefactos y recuentos; leer el informe sin encontrar afirmaciones falsas sobre CI remoto, cobertura o commits.

**Acceptance Scenarios:**

1. **Given** `.gitignore` sin cambios, **when** se documenta el protocolo, **then** las 12 PNG, `galeria.html` y los logs siguen siendo generables y no se versionan.
2. **Given** `qa-evidencias/etapa4a/validacion-local.log` con el fallo por paralelismo, **when** se organiza la evidencia, **then** el log se conserva como diagnóstico y el gate estabilizado se identifica con `validacion-local-estabilizada.log` (`npm run test:ci`); no se usa el log rojo como prueba de cierre.
3. **Given** el log `8 passed` de Playwright, **when** se redacta el informe, **then** dice «8 pruebas totales; 2 nuevas de Etapa 4A (390×844 y 1440×900) dentro de 3 specs» y enumera los controles realmente verificados.
4. **Given** la historia local `51f9c9a..HEAD`, **when** se corrige el recuento, **then** se enumeran individualmente los diez commits de 4A —`1b52699` (T1 tipos/helpers), `8abb891` (T2 servicio de coaches), `974afcd` (documentación SDD 009), `d63f474` (T3 reglas y E2E), `fea235b` (T4 publicación por staff), `f67d06d` (T5 lecturas y ausencias), `c22d2d1` (T8 presupuesto), `3faab3d` (T6/T7 UI), `711cb42` (T9 Playwright), `1263b02` (T10 cierre local)— y no se dice «nueve». Son commits **locales existentes** y todavía **no están en el remoto**.
5. **Given** la rama `ahead 31`, **when** se cierra el SDD, **then** no se afirma CI remoto verde ni evidencia disponible en otro checkout sin ejecutarla.
6. **Given** la aprobación de este SDD, **when** se evalúa si puede ejecutarse CI remoto, **then** esa aprobación no cuenta como autorización para publicar la rama; hace falta una autorización de push independiente para cerrar `SC-C02`.

---

## 3. Requisitos

### 3.1 Funcionales y de seguridad

- **FR-C01 [A1]:** `npm test` (`vitest run`) y `test:watch` (`vitest`) DEBEN conservarse sin cambios. DEBE añadirse `test:ci` = `vitest run --maxWorkers=4` en `package.json` y CI DEBE invocarlo como `npm run test:ci`. Justificación: `npm test` es el script local existente; no se sobrescribe sin necesidad. El gate queda estabilizado mediante paralelismo controlado, sin declarar determinismo absoluto. No se añaden dependencias ni configuración de Vitest.
- **FR-C02 [B7]:** la baja atómica de un coach por actualización DEBE permanecer fail-closed. No se amplía a dos o más bajas sin justificación técnica y aprobación explícita.
- **SR-C01 [M4]:** en `firestore.rules`, `weekDrafts.create` y `weekDrafts.update` DEBEN exigir `request.resource.data.updatedBy == request.auth.uid`. La creación DEBE exigir también que `updatedBy` esté presente.
- **SR-C02 [M4]:** `ownerId` del borrador DEBE seguir igualando `groupData(groupId).ownerId`; `publishedBy` de puntero/versión DEBE seguir igualando `request.auth.uid`. La corrección no introduce un nuevo concepto de autoría.
- **SR-C03 [M4]:** el cliente no DEBE necesitar cambios funcionales: `saveWeekDraft` y `copyWeekToDraft` ya escriben `user.uid`; la tarea `C2a` debe confirmarlo antes de reforzar la regla.
- **SR-C04 [M4]:** `C2a` DEBE inventariar todos los escritores de `weekDrafts` y sus rutas de ejecución: servicios (`programmingService.ts`), UI que construye el borrador (`CrossfitGrupoProgramacion.tsx`), scripts E2E con clientes autenticados (`firestore-programming-e2e.mjs`, `firestore-coaches-e2e.mjs`) y escrituras administrativas de siembra (`adminCreate`/`adminWrite`, que no pasan por reglas). DEBE verificarse que los flujos legítimos y las operaciones pendientes incluyen `updatedBy` con el UID del autor; las actualizaciones parciales que omiten el campo conservan el valor previo y deben comprobarse caso por caso.
- **SR-C05 [M4]:** el comportamiento esperado para clientes antiguos que intenten crear un borrador sin `updatedBy` es `permission-denied`. Se documenta; no se relaja la regla, no se hace backfill ni se introducen migraciones de datos. El contrato de Etapas 1-3 permanece intacto.

### 3.2 Pruebas

- **TR-C01 [A1]:** dos corridas locales consecutivas de `npm run test:ci` en verde; registrar duración y recuento real como evidencia de estabilidad observada.
- **TR-C02 [M4]:** checks de emulador para edición legítima de coach, edición con `updatedBy` falsificado, creación legítima del propietario y creación con `updatedBy` ajeno.
- **TR-C03 [M4]:** unitarias de `programming-save.test.ts` y `programming-copy.test.ts` confirmando que `updatedBy` = UID autenticado y `ownerId` = propietario del grupo, incluida la copia desde versión publicada por otro UID.
- **TR-C04 [B6]:** E2E con autorrevocación denegada y revocación de otro coach denegada, con limpieza del nombramiento temporal.
- **TR-C05 [B7]:** E2E de una baja individual permitida y de dos bajas en una sola actualización denegada; en el caso denegado verificar que la operación completa falla, que `memberIds`/`memberNames` no cambian y que **ambos documentos de coach siguen existiendo**, sin baja parcial ni ampliación de la regla.
- **TR-C06 [M4]:** regenerar y re-ejecutar la medición de presupuesto 10/20 con reglas instrumentadas derivadas de `firestore.rules`; registrar cifras reales.
- **TR-C07 [GH]:** ejecutar GitHub Actions sobre estos commits solo tras autorización de push independiente y expresa; no sustituirlo por una corrida local ni considerar la aprobación de este SDD como esa autorización.
- **TR-C08 [M4]:** ejecutar la tarea de inventario `C2a` y dejar constancia de rutas, campos comprobados y comportamiento de clientes antiguos; sin migraciones ni cambios de contrato.

### 3.3 Documentales y de trazabilidad

- **DR-C01 [M2]:** documentar un protocolo de regeneración con comandos exactos, artefactos esperados y su carácter local/ignorado; no versionar PNG ni logs.
- **DR-C02 [M5]:** conservar `validacion-local.log` como evidencia del fallo por paralelismo y designar el log del gate estabilizado como evidencia de cierre local.
- **DR-C03 [M3]:** precisar que Playwright 8/8 = 8 pruebas totales de 3 specs, de las cuales 2 son nuevas de Etapa 4A; enumerar exactamente qué se comprueba y qué no.
- **DR-C04 [I8]:** enumerar individualmente los diez commits **locales** de 4A y aclarar que no están en el remoto: `1b52699` (T1 tipos/helpers), `8abb891` (T2 servicio de coaches), `974afcd` (documentación SDD 009), `d63f474` (T3 reglas y E2E), `fea235b` (T4 publicación por staff), `f67d06d` (T5 lecturas y ausencias), `c22d2d1` (T8 presupuesto), `3faab3d` (T6/T7 UI), `711cb42` (T9 Playwright), `1263b02` (T10 cierre local).
- **DR-C05 [B7]:** registrar la limitación de `coachLinksCleared` en documentación de spec/tareas, no solo en comentario de regla.
- **DR-C06:** cualquier informe derivado DEBE decir explícitamente qué validaciones son locales, cuáles quedan pendientes de GitHub Actions y que la aprobación del SDD no autoriza el push.
- **DR-C07 [M4]:** documentar el inventario de `C2a` y el comportamiento esperado de clientes antiguos sin `updatedBy` (`permission-denied`, sin backfill ni migración).

### 3.4 Compatibilidad

- **CR-C01:** Dexie permanece en v29; no se tocan `db.ts`, `sync.ts`, `messaging.ts`, outbox, `operationId`, `revision` ni `resultDetails.snapshot`.
- **CR-C02:** no se crea `firestore.indexes.json`; no se escribe en `users/{uid}`; no se publican reglas.
- **CR-C03:** no se inicia 4B ni se modifica el documento canónico `docs/ETAPA4_DISENO.md`.
- **CR-C04:** no se modifica el contrato de Etapas 1-3 ni se introducen migraciones o backfill de datos; los borradores existentes no se reescriben.

---

## 4. Matriz de hallazgo → corrección → criterio

| Hallazgo | Clase | Corrección | Criterio verificable |
|---|---|---|---|
| A1 | `[GH]` + PRUEBA | `npm test` intacto; nuevo `test:ci` con `--maxWorkers=4`; CI usa `npm run test:ci` | 2 corridas locales estables + job remoto verde tras autorización de push |
| M2 | `[DOC]` | Protocolo de regeneración; artifacts pesados ignorados | checkout limpio regenera misma lista de artefactos |
| M3 | `[DOC]` | Alcance exacto de Playwright | informe distingue 2/8 y enumera 3 botones ≥44 px |
| M4 | `[SEGURIDAD]` + PRUEBA | Regla `updatedBy == request.auth.uid` + inventario `C2a` | falso UID denegado; legítimo permitido; clientes antiguos documentados |
| M5 | `[DOC]` | Mapa de logs; gate estabilizado | ningún informe usa el log rojo como cierre |
| B6 | `[PRUEBA]` | Escenario «otro coach» + autorrevocación | etiqueta y acción coinciden; documento temporal limpiado |
| B7 | `[DOC]` + PRUEBA | Documentar y probar fail-closed de baja única | 2 bajas denegadas sin eliminar coaches; 1 baja permitida |
| I8 | `[DOC]` | Diez commits locales con SHA | recuento y lista correctos; remoto pendiente |

---

## 5. Key entities

- **Gate estabilizado:** `test:ci` → `vitest run --maxWorkers=4`, invocado por CI; `npm test` permanece como script local. Paralelismo controlado, no determinismo garantizado.
- **Escritores de `weekDrafts`:** servicios, UI y scripts E2E autenticados inventariados por `C2a`; las escrituras administrativas de siembra no pasan por reglas.
- **`updatedBy`:** autor de la última edición del borrador; distinto de `ownerId` (dueño del grupo) y de `publishedBy` (autor de la publicación).
- **Modo fail-closed:** `coachLinksCleared` admite 0 o 1 baja por actualización; más de una se deniega.
- **Evidence protocol:** comandos + nombres de artefactos + regla de no versionado; no es una copia de los artefactos.
- **Corrective task:** unidad de ejecución `C1`…`C9` definida en `tasks.md`.

## 6. Criterios de éxito medibles

- **SC-C01:** `npm run test:ci` pasa dos veces consecutivas en local con 1840/1840 tests (215 archivos) y sin timeouts de Biblioteca; `npm test` sigue siendo `vitest run`.
- **SC-C02:** GitHub Actions `build-and-test` pasa sobre los commits correctivos; se registra URL/resultado. Solo se ejecuta tras autorización de push independiente y expresa: la aprobación de este SDD no la concede y antes de eso no se afirma verde remoto.
- **SC-C03:** 100 % de los intentos de falsificar `updatedBy` en emulador son `permission-denied`; 100 % de las escrituras legítimas de owner/coach pasan.
- **SC-C04:** `ownerId`, `publishedBy` y contrato de resultados de Etapa 3 permanecen idénticos en las comprobaciones.
- **SC-C05:** los checks E2E de B6 y B7 pasan con etiquetas que describen la acción real; en la doble baja la operación se deniega y ambos documentos de coach siguen existiendo; el recuento `PASS=` se re-registra tras ejecutar, sin asumir 67.
- **SC-C06:** desde un checkout limpio se regeneran 12 PNG, `galeria.html` y los logs sin modificar `.gitignore`.
- **SC-C07:** el informe final distingue 2 pruebas nuevas de 4A dentro de 8 totales y no atribuye a Playwright comprobaciones no implementadas.
- **SC-C08:** el recuento de commits de 4A es diez, coincide con la lista de esta spec y se aclara que son locales y no están en el remoto.
- **SC-C09:** la medición 10/20 re-generada respeta los límites con cifras reales del emulador local.
- **SC-C10:** `C2a` identifica todos los escritores de `weekDrafts`, confirma que los flujos legítimos incluyen `updatedBy`, documenta el `permission-denied` de clientes antiguos y no introduce migraciones ni cambios de contrato de Etapas 1-3.

## 7. Supuestos y dependencias

- El entorno local dispone de Node 24, Firebase Emulator y las cuentas sintéticas ya usadas por los scripts existentes.
- El protocolo de evidencias regenera artefactos en `qa-evidencias/etapa4a/`; esa carpeta sigue ignorada.
- GitHub Actions solo puede ejecutarse si el propietario autoriza el push/PR **de forma independiente y expresa**; la aprobación de este SDD no lo autoriza.
- `docs/ETAPA4_DISENO.md` permanece como fuente canónica y con el SHA indicado.
- No se requiere cambiar código de UI ni servicios de cliente para `SR-C01`, sujeto a la confirmación de `C2a`; el alcance previsto es reglas, inventario y pruebas.

## 8. Fuera de alcance explícito

- No ampliar `coachLinksCleared` a bajas múltiples.
- No añadir `actions/upload-artifact` ni cambiar `.gitignore` dentro de esta corrección; si se requiere distribución de evidencias, se propondrá por separado.
- No modificar la spec Playwright para añadir nuevas aserciones: `M3` es corrección de alcance del informe, no ampliación de cobertura.
- No tocar PR #5, Issues, comentarios de PR ni despliegue.
- La aprobación de este SDD no autoriza push, PR ni CI remoto; `SC-C02` exige una autorización independiente.
- No introducir migraciones, backfill ni cambios al contrato de Etapas 1-3.
