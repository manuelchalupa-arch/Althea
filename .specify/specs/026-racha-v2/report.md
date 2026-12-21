# Informe de fase — 026 Racha v2 (prompt SPEC 025)

**Fecha**: 2026-12-20 · **Estado**: implementado, verificado localmente, sin commit/push/deploy.
**Nota de numeración**: el repo ya tenía `.specify/specs/025-restore-segundo-plano`; esta fase usa `026-racha-v2` (el prompt la llama SPEC 025) y la siguiente `027-ranking-inicio` (el prompt la llama SPEC 026).

## Archivos creados

| Archivo                                                   | Motivo                                                                                                                                                                     |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/services/streak/streakFeature.ts`                    | Interruptor `VITE_FEATURE_STREAK_V2` (encendido por defecto; `"0"` → v1).                                                                                                  |
| `src/services/streak/streakData.v2.test.ts`               | Cuota semanal (semana incompleta, cambio de rutina a mitad de semana, pausa), marcar/cancelar hoy, cuota agotada, entrenado hoy, flag apagado sin mutar datos.             |
| `src/services/streak/streakMigration.test.ts`             | Migración IndexedDB/Dexie v34 → v35 con datos previos + rollback funcional con flag apagado.                                                                               |
| `src/services/streak/streakSync.test.ts`                  | Registro en `SYNC_TABLES`/`RESOURCE_REGISTRY`/`APPEND_ONLY`, cola de sync, política `ADD_ONLY`, export/import con la tabla, copia v5 vieja sin la tabla y conteo inválido. |
| `src/components/home/Racha.test.tsx`                      | Componente Racha: contador, confirmación accesible, cancelar marca, cuota agotada, rutina sin descansos, pausa, riesgo y flag apagado.                                     |
| `src/test/rules.emulator.test.ts`                         | Reglas Firestore en emulador: `users/{uid}/streakRestMarks` solo dueño; otro usuario y anónimo rechazados.                                                                 |
| `.specify/specs/026-racha-v2/{spec,plan,tasks,report}.md` | Artefactos spec-kit e informe.                                                                                                                                             |

## Archivos existentes modificados

| Archivo                                                           | Motivo                                                                                                                                                                                                     |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/services/streak/streak.ts`                                   | Se agrega `computeStreakV2`, `FIRST_MISS_PENALTY`, estado `atRisk`/`consecutiveMisses` y campos v2; `computeStreak` (v1) queda intacto.                                                                    |
| `src/services/streak/streakData.ts`                               | Lectura de marcas activas, cuota semanal `R`, `loadStreak` v2/v1 según flag, `restQuota`, `markRestToday`, `cancelRestToday` (cancelación con `canceledAt`, nunca borrado).                                |
| `src/services/storage/db.ts`                                      | Tipo `StreakRestMark`, tabla `streakRestMarks` y `version(35)` solo aditiva. No se tocaron versiones 1–34 ni upgrades.                                                                                     |
| `src/services/sync/syncTables.ts`                                 | `streakRestMarks` en `SYNC_TABLES`, `APPEND_ONLY` y `RESOURCE_REGISTRY` (`personal`, `deletions: 'none'`, `idField: 'id'`).                                                                                |
| `src/services/firebase/sync.ts`                                   | `streakRestMarks` en `ADD_ONLY` (descarga append-only).                                                                                                                                                    |
| `src/services/storage/exportImport.ts`                            | Tabla aditiva opcional en `ExportData`, `collectAllData`, `migrateExportData`, validación v5 retrocompatible, conflictos, import, verificación y preview. Se mantienen `version: 5` y `schemaVersion: 29`. |
| `src/components/home/Racha.tsx`                                   | Diálogo de confirmación accesible y sección de descansos: contador, botón "Hoy descanso", cancelar marca, "Racha en riesgo", cuota agotada.                                                                |
| `src/vite-env.d.ts`                                               | Declaración de `VITE_FEATURE_STREAK_V2`.                                                                                                                                                                   |
| `.env.example`, `.env.production.example`, `.env.staging.example` | Documentación de `VITE_FEATURE_STREAK_V2=1`.                                                                                                                                                               |
| `src/services/streak/streak.test.ts`                              | Tests v2: penales suaves, piso 0, cuota cronológica, excedente, pausa, fichas y propiedad `v2 ≥ v1` con PRNG determinista (1200 historias).                                                                |
| `src/services/crossfit/cfStore.test.ts`                           | Actualizado el assert de versión de DB de 34 a 35 y la lista de tablas.                                                                                                                                    |
| `src/services/firebase/sync.parity.test.ts`                       | El backup/bootstrap y restore de dispositivo nuevo ahora incluye `streakRestMarks`.                                                                                                                        |
| `src/test/integridad.datos.test.tsx`                              | `streakRestMarks` en la tabla de preservación, export/import completo y fixture v4 sin la tabla aditiva.                                                                                                   |

No se tocaron `start_dev.bat` ni `vitestart.log` (preexistentes sin seguimiento).

## Impacto en datos, cuentas, rutinas y migración

- **Cuentas/perfil/rutinas/sesiones**: sin cambios de estructura ni de contenido. No hay resets, borrados ni migraciones de datos reales.
- **Base local**: única migración additiva `db.version(35)` con el store nuevo `streakRestMarks` (`id, date`). Las versiones 1–34 y sus upgrades no se modificaron.
- **Prueba de migración** (`streakMigration.test.ts`): se crea un IndexedDB real en versión nativa 340 (Dexie v34) con perfil + pausas, rutina + `meta:activeId`, sesión y recetario; al abrir Dexie v35 se verifica `verno = 35`, la tabla nueva vacía y que todas las filas previas quedan idénticas. Se escribe una marca, se cierra y reabre, y los datos siguen intactos.
- **Prueba de rollback** (`streakMigration.test.ts` y `streakData.v2.test.ts`): con `VITE_FEATURE_STREAK_V2=0`, `loadStreak()` usa v1, no expone `restQuota`, y un snapshot completo antes/después (incluida `streakRestMarks` con fila cancelada) es idéntico. La tabla y las marcas se conservan; revertir el código deja la tabla huérfana sin afectar la app.
- **Export/import**: copias v5 antiguas sin `streakRestMarks` siguen siendo válidas (test explícito). Las copias nuevas incluyen la tabla y su conteo; un conteo incorrecto se rechaza sin tocar datos locales.
- **Sync**: tabla personal solo dueño (regla genérica `users/{uid}/{document=**}`), append-only, sin borrados. El backup/restore la incluye por `SYNC_TABLES`.

## Verificación ejecutada

| Check                                          | Resultado                                                                                                                     |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `npm run lint`                                 | OK, 0 errores / 0 warnings.                                                                                                   |
| `npx tsc --noEmit`                             | OK.                                                                                                                           |
| `npm run test:ci`                              | OK: **265 archivos, 2162 tests** (incluye emulador Firestore corriendo en 127.0.0.1:8080).                                    |
| `npm run build`                                | OK (`tsc && vite build --mode production`, PWA generada).                                                                     |
| `npm run check:release`                        | OK: sin claves de API embebidas en `dist/` (152 archivos).                                                                    |
| `node scripts/verify-build-env.mjs production` | OK (aviso preexistente: sin VAPID key).                                                                                       |
| `node scripts/verify-build-env.mjs staging`    | OK (mismo aviso).                                                                                                             |
| Reglas en emulador                             | Ejecutadas con Firestore Emulator `demo-althea`: dueño lee/escribe/actualiza `canceledAt`; otro usuario y anónimo rechazados. |

## Lo que NO se verificó y riesgo residual

- **Staging/producción/deploy/commit**: no autorizado; no se verificó el flujo real multidispositivo ni la prueba manual de la Parte 4 del prompt.
- **Emulador en CI**: el test de reglas detecta el emulador en `127.0.0.1:8080` y se saltea si no está corriendo (para no romper `test:ci` en un entorno sin emulador). En esta máquina se ejecutó y pasó; en CI hay que levantar el emulador para que corra.
- **Cancelación cross-device con `ADD_ONLY`**: la descarga append-only no pisa una fila ya descargada; una cancelación hecha en otro dispositivo puede no reflejarse localmente hasta un restore completo. Límite conocido del patrón pedido; no hay pérdida de datos.
- **Clientes viejos con export nuevo**: un export nuevo incluye `streakRestMarks` en `metadata.tables`; un cliente con la validación anterior (que no conoce la tabla) puede rechazar el archivo. Se preservó `version: 5` y `schemaVersion: 29`, pero no se puede hacer que un cliente ya desplegado acepte una tabla desconocida. Riesgo de compatibilidad hacia atrás de exports, no de pérdida de datos.
- **Desfasaje preexistente de versiones**: `backupManifest.ts` mantiene `SCHEMA_VERSION = 32` (preexistente) mientras Dexie va por 35 y el export por `schemaVersion: 29`. No se cambió para no romper validaciones; `verifyBackupComplete` usa la constante y `SYNC_TABLES.length`, por lo que la tabla nueva funciona sin bump.
- **Riesgo de negocio**: la racha y las marcas son locales/autodeclaradas; el sync no evita que un cliente manipule su reloj (fuera de alcance).
