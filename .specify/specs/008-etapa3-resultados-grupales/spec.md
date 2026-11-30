# Spec: Etapa 3 — Ejecución de sesiones grupales y resultados

**Estado:** aprobada por el propietario el 28/11/2026.
**Fuente canónica:** `docs/ETAPA3_DISENO.md` (1.096 líneas, commit `06c3c43`). Este archivo es un índice Spec Kit; ante cualquier diferencia manda el documento aprobado.

## Requisitos funcionales

- FR-01: ejecutar la sesión publicada del día, fijando versión y snapshot exactos (§2.1, §6).
- FR-02: identificar el resultado con `gr__{groupId}__{athleteId}__{programDate}__{blockId}`; un resultado lógico por bloque y fecha; repetir = corregir; `versionId` fuera de la identidad (§3.1).
- FR-03: registrar marcador y métricas en `cfGroups/{g}/results/{id}` y snapshot inmutable en `resultDetails/{id}`, en un mismo batch (§3.2, §3.3).
- FR-04: mantener el espejo personal en Dexie `cfResults` con el mismo id, sin tocar su esquema; sesiones sin WOD no generan espejo (§3.5, §7).
- FR-05: funcionar sin conexión con outbox versionado por uid, sin TTL, sin mezclar cuentas (§5).
- FR-06: idempotencia por `operationId` inmutable + payload inmutable; una sola lectura en la transacción; `integrity-mismatch` bloqueado (§4.3).
- FR-07: conflictos explícitos sin LWW ni merge: payload congelado, edición bloqueada, «Conservar el mío» (operación nueva) o «Conservar el remoto» (espejo antes que borrado) (§4.3).
- FR-08: panel del propietario con `Registró / Sin registro / No asistió`, cumplimiento, actualización manual y sin ranking (§2.3).
- FR-09: ausencias por atleta y fecha, solo el propietario, resultado prevalece (§3.4).
- FR-10: permisos por rol y grupo, sin acceso a notas/RPE ni a borradores (§8, §9).

## Criterios de aceptación

Los 33 criterios de §14 del diseño aprobado, incluidos los nueve escenarios obligatorios de idempotencia/conflictos (§12.6) y la prueba 60 × 5 (§12.4).

## Fuera de alcance

Etapa 4, intentos independientes, migraciones, Dexie v30, cambios en tablas individuales, despliegue y publicación de reglas.
