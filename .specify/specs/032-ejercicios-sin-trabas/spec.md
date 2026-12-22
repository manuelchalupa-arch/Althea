# Spec 032 — Creación de ejercicios sin trabas (avisos en vez de bloqueos)

**Fecha**: 2026-12-22 · **Estado**: aprobada por el propietario (respuestas a las preguntas de alcance)

## Input

- Dueño: "Tengo inconvenientes a la hora de crearlos. Necesito que los usuarios puedan realizar las creaciones de los ejercicios de forma fácil y que no tengan errores ni tampoco que esto sea un impedimento. Necesito que los filtros que hay para que no se repitan los ejercicios sean más laxos y que interpreten la creación de cada uno de los ejercicios."
- Q1 (qué frene): "Nada frena, solo avisos" — guarda directo siempre; los avisos de coincidencia son informativos.
- Q2 (porcentajes): "Auto-ajustar a 100" — si la suma no da 100 se reescala al guardar; el form muestra la suma en vivo pero no bloquea.
- Q3 (descripción): "Opcional" — se guarda vacía si no se escribe.

## Análisis (reglas hoy)

- **4 puertas de creación**: Biblioteca (`BibliotecaCustomForm`), Rutina (`addManualExercise`), Entrenar (`createCustomForSession` vía `AddExtraModal`), publicación compartida automática (`ensureInShared`).
- **`validateCustomInput`**: obliga descripción + suma de activación **exactamente 100** (tol 0.001) → errores que frenan el formulario.
- **`exerciseDuplicates`**: `block` (nombre+equipo+músculo idénticos) y `suggest` (parecido) **ambos lanzan `DuplicateExerciseError` y exigen doble confirmación** en las 3 puertas de UI. Los `suggest` salen disparados (contención ≥8 chars, músculos secundarios como match, palabra compartida ≥5) → se lee como error.
- **Rutina**: ante el error reutiliza `matches[0]` en silencio (puede no ser el ejercicio querido).

## Requisitos funcionales

- **FR-001 Guardar nunca se bloquea por duplicados**: `createCustomExercise` y `updateCustomExercise` guardan siempre; **no lanzan `DuplicateExerciseError`**. Se eliminan `SaveOptions`/`confirmDuplicate` de las firmas y de todos los callers. La función devuelve el ejercicio con el campo aditivo `duplicates: DuplicateMatch[]` (coincidencias detectadas, para que la UI avise).
- **FR-002 Detección intacta, tono informativo**: `findExerciseDuplicates` **no cambia** (misma sensibilidad: sigue detectando duplicados reales y parecidos). Cambia solo cómo se muestran:
  - Biblioteca: el aviso en vivo sigue (block → "Ya tenés «X» en la biblioteca…"; suggest → "Se parece a «X»"); **se elimina el diálogo de doble confirmación** ("¿Guardar igual?").
  - Rutina: al crear, si `duplicates.length > 0` → mensaje post-creación "«X» creado. Ya tenés «Y»…". Se elimina el reutilizado silencioso de `matches[0]` (el ejercicio creado es el que pidió el usuario).
  - Entrenar (`AddExtraModal`): se elimina el bloque `cDup` de doble confirmación; tras crear exitosamente se cierra el modal (el ejercicio queda visible en la sesión). Aviso post-creación en Entrenar: fuera de alcance.
- **FR-003 Validación relajada**: descripción **opcional** (default `''`) en `validateCustomInput` y en `AddExtraModal` (quitar la validación y el "(obligatoria)" del placeholder). La suma ≠ 100 **ya no es error**: al guardar se **auto-ajusta** — reescalado proporcional a 100 con el principal absorbiendo el redondeo; si la suma es 0 → principal 100. Se mantiene `primaryPct > 0` (caso extremo, default del form es 70).
- **FR-004 Cero pérdida de datos**: aditivo; nada se borra ni se resetea. Los ejercicios existentes no se tocan. Sin migraciones, sin tocar Dexie/sync/restore/reglas.

## Fuera de alcance

- Cachear el catálogo remoto del detector de duplicados (performance, no lo pidió).
- Aviso post-creación en Entrenar.
- Cambios en `sharedExercises` (publicación silenciosa a la biblioteca compartida).
- Relajar `nameEqual`/umbrales del detector: con "nada frena" la sensibilidad de los avisos se conserva a propósito (ayuda a no repetir).

## Criterios de aceptación

1. Ninguna de las 3 puertas pide doble confirmación: crear/editar guarda directo.
2. El aviso en vivo de Biblioteca sigue mostrando coincidencias (tono informativo, sin diálogo).
3. Suma de porcentajes ≠ 100 → guardado con valores reescalados a 100 (test unitario).
4. Descripción vacía → guarda sin error (test unitario + UI sin el requisito).
5. Rutina: crea el ejercicio pedido y avisa si había coincidencias; Entrenar: crea y cierra el modal.
6. `tsc`, lint 0 warnings, `test:ci` completo y `check:release` en verde; cero pérdida de datos.
