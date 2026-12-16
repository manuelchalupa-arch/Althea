# Feature Specification: Paridad de dominios y migración sin pérdida (021)

**Feature Branch**: `021-paridad-dominios-migracion`

**Created**: 2026-12-15

**Status**: Aprobada e implementada

**Input**: "Que todos los dominios contienen la misma información... la app actualizada" y garantizar que ningún usuario pierda datos al migrar/abrir `https://altheafit.pages.dev/`: cargas diarias de ejercicios y entrenamientos, líquidos consumidos, consumo de macros y rutinas redactadas.

## Contexto

Hoy:

- `https://altheafit.pages.dev/` sirve el bundle actual; `https://altheafit.netlify.app/` sirve un bundle antiguo (v0.21.0).
- Ambos usan el mismo proyecto Firebase (`althea-4b1d0`).
- Netlify no puede auto-desplegar ni desplegar manualmente `dist` por límite de créditos de la cuenta (`403 Account credit usage exceeded`); el despliegue queda pendiente de que el propietario agregue créditos o se renueve el período (`2026-12-29`).
- La sincronización actual deja fuera tres tablas locales: `hydrationBottleLogs`, `hydrationBottles` y `customFoods`.
- Las escrituras de botellas y alimentos personalizados no siempre encolan operaciones.
- Abrir `pages.dev` no puede leer IndexedDB de `netlify.app` (orígenes distintos): los datos locales del origen Netlify deben subirse primero desde el Netlify actualizado.

## User Scenarios & Testing

### User Story 1 - Misma app en ambos dominios (P1)

Una persona abre `altheafit.pages.dev` o `altheafit.netlify.app` y ve la misma versión actualizada y la misma información de su cuenta.

**Independent Test**: comparar `index.html`, entry y assets de ambos dominios; abrir ambos con la misma cuenta y verificar los mismos datos.

### User Story 2 - Migración sin pérdida desde Netlify (P1)

Una persona con datos locales en `netlify.app` (entrenamientos, series/cargas, líquidos, macros, rutinas, alimentos personalizados, configuración de botellas) abre el Netlify actualizado con su cuenta. Sus datos se suben a Firestore sin borrar ni pisar lo remoto. Luego abre `pages.dev` con la misma cuenta y ve todo restaurado.

**Independent Test**: sembrar IndexedDB del origen Netlify con todos los dominios, ejecutar el respaldo inicial y restaurar en una base local vacía; ids, contenido, `activeId` y rutinas coinciden.

### User Story 3 - Nuevas escrituras se sincronizan solas (P1)

Al registrar agua (botón de botella o ml manuales), guardar configuración de botellas o crear/editar un alimento personalizado, la operación entra a la cola de sincronización y sobrevive a recargas/offline.

**Independent Test**: crear cada dato, inspeccionar `syncQueue` y procesar la cola contra un remoto falso.

### Edge Cases

- Cuenta creada en Netlify sin manifiesto remoto: el bootstrap sube sus tablas locales.
- Manifiesto remoto con esquema anterior: se refresca una vez aunque el throttle de `autoRestore` esté activo.
- Dispositivo nuevo con base local vacía: primero baja/mergea lo remoto; los defaults de botellas no pisan una configuración real.
- Falla de red/lectura remota: no se borra nada local; la cola y el manifiesto quedan reintentables.
- Usuario anónimo: sin cuenta no hay subida automática; la vía es exportar JSON en Netlify e importar/combinar en `pages.dev`.
- Rutinas: se conservan todas (locales + remotas), `activeId`, versiones y días; nunca se reemplaza la lista por una vacía.
- Historial de hidratación: append-only; un doc remoto existente con el mismo id no pisa el local.

## Requirements

### Functional Requirements

- **FR-001**: `SYNC_TABLES` DEBE incluir `hydrationBottleLogs`, `hydrationBottles` y `customFoods`.
- **FR-002**: `hydrationBottleLogs` DEBE ser append-only en descarga (no pisa ids locales).
- **FR-003**: `hydrationBottles` y `customFoods` DEBEN usar LWW por `updatedAt` entre mismo id.
- **FR-004**: Registrar hidratación DEBE encolar `hydrationBottleLogs` y `hydrationLogs` con el mismo id.
- **FR-005**: Guardar configuración de botellas DEBE encolar `hydrationBottles` por cada id.
- **FR-006**: Crear/editar alimentos personalizados DEBE encolar `customFoods`; borrar sigue registrando tombstone explícito.
- **FR-007**: `autoRestore` DEBE ejecutar `bootstrapUserBackup` de forma idempotente e independiente del throttle para subir datos locales preexistentes cuando falte/esté incompleto/sea de esquema anterior el manifiesto.
- **FR-008**: El manifiesto DEBE bumpear `SCHEMA_VERSION` (30 → 31) para forzar una reconciliación segura única.
- **FR-009**: Los defaults de botellas DEBEN sellarse con una fecha antigua fija para que una configuración real remota gane por LWW.
- **FR-010**: No se DEBE borrar, reiniciar ni sobrescribir datos existentes; todo cambio es aditivo/merge-only.
- **FR-011**: Netlify DEBE servir el mismo `dist` actualizado que `pages.dev`, sin redirigir entre orígenes (para no perder IndexedDB local).
- **FR-012**: La app actualizada en Netlify DEBE poder desplegarse manualmente aunque falle el auto-deploy por créditos.

### Key Entities

- **Datos locales del usuario**: rutinas (`routineStore`, `meta/routines`), entrenamientos (`trainingSessions`, `sessionExercises`, `setRecords`), hidratación (`hydrationBottleLogs`, `hydrationLogs`), configuración de botellas (`hydrationBottles`), nutrición (`nutritionDiary`, `customFoods`).
- **Manifiesto de respaldo**: `users/{uid}/meta/backupManifest` + `users/{uid}/backupManifests/{tabla}`.
- **Cola**: `syncQueue` por UID con operaciones idempotentes.

## Fuera de alcance

- Cambiar reglas de Firestore: el wildcard `users/{uid}/{document=**}` ya cubre las nuevas colecciones.
- Sincronizar datos anónimos sin cuenta: no hay identidad; se documenta exportar/importar JSON.
- Redirigir Netlify a `pages.dev`: perdería los datos locales del origen Netlify.
- Reactivar Blaze o desplegar la Function del percentil (pendiente de 020).
