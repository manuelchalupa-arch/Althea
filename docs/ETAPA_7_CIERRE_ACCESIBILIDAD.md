# ALTHEA — ETAPA 7: CIERRE DE ACCESIBILIDAD Y ESTABILIDAD

## 1. Estado inicial y protección del trabajo existente

- HEAD supuesto por el encargo: `b8ad8ca`. HEAD real al iniciar: **`378a344`** (commits del usuario `378a344`, luego `c003821`, `0dd1c38` y `7ac442d`).
- Rama: `main`. `git status` inicial mostraba `M src/components/entrenar/ExerciseSeriesTable.tsx`, `?? INFORME_SONAR_ALTHEA.md` y `?? docs/ETAPA_6_CIERRE_INTEGRAL.md`; se inspeccionó el diff del archivo modificado antes de tocar nada.
- Se preservaron íntegramente los cambios del usuario, incluido `ExerciseSeriesTable.tsx` y los dos archivos sin seguimiento. No se ejecutaron `git reset`, `git restore`, `git clean`, ni se crearon ramas, commits, push o deploys.
- Se leyeron `docs/ETAPA_6_CIERRE_INTEGRAL.md` y `docs/DEUDA_ACCESIBILIDAD.md`; este informe **no reemplaza** ninguno de ellos.

## 2. Inventario real de los 39 hallazgos S6848 pendientes

El inventario original tiene 66 hallazgos (ids 103–168 de `INFORME_SONAR_ALTHEA.md`). Verificados en el código actual: **27 ya no eran reproducibles** (103–113, 115–129, 125 y 139: pickers, SessionModals ×7, InstallAppButton, AltheaOverlay, ReportModal, VariantPicker ×3, Biblioteca ×2, BibliotecaCustomForm ×2, Calendario ×2, Entrenar, Inicio ×4) y **39 seguían presentes**. Las líneas del informe son de una revisión anterior; se localizó cada caso por contenido/componente.

| IDs      | Archivo                                          | Ubicación actual                          | Patrón                                       | Estado    | Acción aplicada                                                                                       |
| -------- | ------------------------------------------------ | ----------------------------------------- | -------------------------------------------- | --------- | ----------------------------------------------------------------------------------------------------- |
| 133, 134 | `src/pages/Perfil.tsx`                           | `TimePickerModal` (~222)                  | backdrop `onClick` + panel `stopPropagation` | Corregido | `<button type="button" aria-label="Cerrar selector de hora">` absoluto; panel `relative`, sin handler |
| 135, 136 | `src/pages/Perfil.tsx`                           | `AddNotifModal` paso `time` (~328)        | backdrop + panel                             | Corregido | botón nativo “Cerrar”; panel sin handler                                                              |
| 137, 138 | `src/pages/Perfil.tsx`                           | `AddNotifModal` paso `type` (~360)        | backdrop + panel                             | Corregido | botón nativo “Cerrar”; panel sin handler                                                              |
| 140, 141 | `src/pages/Perfil.tsx`                           | Modal “Ejercicios excluidos” (~1640)      | backdrop + panel                             | Corregido | botón nativo etiquetado; panel sin handler                                                            |
| 142, 143 | `src/pages/Perfil.tsx`                           | Modal logout (~1751)                      | backdrop + panel                             | Corregido | botón nativo etiquetado; panel sin handler                                                            |
| 144, 145 | `src/pages/Perfil.tsx`                           | Modal borrar cuenta (~1783)               | backdrop con lógica extra + panel            | Corregido | misma lógica movida al botón nativo                                                                   |
| 146, 147 | `src/pages/Rutina.tsx`                           | “Crear nueva rutina” (sin rutinas, ~987)  | backdrop + panel                             | Corregido | botón nativo + panel `relative`                                                                       |
| 148      | `src/pages/Rutina.tsx`                           | `aiLoading` (~1070)                       | `stopPropagation` huérfano                   | Corregido | handler eliminado (sin cambio funcional)                                                              |
| 149, 150 | `src/pages/Rutina.tsx`                           | `aiError` (~1095)                         | backdrop + panel                             | Corregido | botón nativo + panel sin handler                                                                      |
| 151, 152 | `src/pages/Rutina.tsx`                           | “Crear nueva rutina” (con rutinas, ~1941) | copia duplicada                              | Corregido | mismo patrón en la segunda copia                                                                      |
| 153, 154 | `src/pages/Rutina.tsx`                           | Editor de ejercicio (~2125)               | backdrop + panel                             | Corregido | botón nativo + panel sin handler                                                                      |
| 155      | `src/pages/Rutina.tsx`                           | 2.º `aiLoading` (~2439)                   | `stopPropagation` huérfano                   | Corregido | handler eliminado                                                                                     |
| 156, 157 | `src/pages/Rutina.tsx`                           | 2.º `aiError` (~2466)                     | copia duplicada                              | Corregido | mismo patrón                                                                                          |
| 158      | `src/pages/Rutina.tsx`                           | `SimplifiedRoutineModal` (~2627)          | backdrop + panel                             | Corregido | botón nativo; panel conserva `role="dialog"`                                                          |
| 159, 160 | `src/pages/Rutina.tsx`                           | `ExercisePicker` (~3043)                  | backdrop + panel                             | Corregido | botón nativo + panel sin handler                                                                      |
| 161, 162 | `src/pages/Rutina.tsx`                           | Selector portaled (~3069)                 | backdrop + panel (`z-[9999]`)                | Corregido | botón nativo; se conserva `z-[9999]`                                                                  |
| 163      | `src/pages/Rutina.tsx`                           | Envolvente `BibliotecaCustomForm` (~3314) | `<div onClick={stopPropagation}>`            | Corregido | handler eliminado; el formulario ya tiene cierre nativo                                               |
| 164, 165 | `src/pages/Rutina.tsx`                           | `ExerciseViewer` (~3347)                  | backdrop + panel                             | Corregido | botón nativo + panel sin handler                                                                      |
| 166, 167 | `src/pages/Rutina.tsx`                           | Preview IA (~3442)                        | backdrop + panel                             | Corregido | botón nativo + panel sin handler                                                                      |
| 168      | `src/pages/Rutina.tsx`                           | Cuestionario IA (~3965)                   | backdrop + panel                             | Corregido | botón nativo; panel conserva `role="dialog"`                                                          |
| 130      | `src/pages/Mas.tsx`                              | Modal notificaciones (~317)               | backdrop + panel con `stopPropagation`       | Corregido | botón nativo “Cerrar notificaciones”; se conservan `data-modal-open`, `onKeyDown` y `role="dialog"`   |
| 131, 132 | `src/pages/Onboarding.tsx`                       | Modal biblioteca (~745)                   | backdrop + panel                             | Corregido | botón nativo “Cerrar biblioteca”; panel sin handler                                                   |
| 114      | `src/components/recovery/BottleConfigEditor.tsx` | Modal móvil (~194)                        | backdrop + panel                             | Corregido | botón nativo “Cerrar configuración de botellas”; panel sin handler; se conservan `role`/`aria-modal`  |

**Cobertura: 39/39 corregidos localmente.** No se usaron supresiones, exclusiones ni reglas desactivadas. No se cambió la apariencia: el `bg-black/xx` del backdrop se movió al botón absoluto y se añadió `relative` a los paneles para mantener el orden de apilamiento. No se introdujeron botones anidados.

Quedan **2 avisos de la deuda ESLint preexistente** (`AltheaCard.tsx:23`, `AltheaPanel.tsx:34`) que **no forman parte de los 66 hallazgos Sonar**: son primitivos con `role="button"`, `tabIndex` y `onKeyDown` ya accesibles; convertirlos a `<button>` podría crear botones anidados en las tarjetas que los usan. Se dejan sin cambios y se documentan como pendiente aparte.

## 3. WebKit y foco

Se investigaron los fallos previos de WebKit (3/10):

1. **Devolución de foco**: WebKit no enfoca el botón al hacer clic, por lo que el hook guardaba `<body>` como foco previo. Se captura el disparador del `mousedown` en `useDialogA11y.ts` (`getDialogReturnFocus()`) y se reutiliza en `AltheaOverlay.tsx`, que tenía su propia captura.
2. **Tab/Shift+Tab escapa del diálogo**: el selector de focos incluía enlaces no visibles, por lo que el trap no reconocía el último control visible en WebKit. Se añadió un rescate por `focusin`, limitado a escapes reales de Tab (solo actúa si el foco estaba dentro del diálogo), para no robar el foco a otro diálogo al cerrarse.
3. **Disparador reemplazado por React**: en `ModifyModal`, al cerrar el menú “Más opciones” el botón “Modificar” se desconectaba antes de que el modal capturara el foco previo (y a veces se recreaba justo después del cierre). `getDialogReturnFocus()` conserva ahora la referencia aunque esté desconectada y `restoreDialogFocus()` la re-resuelve por `aria-label`/texto, con reintento acotado por frame.

Resultado: `tests/a11y-dialogs.spec.ts` en WebKit y mobile-Safari pasó **20/20**; el caso `ModifyModal` se ejecutó **8 veces seguidas en Chromium con 0 fallos** tras la corrección (antes fallaba ~4/8).

## 4. Test intermitente

- Hallazgo original: un fallo aislado en `src/pages/Biblioteca.purpose.test.tsx:46` (`getByText('Estiramiento, con manos en la pared, gemelo')`) durante una corrida de ETAPA 6; la re-ejecución pasó.
- Se ejecutó ese archivo **10 veces en aislamiento** con el reporter por defecto: **10/10 verdes**. No se reprodujo.
- Causa más probable: contención de CPU con ~225 forks en paralelo; `src/test/setup.ts:5-10` ya documenta y mitiga este escenario con `asyncUtilTimeout: 3000` desde 2026-10-02 (cambio preexistente del usuario). No se aumentaron timeouts ni se desactivaron pruebas.
- Durante la etapa aparecieron 30 fallos en tests de Entrenar (`loadUnits`, `weightInput`, `trainingUx`, `Entrenar.superserie`, etc.) causados por el cambio **no confirmado del usuario** en `ExerciseSeriesTable.tsx` (nuevos encabezados y filas). El usuario los resolvió en el commit `0dd1c38` (“restaurar aria-label de peso y adaptar test de modo R al nuevo layout”); la suite volvió a estar verde. No se modificó ese archivo.
- Los fallos E2E de `ModifyModal` (chromium/mobile-chrome/webkit) se reprodujeron de forma consistente (~50% de las corridas): se instrumentó `HTMLElement.prototype.focus` en el navegador y se comprobó que el hook restauraba el foco a `<body>` porque el disparador estaba desconectado. Se corrigió en el hook (sección 3) y se verificó con 8/8 corridas verdes. Un fallo aislado de `page.goto: Frame load interrupted` en WebKit fue de infraestructura del navegador, no del código.
- Riesgo residual: el fallo aislado original de `Biblioteca.purpose.test.tsx` no se reprodució, por lo que **no se afirma que esté resuelto**; queda documentado.

## 5. Archivos modificados y pruebas incorporadas

Modificados por esta etapa:

- `src/pages/Perfil.tsx`, `src/pages/Rutina.tsx`, `src/pages/Mas.tsx`, `src/pages/Onboarding.tsx`, `src/components/recovery/BottleConfigEditor.tsx`
- `src/hooks/useDialogA11y.ts`, `src/hooks/useDialogA11y.test.tsx`
- `src/components/overlay/AltheaOverlay.tsx`, `src/components/overlay/AltheaOverlay.a11y.test.tsx`

Nuevos: `src/pages/Perfil.a11y.test.tsx` (3 tests), `src/pages/Rutina.a11y.test.tsx` (1), `src/pages/Mas.a11y.test.tsx` (1), `docs/ETAPA_7_CIERRE_ACCESIBILIDAD.md`. Los specs temporales de depuración (`tests/__debug_focus.spec.ts`, `tests/__debug_modify.spec.ts`, `tests/__debug_focus_calls.spec.ts`) fueron creados y **eliminados**; no quedan en el repositorio.

Pruebas añadidas: **9** (3 en `useDialogA11y` —disparador WebKit, rescate `focusin` y re-resolución del nodo reemplazado—, 1 en `AltheaOverlay.a11y`, 3 Perfil, 1 Rutina, 1 Mas). Cubren que el backdrop es un `<button>` nativo y cierra, y los tres arreglos de foco.

No se modificaron Dexie/IndexedDB, esquemas, migraciones, datos de usuario, Firestore, autenticación, sincronización, PWA ni dependencias.

## 6. Validaciones ejecutadas

| Validación                                                                                                        | Resultado                                                                                                           |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `npx tsc --noEmit`                                                                                                | **0 errores**                                                                                                       |
| `npm run lint`                                                                                                    | **0 errores / 0 warnings**                                                                                          |
| `npm test`                                                                                                        | **228 archivos / 1906 tests — todos verdes**                                                                        |
| `npm run build`                                                                                                   | **OK**, precache 117 entradas                                                                                       |
| `npm run check:release`                                                                                           | **OK** (126 archivos revisados, sin claves embebidas)                                                               |
| Reglas eslint `click-events-have-key-events` + `no-static-element-interactions` activadas manualmente sobre `src` | **0 avisos** en los 39 hallazgos del informe; solo los 2 deuda de `AltheaCard`/`AltheaPanel` (fuera del inventario) |
| Playwright `a11y-dialogs.spec.ts` — WebKit + mobile-Safari                                                        | **20/20 verdes** tras los arreglos de foco (antes 3/10 en WebKit)                                                   |
| Playwright `a11y-dialogs.spec.ts` — 5 proyectos × 10 tests = 50                                                   | **50/50 verdes** en la ejecución final (chromium, firefox, webkit, mobile-chrome, mobile-safari)                    |

Las capturas UX existentes (`ux-shots/`) se conservan; no se hicieron cambios visuales ni de dimensiones.

## 7. SonarCloud

No se pudo ejecutar el re-escaneo: no hay `sonar-project.properties`, script npm de escaneo, `SONAR_TOKEN` en el entorno ni claves `SONAR*` en `.env*`. Queda **pendiente explícito**. Ninguna corrección local se presenta como resolución confirmada por servidor.

## 8. Riesgos y pendientes reales

- Confirmación SonarCloud de los 39 hallazgos corregidos y del resto del informe.
- 2 avisos de deuda ESLint en `AltheaCard`/`AltheaPanel` (no Sonar), deliberadamente sin convertir por riesgo de botones anidados.
- Test intermitente de `Biblioteca.purpose.test.tsx` no reproducido; riesgo de contención bajo carga.
- E2E: los fallos de `ModifyModal` quedaron resueltos y la ejecución final fue 50/50; se observó un `Frame load interrupted` aislado en WebKit durante las pruebas, sin reproducirse después. No se requiere cambiar `--workers` en CI.
- Cambios del usuario en archivos vecinos (`App.tsx`, `Onboarding.tsx`, `ExerciseSeriesTable.tsx`) se preservaron; `Onboarding.tsx` fue tocado por esta etapa solo en el bloque del modal (se verifica que el diff no sobrescribió otros cambios).

## 9. Estado final de Git

- HEAD final: **`7ac442d`** (rama `main`). HEAD inicial real de la etapa: `378a344`.
- Modificados sin comprometer: `src/components/overlay/AltheaOverlay.a11y.test.tsx`, `src/components/overlay/AltheaOverlay.tsx`, `src/components/recovery/BottleConfigEditor.tsx`, `src/hooks/useDialogA11y.test.tsx`, `src/hooks/useDialogA11y.ts`, `src/pages/Mas.tsx`, `src/pages/Onboarding.tsx`, `src/pages/Perfil.tsx`, `src/pages/Rutina.tsx`.
- Sin seguimiento: `INFORME_SONAR_ALTHEA.md`, `docs/ETAPA_6_CIERRE_INTEGRAL.md`, `docs/ETAPA_7_CIERRE_ACCESIBILIDAD.md`, `src/pages/Mas.a11y.test.tsx`, `src/pages/Perfil.a11y.test.tsx`, `src/pages/Rutina.a11y.test.tsx`.
- Las 9 capturas `ux-shots/` que Playwright sobrescribió durante las ejecuciones se restauraron a su contenido en HEAD; no quedan modificadas.
- Sin commits, push, merge ni deploy del asistente; sin ramas nuevas ni operaciones destructivas.
- El informe final queda a la espera de revisión y aprobación para su publicación.
