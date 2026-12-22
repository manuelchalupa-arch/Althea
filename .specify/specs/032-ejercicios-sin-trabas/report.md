# Report 032 — Creación de ejercicios sin trabas (avisos en vez de bloqueos)

**Fecha**: 2026-12-22 · **Commit**: `981d47c` → `origin/main` · **CI**: run #499 success · **Producción**: verificada

## Qué cambió

- **Nada frena el guardado** (decisión del propietario): se eliminó `DuplicateExerciseError`, `SaveOptions` y toda la doble confirmación. `createCustomExercise`/`updateCustomExercise` guardan siempre y devuelven `CustomSaveResult = CustomExercise & { duplicates: DuplicateMatch[] }` (aditivo). La detección `findExerciseDuplicates` **no cambió** (misma sensibilidad) — solo cambia cómo se muestra.
- **Las 3 puertas de UI**:
  - Biblioteca (`BibliotecaCustomForm`): sin diálogo "¿Guardar igual?"; el aviso en vivo sigue (block → "Ya tenés «X»… usá el existente o creá el tuyo igual"; suggest → tono informativo).
  - Rutina (`addManualExercise`): crea siempre lo pedido (antes reutilizaba `matches[0]` en silencio) y avisa post-creación si había coincidencias; el formulario muestra "«X» agregado. <motivo>".
  - Entrenar (`AddExtraModal`): sin `cDup`/doble confirmación; al crear cierra el modal (el ejercicio queda en la sesión).
- **Validación relajada** (`validateCustomInput`): descripción **opcional** (se guarda vacía); la suma de porcentajes ≠ 100 ya **no es error** → `normalizePcts` auto-ajusta al guardar (reescalado proporcional, principal absorbe el redondeo, suma 0 → principal 100; principal nunca queda en 0).

## Impacto en datos (regla 10)

- **Aditivo / cero pérdida**: no se borra ni resetea nada; ejercicios existentes intactos; sin migraciones; no se toca Dexie, schema, sync, restore ni reglas. El campo nuevo `duplicates` es solo de retorno en memoria (no se persiste).
- **Rollback**: `git revert`.
- **Riesgo aceptado**: al no frenar nunca, el usuario puede crear duplicados reales; los avisos (en vivo + post-creación) siguen informando y la detección no se tocó a propósito.

## Verificación

- `tsc --noEmit` ✓ · lint 0 warnings ✓ · `test:ci` **270 archivos / 2229 tests verdes** (4 tests nuevos: auto-ajuste, suma 0, principal nunca 0, guarda con suma distinta y sin descripción) · `build` ✓ · `check:release` ✓.
- Tests de comportamiento actualizados: nunca lanza duplicado y devuelve `duplicates` (`exerciseDuplicates.test`, `sharedExercises.test`); sin diálogo en UI.
- **CI**: run #499 (`981d47c`) success.
- **Producción** (`altheafit.pages.dev`, bundle `index-DYtT-sCC.js`): chunk `customExercises` con el copy nuevo ("Ya tenés…", "Puede que ya exista"); `BibliotecaCustomForm` con "Descripción (opcional)" y sin "Guardar igual"; `Entrenar` con "Breve descripción (opcional)" y sin "crear igual"; `Rutina` con aviso post-creación "agregado". `verify-deployed-assets` OK.

## Qué no verificó / riesgo residual

- **Sin smoke manual en las 3 puertas** (Biblioteca, Rutina, Entrenar) en navegador/dispositivo real: la verificación fue por tests + inspección del bundle desplegado; el copy nuevo no se probó con clicks reales.
- El aviso de duplicados en Entrenar es solo post-creación implícito (el modal cierra); queda fuera de alcance según spec.
- Sin cambios en `ensureInShared` (la publicación a la biblioteca compartida sigue con su dedupe por nombre+músculo).
