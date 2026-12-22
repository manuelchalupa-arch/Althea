# Tasks 032 — Creación de ejercicios sin trabas

- [x] T001 `exerciseDuplicates.ts`: eliminar `DuplicateExerciseError` y `SaveOptions` (y sus imports); `findExerciseDuplicates` sin cambios de lógica.
- [x] T002 `customExercises.ts`: guardar siempre + devolver `duplicates`; helper `normalizePcts` (auto-ajuste a 100, principal absorbe redondeo, suma 0 → principal 100); descripción opcional en `validateCustomInput`. Tests: auto-ajuste, descripción vacía, nunca lanza duplicado.
- [x] T003 `BibliotecaCustomForm.tsx`: quitar `dupConfirm`/diálogo/`confirmDuplicate`; aviso en vivo informativo (block/suggest).
- [x] T004 `SessionModals.tsx` + `Entrenar.tsx`: quitar `cDup`/doble confirmación; descripción opcional; cerrar el modal tras crear. `Rutina.tsx`: quitar catch de duplicado, aviso post-creación con `duplicates`, quitar `confirmDuplicate` de los updates.
- [x] T005 Tests afectados: `exerciseDuplicates.test`, `customExercises.test`, `customFlow.test`, `sharedExercises.test` (sin confirmDuplicate) y los de UI que afirman el diálogo.
- [x] T006 Verificación: `tsc --noEmit`, lint 0 warnings, `test:ci`, `build`, `check:release`.
- [ ] T007 Report + commit con impacto/rollback/riesgo + push + CI + deploy + verificación en producción.
