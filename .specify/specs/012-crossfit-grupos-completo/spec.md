# Spec: 012 — CrossFit grupos completo

**Estado:** aprobado por el usuario mediante la petición explícita “Completa las capas faltantes…”.
**Constitución:** I Offline-first, II Local-first/privacidad, III Mobile-first, IV Reglas deterministas, V Control del usuario; no mezclar CrossFit con rutina tradicional.

## Objetivo

Completar grupos CrossFit sin reescribir: guardar grupo, invitación directa + baja, turno/grupo separado, programación versionada editable por staff, cambio de día/carga, alumno solo hoy, resultado real por ejercicio, mapa muscular, biblioteca de planificaciones, sin deuda ni código innecesario.

## Requisitos

1. Grupo creable y guardable; error claro; no fallback offline para datos compartidos.
2. Entrenador invita directamente; participante entra; entrenador quita; no aprobación obligatoria; seguridad por token válido + transacción.
3. Owner/coach staff; participante no edita planificación ni WOD de grupo; participante solo registra sus resultados reales.
4. No participante no puede crear WOD de grupo. `scope: personal|group`; grupo requiere staff. Contradicción original “no crear WOD” vs respuesta “individual/grupal” se resuelve así; no se bloquea WOD personal si el requisito literal lo exige, se corta en build antes de código. No se inventan datos.
5. Turnos + varios grupos + biblioteca de planificaciones sin duplicar fuente de verdad.
6. Programación semanal versionada; `kind`, `loadState`, `move/copy`, publicar nueva versión; no editar versión publicada; no pisar resultados.
7. Alumno ve solo su día; registra después; OK por ejercicio; edita `actual`; no `notes/rpe` compartidos; `perExercise`; `operationId`, `revision`, `schemaVersion`, outbox.
8. Mapa muscular reutiliza `crossfitSportItem`; `exerciseId`, no `catalogId`; `wodId` + `movements`; no kg inventados; no contar no hecho; no `TrainingSession` en CrossFit.
9. No `undefined`, no `notes/rpe` compartidos, no listas hardcodeadas nuevas, no dead code, no nuevas dependencias, no `Dexie` v30.
10. Reglas Firestore additive + tests; producción no se despliega sin autorización explícita; no `collectionGroup`.

## No se hace

No scheduler, no ranking, no realtime, no chat, no `TrainingSession`, no kg si no hay dato real, no `firestore.indexes.json` si filtros simples, no Sonar token si no existe.
