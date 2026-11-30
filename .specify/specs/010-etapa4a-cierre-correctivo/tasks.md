# Tasks: 010 — Etapa 4A — Cierre correctivo

**Estado:** implementación local autorizada y ejecutada; **C1-C8 completadas**, `C9` pendiente. No se hizo push, PR, deploy, publicación de reglas ni GitHub Actions: `SC-C02` exige autorización de push independiente.
**Entrada:** `spec.md` y `plan.md` de esta carpeta; hallazgos `A1`, `M2`, `M3`, `M4`, `M5`, `B6`, `B7`, `I8` de la auditoría independiente.
**Rama:** `feat/crossfit-weekly-programming-stage-2`. No crear ramas.
**Convención:** C1-C8 quedan marcadas como ejecutadas; `C9` permanece sin marcar. Las cifras del informe anterior son contexto; los recuentos finales se leen de los logs regenerados y se consignan al final de este archivo.

## Precondición verificada en preparación (no es una tarea)

- HEAD `1263b02c8049f058f4fe9703ff8efce2724ebcad`; árbol limpio; rama `ahead 31`.
- `docs/ETAPA4_DISENO.md` SHA256 `822382A4BE16AED0CA7CB7FE753DD3CF76F9296002C25ED60872EC7DD61B7838`.
- Diez commits **locales** de 4A desde `51f9c9a`, enumerados: `1b52699` (T1 tipos/helpers), `8abb891` (T2 servicio de coaches), `974afcd` (documentación SDD 009), `d63f474` (T3 reglas y E2E), `fea235b` (T4 publicación por staff), `f67d06d` (T5 lecturas y ausencias), `c22d2d1` (T8 presupuesto), `3faab3d` (T6/T7 UI), `711cb42` (T9 Playwright), `1263b02` (T10 cierre local). Todavía **no están en el remoto** (`origin/...` está 31 commits atrás).
- Scripts de test existentes: `test` = `vitest run`, `test:watch` = `vitest`; no existe `test:ci`.
- Sin push, PR #5, Issues, `workflow_dispatch`, deploy ni producción.

---

## Fase 1: Gate estabilizado (A1)

- [x] **C1 — Añadir un gate de CI con paralelismo controlado**
  - **Archivos:** `package.json` (scripts), `.github/workflows/ci.yml:50-51`.
  - **Acción:** conservar `"test": "vitest run"` y `"test:watch": "vitest"` sin cambios; añadir `"test:ci": "vitest run --maxWorkers=4"`; cambiar el step `Unit and integration tests` a `run: npm run test:ci`. Justificación: `npm test` ya existe y se usa localmente; no se sobrescribe. No añadir config de Vitest ni dependencias. Describir el cambio como gate estabilizado, no como determinismo garantizado.
  - **Validación:** `git diff` muestra solo la nueva entrada de script y la línea de CI. Dos ejecuciones locales consecutivas se validan en C8; el resultado remoto en C9.
  - **Depende de:** nada. **Bloquea:** C8, C9.
  - **Riesgo:** el runner remoto puede rendir distinto y dos corridas verdes no cubren todos los entornos; mitigación: C9 solo con autorización de push independiente.
  - **Criterio:** `SC-C01`, `SC-C02`.

**Checkpoint:** CI invoca `npm run test:ci` y `npm test` sigue intacto; nada afirma aún CI verde ni determinismo absoluto.

---

## Fase 2: Seguridad de `updatedBy` (M4)

- [x] **C2a — Inventariar escritores de `weekDrafts` y verificar compatibilidad**
  - **Archivos:** solo documentación de este SDD (`spec.md`/`plan.md`/`tasks.md`) para registrar el resultado; **no modificar** servicios, UI, scripts ni reglas en esta tarea.
  - **Acción:** listar cada escritor y su ruta de ejecución: `programmingService.ts` (`saveWeekDraft`, `copyWeekToDraft`, con `updatedBy: user.uid`); la UI `CrossfitGrupoProgramacion.tsx` (construye el borrador y delega en el servicio); scripts E2E con clientes autenticados (`firestore-programming-e2e.mjs`, `firestore-coaches-e2e.mjs`); escrituras administrativas de siembra (`adminCreate`/`adminWrite` en coaches y budget, que no pasan por reglas); mocks unitarios. Para cada writer legítimo verificar que el campo `updatedBy` contiene el UID del autor, incluidas actualizaciones parciales que omiten el campo (`firestore-programming-e2e.mjs:176` conserva el valor previo del autor). Comprobar que no hay escrituras pendientes en `src/services/sync` ni `src/services/storage` (Dexie v29).
  - **Documentar:** cliente antiguo que intente crear sin `updatedBy` → `permission-denied`; no se relaja la regla, no hay backfill ni migración; el contrato de Etapas 1-3 no cambia. Si aparece un writer legítimo sin el campo, registrar el hallazgo y detenerse para autorización antes de ampliar el alcance.
  - **Validación:** inventario completo con rutas y campos verificados; sin cambios de contrato ni migraciones de datos; resultado reflejado en la documentación.
  - **Depende de:** nada (idealmente C1 aplicado). **Bloquea:** C3.
  - **Criterio:** `SC-C10`, `SC-C04`.

- [x] **C2 — Escribir primero las pruebas de `updatedBy`**
  - **Archivos:** `scripts/firestore-coaches-e2e.mjs` (sección `[2]`), `src/services/crossfit/groups/programming-save.test.ts`, `src/services/crossfit/groups/programming-copy.test.ts`.
  - **Acción:**
    - Añadir `check('A crea borrador con updatedBy = A', ...)` usando `setDoc` desde `dbA` en una semana nueva, con `ownerId = uids.A` y `updatedBy = uids.A`.
    - Añadir `denied('B no falsifica updatedBy del borrador', ...)`: `updateDoc` desde `dbB` con `updatedBy: uids.A`; tras el deny, leer el doc y confirmar que `updatedBy` sigue siendo `uids.B`.
    - Añadir `denied('B no crea borrador con updatedBy ajeno', ...)`: `setDoc` desde `dbB` en otra semana con `updatedBy: uids.A`.
    - Mantener el check existente de edición legítima del coach (`:223-230`) y ampliar su aserción para que distinga `updatedBy == uids.B` del caso falso.
    - En unitarias, assert: guardado por coach → `updatedBy = uid del coach` y `ownerId = ownerId del grupo`; copia desde versión publicada por otro UID → `updatedBy = uid de quien copia`, `ownerId = propietario destino`.
  - **Validación (antes de C3):** los checks negativos de regla **deben fallar** porque hoy la regla no exige `updatedBy`; las unitarias de cliente son de no regresión y pueden pasar.
  - **Depende de:** C2a (idealmente C1 ya aplicado). **Bloquea:** C3.
  - **Criterio:** `SC-C03`, `SC-C05`.

- [x] **C3 — Reforzar la regla de `weekDrafts`**
  - **Archivos:** `firestore.rules:445-465`.
  - **Acción:** añadir `keys().hasAll([...])` en `create` y `request.resource.data.updatedBy == request.auth.uid` en `create` y `update`, según `plan.md §5.2`. No tocar `programWeeks`, `versions`, `publishedBy`, `ownerId` ni ninguna otra colección.
  - **Validación:** los checks de C2 pasan; la edición legítima de propietario y coach sigue pasando; `publishedBy` de publicaciones existentes no cambia.
  - **Depende de:** C2a, C2. **Bloquea:** C5, C6, C8.
  - **Riesgo:** clientes antiguos que omitan `updatedBy` recibirán `permission-denied`; C2a documenta el comportamiento esperado y C2 cubre los flujos actuales. Sin backfill ni migración.
  - **Criterio:** `SC-C03`, `SC-C04`.

**Checkpoint:** `updatedBy` es autoría verificada por regla; no hay cambio de UI ni de servicios.

---

## Fase 3: Correcciones E2E (B6 y B7)

- [x] **C4 — Escenario real de revocación de otro coach**
  - **Archivos:** `scripts/firestore-coaches-e2e.mjs` (sección `[1]`).
  - **Acción:**
    - Renombrar `B (coach) no revoca a otro coach` a `B (coach) no se revoca a sí mismo` y conservar `deleteDoc(coaches/uids.B)`.
    - Añadir, antes de ese check: `A nombra temporalmente a C como coach` con `coachDoc(uids.C, uids.A)`.
    - Añadir: `B (coach) no revoca a otro coach (C)` con `deleteDoc(doc(dbB, 'cfGroups', g1, 'coaches', uids.C))`; esperar `permission-denied`; verificar que `coaches/uids.C` sigue existiendo.
    - Añadir limpieza inmediata: `A limpia el nombramiento temporal de C`, verificando que el doc desaparece y que C sigue siendo atleta antes de la sección `[4]`.
  - **Validación:** denegación por owner-only; sin residuos de `coaches/uids.C`; C continúa con permisos de atleta en resultados.
  - **Depende de:** C3. **Bloquea:** C5, C8.
  - **Criterio:** `SC-C05`.

- [x] **C5 — Baja múltiple fail-closed y documentación del límite**
  - **Archivos:** `scripts/firestore-coaches-e2e.mjs` (sección nueva `[10]` o inmediatamente después de `[8]`), `.specify/specs/009-etapa4a-co-entrenadores/spec.md`, `.specify/specs/009-etapa4a-co-entrenadores/tasks.md`, y esta spec/plan si hace falta eco.
  - **Acción:**
    - Nombrar temporalmente a B y C como coaches; intentar `updateDoc(groupRef1, { memberIds: sin B ni C, memberNames: sin B ni C, updatedAt: now })`; esperar `permission-denied` para **la operación completa**.
    - Tras el deny, leer el grupo y verificar que `memberIds`/`memberNames` no cambiaron; leer **`coaches/{B}` y `coaches/{C}` y verificar que ambos documentos siguen existiendo** (ninguno eliminado, sin baja parcial).
    - Limpiar los nombramientos temporales creados para esta prueba; conservar la baja individual atómica existente como camino permitido. No ampliar `coachLinksCleared` a dos bajas: se mantiene el fail-closed actual.
    - Documentar: `coachLinksCleared` admite 0 o 1 baja por actualización; con 2+ deniega. No ampliar la regla.
  - **Validación:** check negativo pasa; baja individual sigue pasando; limpieza completa; recuento `PASS=` del script se re-registra.
  - **Depende de:** C3, C4 (mismo script). **Bloquea:** C7, C8.
  - **Riesgo:** contaminar la sección `[8]` de reingreso; mitigación: crear y limpiar coaches temporales dentro de la nueva sección.
  - **Criterio:** `SC-C05`.

**Checkpoint:** las etiquetas coinciden con las acciones; el comportamiento de baja única sigue fail-closed.

---

## Fase 4: Evidencias y trazabilidad (M2, M3, M5, I8)

- [x] **C6 — Regenerar evidencias con el protocolo documentado**
  - **Archivos:** `qa-evidencias/etapa4a/` (generado, ignorado), `tests/fixtures/firestore.rules.4a-budget` (generado, ignorado). **No modificar `.gitignore`.**
  - **Acción:** ejecutar el protocolo de `plan.md §5.5` sobre el código ya corregido. Capturar `validacion-local-estabilizada.log` (dos corridas de `npm run test:ci`), `validacion-local-comandos.log`, `check-release-audit.log`, `firestore-suites.log`, `presupuesto-4a.log`, `playwright-emulator.log`, `galeria.html` y las 12 PNG; además, los logs de TDD `updatedby-unitarias-antes-regla.log`, `updatedby-e2e-antes-regla.log` y `coaches-e2e-despues-regla.log`. Regenerar la copia instrumentada desde `firestore.rules`.
  - **Validación:** lista de artefactos igual a la del protocolo; `git status --short` no muestra artifacts nuevos versionables; `git check-ignore -v` confirma que siguen ignorados.
  - **Depende de:** C1, C2a, C2-C5. **Bloquea:** C7 (cifras reales), C8.
  - **Criterio:** `SC-C06`, `SC-C09`.

- [x] **C7 — Corregir informes y registros**
  - **Archivos:** `.specify/specs/009-etapa4a-co-entrenadores/tasks.md` (registro T8/T9/T10), `.specify/specs/009-etapa4a-co-entrenadores/spec.md` (límite de baja), y los documentos de este SDD donde se documenten cifras reales.
  - **Acción:**
    - T9/T10: sustituir «Playwright 8/8» por «8 pruebas totales; 2 nuevas de 4A (390×844 y 1440×900) de 3 specs»; enumerar los 3 botones con ≥44 px (`Nombrar`, `Publicar semana`, `Revocar`) y el filtro del `console.error` del service worker.
    - T10: separar `validacion-local.log` (fallo por paralelismo) de `vitest-full-retry.log` / `validacion-local-estabilizada.log` (gate estabilizado, no determinismo garantizado); no presentar el log rojo como cierre.
    - T8: decir que la medición usa `scripts/firestore-4a-budget-generate.mjs` + `tests/fixtures/firebase.4a-budget.json`, no el fixture genérico de límites.
    - Corregir recuento: diez commits locales enumerados individualmente, con la lista de `plan.md §5.7`, y aclarar que no están en el remoto.
    - Registrar el límite de una baja por actualización ya probado en C5 (operación denegada y ambos coaches intactos).
    - Registrar el resultado de C2a: escritores inventariados, flujos legítimos con `updatedBy`, clientes antiguos sin el campo → `permission-denied`, sin migración ni cambio de contrato de Etapas 1-3.
    - Tras C8, actualizar cualquier cifra pendiente con la real; no dejar `67` ni `8/8` sin calificador.
  - **Validación:** búsqueda textual de «nueve commits», «8/8» sin contexto, «Logs en qa-evidencias» sin protocolo y «67 checks» sin relectura; ninguna afirmación de CI remoto verde antes de C9.
  - **Depende de:** C4, C5 y cifras de C6/C8. **Bloquea:** C8 (informe final), C9.
  - **Criterio:** `SC-C06`, `SC-C07`, `SC-C08`.

**Checkpoint:** el informe ya no sobreestima cobertura, evidencias remotas ni commits.

---

## Fase 5: Validación local completa

- [x] **C8 — Ejecutar todas las puertas locales**
  - **Archivos:** ninguno nuevo; usa los del repositorio.
  - **Acción/validación:**
    1. `npm run test:ci` dos veces consecutivas → **1840/1840** en ambas (215 archivos; 2 pruebas unitarias nuevas de `updatedBy`); sin timeouts de Biblioteca. Estabilidad observada en esas dos corridas; no se afirma determinismo absoluto. `npm test` permanece como `vitest run`.
    2. `npx tsc --noEmit`, `npm run lint`, `npm run build`, `npm run check:release`, `npm audit --audit-level=low` → verdes.
    3. Emulador: `firestore-isolation`, `firestore-groups`, `firestore-groups-transaction`, `firestore-programming`, `firestore-results`, `firestore-coaches` → recuentos leídos del log regenerado.
    4. Presupuesto 4A: regenerar y ejecutar → `MEDICIÓN 4A = PASS`, máximos reales dentro de 10/20.
    5. Playwright emulado → recuento real; verificar que el log distingue 2 pruebas de 4A dentro del total.
    6. Confirmar Dexie v29, sin `firestore.indexes.json`, sin escrituras en `users/{uid}`, reglas no publicadas.
  - **Depende de:** C1, C2a, C2-C7. **Bloquea:** C9.
  - **Criterio:** `SC-C01`, `SC-C03`, `SC-C04`, `SC-C05`, `SC-C06`, `SC-C09`, `SC-C10`.

**Checkpoint:** cierre local listo; CI remoto aún pendiente.

---

## Fase 6: Verificación en GitHub Actions `[GH]`

- [ ] **C9 — Ejecutar y registrar CI remoto (fase separada; requiere autorización de push independiente)**
  - **Archivos:** ninguno local; solo registro del URL/resultado en el informe correctivo.
  - **Acción:** confirmar primero una autorización de push **independiente y expresa**; la aprobación de este SDD no la concede. Solo entonces publicar los commits correctivos en la rama existente (sin crear ramas) y observar el job `build-and-test` de `.github/workflows/ci.yml`. No usar `workflow_dispatch`, no tocar PR #5/Issues, no desplegar, no publicar reglas.
  - **Validación:** `npm ci`, `npm audit --audit-level=low`, `npm run test:ci`, `check:release`, emuladores, presupuesto y Playwright pasan en el run; registrar URL y resultado. Si falla, `A1` sigue abierto.
  - **Depende de:** C8 y autorización de push independiente. **No bloquea:** nada más; es el cierre de `SC-C02`.
  - **Criterio:** `SC-C02`.

---

## Dependencias y orden de ejecución

```text
C1 → C8 → C9
C2a → C2 → C3 → C4 → C5 → C6 → C7 → C8
```

- C2a va antes de C3: hay que verificar a los escritores y la compatibilidad antes de reforzar la regla.
- C2 va antes de C3: las pruebas negativas de regla deben fallar primero.
- C4 y C5 comparten `scripts/firestore-coaches-e2e.mjs`; ejecutarlos secuencialmente para evitar conflictos.
- C6 y C7 dependen de los recuentos reales; no copiar cifras del informe anterior.
- C9 es una fase remota separada: depende de autorización de push **independiente**; la aprobación de este SDD no la otorga.

## Mapa hallazgo → tarea → criterio

| Hallazgo | Tarea | Criterio | Evidencia esperada |
|---|---|---|---|
| A1 | C1, C8, C9 | SC-C01, SC-C02 | `test:ci` añadido y `npm test` intacto + 2 corridas locales + URL de run con autorización |
| M2 | C6, C7 | SC-C06 | protocolo + lista de artifacts ignorados |
| M3 | C7 | SC-C07 | informe con 2/8 y 3 botones |
| M4 | C2a, C2, C3, C8 | SC-C03, SC-C04, SC-C10 | inventario + checks deny/allow + presupuesto |
| M5 | C6, C7 | SC-C06 | log histórico vs log del gate estabilizado |
| B6 | C4 | SC-C05 | check con etiqueta y acción coincidentes |
| B7 | C5 | SC-C05 | deny de doble baja con coaches intactos + baja individual OK |
| I8 | C7 | SC-C08 | lista de 10 SHA locales, no publicados |

## Notas de ejecución

- Los commits locales están autorizados para organizar el trabajo y se registran al final de este archivo.
- No se hizo push/PR ni CI remoto: `SC-C02` requiere autorización independiente y sigue pendiente.
- No introducir migraciones ni backfill de `updatedBy`; no cambiar el contrato de Etapas 1-3.
- No ejecutar `workflow_dispatch`; el despliegue y la publicación de reglas siguen siendo operaciones separadas.
- No versionar `qa-evidencias/` ni la copia instrumentada de reglas.
- No ampliar bajas múltiples, no tocar 4B, Dexie v29, Etapas 1-3 ni el documento canónico.
- Si aparece una discrepancia nueva, registrarla en este SDD antes de actuar; no ampliar el alcance por iniciativa propia.

---

## Registro de ejecución local (C1-C8)

**Commit de implementación:** `092c7f6ea88626989530dcfd3d179c8d3d1d4c3d` (`fix(4a): cierre correctivo SDD 010 (gate, updatedBy, B6/B7)`). El registro de este SDD se conserva en un commit local posterior. `C9` sigue sin ejecutar: no hay push, PR, CI remoto, deploy ni publicación de reglas.

### C2a — Inventario de escritores de `weekDrafts`

| Escritor | Ruta / ejecución | Campo comprobado | Resultado |
|---|---|---|---|
| `programmingService.saveWeekDraft` | UI `CrossfitGrupoProgramacion.tsx` → servicio | `updatedBy = user.uid`; `ownerId` del grupo | legítimo; `programming-save.test.ts` afirma que un `updatedBy` heredado se ignora |
| `programmingService.copyWeekToDraft` | Copia/duplicado desde versión publicada | `updatedBy = user.uid` del copiador; `ownerId = propietario destino` | legítimo; `programming-copy.test.ts` usa `publishedBy` ajeno |
| `scripts/firestore-programming-e2e.mjs` | clientes autenticados A/B/C en emulador | `draftFor()` incluye `updatedBy: uidA`; la actualización parcial de `:176` omite el campo y conserva el valor previo del autor | legítimo; suites verdes |
| `scripts/firestore-coaches-e2e.mjs` | propietario y coach en emulador | creación/edición con `updatedBy` del UID autenticado; falsificación y omisión denegadas | legítimo; 79 checks |
| `scripts/firestore-4a-budget-e2e.mjs`, `adminCreate`/`adminSet` en coaches | siembra administrativa del emulador | `updatedBy` presente; bypass de reglas por diseño | no cuenta como flujo de cliente |
| mocks unitarios | `programming-*.test.ts` | `updatedBy` del autor en el payload | sin regresión |
| `src/services/sync`, `src/services/storage` (Dexie v29) | búsqueda textual de `weekDrafts` | sin escritor de esta ruta | sin cambios de contrato ni migración |

Cliente antiguo que cree o edite sin `updatedBy`: `permission-denied` (probado en `B no crea borrador sin updatedBy`; la edición sin el campo queda cubierta por la igualdad nueva). No se relaja la regla, no hay backfill ni migración; Etapas 1-3 no cambian.

### Resultados reales

| Puerta | Comando | Resultado |
|---|---|---|
| Gate local 1 | `npm run test:ci` | 215 archivos, **1840/1840**, salida 0 |
| Gate local 2 | `npm run test:ci` | 215 archivos, **1840/1840**, salida 0 |
| Estático | `npx tsc --noEmit`, `npm run lint`, `npm run build`, `npm run check:release`, `npm audit --audit-level=low` | todos salida 0; `check:release`: 129 archivos sin claves; audit: 0 vulnerabilidades |
| Firestore suites | `emulators:exec` con 6 scripts | aislamiento 33/33, grupos 79/79, transacción 15/15, programación 36/36, resultados 50/50, coaches **79/79**; salida 0 |
| `updatedBy` antes de regla | unitarias + E2E de coaches | unitarias 10/10; E2E 69 PASS / 3 FAIL (denegaciones esperadas, TDD) |
| B6/B7 | E2E de coaches tras regla | autorrevocación denegada, revocación de otro coach denegada, doble baja denegada sin cambios parciales y con ambos coaches presentes; 79 PASS / 0 FAIL |
| Presupuesto | generador + `firestore-4a-budget-e2e.mjs` | `MEDICIÓN 4A = PASS (13 escenarios)`; máximos 13 ≤ 20 y 5 ≤ 10; salida 0 |
| UI | Playwright emulado, 3 specs | **8 pruebas totales, 2 específicas de 4A**; salida 0; único `console.error` conocido del service worker |

Los stack traces de `ErrorBoundary.test.tsx` en el log de Vitest son errores esperados de las pruebas del componente, no fallos de suite.

### Evidencias y compatibilidad

Protocolo de regeneración: `plan.md §5.5`. Artefactos en `qa-evidencias/etapa4a/` (ignorados por Git, verificados con `git check-ignore -v`): `validacion-local-estabilizada.log`, `validacion-local-comandos.log`, `check-release-audit.log`, `firestore-suites.log`, `presupuesto-4a.log`, `playwright-emulator.log`, `galeria.html`, 12 PNG, `updatedby-unitarias-antes-regla.log`, `updatedby-e2e-antes-regla.log`, `coaches-e2e-despues-regla.log`. `validacion-local.log` sigue siendo diagnóstico histórico, no evidencia de cierre. `tests/fixtures/firestore.rules.4a-budget` se regeneró desde `firestore.rules` y sigue ignorado.

Compatibilidad verificada: Dexie v29 intacta, sin `firestore.indexes.json`, sin escrituras en `users/{uid}` en el suite de resultados, aislamiento usuario/grupo y contratos de publicación/autoría intactos. `docs/ETAPA4_DISENO.md` no se modificó.

### Trazabilidad de commits 4A preexistentes

Los diez commits locales de 4A se enumeran individualmente en `plan.md §5.7` (`1b52699`, `8abb891`, `974afcd`, `d63f474`, `fea235b`, `f67d06d`, `c22d2d1`, `3faab3d`, `711cb42`, `1263b02`) y **no están en el remoto**. Con los dos commits correctivos, la rama quedó `ahead 33` de `origin/feat/crossfit-weekly-programming-stage-2`. `SC-C02` queda pendiente de autorización de push independiente.
