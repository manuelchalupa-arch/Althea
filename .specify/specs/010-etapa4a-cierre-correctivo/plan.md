# Plan: 010 — Etapa 4A — Cierre correctivo

**Estado:** borrador SDD; solo análisis y documentación. **Spec:** `spec.md` de esta carpeta.
**Rama:** `feat/crossfit-weekly-programming-stage-2`. **HEAD analizado:** `1263b02c8049f058f4fe9703ff8efce2724ebcad`.
**Entrega:** este plan propone cambios; **no los ejecuta**. No hay commits, push, PR, deploy, publicación de reglas ni GitHub Actions realizados. La aprobación de este SDD **no autoriza** publicar la rama: `SC-C02` requiere autorización de push independiente y expresa.

## 1. Resumen

Cerrar ocho observaciones de la auditoría con el menor cambio posible: estabilizar el gate de Vitest con paralelismo controlado, inventariar a los escritores de `weekDrafts` y reforzar `updatedBy`, corregir dos escenarios E2E mal etiquetados/incompletos y dejar un protocolo de evidencias e informe que no sobreestime cobertura, artifacts remotos ni recuento de commits. No se cambia el comportamiento funcional de co-entrenadores, Etapas 1-3 ni Dexie v29; no hay migraciones de datos. La ejecución remota de CI se trata como fase separada y no autorizada por este plan.

## 2. Contexto técnico

- **Stack:** React 18 + TypeScript + Vite + Tailwind; Firebase Auth/Firestore; Vitest 5; Playwright; Firebase Emulator.
- **Estado Git:** rama con tracking `origin/feat/crossfit-weekly-programming-stage-2`, `ahead 31`; árbol limpio. Los 31 incluyen 10 commits de 4A y 21 commits previos de Etapas 2/3. Esos diez commits son **locales y todavía no están en el remoto**.
- **Scripts de test actuales en `package.json`:** `test` = `vitest run`, `test:watch` = `vitest`, `playwright` = `playwright test`. **No existe `test:ci`.** CI usa `.github/workflows/ci.yml:51` = `npx vitest run`.
- **Fallo observado:** `qa-evidencias/etapa4a/validacion-local.log` registró 215 workers, 2 timeouts (`Biblioteca.favorites`, `Biblioteca.purpose`), 1836/1838 tests. `vitest-full-retry.log` registró 1838/1838 con `--maxWorkers=4`.
- **Regla a tocar:** `firestore.rules:445-465` (`weekDrafts.create/update`). `publishedBy` ya está enforced en `:479`, `:490`, `:518`, `:527` y no se modifica.
- **Evidencias:** `qa-evidencias/` ignorado por `.gitignore:43`; `tests/fixtures/firestore.rules.4a-budget` ignorado por `.gitignore:27`.
- **Canónico:** `docs/ETAPA4_DISENO.md` SHA256 `822382A4BE16AED0CA7CB7FE753DD3CF76F9296002C25ED60872EC7DD61B7838`, intacto.

## 3. Hechos verificados en la revisión

1. `A1`: la orden remota no se ejecutó; el gate local por defecto falló y el rerun con 4 workers pasó. La causa visible es explosión de workers, no un fallo funcional de Biblioteca.
2. `M4`: `programmingService.ts:293,419,448` escribe `updatedBy: user.uid`, pero `firestore.rules:449-463` solo controla `ownerId`, `weekStart`, `days` y `affectedKeys`.
3. `M4` (flujos): `saveWeekDraft` sobrescribe `updatedBy` aunque el borrador sintético de `CrossfitGrupoProgramacion.tsx:132` provenga de `publishedBy`; `copyWeekToDraft` llama a `saveWeekDraft`. Por tanto, reforzar la regla no rompe el flujo legítimo.
4. `B6`: `firestore-coaches-e2e.mjs:205` dice «B no revoca a otro coach» pero ejecuta `deleteDoc(coaches/uids.B)`.
5. `B7`: `firestore.rules:194-201` admite 0 o 1 baja por `update`; con 2+ la regla deniega. La UI (`groupsService.ts:326-364`) hace bajas individuales.
6. `M3`: `playwright.emulator.config.ts:15-19` incluye 3 specs; el log `8 passed` agrupa 2 pruebas de 4A, 4 de resultados y 2 de programación. `expectUsable` se usa en 3 botones; `expectClean` filtra el `console.error` conocido del service worker.
7. `I8`: `git log 51f9c9a..HEAD --oneline` devuelve 10 commits de 4A, no 9: `1b52699`, `8abb891`, `974afcd`, `d63f474`, `fea235b`, `f67d06d`, `c22d2d1`, `3faab3d`, `711cb42`, `1263b02`. Son commits locales; `origin/feat/crossfit-weekly-programming-stage-2` está 31 commits atrás.
8. No se encontraron cambios 4A en `db.ts`, `sync.ts`, `messaging.ts`; Dexie sigue en v29 (`db.ts:302`); no existe `firestore.indexes.json`. No hay escrituras de `weekDrafts` en `src/services/sync` ni `src/services/storage`.
9. Escritores detectados para el inventario de `C2a`: `programmingService.ts` (creación/actualización y copia, con `updatedBy: user.uid`), la UI `CrossfitGrupoProgramacion.tsx` (construye el borrador y delega en el servicio), scripts E2E autenticados (`firestore-programming-e2e.mjs` con `draftFor(... updatedBy: uidA)`, `firestore-coaches-e2e.mjs` con semillas `adminCreate` y edición de coach con `updatedBy: uids.B`, `firestore-4a-budget-e2e.mjs` con `adminWrite`/`draftDoc`) y mocks unitarios. Las actualizaciones parciales, como `firestore-programming-e2e.mjs:176` (solo `days` y `updatedAt`), conservan el `updatedBy` previo del autor. `C2a` debe confirmar cada ruta antes de tocar la regla; las escrituras `adminCreate`/`adminWrite` son siembra que no pasa por reglas y no son flujo de cliente.

## 4. Constitution Check

| Principio | Cumplimiento del plan correctivo |
|---|---|
| I. Offline-First | Sin cambios en Dexie, cola ni sincronización; el gate y las reglas no alteran operación offline. |
| II. Local-First & Privacy-First | Sin nuevos datos personales ni escrituras en `users/{uid}`; `updatedBy` ya existe y solo se valida su autoría. |
| III. Mobile-First & Performance | Sin cambios de UI; backoff de workers reduce contaminación del entorno de test. Presupuesto 10/20 se re-mide. |
| IV. Deterministic Rules Before AI | Regla determinista adicional sobre UID autenticado; sin IA. |
| V. User Control & Transparency | No se amplían privilegios; se mejora trazabilidad y exactitud del informe. |
| Seguridad / Accesibilidad | M4 cierra una falsificación de auditoría; B7 mantiene fail-closed; M3 no sobreestima accesibilidad. |

No hay violaciones que justificar.

## 5. Diseño de correcciones

### 5.1 A1 — Gate Vitest estabilizado `[GH]` + `[PRUEBA]`

**scripts reales antes del cambio:** `test` = `vitest run`, `test:watch` = `vitest`; no hay `test:ci`.

**Cambio propuesto (gate propio, sin sobrescribir `npm test`):**

```json
// package.json — se añade una entrada, no se modifica "test" ni "test:watch"
"test": "vitest run",
"test:watch": "vitest",
"test:ci": "vitest run --maxWorkers=4"
```

```yaml
# .github/workflows/ci.yml
- name: Unit and integration tests
  run: npm run test:ci
```

**Justificación:** `npm test` ya existe y es el script local habitual; sobrescribirlo cambiaría una orden en uso sin necesidad. Un `test:ci` específico aísla el gate estabilizado para CI y permite mantener dos ejecuciones locales consecutivas como criterio de aceptación. Se describe como **paralelismo controlado / gate estabilizado**, no como garantía absoluta de determinismo.

**Por qué no otras opciones:** añadir `vitest.config.ts`, subir timeouts globales o desactivar `fileParallelism` cambia más superficie sin evidencia de que sea necesario; 4 workers es la configuración ya verificada localmente. No se añade dependencia.

**Secuencia:** C1 aplica el cambio → C8 ejecuta `npm run test:ci` dos veces en local → C9 solo tras autorización de push independiente ejecuta GitHub Actions. Hasta C9, el estado es «pendiente de CI remoto», nunca «CI verde». La aprobación de este SDD no autoriza C9.

**Riesgo y mitigación:** un runner con menos CPU podría ser más lento con 4 workers, y dos corridas verdes no prueban todos los entornos; mitigación: registrar duración real en C8/C9. Si el run remoto falla, ajustar workers con evidencia, no especular.

### 5.2 M4 — `updatedBy` atado al autor `[SEGURIDAD]`

**Cambio propuesto en `firestore.rules` (bloque `weekDrafts`, líneas 445-465):**

```diff
 allow create: if isGroupStaff(groupId)
   && request.resource.data.keys().hasOnly([
     'groupId', 'ownerId', 'weekStart', 'days', 'updatedAt', 'updatedBy'
   ])
+  && request.resource.data.keys().hasAll([
+    'groupId', 'ownerId', 'weekStart', 'days', 'updatedAt', 'updatedBy'
+  ])
   && request.resource.data.groupId == groupId
   && request.resource.data.ownerId == groupData(groupId).ownerId
   && request.resource.data.weekStart == weekStart
+  && request.resource.data.updatedBy == request.auth.uid
   && request.resource.data.days is list
   && request.resource.data.days.size() == 7;
 allow update: if isGroupStaff(groupId)
   && request.resource.data.ownerId == groupData(groupId).ownerId
   && request.resource.data.weekStart == weekStart
+  && request.resource.data.updatedBy == request.auth.uid
   && request.resource.data.diff(resource.data).affectedKeys().hasOnly([
     'days', 'updatedAt', 'updatedBy'
   ]);
```

**Por qué no rompe flujos legítimos:**

- `saveWeekDraft` ya usa `user.uid` (`programmingService.ts:293`).
- `copyWeekToDraft` construye un borrador y delega en `saveWeekDraft` (`:450`); el `updatedBy` sintético se sobrescribe.
- `publishWeekDraft` no escribe `updatedBy`; no se toca.
- La UI sintética de `CrossfitGrupoProgramacion.tsx:132` solo precarga `updatedBy` desde `publishedBy`; al guardar, el servicio lo reemplaza por el UID actual. No hace falta cambiar UI.
- El propietario y el coach pueden seguir editando; `updatedBy` identifica a quien edita **ahora**, no al creador ni al publicador.

**Pruebas asociadas:** C2a (inventario y compatibilidad), C2 (tests primero) y C3 (regla), C8 (suite completa), C6 (presupuesto regenerado). La igualdad nueva no añade accesos a Firestore, pero la medición se re-ejecuta porque la copia instrumentada se regenera desde `firestore.rules`.

**Compatibilidad y escritores (C2a, antes de C3):** inventariar las rutas del §3 hechos 9 y verificar para cada una: (a) el writer autenticado legítimo incluye `updatedBy` con su propio UID; (b) las actualizaciones parciales que omiten el campo conservan un valor previo igual al autor; (c) los flujos legítimos y las operaciones pendientes siguen funcionando; (d) las escrituras `adminCreate`/`adminWrite` son siembra que bypassa reglas y no se cuentan como flujo de cliente. Comportamiento esperado para clientes antiguos que creen sin `updatedBy`: `permission-denied`, documentado, sin relajar la regla, sin backfill ni migración. No se cambia el contrato de Etapas 1-3. El resultado del inventario se registra en la documentación de la corrección; si aparece un writer que no cumple, se documenta y se detiene para autorización antes de ampliar el alcance.

### 5.3 B6 — Revocación de otro coach `[PRUEBA]`

En `scripts/firestore-coaches-e2e.mjs`, sección `[1]`, conservar la autorrevocación con etiqueta correcta y añadir un coach temporal C:

1. `A nombra temporalmente a C como coach` (`setDoc` desde `dbA`, `coachDoc(uids.C, uids.A)`).
2. `B (coach) no revoca a otro coach (C)` → `deleteDoc(doc(dbB, 'cfGroups', g1, 'coaches', uids.C))` debe dar `permission-denied`; verificar que el documento sigue existiendo.
3. `B (coach) no se revoca a sí mismo` → `deleteDoc(coachRefB)` debe dar `permission-denied`.
4. `A limpia el nombramiento temporal de C` → `deleteDoc` desde `dbA`; verificar que C vuelve a ser solo atleta.

El nombramiento temporal debe limpiarse **antes** de los checks de resultados `[4]`, donde C debe seguir siendo atleta. El recuento final `PASS=` debe re-leerse del log; no asumir 67.

### 5.4 B7 — Baja única fail-closed `[DOC]` + `[PRUEBA]`

- Documentar en `spec.md`/`tasks.md` de `009` y en este SDD: `coachLinksCleared` admite 0 o 1 baja por actualización; 2+ se deniegan. Es suficiente para la UI actual, que hace bajas individuales.
- No ampliar la regla. No se justifica técnicamente en este cierre y ampliarla añadiría accesos y superficie.
- E2E: en una sección nueva, nombrar temporalmente a B y C como coaches; intentar `updateDoc` de `cfGroups/{g1}` quitando dos `memberIds`; esperar `permission-denied`; verificar que **la operación completa se deniega**, que `memberIds` y `memberNames` quedan intactos y que **ambos documentos `coaches/{B}` y `coaches/{C}` siguen existiendo** (sin baja parcial ni coach eliminado); limpiar nombramientos temporales.
- Mantener el check existente de baja individual atómica (`[8]`) como prueba del camino permitido. No ampliar `coachLinksCleared` a dos bajas por actualización: el fail-closed actual se conserva.

### 5.5 M2 y M5 — Evidencias y logs `[DOC]`

No se versionan PNG ni logs; no se cambia `.gitignore`. Se documenta el protocolo en `tasks.md` C6 y se enlaza desde el registro de `009`.

**Protocolo de regeneración (ejecutar solo tras autorización):**

```powershell
$dir = 'qa-evidencias/etapa4a'
New-Item -ItemType Directory -Force $dir | Out-Null

npm ci
npm run test:ci 2>&1 | Tee-Object -FilePath "$dir/validacion-local-estabilizada.log"
npx tsc --noEmit
npm run lint
npm run build
npm run check:release 2>&1 | Tee-Object -FilePath "$dir/check-release-audit.log"
npm audit --audit-level=low

$env:E2E_EMULATOR='1'
$env:VITE_FIREBASE_PROJECT_ID='demo-althea'
$env:VITE_FIREBASE_API_KEY='demo-api-key'
$env:FIREBASE_STAGING_PROJECT_ID='demo-althea'
$env:FIREBASE_PRODUCTION_PROJECT_ID='demo-althea-production'
npx --yes firebase-tools emulators:exec --project demo-althea --only auth,firestore "node scripts/firestore-isolation-e2e.mjs && node scripts/firestore-groups-e2e.mjs && node scripts/firestore-groups-transaction-e2e.mjs && node scripts/firestore-programming-e2e.mjs && node scripts/firestore-results-e2e.mjs && node scripts/firestore-coaches-e2e.mjs" 2>&1 | Tee-Object -FilePath "$dir/firestore-suites.log"

node scripts/firestore-4a-budget-generate.mjs
$env:VITE_FIREBASE_PROJECT_ID='demo-althea-4a-budget'
npx --yes firebase-tools emulators:exec --config tests/fixtures/firebase.4a-budget.json --project demo-althea-4a-budget --only auth,firestore "node scripts/firestore-4a-budget-e2e.mjs" 2>&1 | Tee-Object -FilePath "$dir/presupuesto-4a.log"

$env:VITE_FIREBASE_PROJECT_ID='demo-althea'
npx --yes firebase-tools emulators:exec --project demo-althea --only auth,firestore "npx playwright test --config playwright.emulator.config.ts --project=chromium" 2>&1 | Tee-Object -FilePath "$dir/playwright-emulator.log"
```

**Mapa de artefactos:**

| Artefacto | Significado | ¿Versionar? |
|---|---|---|
| `validacion-local.log` | Diagnóstico histórico: falló con workers por defecto | No; conservar local |
| `vitest-full-retry.log` | Última corrida verde con `--maxWorkers=4` | No |
| `validacion-local-estabilizada.log` | Gate estabilizado tras C1 (paralelismo controlado); evidencia de cierre local | No |
| `firestore-suites.log` | 6 suites de reglas, incluida coaches | No |
| `presupuesto-4a.log` | Medición 10/20 con reglas instrumentadas | No |
| `playwright-emulator.log`, `galeria.html`, 12 PNG | UI móvil/escritorio | No |
| `tests/fixtures/firestore.rules.4a-budget` | Copia generada; nunca desplegar | No, ya ignorado |

Criterio: otro checkout puede regenerar la misma lista siguiendo el protocolo; las cifras se leen del log regenerado, no de este documento. No se calcula hash de artifacts con timestamps.

### 5.6 M3 — Alcance exacto de Playwright `[DOC]`

El informe correctivo debe decir:

- `8/8` = 8 pruebas totales de `playwright.emulator.config.ts` (3 specs): 2 de `etapa4a-coentrenadores-emulator.spec.ts`, 4 de resultados y 2 de programación.
- Las 2 pruebas nuevas de 4A son una por viewport: 390×844 y 1440×900, dentro de un mismo `test` por viewport.
- Controles verificados por esas 2 pruebas: nombrar y revocar desde la UI; insignia «Co-entrenador» en lista y detalle; edición/publicación del coach con `publishedBy` real; ausencia de controles de staff para el atleta en A; rol de coach en B y revocación en B sin afectar A; acceso REST directo 403 tras revocar; sin desbordamiento horizontal; ausencia de `pageerror`; ausencia de `console.error` salvo el mensaje conocido del service worker.
- Altura ≥44 px se comprueba **solo** en 3 botones: `Nombrar` (`:284`), `Publicar semana` (`:307`) y `Revocar` en B (`:355`).
- No se afirma que se verificaron los 8 tests como cobertura nueva de 4A ni que todos los controles táctiles de la app tienen ≥44 px.

No se añaden aserciones nuevas: `M3` corrige el informe, no la prueba.

### 5.7 I8 — Recuento de commits `[DOC]`

Lista canónica de `51f9c9a..HEAD`:

1. `1b52699` T1 tipos/helpers.
2. `8abb891` T2 servicio de coaches.
3. `974afcd` documentación SDD 009.
4. `d63f474` T3 reglas y E2E.
5. `fea235b` T4 publicación por staff.
6. `f67d06d` T5 lecturas y ausencias.
7. `c22d2d1` T8 presupuesto.
8. `3faab3d` T6/T7 UI.
9. `711cb42` T9 Playwright.
10. `1263b02` T10 cierre local.

Son diez **commits locales existentes**: `origin/feat/crossfit-weekly-programming-stage-2` está 31 commits atrás, por lo que todavía no están en el remoto. Cualquier informe derivado debe usar esta lista; no «nueve commits» y no afirmar que ya fueron publicados.

### 5.8 Otras discrepancias detectadas (informativas, sin tarea)

- `firestore.rules:468` dice «miembros leen, dueño escribe», pero la regla permite `isGroupStaff`; `:495` dice «ser del propietario» donde comprueba `publishedBy == request.auth.uid`. Son comentarios obsoletos, sin impacto funcional.
- El paso `ci.yml:85` se llama «Group results browser tests» aunque ejecuta las 3 specs del config de emulador, incluida 4A. Es solo un nombre de step.
- No se proponen tareas para estas dos discrepancias para no ampliar el alcance; si el propietario lo autoriza, pueden incluirse como cambios de una línea en C7.

## 6. Archivos afectados

| Archivo | Cambio previsto | Fase/tarea |
|---|---|---|
| `package.json` | añadir `"test:ci": "vitest run --maxWorkers=4"`; `test` y `test:watch` intactos | C1 |
| `.github/workflows/ci.yml` | step de tests usa `npm run test:ci` | C1 |
| `firestore.rules` | `hasAll` + `updatedBy == request.auth.uid` en `weekDrafts` | C3 |
| `scripts/firestore-coaches-e2e.mjs` | `updatedBy` falso/legítimo; B6; B7; limpieza de coaches temporales | C2, C4, C5 |
| `src/services/crossfit/groups/programming-save.test.ts` | afirmar que `updatedBy` = UID autenticado | C2 |
| `src/services/crossfit/groups/programming-copy.test.ts` | afirmar `updatedBy` del copiador y `ownerId` del destino desde publicación ajena | C2 |
| `.specify/specs/009-etapa4a-co-entrenadores/spec.md` | documentar límite de una baja por actualización | C7 |
| `.specify/specs/009-etapa4a-co-entrenadores/tasks.md` | precisar T8/T9/T10: artifacts ignorados, 2/8 Playwright, 10 commits locales, log del gate estabilizado | C7 |
| `qa-evidencias/etapa4a/*` | regenerado por protocolo; **no versionado** | C6, C8 |
| `tests/fixtures/firestore.rules.4a-budget` | regenerado desde `firestore.rules`; **no desplegado** | C6 |
| `docs/ETAPA4_DISENO.md` | **NO TOCAR** | — |
| `src/services/storage/db.ts`, `sync.ts`, `messaging.ts` | **NO TOCAR** | — |

No se modifica `tests/etapa4a-coentrenadores-emulator.spec.ts` ni `playwright.emulator.config.ts`.

## 7. Verificación en GitHub Actions `[GH]`

Fase **separada** de la implementación local. Requiere autorización de push **independiente y expresa**, posterior a la aprobación de este SDD; esa aprobación por sí sola no autoriza publicar la rama ni ejecutar CI remoto. No ejecutar `workflow_dispatch`.

1. Confirmar que el propietario autorizó el push/PR de forma explícita y separada de la aprobación del SDD; sin eso, detenerse.
2. Publicar los commits correctivos en la rama ya existente (no crear ramas) y observar el job `build-and-test` de `.github/workflows/ci.yml`.
3. Verificar en el run: `npm ci`, `npm audit --audit-level=low`, `npm run test:ci`, `check:release`, suites de emulador, presupuesto 4A y Playwright de emulador.
4. Registrar URL del run y resultado real. Si falla, no cerrar `A1`.
5. No tocar el job `deploy-production`; no ejecutar `workflow_dispatch`; no publicar reglas.

`SC-C02` queda pendiente hasta este paso y no se da por ejecutada ninguna validación remota en este documento.

## 8. Orden de ejecución y dependencias

```text
C0 verificación de estado (ya hecha en preparación; sin cambios)
  ↓
C1 gate Vitest estabilizado (A1) ────┐
  ↓                                   │
C2a inventario de escritores          │
  ↓                                   │
C2 tests updatedBy (primero)          │
  ↓                                   │
C3 regla updatedBy (M4)               │
  ↓                                   │
C4 E2E B6 ─┐                          │
C5 E2E B7 ─┴──┐                       │
  ↓            ↓                      │
C6 protocolo de evidencias (M2/M5)    │
  ↓            ↓                      │
C7 documentación (M3/I8/B7) ←─────────┘
  ↓
C8 validación local completa (incluye C1)
  ↓
C9 GitHub Actions [GH] — fase separada; solo con autorización de push independiente
```

- C2a precede a C3: hay que inventariar y verificar a los escritores antes de reforzar la regla.
- C2 precede a C3: tests primero.
- C4/C5 pueden ejecutarse en paralelo sobre el mismo script solo si no se editan las mismas líneas; en la práctica se aplican juntos en C4-C5 para evitar conflictos.
- C6 y C7 son documentales; C7 depende de los recuentos reales de C2/C4/C5/C8.
- C8 depende de C1-C5 y C2a; C9 depende de C8 y de una autorización de push independiente, no de la aprobación del SDD.

## 9. Riesgos

| Riesgo | Impacto | Mitigación |
|---|---|---|
| `--maxWorkers=4` no basta en runner remoto | CI rojo aunque dos corridas locales pasen | C9 es obligatorio y requiere autorización de push; ajustar con evidencia del run |
| `hasAll` cambia creación de borradores heredados | clientes antiguos sin `updatedBy` reciben `permission-denied` | C2a inventaría writers; comportamiento documentado; sin backfill ni migración; C2/C3 cubren create/update |
| Coach temporal C contamina checks de resultados | falsos fallos en `[4]` | limpieza explícita dentro de C4 antes de `[4]` |
| Doble baja denegada deje estado parcial | falso fail-closed | verificar `memberIds`/`memberNames` y ausencia de huérfanos después del deny |
| Recuento `PASS=67` quede desactualizado | informe inexacto | leer `PASS=` del log regenerado; no copiar cifra anterior |
| Evidencias regeneradas sean distintas por timestamps | confusión | no hash de artifacts; comparar nombres, recuentos y checks |
| Aprobación del SDD interpretada como autorización de push | publicación no consentida | exigir autorización independiente y expresa antes de C9; dejar `SC-C02` pendiente |

## 10. Definition of done

- C1-C7 ejecutados con autorización, incluida C2a (inventario de escritores y compatibilidad); C8 con dos corridas locales de `npm run test:ci` en verde.
- C9 ejecutado solo tras autorización de push independiente; URL y resultado registrados, o explícitamente pendiente. La aprobación del SDD no basta.
- Reglas re-meditas: `updatedBy` falso denegado; legítimo permitido; clientes antiguos documentados como `permission-denied`; 10/20 respetados.
- B6 y B7 con etiquetas correctas, limpieza de coaches temporales y doble baja denegada sin eliminar documentos de coach.
- Informe final: 2/8 Playwright, 3 botones ≥44 px, diez commits locales enumerados y no publicados, evidencias ignoradas y regenerables, CI remoto solo si se ejecutó.
- Sin migraciones de datos ni cambios al contrato de Etapas 1-3; sin cambios en Dexie v29, `docs/ETAPA4_DISENO.md`, PR #5, Issues, producción ni 4B.
