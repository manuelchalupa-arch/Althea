# Plan: 009 — Etapa 4A — Co-entrenadores y ACL por grupo

**Estado:** borrador SDD; solo documentación. **Spec:** `spec.md` de esta carpeta.
**Fuente canónica:** `docs/ETAPA4_DISENO.md` §3, §8, §9.1-9.2, §9.5-9.6, §12, §13, §14, §15, §16 D1/D2/D10. No duplicar decisiones; ante diferencia manda el documento congelado.
**Restricción de entrega:** reglas en Firebase Emulator y commits locales; **sin publicación en producción, push, deploy ni implementación** sin autorización expresa posterior.

## 1. Resumen

Añadir el rol `coach` como documento por grupo bajo `cfGroups/{g}/coaches/{uid}`, con `isGroupCoach`/`isGroupStaff` derivados en vivo de pertenencia + documento, permitir edición y publicación de programación por staff con `publishedBy` = autor real, y mantener propiedad/miembros/invitaciones como operaciones exclusivas del propietario. La autoridad es Firestore Rules; la UI solo refleja el rol.

## 2. Contexto técnico

- **Lenguaje/stack:** React 18 + TypeScript + Vite + Tailwind; Firebase Auth/Firestore; Dexie v29 solo para datos individuales.
- **Persistencia nuevo rol:** subcolección Firestore `cfGroups/{g}/coaches/{uid}`; `localStorage` y Dexie intactos.
- **Testing:** Vitest (unitarias), Firebase Emulator (reglas), Playwright autenticado (UI), `tsc --noEmit`, lint, build, `check:release`.
- **Objetivo de rendimiento:** presupuesto 10 accesos/documento y 20/operación múltiple **a medir** en emulador, no a asumir por cálculo.
- **Restricciones:** sin migraciones, sin `firestore.indexes.json`, sin listeners, sin fan-out a `users/{uid}`, sin push/realtime/IA, mobile-first y targets ≥44 px.
- **Escala:** un grupo, un propietario, N coaches y N atletas; permisos siempre por `groupId`.

## 3. Auditoría previa (hechos verificados en el árbol actual)

- `firestore.rules` no menciona `coach`/`coaches`. `isGroupOwner` (156-160) y `isGroupMember` (162-166) se basan en `groupData(groupId).ownerId` y `memberIds`; `groupData` (152-154) hace un `get`.
- `cfGroups/{groupId}` tiene `update` owner-only (241-260), con lista blanca (250-252) y alta atómica de miembros vía `memberAdditionsApproved` (200-211, 249). `delete` es `false` (263).
- `weekDrafts` (383-402), `programWeeks` (404-436), `versions` (438-466) y `attendance` (576-591) son hoy owner-only en escritura. `results`/`resultDetails` (485-573) son escritura del atleta con `athleteId == uid`; solo lectura owner/miembro propio.
- `publishedBy` ya existe en reglas (415, 426, 454 y comparaciones `getAfter` 420, 433, 463) y en `programmingService.ts:296-353` (`publishWeekDraft` usa `user.uid` en 337 y 345), pero exige `group.ownerId === user.uid` en 317-319 y la UI de programación trata `publishedBy` como `ownerId` del borrador en `CrossfitGrupoProgramacion.tsx:128-130`.
- No hay utilidad compartida de emulador: `tests/grupos-programacion-emulator.spec.ts` y `tests/grupos-resultados-emulator.spec.ts` duplican Auth REST, siembra `Bearer owner` y comprobaciones 403; la única comprobación directa de 403 en UI es `grupos-programacion-emulator.spec.ts:444-450`.
- Límites 10/20: `tests/fixtures/firestore.rules.limits` + `scripts/firestore-limits-e2e.mjs` (5 checks, series disjuntas porque el emulador desduplica `get`) y CI `.github/workflows/ci.yml:70-77`. Ese fixture es genérico: **no mide las reglas reales de 4A**; por eso T8 debe añadir una medición específica.
- `firebase.json:93-95` carga `firestore.rules` en emulador y no declara índices; no existe `firestore.indexes.json`.
- Cliente: `groupRoleFor` (`groupAccess.ts:4-8`) y `canRemoveMember` (14-18) derivan el rol de `ownerId`/`memberIds`; `groupsService.removeMember` (325-357) ya es una transacción y es el punto de baja atómica.
- `programmingService.saveWeekDraft` (280-292, check 284), `publishWeekDraft` (296-353, check 317-319, `publishedBy` 337/345) y `copyWeekToDraft` (384-452, checks 415-421) asumen propietario. La UI deriva `ownerId`/`updatedBy` de `version.publishedBy` en `CrossfitGrupoProgramacion.tsx:128-130`: con coach publicando, esa derivación dejaría de ser el propietario del grupo y debe corregirse.
- `resultsService.listWeekResults` (216-230) tiene filtro `athleteId` opcional y `markAbsence`/`clearAbsence` (232-247) no validan rol en cliente; la autoridad debe estar en reglas y el gate en UI. `CrossfitGrupoResultados.tsx:49-85` corta carga y render si no es owner.

## 4. Constitution Check

| Principio | Cumplimiento en el diseño |
|---|---|
| I. Offline-First | No se introduce dependencia de red para leer el rol ya cargado; la revocación se comprueba en reglas. No se cambia la cola de resultados ni Dexie. |
| II. Local-First & Privacy-First | Sin datos personales nuevos fuera de `cfGroups`; nombre desde `memberNames`; sin escritura en `users/{uid}`; `notes`/`rpe` sin cambios. |
| III. Mobile-First & Performance | Vista «Entrenadores» simple, sin listeners; presupuesto de reglas medido. |
| IV. Deterministic Rules Before AI | Rol y permisos deterministas por `ownerId`/`memberIds`/documento; sin IA. |
| V. User Control & Transparency | Solo el propietario nombra/revoca; revocación inmediata y visible en la siguiente lectura. |
| Seguridad / Accesibilidad | Listas blancas y reglas como última barrera; UI con etiquetas ARIA y controles táctiles adecuados. |

No hay violaciones que justificar; no se añaden dependencias ni abstracciones nuevas fuera del patrón existente.

## 5. Arquitectura y cambios previstos

1. **Tipos y helpers de rol (cliente)** — `src/services/crossfit/groups/types.ts`, `src/services/crossfit/groups/groupAccess.ts`: añadir el tipo del documento de coach y un helper que exija pertenencia actual + documento vigente, reutilizando `groupRoleFor`/`canRemoveMember` sin cambiar el significado de `owner`/`member`. El helper de UI debe reflejar exactamente `isGroupStaff`.
2. **Servicio de coaches** — nuevo módulo junto a los servicios de grupos, siguiendo el patrón de `groupsService` (lectura de miembros, alta con validación, baja con `delete`); sin cola nueva: las escrituras de gestión de coaches son online y su fallo se muestra al usuario.
3. **Baja atómica de miembro** — `groupsService.removeMember` (325-357): en la misma transacción, si el uid es coach, borrar `coaches/{uid}` junto a la baja de `memberIds`/`memberNames` y la contraescritura de `requests`.
4. **Programación** — `programmingService.ts`: mantener la transacción puntero + versión; en `saveWeekDraft`, `publishWeekDraft` y `copyWeekToDraft` sustituir el check de propietario por `isGroupStaff`; `publishedBy` sigue siendo el autor real, pero el `ownerId` del borrador sigue siendo el del grupo. Corregir el borrador sintético de `CrossfitGrupoProgramacion.tsx:128-130` para que no derive `ownerId` de `publishedBy`.
5. **Reglas** — `firestore.rules`: helpers `coachPath`, `isGroupCoach`, `isGroupStaff`; bloque `coaches/{coachUid}` (create owner-only con lista blanca, `update: false`, delete owner); guarda `!existsAfter(coachPath(...))` al quitar miembro; ampliación **por operación** en `weekDrafts`, `programWeeks`/`versions` (staff publica y lee versiones no vigentes; atleta solo la vigente), `results`/`resultDetails` y `attendance`. Las operaciones de propiedad, miembros, invitaciones y solicitudes se dejan con `isGroupOwner`.
6. **UI** — `CrossfitGrupoDetalle.tsx` (badge 241-243, gates 256/313/372/430/432/444), `CrossfitGrupos.tsx` (181-200), `CrossfitGrupoProgramacion.tsx` y `CrossfitGrupoResultados.tsx` (49-85): pantalla «Entrenadores» solo para propietario, insignia derivada del rol, controles de programación y resultados visibles para staff, sin controles de propiedad para coach. Sin listeners: actualización manual/tras operación.
7. **Pruebas** — unitarias de rol; emulador con roles múltiples por grupo, baja atómica, revocación directa y `publishedBy`; fixture de límites 10/20; Playwright para UI. Los scripts y nombres exactos se confirman en la fase de tareas a partir de los specs de emulador ya existentes.

### Archivos que probablemente se modificarán (confirmar al implementar)

```text
firestore.rules                                          (helpers + bloques; load en emulador)
src/services/crossfit/groups/types.ts                    (tipo del documento de coach)
src/services/crossfit/groups/groupAccess.ts             (helpers de rol en cliente)
src/services/crossfit/groups/groupsService.ts           (removeMember 325-357; baja atómica)
src/services/crossfit/groups/coachesService.ts          (nuevo, siguiendo el patrón de miembros)
src/services/crossfit/groups/programmingService.ts      (save 280-292, publish 296-353, copy 384-452)
src/services/crossfit/groups/resultsService.ts          (listWeekResults 216-230; ausencias 232-247)
src/services/crossfit/groups/groups.test.ts             (roles, invitaciones, baja)
src/services/crossfit/groups/programming*.test.ts        (guardado, copia, versión)
src/services/crossfit/groups/resultsService.test.ts     (lecturas y ausencias por rol)
src/pages/crossfit/CrossfitGrupos.tsx                    (badge e integrantes 181-200)
src/pages/crossfit/CrossfitGrupoDetalle.tsx              (solicitudes/invitaciones owner-only)
src/pages/crossfit/CrossfitGrupoProgramacion.tsx         (borradores/publicación; 52-60, 128-130)
src/pages/crossfit/CrossfitGrupoResultados.tsx           (panel owner-only 49-85)
src/pages/crossfit/CrossfitGrupoResultados.test.tsx      (estados y no-owner)
tests/grupos-programacion-emulator.spec.ts               (patrón de emulador y 403 directo)
tests/grupos-resultados-emulator.spec.ts                 (patrón de siembra y volumen)
tests/fixtures/firestore.rules.limits                    (fixture genérico; ampliar para 4A)
scripts/firestore-limits-e2e.mjs                         (medición 10/20)
scripts/firestore-{groups,groups-transaction,programming,results}-e2e.mjs (patrones de reglas)
.github/workflows/ci.yml                                  (63-77; solo si hace falta la nueva suite)
docs/ETAPA4_DISENO.md                                    (solo lectura; NO modificar)
```

No se modificarán `src/services/storage/db.ts`, `src/services/firebase/sync.ts`, `src/services/sync/`, `src/services/crossfit/resultForm.ts` ni los artefactos de `008-etapa3-resultados-grupales`.

## 6. Decisiones técnicas

- `coaches/{uid}` con docId = UID: una entrada por cuenta, revocación con `delete`, sin tocar la lista blanca de `cfGroups`.
- `isGroupCoach` comprueba `isGroupMember` en vivo además de `exists`, así que un documento huérfano no autoriza.
- Quitar miembro y borrar su rol ocurren en la misma transacción; además la regla de `cfGroups` exige `!existsAfter`.
- `publishedBy` y la versión creada comparten el UID autenticado; no hay valor por defecto del propietario.
- No se reemplaza `isOwner` por `isGroupStaff` globalmente: propiedad, miembros, invitaciones, solicitudes y `coaches` siguen siendo owner-only (`groupsService.ts:168,206,295,327` y reglas 241-260, 299-363).
- `publishedBy` y `ownerId` son conceptos distintos: el primero identifica al autor de la publicación; el segundo pertenece al grupo y nunca se deriva de aquel.
- Sin persistencia de Firestore, sin Dexie v30, sin índices nuevos y sin publicación de reglas.

## 7. Verificación del presupuesto 10/20

1. Cargar las reglas de 4A en Firebase Emulator con un proyecto de prueba; nunca en producción (D10).
2. Sembrar propietario, coach, atleta, miembro de otro grupo y anónimo en dos grupos con roles distintos.
3. Ejecutar `get`, `list`, transacción de publicación y baja atómica; instrumentar los accesos que el emulador informa para `get`/`exists`/`getAfter` de `isGroupOwner`, `isGroupMember` e `isGroupCoach`.
4. Repetir con el fixture de límites (documentos/consultas que fuerzan más accesos) y grabar el máximo observado frente a 10 y 20.
5. Comprobar que tras revocar, el acceso directo es denegado y que el número de accesos no supera el umbral medido.
6. Registrar la medición en el informe de cierre de 4A; si excede el límite, ajustar el diseño antes de aprobar la subetapa. La cifra teórica de §9.6 del diseño no se presenta como validada.

## 8. Criterios de cierre

- Matriz §4 de `spec.md` verificada en emulador para cada rol y operación.
- `publishedBy` = autor real en publicaciones de propietario y de coach.
- Cero coaches huérfanos tras baja de miembro; revocación efectiva sin UI.
- Presupuesto 10/20 medido con reglas y fixtures reales; sin índices compuestos nuevos.
- Puertas locales en verde; reglas solo en emulador/commits locales; sin push, PR #5, Issues ni deploy.
