# Plan 032 — Creación de ejercicios sin trabas

## Enfoque

Quitar el freno (doble confirmación) y la validación que traban, dejando la
detección de duplicados viva como **aviso informativo**. Sin tocar datos.

| Archivo                                       | Cambio                                                                                                                                                                                                                                                   |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/services/training/exerciseDuplicates.ts` | Eliminar `DuplicateExerciseError` y `SaveOptions` (nadie más los necesita); `findExerciseDuplicates` queda igual.                                                                                                                                        |
| `src/services/training/customExercises.ts`    | `createCustomExercise`/`updateCustomExercise` guardan siempre y devuelven `CustomSaveResult = CustomExercise & { duplicates }` (aditivo); auto-ajuste de porcentajes a 100 (helper puro `normalizePcts`); descripción opcional en `validateCustomInput`. |
| `src/pages/BibliotecaCustomForm.tsx`          | Quitar `dupConfirm`/diálogo y `confirmDuplicate`; el aviso en vivo (`dupe`) se queda con su copy de block/suggest.                                                                                                                                       |
| `src/components/entrenar/SessionModals.tsx`   | Quitar `cDup` y la doble confirmación; descripción opcional; tras `onCreate` exitoso → `onClose()`.                                                                                                                                                      |
| `src/pages/Entrenar.tsx`                      | `createCustomForSession` sin `opts.confirmDuplicate` (firma simplificada).                                                                                                                                                                               |
| `src/pages/Rutina.tsx`                        | Quitar el `catch` de `DuplicateExerciseError` (crea el pedido); aviso post-creación con `duplicates`; quitar `confirmDuplicate` de los dos `updateCustomExercise`.                                                                                       |
| Tests                                         | `exerciseDuplicates.test` (nunca lanza; devuelve `duplicates`), `customExercises.test` (auto-ajuste + descripción vacía), `sharedExercises.test` (sin confirmDuplicate), `customFlow.test`, `SessionModals` (sin diálogo).                               |

## Riesgos y mitigaciones

- **Más duplicados en la biblioteca**: aceptado por el propietario ("nada
  frena"); el aviso en vivo y el post-creación siguen informando, y la
  detección no se toca.
- **Firma del retorno**: `duplicates` es aditivo — los callers que solo leen
  `.id` siguen funcionando; se actualizan los que avisan.
- **Auto-ajuste**: reescalado proporcional; nunca cambia un ejercicio ya
  guardado (solo al crear/editar).
- **Sin cambios de datos**: no se toca Dexie, schema, sync, reglas ni índices.
  Rollback: `git revert`.

## Verificación

`tsc --noEmit` · `lint` (0 warnings) · `test:ci` · `build` · `check:release`;
smoke manual de creación en las 3 puertas (Biblioteca, Rutina, Entrenar) sin
diálogo de duplicado y con aviso visible.
