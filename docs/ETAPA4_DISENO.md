# Etapa 4 — Co-entrenadores, comunicación de grupo, adaptaciones individuales y equilibrio semanal

**Estado:** diseño **no implementado**. Decisiones D1-D12 **congeladas y aprobadas expresamente por el propietario**; pendiente solo de autorización para iniciar el ciclo SDD de 4A.
**Base:** rama `feat/crossfit-weekly-programming-stage-2`, SHA `51f9c9a`. Etapas 1, 2 y 3 aprobadas técnicamente; commits locales sin push.
**Referencias:** Issue #2 (plan maestro), Issue #4 (Etapa 2), `docs/ETAPA3_DISENO.md`, `docs/ATLAS_MUSCULAR_REPORT.md`, `firestore.rules`, `src/services/crossfit/groups/`, `src/services/crossfit/resultForm.ts`, `src/services/storage/db.ts`, `src/services/firebase/sync.ts`, `src/services/sync/`, `.specify/specs/008-etapa3-resultados-grupales/`.

> Convención:
> **[ARQ]** = decisión respaldada por la arquitectura ya implementada y verificada en el repositorio.
> **[PROPUESTA]** = diseño nuevo que requiere aprobación antes de escribir spec, código o reglas.
> **[LÍMITE]** = limitación conocida y aceptada con las decisiones ya congeladas.
> **[CONGELADO Dn]** = decisión resuelta expresamente por el propietario (§16); ya no está sujeta a aprobación.

**Regla de trabajo:** este documento es solo análisis y diseño. No modifica código, servicios, componentes, reglas desplegadas, modelos, Dexie, índices, specs, Issues ni PR. No inicia el ciclo de implementación. Las reglas se cargan en Firebase Emulator y se versionan en commits locales (D10); no se publican en producción ni se despliega sin autorización expresa posterior.

---

## 1. Objetivos y límites de la Etapa 4

### 1.1 Objetivos

1. Permitir **co-entrenadores explícitos, por grupo y revocables**, sin romper la propiedad única ni transferir el grupo.
2. Añadir **anuncios y comentarios simples** dentro del grupo, sin convertirlos en chat ni introducir push, realtime ni servicios externos.
3. Permitir **adaptaciones individuales** como capa privada del atleta, sin editar la programación publicada ni los resultados ya guardados.
4. Ofrecer un **análisis determinista del equilibrio semanal** a partir de datos que ya existen: programación publicada, resultados, asistencia, snapshots y adaptaciones aceptadas.
5. Mantener intactas las garantías de privacidad, offline y aislamiento por grupo de las Etapas 1-3.

### 1.2 Límites explícitos

- **No se hace**: transferencia de propiedad, promoción automática, roles heredados de otro grupo, directorio público, rankings, comparación de atletas ni exposición de notas/RPE.
- **No se hace**: chat en tiempo real, reacciones, menciones, adjuntos, leídos/recibidos, notificaciones push, listeners en vivo ni integraciones externas.
- **No se hace**: IA por defecto, estimaciones presentadas como mediciones, conversiones arbitrarias de tiempo a kg, juicios fisiológicos ni diagnósticos.
- **No se modifica** la programación compartida publicada, una versión inmutable, un snapshot ejecutado ni un resultado ya registrado.
- **No se expone** una adaptación a otros atletas del grupo de forma automática.
- **No se toca** Dexie v29, las cinco tablas CrossFit, `users/{uid}/{tabla}` como store compartido, onboarding, perfiles ni el flujo individual `CrossFit → WOD`.
- **No se crea** `firestore.indexes.json`; las consultas propuestas evitan índices compuestos.
- **No se publican** reglas en producción, no se hace push, merge de PR #5, deploy ni escritura en producción. Las reglas sí se cargan en Firebase Emulator y se versionan en commits locales (D10).

### 1.3 Supuesto de partida

**[ARQ]** La Etapa 3 terminó con el contrato `outbox → espejo Dexie → Firestore → reconciliación → borrado`, `operationId` inmutable, conflictos explícitos sin LWW, `notes`/`rpe` fuera de `cfGroups`, colas por UID y `ACCOUNT_DELETE_ONLY_PREFIXES` con cuatro prefijos grupales. Cualquier diseño nuevo debe apoyarse en ese contrato, no reemplazarlo.

**[CONGELADO]** El propietario resolvió D1-D12 (§16). Las condiciones aprobadas se aplican en todas las secciones; no hay alternativas abiertas ni decisiones de producto pendientes antes de 4A.

---

## 2. Auditoría del estado actual

### 2.1 Dominios existentes

| Dominio | Ubicación exacta | Autorización actual | Observación |
|---|---|---|---|
| Grupo | `cfGroups/{groupId}` | `isGroupOwner` / `isGroupMember` | `ownerId`, `memberIds`, `memberNames`. No hay campo `role`. |
| Solicitudes | `cfGroups/{g}/requests/{uid}` | Solicitante ve la suya; dueño revisa | Alta de miembro atómica con `get`/`getAfter`. |
| Invitaciones | `cfInvites/{token}` | Token de 64 hex; crea/revoca el dueño | El token solo autoriza a **solicitar**. |
| Borrador semanal | `cfGroups/{g}/weekDrafts/{weekStart}` | Solo `isGroupOwner` | 7 días; privado incluso para miembros. |
| Puntero semanal | `cfGroups/{g}/programWeeks/{weekStart}` | Miembros leen; dueño escribe | `currentVersionId`, `currentVersionNumber`, `publishedBy`. |
| Versión publicada | `.../programWeeks/{w}/versions/{versionId}` | Miembro solo la vigente; dueño todas | Inmutable: `update`/`delete: false`. |
| Resultado grupal | `cfGroups/{g}/results/{resultId}` | Dueño lee todos; atleta solo `athleteId == uid` | `revision`, `operationId`, sin `notes`/`rpe`. |
| Detalle del resultado | `cfGroups/{g}/resultDetails/{resultId}` | Dueño; atleta el suyo; `list: false` | Snapshot inmutable, ≤100 KB. |
| Asistencia | `cfGroups/{g}/attendance/{athleteId}__{date}` | Solo dueño | `update: false`; `delete` permitido al dueño. |
| Historial personal | Dexie `cfResults` → `users/{uid}/cfResults` | Solo el UID dueño | v29, append-only salvo ids `gr__`. |
| Cola grupal | `althea:cfGroupOutbox:v1:{uid}:{resultId}` | Namespace por UID | 50 entradas / 1 MB, sin TTL. |
| Feedback (modelo de hilo) | `feedbackThreads/{id}/messages/{id}` | Autor + admin/owner | Referencia útil para comunicación por autor y flags. |

Esta tabla describe la autorización **de partida** antes de Etapa 4. Con D1/D2 congelados, la ampliación al coach vigente (`isGroupStaff`) queda definida en §8 y §9.5, incluido `publishedBy` = autor real.

### 2.2 Piezas reutilizables verificadas

| Pieza | Archivo | Uso en Etapa 4 |
|---|---|---|
| `groupRoleFor`, `canRemoveMember`, `memberLabel` | `src/services/crossfit/groups/groupAccess.ts` | Base del rol efectivo; el nuevo rol debe sumarse **sin cambiar** el significado de `owner`/`member`. |
| `isGroupOwner`, `isGroupMember`, `memberAdditionsApproved` | `firestore.rules:156-211` | Autoridad de pertenencia; cualquier rol nuevo debe apoyarse en ella. |
| `runTransaction` de publicación | `programmingService.ts:296-353` | Patrón de escritura atómica puntero + versión; no se reescribe. |
| `versionPath`, `getAfter` | `firestore.rules:379-463` | Verificar versión citada por una adaptación sin abrirla a todos. |
| `resultIdOk`, `resultPath` | `firestore.rules:472-483` | Evitar adaptaciones sobre resultados ya existentes. |
| `complianceSummary`, `participationState`, `isCountableDay` | `resultTypes.ts:90-115` | Base del análisis ejecutado; `rest`/`recovery` fuera del denominador. |
| `buildResultPayload`, `buildResultDetail`, `stripUndefined` | `resultPayload.ts` | Lista blanca y serialización; patrón para los nuevos payloads. |
| `resultOutbox` / `groupResultFlow` | `resultOutbox.ts`, `groupResultFlow.ts` | Cola por UID, `operationId`, backoff, `blocked`/`conflict`, confirmación antes de borrar. |
| `weekCache`, `executionPin` | `weekCache.ts`, `executionPin.ts` | Caché de semana y fijado de versión/snapshot para ejecución con adaptación aceptada. |
| `muscleAttribution`, `muscleContributions`, `atlasQuery` | `src/services/training/*`, `src/components/progress/*` | Agregación muscular real; solo si el movimiento resuelve a región conocida. |
| `cfStats` | `src/services/crossfit/cfStats.ts` | Volumen semanal, distribución, movimientos, RPE individual; **no** se expone al grupo. |
| `CF_MOVEMENTS` / `cfMovementCatalog` | `src/services/crossfit/cfMovementCatalog.ts` | `pattern` y `muscles` por movimiento canónico: inferencia declarada, no medición. |
| `accountWipe` | `src/services/storage/accountWipe.ts` | Nuevos prefijos locales solo con sufijo `:{uid}`, y solo al eliminar definitivamente la cuenta; `isGroupKeyOf` valida `u1`/`u10` (D8). |

### 2.3 Hallazgos que condicionan el diseño

1. **[ARQ] El rol hoy es derivado, no persistido.** `CfGroupRole = 'owner' | 'member'` se calcula comparando `ownerId` y `memberIds` (`types.ts:13`, `groupAccess.ts:4-8`). Un tercer rol necesita persistencia propia; meterlo en `memberIds` lo confundiría con pertenencia y rompería `memberAdditionsApproved`.
2. **[ARQ] `cfGroup` tiene lista blanca estricta.** `allow update` restringe `affectedKeys` a `name`, `description`, `schedule`, `memberIds`, `memberNames`, `updatedAt` (`firestore.rules:250-252`). Añadir `coachIds` al documento exigiría tocar creación y actualización; una subcolección `coaches/{uid}` es el cambio más pequeño.
3. **[ARQ] Las reglas son la autoridad.** La UI ya comprueba roles, pero `CrossfitGrupoResultados.tsx` solo distingue `ownerId`; un co-entrenador sería tratado como atleta si no se amplía el helper en cliente **y** en reglas.
4. **[ARQ] No hay Firestore Persistence.** El caché de Firestore es en memoria; offline real vive en `localStorage` con namespace por UID. Los datos compartidos nuevos necesitan la misma disciplina si se quiere escritura offline.
5. **[ARQ] `users/{uid}/{document=**}` es privado por diseño** (`firestore.rules:612-614`). Escribir anuncios o adaptaciones ahí exigiría fan-out a cuentas ajenas (denegado) y mezclaría backup personal con datos compartidos.
6. **[ARQ] Los snapshots son autocontenidos.** `resultDetails.snapshot` congela día, bloque y WOD ejecutado; permite analizar lo ejecutado sin releer versiones antiguas.
7. **[ARQ] No existen categorías fisiológicas nuevas.** Hay `block.type`, `dayKind`, `modality G/M/W`, `format`, `movement.pattern` y reseñas de músculo, pero no hay campo de “empuje/tracción/pierna”, ni objetivo de series por músculo, ni RPE por movimiento, ni kg/semana comparables entre CF y gimnasio.
8. **[ARQ] `atlasPolicy` tiene bandas pero no objetivo conectado a la rutina.** Usarlas como “equilibrio” sería presentar una estimación como medición.
9. **[ARQ] No hay `firestore.indexes.json`.** Las queries actuales son de igualdad y filtran en memoria cuando hace falta; las nuevas deben evitar índices compuestos o demostrarlos en emulador.
10. **[ARQ] El borrado de cuenta ya distingue cola grupal.** `ACCOUNT_DELETE_ONLY_PREFIXES` incluye los cuatro prefijos actuales y `isGroupKeyOf` evita borrar la clave de otro UID (`u1` vs `u10`).

### 2.4 Invariantes que no deben romperse

- Dexie sigue en **v29**; nada de tablas nuevas ni migraciones.
- Un grupo tiene **un solo propietario** y el propietario siempre está en `memberIds`.
- Pertenencia por grupo: ser dueño/co-entrenador en A no concede nada en B.
- `weekStart` es lunes local `YYYY-MM-DD`; `programDate` se deriva de `weekStart + dayIndex`, nunca del reloj del dispositivo.
- Versiones publicadas, snapshots y resultados son inmutables salvo la revisión controlada del propio resultado.
- `notes` y `rpe` nunca aparecen en documentos de `cfGroups`, anuncios, comentarios ni adaptaciones.
- Colas `localStorage` con UID en la clave; ninguna operación de otro UID se envía con la sesión actual.
- Sin ranking, sin exposición automática de resultados ajenos a atletas, sin push y sin realtime.

---

## 3. Diseño — Co-entrenadores

### 3.1 Decisión base

**[CONGELADO D1]** Se añade un tercer rol **`coach`** como capacidad aditiva sobre `member`, nunca como reemplazo de `owner` ni como estado de pertenencia.

- El propietario **sigue siendo único** y no puede transferirse, automática ni manualmente, en esta Etapa.
- Un co-entrenador **debe ser miembro aprobado primero**; el documento de rol no lo añade a `memberIds`.
- Alta, baja y promoción son **explícitas y por grupo**: las hace solo el propietario.
- Revocar el rol es borrar el documento `coaches/{uid}`; no borra la membresía.
- Quitar al miembro y revocar el rol son la **misma transacción**; además, el helper de rol exige pertenencia actual, así que un documento huérfano no concede nada.
- No hay promoción automática por antigüedad, asistencia, invitación ni nombre.

### 3.2 Persistencia mínima

**[PROPUESTA]** Nueva subcolección:

```text
cfGroups/{groupId}/coaches/{uid}
{
  uid: string,           // identifica al co-entrenador
  groupId: string,       // coincide con la ruta
  addedBy: string,       // propietario que lo nombra
  addedAt: string,       // ISO local
  schemaVersion: 1
}
```

**Por qué no un campo en `cfGroups`:** la lista blanca actual rechazaría `coachIds`; una subcolección mantiene el documento del grupo intacto, permite revocar con un `delete` y hace que el permiso se evalúe por path y por grupo. El nombre visible se resuelve desde `memberNames[uid]`, sin duplicarlo.

### 3.3 Helper propuesto

```js
function coachPath(groupId, uid) {
  return /databases/$(database)/documents/cfGroups/$(groupId)/coaches/$(uid);
}

function isGroupCoach(groupId) {
  return signedIn()
    && isGroupMember(groupId)                 // pertenencia actual, no histórica
    && exists(coachPath(groupId, request.auth.uid));
}

function isGroupStaff(groupId) {
  return isGroupOwner(groupId) || isGroupCoach(groupId);
}
```

**[CONGELADO D1/D2]** `isGroupStaff` se usa en las celdas `✔*` de §8: lectura/escritura de `weekDrafts`, publicación de `programWeeks`/`versions` con `publishedBy` igual al autor real, ausencias, lectura de resultados y detalle, anuncios, propuestas de adaptación y agregados semanales. Propiedad, miembros, invitaciones y solicitudes siguen con `isGroupOwner` exclusivamente.

### 3.4 Recorrido

1. `CrossFit → Grupos → [grupo] → Entrenadores` (solo propietario).
2. Lista de miembros, sin ranking; el propietario marca/desmarca «Co-entrenador».
3. El cambio se escribe en `coaches/{uid}`; si se quita al miembro, se borra también su documento de coach en la misma operación.
4. El co-entrenador ve el grupo con las capacidades aprobadas en §8. La UI muestra una insignia «Co-entrenador» derivada del documento, nunca del nombre.
5. Al revocar, la siguiente lectura ya lo trata como atleta: no hay caché persistente de rol fuera de la sesión.

### 3.5 Reglas de negocio

- El propietario no puede nombrarse a sí mismo coach (ya es owner) ni a un uid que no esté en `memberIds`.
- El co-entrenador no puede nombrar, revocar ni transferir; no puede quitar miembros ni aprobar solicitudes.
- El co-entrenador no puede editar el nombre, horario, descripción ni invitaciones del grupo; propiedad, miembros e invitaciones continúan reservados al propietario (D1/D2).
- **[CONGELADO D1/D2]** Las capacidades aprobadas son publicar anuncios y programas, marcar ausencias, leer resultados y detalle, y ver agregados semanales, según §8. Cuando publica, `publishedBy` identifica al autor real (propietario o coach), nunca al propietario por defecto.

---

## 4. Diseño — Anuncios y comentarios

### 4.1 Principio

**[CONGELADO D5]** Comunicación **simple y append-only**: el propietario o un co-entrenador vigente publica un anuncio; cualquier miembro puede comentar. No hay chat, push, realtime, reacciones, adjuntos, edición ni borrado en esta Etapa.

- Una edición o moderación futura se diseñaría como subetapa posterior; no se asume aquí.
- El autor no se denormaliza: se resuelve desde `memberNames[authorId]` del grupo. Si el autor causa baja, la UI muestra **«Exmiembro»** y conserva el `authorId` interno; no se escribe `authorName` (D5).

### 4.2 Modelo

```text
cfGroups/{groupId}/announcements/{announcementId}
{
  id, groupId, authorId, text, createdAt, operationId, schemaVersion
}
// text: 1..1000 caracteres; authorId == uid; id = an_[0-9a-f]{32}

cfGroups/{groupId}/announcements/{announcementId}/comments/{commentId}
{
  id, groupId, announcementId, authorId, text, createdAt, operationId, schemaVersion
}
// text: 1..500 caracteres; id = co_[0-9a-f]{32}
```

- `createdAt` es `string` ISO para consistencia con el resto del módulo; la ordenación se hace por ese campo en cliente o con `orderBy('createdAt')` si el emulador confirma que no requiere índice compuesto.
- `authorId` es inmutable y coincide con el UID autenticado en `create`.
- **Etiqueta de autor (D5):** la UI calcula `memberNames[authorId] ?? 'Exmiembro'`; el valor «Exmiembro» es solo de presentación, no se persiste, y `authorId` nunca se reescribe ni se elimina.
- `update` y `delete`: `false` para ambos documentos. Esto elimina conflictos de edición y moderación, y mantiene el historial auditable.

### 4.3 Recorrido

1. `Grupos → [grupo] → Tablón`. Lista de anuncios con autor resuelto y fecha local, actualización manual.
2. «Nuevo anuncio» está disponible para el propietario y el co-entrenador vigente (`isGroupStaff`, D1/D2/D5). Cualquier miembro ve «Comentar».
3. Guardar con red crea el documento; sin conexión encola la operación (§10) y muestra `Pendiente de envío`.
4. No hay contador global de no leídos, ni badge push, ni apertura automática del tablón al entrar.

### 4.4 Límites aceptados

- **[LÍMITE]** Un mensaje mal publicado no se puede corregir; se publica una corrección. Cualquier moderación futura se habilitaría como subetapa aparte.
- **[LÍMITE]** Un grupo muy activo crece sin purga; la vista carga las últimas N entradas con `limit`, sin listeners.
- **[LÍMITE]** No hay notificación: el miembro debe abrir el tablón. Es una decisión consciente para no introducir push.

---

## 5. Diseño — Adaptaciones individuales

### 5.1 Principio

**[CONGELADO D3]** Una adaptación es una **capa privada de ejecución**, no una edición del plan.

- Nunca modifica `weekDrafts`, `programWeeks`, `versions`, `resultDetails` ni `results`.
- Nunca cambia un resultado ya guardado: solo se puede proponer/aceptar mientras **no exista resultado** para ese `athleteId + programDate + blockId`.
- No se aplica automáticamente: el atleta ve una tarjeta explícita y decide «Usar adaptación» al ejecutar.
- Otros atletas no pueden leerla: la ACL es por atleta, autor y propietario, nunca por pertenencia simple.
- **[CONGELADO D11]** Se conserva el contrato de Etapa 3: repetir un bloque corrige el resultado existente, sin intentos independientes ni historial paralelo.

### 5.2 Identidad y documento

```text
adaptationId = ad__{groupId}__{athleteId}__{weekStart}__{blockId}

cfGroups/{groupId}/adaptations/{adaptationId}
{
  adaptationId, groupId, athleteId,
  weekStart, programDate, dayIndex, blockId,
  versionId, versionNumber,
  changes: [
    { kind: 'movement'|'load'|'reps'|'rounds'|'duration'|'pattern'|'skip',
      before: string|number|null, after: string|number|null }
  ],
  reason?: string,          // ≤300, privado para atleta + staff autor/propietario
  status: 'proposed'|'accepted'|'declined'|'withdrawn',
  createdBy, revision, operationId,
  createdAt, updatedAt, schemaVersion
}
```

- `ad__`, 5 partes con `__`, mismas reglas de lista blanca que `resultId`. `blockId` es el del bloque planificado o `'session'`.
- `versionId`/`versionNumber` citan la **versión publicada vigente**; la regla verifica que exista con `versionPath`.
- `changes.before` se copia del snapshot planificado; `after` es texto/número explícito. No se calcula automáticamente desde Dexie ni desde el histórico.
- `reason` es texto libre opcional; no puede llamarse `notes` ni `rpe` y no viaja a ningún resultado.
- Un documento por objetivo: no hay dos adaptaciones activas para el mismo `weekStart + blockId`.

### 5.3 Ciclo de estado

| Estado | Quién lo escribe | Transiciones permitidas |
|---|---|---|
| `proposed` | Propietario o coach vigente (`createdBy`) | `accepted` / `declined` por el atleta; el autor/propietario puede revisar `changes`/`reason` manteniéndolo `proposed`, o pasar a `withdrawn`, siempre sin resultado |
| `accepted` | Atleta | Si el autor/propietario modifica `changes` o `reason`, **vuelve obligatoriamente a `proposed`** y el atleta debe re-aceptar; solo mientras no exista resultado |
| `declined` | Atleta | Puede volver a `proposed` por el autor/propietario |
| `withdrawn` | Autor/propietario | Puede volver a `proposed` por el autor/propietario |

- **[CONGELADO D3]** Una adaptación `accepted` nunca puede permanecer `accepted` tras una edición del staff: la transición es `accepted → proposed` y requiere nueva aceptación del atleta.
- `revision` sube de uno en uno y `operationId` es nuevo en cada transición, igual que en resultados.
- Después de crear el resultado, la adaptación queda solo como registro de lo que se propuso/aceptó; no se puede reabrir ni reescribir.
- `delete: false`: conservar auditoría es más barato que diseñar borrado seguro (D3).

### 5.4 Ejecución con adaptación

1. Al abrir el día, se lee la versión vigente y se fija con `executionPin`, como en Etapa 3.
2. **[CONGELADO D4]** Antes de ofrecer el overlay se comprueba que el `versionId` de la adaptación `accepted` **coincide exactamente** con la versión fijada. Si no coincide, la adaptación no es válida para esa ejecución.
3. Si existe adaptación `accepted` válida para el atleta, se muestra una tarjeta explícita: «El entrenador propuso: … / Antes: … / Después: … / Motivo: …», con botón «Usar adaptación».
4. El fijado local guarda `adaptationId`, pero el documento de resultado **no gana campos nuevos**: sigue con `versionId`, `blockId` y marcador originales (D12).
5. Guardar sigue siendo el flujo `queueGroupResult` de Etapa 3; la adaptación no se escribe en el espejo `cfResults` ni en `users/{uid}`.
6. **[CONGELADO D4]** Si no hay red, solo se aplica la adaptación si la semana y una adaptación válida estaban en caché; sin adaptación válida en caché, se ejecuta el plan publicado y se avisa.

**[CONGELADO D12]** No se guarda `adaptationId` en `results` ni en `resultDetails`; queda solo en `executionPin` local. El panel no afirma que el resultado demuestra el uso de una adaptación: la relación entre adaptación y ejecución es indirecta, no trazabilidad confirmada.

### 5.5 Visibilidad

| Lectura | Resultado |
|---|---|
| Atleta dueño | Ve sus adaptaciones y su estado. |
| Coach autor vigente | Ve las que creó, aunque después sea `declined`/`withdrawn`. |
| Propietario | Ve todas las del grupo. |
| Coach vigente que no es autor | No ve adaptaciones de otros atletas. |
| Otro atleta | `403`, aunque sea miembro. |
| Usuario de otro grupo | `403`. |

**[CONGELADO D3]** La ACL exige coach vigente: si se revoca el rol, deja de ver incluso las adaptaciones que creó. `isGroupCoach` comprueba pertenencia actual y existencia del documento `coaches/{uid}`.

---

## 6. Diseño — Análisis del equilibrio semanal

### 6.1 Principio

**[CONGELADO D6]** El análisis es **determinista y honesto**: cuenta lo que está escrito, separa planificado / ejecutado / adaptado y muestra **«Sin dato»** cuando un dato no existe. No emite score, ranking, veredicto de equilibrio fisiológico ni usa IA.

### 6.2 Fuentes y qué significa cada una

| Capa | Fuente | Qué se puede afirmar | Qué no se puede afirmar |
|---|---|---|---|
| Planificado | `programWeeks/{w}` + versión vigente | Días `session`/`rest`/`recovery`; bloques por `type`; WOD por `format`, `modalities`, `durationSec`, `timeCapSec`, `rounds`, movimientos con `reps`, `loadKg`, `distanceM`. | “Fue equilibrado”, carga real en kg por semana, RPE previo. |
| Ejecutado | `results` + `resultDetails.snapshot` | Marcador, estado `completed`/`partial`, nivel, versión fijada, WOD ejecutado. | Reps/carga ejecutadas por movimiento, RPE por movimiento. |
| Asistencia | `attendance` | `Registró` / `No asistió` / `Sin registro`, con `participationState`. | Motivo de la ausencia. |
| Adaptado | `adaptations` con `status == 'accepted'` | Cambio estructural propuesto y aceptado para ese bloque. | Que se ejecutó exactamente (eso solo lo dice el marcador registrado). |

### 6.3 Métricas permitidas

1. **Días**: conteo de `session`, `rest`, `recovery` y cumplimiento sobre días de sesión (`complianceSummary`).
2. **Bloques**: conteo por `CfBlockType` (`warmup`, `mobility`, `skill`, `strength`, `wod`, `cooldown`) del plan y del snapshot ejecutado.
3. **Modalidad CrossFit**: conteo de `G`, `M`, `W` desde `wod.modalities`, con `modalitiesManual` respetado si existe.
4. **Formatos y volumen temporal**: `AMRAP`/`FOR_TIME`/…, `durationSec`, `timeCapSec`, `rounds` y distancia cuando estén escritos. Nunca se convierte tiempo en kg.
5. **Cobertura de patrón (D6)**: porcentaje de movimientos cuyo `exerciseId`/nombre resuelve a `pattern` en `CF_MOVEMENTS`/`muscleAttribution`; se etiqueta como **inferencia por catálogo**, no medición. Los no resueltos se muestran como `Sin patrón`.
6. **Cobertura muscular**: solo regiones que resuelvan con `muscleAttribution` + `buildRegionContributions`, conservando `volumeMeasuredKg`, `volumeEstimatedKg` y `exposure` separados como ya hace el atlas.
7. **Adaptaciones**: conteo de `accepted`, `proposed`, `declined` y `withdrawn` por atleta/semana; solo `accepted` entra en la capa “adaptado”.

### 6.4 Métricas prohibidas por defecto

- Ranking ni orden por rendimiento; la lista sigue alfabética como en Etapa 3.
- “Puntos de equilibrio”, semáforo de musculatura ni recomendación automática.
- Comparar atletas entre sí ni exponer cargas/tiempos ajenos a otros atletas.
- Usar `rpe` o `notes` personales para el panel grupal.
- Llamar a IA, Worker, Cloudflare ni servicio externo.
- Rellenar huecos con 0 falso: si no hay dato, se muestra **`Sin dato`** con el motivo (`movimiento no catalogado`, `sin snapshot`, `sin resultado`).
- **[CONGELADO D9]** No se incorpora metadata de equilibrio fisiológico en Etapa 4; se difiere a un diseño futuro. No hay objetivo de series por músculo, categorías propioceptivas ni bandas convertidas en meta.

### 6.5 Superficies

| Usuario | Ve | No ve |
|---|---|---|
| Propietario / coach vigente (D2) | Agregados del grupo por semana: días, bloques, modalidades, cobertura, cumplimiento. Sin nombres ordenados por rendimiento. | `notes`, `rpe`, adaptaciones de atletas donde no sea autor/propietario, detalle privado. |
| Atleta | Su propia semana: plan, su ejecución, sus adaptaciones aceptadas. | Datos de otros atletas. |
| Otro grupo / anónimo | Nada. | Todo. |

**[CONGELADO D12]** El panel presenta planificado, adaptado y ejecutado como capas separadas. **No afirma que un resultado demuestra el uso de una adaptación**: al no existir `adaptationId` en `results`/`resultDetails`, la relación es indirecta y se muestra como tal.

**[LÍMITE]** El panel es de lectura y actualización manual, sin listeners. La Etapa 3 ya fijó ese criterio para el panel de resultados y no se cambia aquí.

---

## 7. Modelo de datos propuesto

### 7.1 Colecciones nuevas (todas bajo `cfGroups/{groupId}`)

| Ruta | Alta | Escritura posterior | Borrado | Visibilidad |
|---|---|---|---|---|
| `coaches/{uid}` | Propietario | Solo propietario (no hay update útil) | Propietario | Miembros del grupo |
| `announcements/{announcementId}` | Propietario o coach vigente (`isGroupStaff`, D1/D2/D5) | `false` | `false` | Miembros del grupo |
| `announcements/{a}/comments/{commentId}` | Miembro del grupo | `false` | `false` | Miembros del grupo |
| `adaptations/{adaptationId}` | Propietario o coach vigente (`isGroupStaff`, D3) | Atleta (estado) / autor/propietario (revisar); si se edita una aceptada, vuelve a `proposed` | `false` | Atleta, propietario, coach autor vigente |

### 7.2 Identificadores

| Tipo | Formato | Motivo |
|---|---|---|
| Coach | `uid` directo | Una sola entrada por cuenta; coincide con la ruta y con `memberNames`. |
| Anuncio | `an_[0-9a-f]{32}` | Generado en cliente una sola vez; válido en regex de reglas. |
| Comentario | `co_[0-9a-f]{32}` | Igual que anuncio; anidado bajo su anuncio. |
| Adaptación | `ad__{groupId}__{athleteId}__{weekStart}__{blockId}` | Una sola adaptación por objetivo; permite `get` directo y evita índices. |
| Operación | `op_[A-Za-z0-9_-]{8,64}` | Mismo contrato que Etapa 3; reintentos no cambian el contenido. |

### 7.3 Estado local nuevo

**[CONGELADO D7]** Cola genérica de escritura grupal, separada de la cola de resultados:

```text
althea:cfGroupWrite:v1:{uid}:index
althea:cfGroupWrite:v1:{uid}:{kind}:{operationId}
// kind = announcement | comment | adaptation
```

- Entrada con `v`, `uid`, `groupId`, `kind`, `operationId`, `docId`, `payload`, `baseRevision` (solo adaptación), `state`, `attempts`, `nextAttemptAt`, `lastError`, `conflict`, `createdAt`, `updatedAt`.
- Mismo `operationId` inmutable, mismos estados y mismo backoff que `resultOutbox`; sin TTL.
- Para anuncios/comentarios solo existe `create`; para adaptaciones existe `upsert` con revisión.
- **[CONGELADO D7]** Cuota **independiente** para `cfGroupWrite`: máximo inicial **50 operaciones y 1 MB por UID**. Al alcanzar cualquiera de los dos límites se **rechazan nuevas operaciones sin eliminar las pendientes**. La cola de resultados de Etapa 3 conserva su propia cuota 50/1 MB; no se comparten ni se extrae un helper que las fusione.
- **[CONGELADO D8]** Añadir `althea:cfGroupWrite:v1:` a `ACCOUNT_DELETE_ONLY_PREFIXES`; el prefijo se limpia **únicamente al eliminar definitivamente la cuenta correspondiente**, no al cambiar de UID. `isGroupKeyOf` valida el aislamiento `u1`/`u10`.

### 7.4 Lo que no se escribe

- `users/{uid}/{tabla}` como destino compartido.
- Dexie v29 ni tablas nuevas.
- `notes`, `rpe`, `authorName` denormalizado (la etiqueta «Exmiembro» se deriva en UI, D5) ni marcadores de otros atletas en los documentos nuevos.
- `firestore.indexes.json` sin fallo demostrado en emulador; las reglas se prueban en emulador y se versionan localmente (D10).
- Resultados, snapshots ni versiones existentes.

---

## 8. Matriz de permisos

**Leyenda:** `✔` = permitido hoy; `✔*` = capacidad **aprobada** del co-entrenador (D1/D2, congelada); `✘` = denegado; `—` = no aplica. Co-entrenador = miembro + documento en `coaches/{uid}` vigente.

| Acción | Propietario | Co-entrenador | Atleta miembro | Miembro de otro grupo | Anónimo |
|---|---|---|---|---|---|
| Leer datos del grupo | ✔ | ✔ | ✔ | ✘ | ✘ |
| Listar mis grupos (`array-contains`) | ✔ | ✔ | ✔ | ✘ | ✘ |
| Editar nombre / horario / descripción | ✔ | ✘ | ✘ | ✘ | ✘ |
| Crear invitación / revocarla | ✔ | ✘ | ✘ | ✘ | ✘ |
| Aprobar / rechazar solicitud | ✔ | ✘ | ✘ | ✘ | ✘ |
| Añadir / quitar miembro | ✔ | ✘ | ✘ | ✘ | ✘ |
| Nombrar / revocar co-entrenador | ✔ | ✘ | ✘ | ✘ | ✘ |
| Transferir propiedad | ✘ | ✘ | ✘ | ✘ | ✘ |
| Leer `weekDrafts` | ✔ | ✔* | ✘ | ✘ | ✘ |
| Editar / publicar borrador | ✔ | ✔* | ✘ | ✘ | ✘ |
| Copiar semana a borrador | ✔ | ✔* | ✘ | ✘ | ✘ |
| Leer versión vigente | ✔ | ✔ | ✔ | ✘ | ✘ |
| Leer versión no vigente | ✔ | ✔* | ✘ | ✘ | ✘ |
| Crear / corregir resultado propio | ✘ | ✘ (no escribe por otros) | ✔ | ✘ | ✘ |
| Leer resultado propio | ✔ | ✔* | ✔ | ✘ | ✘ |
| Listar todos los resultados del grupo | ✔ | ✔* | ✘ (solo `athleteId == uid`) | ✘ | ✘ |
| Leer detalle/snapshot ajeno | ✔ | ✔* | ✘ (solo el suyo) | ✘ | ✘ |
| Editar resultado ajeno | ✘ | ✘ | ✘ | ✘ | ✘ |
| Borrar resultado | ✘ | ✘ | ✘ | ✘ | ✘ |
| Marcar / quitar ausencia | ✔ | ✔* | ✘ | ✘ | ✘ |
| Publicar anuncio | ✔ | ✔* | ✘ | ✘ | ✘ |
| Leer anuncios y comentarios | ✔ | ✔ | ✔ | ✘ | ✘ |
| Comentar anuncio | ✔ | ✔ | ✔ | ✘ | ✘ |
| Editar / borrar anuncio o comentario | ✘ | ✘ | ✘ | ✘ | ✘ |
| Proponer adaptación | ✔ | ✔* | ✘ | ✘ | ✘ |
| Revisar / retirar propia propuesta | ✔ | ✔* (si es autor) | ✘ | ✘ | ✘ |
| Aceptar / rechazar adaptación propia | ✘ (solo atleta) | ✘ (salvo que sea el atleta) | ✔ | ✘ | ✘ |
| Leer adaptación propia | ✔ | ✔ (si es autor) | ✔ | ✘ | ✘ |
| Listar adaptaciones ajenas | ✔ | ✘ (salvo las creadas por sí mismo) | ✘ | ✘ | ✘ |
| Usar adaptación en ejecución | ✘ | ✘ | ✔ (solo `accepted`) | ✘ | ✘ |
| Ver equilibrio agregado del grupo | ✔ | ✔* | ✘ | ✘ | ✘ |
| Ver equilibrio personal | ✔ (propio) | ✔ (propio) | ✔ (propio) | ✘ | ✘ |
| Ver notas / RPE de otro | ✘ | ✘ | ✘ | ✘ | ✘ |
| Ranking de atletas | ✘ | ✘ | ✘ | ✘ | ✘ |

**Multi-grupo:** todo se evalúa por `groupId`. Ser propietario o coach en A no concede nada en B; un documento `coaches/{uid}` de A no autoriza B.

**[CONGELADO D3]** Toda modificación del staff sobre una adaptación `accepted` la devuelve a `proposed` y exige re-aceptación del atleta; nunca queda `accepted` editada sin consentimiento renovado.

**D1/D2 aprobados:** las celdas `✔*` están vigentes. Publicar anuncios y programas corresponde al propietario o coach, con `publishedBy` igual al autor real; propiedad, miembros e invitaciones permanecen exclusivos del propietario (D1/D2/D5).

---

## 9. Reglas Firestore propuestas (**no publicadas**)

### 9.1 Helpers nuevos

```js
function coachPath(groupId, uid) {
  return /databases/$(database)/documents/cfGroups/$(groupId)/coaches/$(uid);
}
function isGroupCoach(groupId) {
  return signedIn()
    && isGroupMember(groupId)
    && exists(coachPath(groupId, request.auth.uid));
}
function isGroupStaff(groupId) {
  return isGroupOwner(groupId) || isGroupCoach(groupId);
}

function announcementPath(groupId, announcementId) {
  return /databases/$(database)/documents/cfGroups/$(groupId)/announcements/$(announcementId);
}
function adaptationPath(groupId, adaptationId) {
  return /databases/$(database)/documents/cfGroups/$(groupId)/adaptations/$(adaptationId);
}

function resultIdOf(groupId, athleteId, programDate, blockId) {
  return 'gr__' + groupId + '__' + athleteId + '__' + programDate + '__' + blockId;
}
function adaptationIdOf(groupId, athleteId, weekStart, blockId) {
  return 'ad__' + groupId + '__' + athleteId + '__' + weekStart + '__' + blockId;
}
```

### 9.2 Co-entrenadores

```js
match /coaches/{coachUid} {
  allow get, list: if isGroupMember(groupId);
  allow create: if isGroupOwner(groupId)
    && coachUid == request.resource.data.uid
    && request.resource.data.groupId == groupId
    && request.resource.data.addedBy == request.auth.uid
    && coachUid != request.resource.data.addedBy
    && coachUid in groupData(groupId).memberIds
    && request.resource.data.keys().hasOnly([
         'uid', 'groupId', 'addedBy', 'addedAt', 'schemaVersion'
       ])
    && request.resource.data.schemaVersion == 1;
  allow update: if false;
  allow delete: if isGroupOwner(groupId);
}
```

**[CONGELADO D1]** Modificación mínima al `allow update` de `cfGroups/{groupId}`: exigir que, si se quita un uid de `memberIds`, su documento `coaches/{uid}` no exista después (`!existsAfter(coachPath(...))`). Esto evita privilegios huérfanos incluso si el helper ya exige pertenencia.

### 9.3 Anuncios y comentarios

```js
match /announcements/{announcementId} {
  allow get, list: if isGroupMember(groupId);
  allow create: if isGroupStaff(groupId)
    && announcementId.matches('^an_[0-9a-f]{32}$')
    && request.resource.data.keys().hasOnly([
         'id', 'groupId', 'authorId', 'text', 'createdAt', 'operationId', 'schemaVersion'
       ])
    && request.resource.data.id == announcementId
    && request.resource.data.groupId == groupId
    && request.resource.data.authorId == request.auth.uid
    && request.resource.data.text is string
    && request.resource.data.text.size() > 0
    && request.resource.data.text.size() <= 1000
    && request.resource.data.operationId.matches('^op_[A-Za-z0-9_-]{8,64}$')
    && request.resource.data.schemaVersion == 1;
  allow update, delete: if false;

  match /comments/{commentId} {
    allow get, list: if isGroupMember(groupId);
    allow create: if isGroupMember(groupId)
      && commentId.matches('^co_[0-9a-f]{32}$')
      && exists(announcementPath(groupId, announcementId))
      && request.resource.data.keys().hasOnly([
           'id', 'groupId', 'announcementId', 'authorId', 'text',
           'createdAt', 'operationId', 'schemaVersion'
         ])
      && request.resource.data.id == commentId
      && request.resource.data.groupId == groupId
      && request.resource.data.announcementId == announcementId
      && request.resource.data.authorId == request.auth.uid
      && request.resource.data.text is string
      && request.resource.data.text.size() > 0
      && request.resource.data.text.size() <= 500
      && request.resource.data.operationId.matches('^op_[A-Za-z0-9_-]{8,64}$')
      && request.resource.data.schemaVersion == 1;
    allow update, delete: if false;
  }
}
```

**[CONGELADO D1/D2/D5]** `isGroupStaff` equivale a propietario o coach vigente, así que «Nuevo anuncio» está permitido a ambos. El `authorId` se conserva; si el autor causa baja, la UI muestra «Exmiembro» sin escribir `authorName`.

### 9.4 Adaptaciones

```js
match /adaptations/{adaptationId} {
  function ownAdaptation(a) {
    return a.athleteId == request.auth.uid;
  }
  function authoredAdaptation(a) {
    return isGroupCoach(groupId) && a.createdBy == request.auth.uid;
  }

  allow get: if isGroupMember(groupId)
    && (ownAdaptation(resource.data)
        || isGroupOwner(groupId)
        || authoredAdaptation(resource.data));

  // list: solo consultas que el servicio restringe por athleteId o createdBy.
  allow list: if isGroupMember(groupId)
    && (isGroupOwner(groupId)
        || ownAdaptation(resource.data)
        || authoredAdaptation(resource.data));

  allow create: if isGroupStaff(groupId)
    && adaptationId == adaptationIdOf(
         groupId, request.resource.data.athleteId,
         request.resource.data.weekStart, request.resource.data.blockId)
    && request.resource.data.keys().hasOnly([
         'adaptationId', 'groupId', 'athleteId', 'weekStart', 'programDate',
         'dayIndex', 'blockId', 'versionId', 'versionNumber', 'changes', 'reason',
         'status', 'createdBy', 'revision', 'operationId',
         'createdAt', 'updatedAt', 'schemaVersion'
       ])
    && request.resource.data.groupId == groupId
    && request.resource.data.athleteId in groupData(groupId).memberIds
    && request.resource.data.createdBy == request.auth.uid
    && request.resource.data.status == 'proposed'
    && request.resource.data.revision == 1
    && request.resource.data.versionNumber > 0
    && get(versionPath(groupId, request.resource.data.weekStart,
         request.resource.data.versionId)).data.versionNumber
         == request.resource.data.versionNumber
    && !exists(resultPath(groupId, resultIdOf(groupId,
         request.resource.data.athleteId, request.resource.data.programDate,
         request.resource.data.blockId)))
    && request.resource.data.changes is list
    && request.resource.data.changes.size() > 0
    && request.resource.data.changes.size() <= 10;

  allow update: if isGroupMember(groupId)
    && !exists(resultPath(groupId, resultIdOf(groupId,
         resource.data.athleteId, resource.data.programDate,
         resource.data.blockId)))
    && (
      // El atleta decide sobre su propia propuesta.
      (ownAdaptation(resource.data)
        && resource.data.status == 'proposed'
        && request.resource.data.status in ['accepted', 'declined']
        && request.resource.data.athleteId == resource.data.athleteId
        && request.resource.data.changes == resource.data.changes
        && request.resource.data.revision == resource.data.revision + 1
        && request.resource.data.operationId != resource.data.operationId
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly([
             'status', 'revision', 'operationId', 'updatedAt'
           ]))
      ||
      // El autor/propietario revisa o retira antes del resultado.
      // Si estaba accepted, editar changes/reason la devuelve a proposed y exige re-aceptación (D3).
      ((isGroupOwner(groupId) || authoredAdaptation(resource.data))
        && request.resource.data.athleteId == resource.data.athleteId
        && request.resource.data.createdBy == resource.data.createdBy
        && request.resource.data.status in ['proposed', 'withdrawn']
        && (resource.data.status != 'accepted'
            || request.resource.data.status == 'proposed')
        && request.resource.data.revision == resource.data.revision + 1
        && request.resource.data.operationId != resource.data.operationId
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly([
             'changes', 'reason', 'status', 'revision', 'operationId', 'updatedAt'
           ]))
    );
  allow delete: if false;
}
```

**Notas de diseño:** la validación profunda de `changes` (claves permitidas y tipos de `before`/`after`) vive en el servicio con lista blanca, igual que `resultPayload`; las reglas comprueban forma mínima. Las reglas no pueden hacer aritmética de fechas: que `programDate` caiga en `weekStart..+6` lo valida el servicio. **[CONGELADO D4]** El servicio comprueba además que `versionId` de la adaptación coincida con la versión fijada antes de ofrecer el overlay; un `versionId` distinto deja la adaptación fuera de esa ejecución, sin reescribir sus campos.

### 9.5 Lecturas ampliadas con D1/D2 congelados

- `results/{resultId}` y `resultDetails/{resultId}`: la rama `isGroupOwner(groupId)` pasa a `isGroupStaff(groupId)` en `get` y `list`.
- `attendance/{attendanceId}`: `get`, `list`, `create` y `delete` con `isGroupStaff(groupId)`.
- `weekDrafts/{weekStart}`: `get`, `list`, `create` y `update` con `isGroupStaff(groupId)`; `ownerId` sigue siendo el del grupo, no el del coach que edita.
- `programWeeks` y `versions`: `publishedBy == request.auth.uid` y la versión creada usa el mismo UID del puntero. **`publishedBy` identifica al autor real**, propietario o coach (D1/D2), no al propietario por defecto.
- Propiedad, `memberIds`, invitaciones y solicitudes permanecen con `isGroupOwner(groupId)` (D1/D2).

### 9.6 Consultas y presupuesto

| Consulta | Filtro | Índice |
|---|---|---|
| Anuncios | Subcolección + `orderBy('createdAt', 'desc').limit(30)` | Campo único; verificar en emulador. |
| Comentarios | Subcolección + `orderBy('createdAt').limit(50)` | Campo único; verificar en emulador. |
| Coaches del grupo | Subcolección directa | Ninguno. |
| Adaptación concreta | `getDoc(adaptations/{id})` | Ninguno. |
| Mis adaptaciones | `where('athleteId','==',uid)` | Igualdad simple. |
| Adaptaciones creadas por mí | `where('createdBy','==',uid)` | Igualdad simple. |
| Análisis semanal | Igual que Etapa 3: puntero + versión + resultados de semana + ausencias marcadas + 1 consulta de adaptaciones por atleta/semana | Sin `collectionGroup`, sin `orderBy` compuesto. |

- `isGroupStaff` cuesta como máximo `isGroupOwner` (2 accesos) más un `exists` de coach; los paths repetidos se cachean dentro de la evaluación.
- El presupuesto de 10 accesos por documento y 20 por operación múltiple **no está medido**: es estimación de diseño y debe verificarse en emulador con las reglas reales antes de dar por terminada cualquier subetapa.
- No se añade `firestore.indexes.json` sin una falla demostrada en emulador.

**[CONGELADO D10]** Estas reglas se cargan en **Firebase Emulator** y se versionan en **commits locales**; no se publican en el proyecto de producción ni se despliega sin autorización expresa posterior. El presupuesto 10/20 sigue siendo estimación hasta su verificación en emulador.

---

## 10. Estrategia offline

### 10.1 Herencia de Etapa 3

**[ARQ]** Se conservan: outbox por UID, entrada versionada, `operationId` inmutable, payload congelado, backoff 2/4/8… (tope 5 min; 15 min para `resource-exhausted`), `blocked` visible, `conflict` sin reintento automático, `resolving` solo hasta confirmar y borrado final solo tras acuse del servidor.

### 10.2 Anuncios y comentarios

- Solo `create`. El docId y el `operationId` se generan una vez; un reintento reenvía exactamente la misma entrada.
- Si el docId ya existe con el mismo `operationId`, se confirma como aplicado y se retira la entrada.
- Si existe con otro `operationId`, se marca `blocked` con error de integridad; nunca se sobrescribe.
- No hay revisiones, por lo que no hay conflictos por campo ni decisiones «conservar mí/o remoto».
- La UI muestra `Pendiente de envío`; el entrenador no ve el anuncio hasta que llegue al servidor (igual que los resultados pendientes en Etapa 3).

### 10.3 Adaptaciones

- Entrada `upsert` con `baseRevision` local, igual que un resultado.
- El servicio lee una sola vez el documento, comprueba `operationId` antes que `revision`, y aplica la transición de estado solo si coincide.
- Un cambio de revisión ajeno produce `conflict` con congelación del payload; el atleta decide, pero mientras haya conflicto no se puede usar la adaptación en ejecución.
- No hay espejo en Dexie: la adaptación no es historial personal de entrenamiento.
- **[CONGELADO D12]** `adaptationId` queda solo en `executionPin` local; no viaja en `results` ni en `resultDetails`. Si el dispositivo cambia, esa referencia local se pierde sin afectar al resultado.
- Si se revoca el rol del coach mientras su adaptación está pendiente, el envío falla con `permission-denied`: la entrada queda `blocked`, visible, y nunca se borra por el error.

### 10.4 Cola compartida y cuentas

- La cola nueva lleva UID en la clave y en la entrada; la cola de resultados sigue intacta y separada.
- Al cambiar de UID, las entradas del anterior sobreviven pero no se muestran ni se envían.
- Al eliminar cuenta, se incluye el prefijo nuevo con `isGroupKeyOf(key, prefix, uid)` para no tocar otras cuentas.
- Sin TTL: una cola huérfana queda inerte y acotada por **su cuota independiente de 50 operaciones / 1 MB por UID**. Al alcanzar el límite se rechazan nuevas operaciones sin eliminar las pendientes (D7).
- Al eliminar definitivamente una cuenta se limpia el prefijo `cfGroupWrite` solo de ese UID; al cambiar de UID las entradas sobreviven pero no se envían (D8).

### 10.5 Caché de lectura

- `weekCache` sigue siendo la única caché de programación; no se cachean borradores.
- Se puede cachear la adaptación `accepted` de la semana solo si es del UID actual y de la semana fijada.
- Anuncios y comentarios **no se cachean** para lectura offline: no hay dato seguro que mostrar como “nuevo” sin red.
- El análisis semanal se calcula con lo que haya en caché y marca `Sin dato` lo que no esté confirmado; nunca presenta una cifra descargada vieja como actual.
- Sin adaptación válida en caché (o con `versionId` distinto del fijado), la ejecución usa el plan publicado y avisa (D4).

---

## 11. Protección de datos y privacidad

| Dato | Superficie autorizada | Mecanismo |
|---|---|---|
| `notes`, `rpe` | Solo el atleta en su historial personal | Fuera de toda lista blanca nueva; prueba negativa en emulador. |
| Resultados individuales | Atleta dueño; propietario; coach vigente (D2) | Regla `athleteId == uid` para atletas; sin exposición a otros atletas. |
| Adaptaciones | Atleta, coach autor vigente, propietario | ACL dinámica por rol actual; no lista abierta a miembros. |
| Motivo de adaptación | Atleta, coach autor vigente, propietario | `reason` ≤300, sin supuestos de salud; no viaja a resultados. |
| Anuncios/comentarios | Miembros del grupo | Autor resuelto desde `memberNames`; si causa baja se muestra «Exmiembro» y se conserva `authorId`; sin email en texto. |
| Equilibrio grupal | Propietario / coach vigente (D2) | Agregados; sin nombres ordenados por rendimiento ni notas; sin afirmar que el resultado prueba el uso de una adaptación (D12). |
| Equilibrio personal | Solo el propio atleta | Mismas funciones puras sobre datos propios. |
| Colas locales | Solo el UID dueño | Prefijo + UID en clave y en entrada; borrado selectivo. |

- **[ARQ]** Ningún documento nuevo se escribe en `users/{uid}` ni en Dexie.
- **[CONGELADO D2]** El propietario y el coach vigente pueden leer resultados del grupo; los atletas siguen viendo solo los suyos. No es un efecto colateral de `memberIds`.
- **[CONGELADO D5]** «Exmiembro» es una etiqueta de presentación; `authorId` permanece inmutable y no se escribe `authorName`.
- **[LÍMITE]** No se guarda correo en anuncios, adaptaciones ni solicitudes nuevas; se reutiliza el nombre visible existente.
- Toda lista blanca nueva se valida en servicio **y** en reglas; las reglas son la última barrera.

---

## 12. Costes y rendimiento

| Superficie | Lecturas estimadas | Escritura | Observación |
|---|---|---|---|
| Tablón | 1 query de anuncios + 1 query de comentarios del anuncio abierto | 1 doc por publicación/comentario | Sin listeners; `limit` y actualización manual. |
| Entrenadores | 1 query de `coaches` + 1 lectura de grupo | 1 doc por alta/baja | Sin fan-out. |
| Adaptación del día | 1 `get` por adaptación + 1 `get` de versión al proponer | 1 doc con `revision` | Sin consulta por cada miembro. |
| Análisis semanal | Igual que Etapa 3 (~1 puntero + 1 versión + resultados de semana + ausencias) + 1 consulta de adaptaciones por atleta/semana, no un `get` por bloque | Ninguna | Objetivo heredado ~310 lecturas para 60×5; **estimación, no medición** (verificar en emulador). |
| Envío de cola | 1 transacción por entrada | 1 doc | `get` previo para `operationId`/revisión; sin doble lectura; cuota `cfGroupWrite` independiente 50/1 MB (D7). |

- No se introducen escrituras por miembro en `users/{uid}` ni listeners de Firestore.
- `get`/`exists`/`getAfter` de reglas cuentan para el límite 10/20; los paths repetidos se cachean.
- Orden en cliente cuando sea barato; `orderBy` de campo único solo si el emulador lo confirma sin índice compuesto.
- Si un grupo supera cientos de anuncios o adaptaciones, se reconsiderará paginación en una subetapa; no se diseña ahora.

---

## 13. Pruebas y criterios de aceptación

### 13.1 Unitarias (Vitest, sin red)

1. `isGroupCoach` exige pertenencia actual y documento de coach; basta revocar para perder el rol.
2. `coach` no puede transferir propiedad ni promover a otro; las funciones de rol devuelven `false`.
3. IDs de anuncio/comentario/adaptación validan formato y rechazan `..`, `__` inesperado y caracteres fuera de lista blanca.
4. Adaptación rechaza `notes`/`rpe` en cualquier campo o en `changes`.
5. `changes.before` copia valores del snapshot; `after` es explícito; no se rellena desde Dexie.
6. Transiciones de adaptación: atleta solo `accepted`/`declined` desde `proposed`; staff solo revisa/retira antes de resultado; `delete` nunca.
7. Ejecución con adaptación fija `adaptationId` localmente pero el payload de resultado no gana campos; el overlay solo se ofrece si `versionId` coincide con el fijado (D4/D12).
8. Adaptación `accepted` editada por el staff vuelve a `proposed` y exige re-aceptación del atleta (D3).
9. Cola `cfGroupWrite`: `operationId` congelado, cuota **independiente** 50/1 MB por UID, rechazo sin borrar pendientes al llenarse, backoff y `blocked` visible (D7).
10. Análisis: planificado ≠ ejecutado ≠ adaptado; `rest`/`recovery` fuera del denominador; el panel no afirma que el resultado prueba el uso de una adaptación (D12).
11. Cobertura de patrón/músculo: «Sin dato» cuando no resuelve; nunca 0 falso ni inferencia presentada como medición (D6).
12. Sin ranking ni score: la función de orden solo alfabético (D6).
13. `accountWipe`: el prefijo `cfGroupWrite` se limpia solo en borrado definitivo de `:{uid}`, nunca para `u10` cuando se pide `u1`, y no al cambiar de UID (D8).
14. Etiqueta de autor: si `authorId` no está en `memberNames`, la UI devuelve «Exmiembro» sin persistir `authorName` (D5).

### 13.2 Emulador (Auth + Firestore)

1. El propietario nombra coach; el coach lee grupo y programación; revocación inmediata.
2. El coach no puede nombrar coaches, aprobar solicitudes, quitar miembros ni cambiar datos del grupo.
3. Quitar a un miembro coach borra su documento de coach en la misma transacción; sin documento huérfano con privilegios.
4. Miembro de otro grupo y anónimo reciben `403` en todas las colecciones nuevas.
5. Anuncio: dueño/coach crea; atleta no; miembro lee; `update`/`delete` denegados.
6. Comentario: cualquier miembro crea; autor ajeno no edita; anuncio inexistente → `403`.
7. Adaptación: coach propone; atleta acepta/rechaza; otro atleta `403`; propietario lee todas.
8. Adaptación sobre resultado ya existente → `403`; no altera el resultado.
9. Adaptación con versión inexistente o de otro grupo → `403`.
10. Revisión de adaptación salta o retrocede → `403`; `operationId` nuevo obligatorio.
11. `notes`/`rpe` en cualquier payload nuevo → `403`.
12. Coach vigente lee resultados y detalle, marca ausencias y publica; atleta publicar → `403` (D1/D2/D5).
13. Límites 10/20 accesos verificados con fixture de límites; 11/21 denegados.
14. Consultas de adaptación sin filtro `athleteId`/`createdBy` denegadas cuando corresponda.
15. Adaptación `accepted` modificada por el staff queda `proposed` y no `accepted`; intentar dejarla `accepted` con `changes` distintos → `403` (D3).
16. `publishedBy` en una publicación del coach es el UID del coach y coincide con el de la versión creada (D1/D2).
17. Cuota `cfGroupWrite` llena: nueva operación rechazada, pendientes intactos; la cola de resultados conserva su cuota 50/1 MB (D7).
18. Todas estas reglas se ejecutan en Firebase Emulator; ninguna se publica en producción (D10).

### 13.3 Playwright autenticado (390×844 y 1440×900)

1. Propietario abre «Entrenadores», marca y desmarca; la insignia aparece/desaparece sin recarga completa.
2. Coach ve las capacidades aprobadas y no ve controles de propiedad.
3. Tablón: publicar anuncio, comentar, recargar y persistir; sin conexión queda `Pendiente de envío` y se envía al reconectar.
4. Sin alertas push ni listeners: la hora de actualización cambia solo al pulsar «Actualizar».
5. Adaptación: coach propone; atleta acepta; ejecutar muestra tarjeta; guardar mantiene `versionId`/`blockId` originales.
6. Otro atleta no ve la adaptación ni el resultado; sin ranking en el panel.
7. Análisis semanal: cifras coinciden con los datos sembrados; huecos muestran `Sin dato`; no aparece score, ranking, IA ni veredicto de equilibrio (D6).
8. Sin desbordamiento horizontal, botones ≥44 px, sin `pageerror` ni `console.error` inesperados.
9. Anuncio de un autor que causó baja se muestra como «Exmiembro» y conserva su `authorId` interno (D5).
10. Adaptación `accepted` editada por el coach aparece como `proposed` y solo el atleta puede volver a aceptarla (D3).
11. Sin adaptación válida en caché o con `versionId` distinto, la ejecución usa el plan publicado y muestra el aviso (D4).
12. El panel no muestra ningún texto que afirme que el resultado demuestra el uso de una adaptación (D12).

### 13.4 Criterios de cierre

- `tsc --noEmit`, `lint`, `build`, `vitest run`, `check:release`, `npm audit --audit-level=low`, suites de emulador y Playwright en verde.
- Dexie sigue en v29 y las cinco tablas CrossFit conservan su estructura.
- No hay escrituras en `users/{uid}` desde estos servicios.
- Reglas cargadas y revisadas en Firebase Emulator y versionadas en commits locales (D10); **no publicadas en producción** ni desplegadas sin autorización expresa posterior.
- Cobertura de capturas por rol y tamaño comparable a Etapas 2-3.
- Sin push, sin PR #5, sin commit de implementación sin aprobación de subetapa.

---

## 14. Propuesta de subetapas

**[PROPUESTA]** Secuencia por dependencias reales. Cada subetapa necesita su propio ciclo `spec → plan → tasks` antes de código; este documento no sustituye esos artefactos.

| Subetapa | Alcance | Depende de | Entregable verificable |
|---|---|---|---|
| **4A — Rol y ACL** | Subcolección `coaches`, helper `isGroupCoach`/`isGroupStaff`, UI de nominar/revocar, publicación con `publishedBy` = autor real, reglas y matriz completa (D1/D2). | Etapa 3 | Emulador: nombrar/revocar/remover atómico; coach sin poderes de propiedad. |
| **4B — Tablón** | Anuncios y comentarios append-only, cola `cfGroupWrite` con cuota independiente 50/1 MB, etiqueta «Exmiembro», prefijo de account wipe (D5/D7/D8). | 4A | Emulador + Playwright: publicar/comentar, offline idempotente, rechazo sin borrar pendientes, sin push. |
| **4C — Adaptaciones** | Modelo, ACL, estados con re-aceptación obligatoria, overlay con `versionId` exacto, cola con revisión y `adaptationId` solo local (D3/D4/D11/D12). | 4A + 4B (cola) | Emulador: privacidad, no retroactividad, `accepted → proposed`, ejecución con `versionId` intacto. |
| **4D — Equilibrio semanal** | Funciones puras y panel agregado/personal; separación plan/ejecutado/adaptado; cobertura «Sin dato»; sin score ni IA (D6/D9/D12). | 4A + 4C | Unitarias deterministas + Playwright sin ranking, sin IA y sin afirmación de trazabilidad. |
| **4E — Cierre** | Límites 10/20, volumen, capturas, CI, informe de aceptación y revisión de reglas en emulador. | 4A-4D | Todas las puertas verdes; reglas en emulador y commits locales, **sin publicar en producción** (D10). |

- 4B no depende de 4C; podría adelantarse si el propietario prioriza comunicación.
- 4D solo puede mostrar “adaptado” después de 4C; la parte “planificado” podría prototiparse antes, pero se mantiene junta para evitar dos paneles distintos.
- Ninguna subetapa incluye migración, Dexie v30, push, IA ni deploy.
- Cada subetapa termina en commit local revisable; sin push ni merge sin aprobación.

---

## 15. Riesgos técnicos y mitigaciones

| Riesgo | Impacto | Mitigación |
|---|---|---|
| `isGroupMember` trata al coach como atleta | El coach ve u oculta pantallas incorrectas (`CrossfitGrupoResultados.tsx`) | Helper de rol explícito en cliente y reglas; matriz de §8. |
| Documento `coaches` huérfano tras baja | Privilegio fantasma | Baja en la misma transacción + helper exige pertenencia + `existsAfter` en regla del grupo. |
| Ampliar `isGroupOwner` a `isGroupStaff` sin acotar | Co-entrenador con poderes de propietario | Solo las celdas `✔*` de §8, ya aprobadas; pruebas negativas de promoción, invitaciones y propiedad; `publishedBy` = autor real. |
| `coachIds` en `cfGroups` | Rompe `hasOnly` y migraría datos | Subcolección; cero cambios de esquema en el documento del grupo salvo la guarda de baja. |
| Escritura en `users/{uid}` | Fuga o pérdida por UID | Todas las colecciones nuevas bajo `cfGroups`; regla final `false`. |
| Colas mezcladas entre UID | Enviar datos de otro usuario | UID en clave y entrada; cuotas independientes por cola y UID; prueba `u1` vs `u10`. |
| Cuota `cfGroupWrite` agotada | Perder pendientes al aceptar nuevas operaciones | D7: rechazar la operación nueva sin eliminar las pendientes; cuota separada de resultados. |
| Autor de anuncio que causa baja | Pérdida de autoría legible | D5: etiqueta «Exmiembro» en UI, `authorId` inmutable, sin `authorName`. |
| Adaptación `accepted` editada sin consentimiento | El atleta ejecuta algo no aceptado | D3: transición forzada `accepted → proposed` y re-aceptación; regla y prueba de emulador. |
| Overlay con versión distinta a la fijada | Adaptación de otra publicación aplicada al día | D4: comparación exacta de `versionId` antes de ofrecer «Usar adaptación»; si no coincide, plan publicado con aviso. |
| Panel que presenta adaptación como hecho medido | Trazabilidad falsa | D12: capas separadas y lenguaje indirecto; sin `adaptationId` en `results`/`resultDetails`. |
| `localStorage` desalojado | Perder pendientes | Igual que Etapa 3: espejo/servidor son copia; entrada nunca se borra por error. |
| Coach revocado con entrada pendiente | `permission-denied` | `blocked` visible, sin borrado; el propietario puede reasignar o el atleta reenviar. |
| Adaptación interpretada como cambio del plan | Edición retroactiva | Capa separada, `get` de versión, prohibición si ya existe resultado, sin campos nuevos en `results`. |
| Adaptación filtrada a otros atletas | Privacidad | ACL dinámica; `list` restringido; prueba negativa en emulador. |
| `reason` usado como historial clínico | Exposición sensible | ≤300 caracteres, solo atleta/autor/propietario; sin `notes`/`rpe`; decisión D3. |
| Análisis con inferencia de catálogo | “Equilibrio” falso | Etiqueta «inferencia por catálogo»; `Sin patrón`/`Sin dato`; sin score, ranking, veredicto ni IA (D6). |
| Conversión tiempo→kg o bandas sin objetivo | Estimación como medición | Prohibido por diseño; D9 congela: sin metadata de equilibrio fisiológico en Etapa 4, se difiere a diseño futuro. |
| Crecimiento de anuncios/comentarios | Consultas caras | `limit`, sin listeners, paginación futura si se demuestra necesidad. |
| Reglas con demasiados `get` | `permission-denied` inesperado | Presupuesto verificado en emulador con 10/20 y fixture; paths repetidos cacheados. |
| Falta de `firestore.indexes.json` | Query que falla en producción | Solo igualdad/campo único; verificación en emulador antes de cerrar. |
| Publicar reglas sin permiso | Cambio de producción no autorizado | D10: reglas en Firebase Emulator y commits locales; prohibido publicar en producción sin autorización expresa posterior. |
| Ciclo spec-kit omitido | Implementación sin spec aprobada | Cada subetapa arranca con `specify`; este doc es solo entrada de diseño. |

---

## 16. Decisiones congeladas (aprobadas por el propietario)

El propietario ha resuelto expresamente D1-D12. No quedan alternativas abiertas ni decisiones de producto pendientes antes de 4A; solo falta la autorización para iniciar el ciclo SDD de esa subetapa.

| # | Decisión | Resolución congelada (aprobada) | Estado | Aplicación |
|---|---|---|---|---|
| **D1** | Existencia del rol `coach` y quién lo otorga | Sí: rol persistido en `coaches/{uid}`, solo el propietario lo nombra y revoca, sin transferencia; capacidad por grupo. | Aprobado | 4A |
| **D2** | Capacidades del coach | Publicar anuncios y programas (`publishedBy` = autor real), editar borrador, marcar ausencias, leer resultados/snapshot y ver agregados. Propiedad, miembros e invitaciones siguen reservados al propietario; sin borrados. | Aprobado | 4A; define `✔*` de §8 |
| **D3** | Visibilidad y ciclo de adaptaciones | ACL de atleta, propietario y coach autor vigente; modificar una adaptación aceptada obliga a volver a `proposed` y obtener re-aceptación del atleta; sin borrado. | Aprobado | 4C |
| **D4** | Aplicación de adaptación en ejecución | Overlay explícito; coincidencia exacta de `versionId` con la ejecución fijada; sin adaptación válida en caché, usar plan publicado con aviso. | Aprobado | 4C |
| **D5** | Anuncios/comentarios | Append-only; autor que abandona el grupo se muestra como «Exmiembro», conservando `authorId` interno; sin edición, borrado ni moderación en Etapa 4. | Aprobado | 4B |
| **D6** | Métricas del equilibrio | Métricas deterministas; cobertura muscular como inferencia por catálogo; sin score, ranking ni IA; dato ausente = «Sin dato». | Aprobado | 4D |
| **D7** | Offline para anuncios/adaptaciones | Cola nueva `cfGroupWrite` por UID, cuota independiente de los resultados de Etapa 3: máximo inicial 50 operaciones y 1 MB por UID; al alcanzar el límite, rechazar nuevas operaciones sin eliminar pendientes. | Aprobado | 4B y 4C |
| **D8** | Prefijo nuevo en `accountWipe` | Limpiar el prefijo `cfGroupWrite` únicamente al eliminar definitivamente la cuenta correspondiente; validar aislamiento `u1`/`u10`. | Aprobado | 4B y 4C |
| **D9** | Metadata nueva para “equilibrio fisiológico” | No incorporarla en Etapa 4; diferir a un diseño futuro. | Aprobado (diferido) | 4D solo como límite |
| **D10** | Publicación de reglas y deploy | Reglas permitidas en Firebase Emulator y commits locales; no publicar reglas ni desplegar producción sin autorización expresa posterior. | Aprobado con condición | Todas |
| **D11** | Segundo intento independiente / historial de resultados | Se conserva el contrato de Etapa 3; repetir bloque corrige resultado, sin intentos independientes. | Aprobado (confirmación) | Contrato vigente |
| **D12** | `adaptationId` en el resultado | No agregarlo a `results` ni `resultDetails`; queda en `executionPin` local. El panel no afirma que el resultado demuestra el uso de una adaptación. | Aprobado | 4C y 4D |

### 16.1 Condiciones que permanecen con todas las decisiones aprobadas

- Un solo propietario; sin transferencia ni promoción automática; propiedad, miembros e invitaciones exclusivos del propietario.
- `publishedBy` identifica al autor real de la publicación, sea propietario o coach.
- Dexie v29, cinco tablas CrossFit y flujo individual intactos.
- `notes`/`rpe` privados; sin exposición a otros atletas.
- Sin ranking, score, push, realtime, IA ni servicios externos; cobertura muscular como inferencia por catálogo y «Sin dato» cuando falte información.
- Cuotas de `cfGroupWrite` y de resultados independientes: al llenarse una, se rechaza la operación nueva sin borrar pendientes.
- «Exmiembro» es solo etiqueta de presentación; `authorId` se conserva.
- La relación adaptación↔resultado es indirecta: sin `adaptationId` en `results`/`resultDetails`, el panel no la presenta como trazabilidad confirmada.
- Sin migraciones, sin reescritura de resultados/snapshots/versiones, sin publicar reglas en producción y sin push; reglas solo en emulador y commits locales.
- Las estimaciones de lecturas siguen siendo eso hasta verificarlas en emulador.

**Estado:** D1-D12 están aprobadas y congeladas. Falta únicamente la autorización del propietario para iniciar el ciclo SDD de 4A. No se ha escrito código, regla publicada, spec, commit, push ni modificación de Issue/PR.

---

## Anexo — Lo que **no** cambia

- `src/services/storage/db.ts`: Dexie v29 y las tablas `cfWods`, `cfSchedule`, `cfResults`, `cfMarks`, `cfTimerState`.
- `src/services/firebase/sync.ts` y `src/services/sync/`: motor privado, política `ADD_ONLY`, excepción `gr__` de Etapa 3.
- `src/services/crossfit/resultForm.ts` y `cfStore.ts`: contrato de resultado compartido por Etapa 3.
- `src/services/crossfit/groups/resultsService.ts`, `resultPayload.ts`, `resultOutbox.ts`, `groupResultFlow.ts`: solo se reutilizan patrones; no se reescriben aquí.
- `cfGroups/{g}/weekDrafts`, `programWeeks`, `versions`, `results`, `resultDetails`, `attendance`: formatos e inmutabilidad actuales.
- `users/{uid}/{document=**}`: sigue siendo exclusivo del UID; sin datos grupales.
- `firestore.rules`: este documento propone bloques nuevos que se cargan en Firebase Emulator y se versionan en commits locales; **no se publican en producción** (D10).
- `.specify/specs/008-etapa3-resultados-grupales/`: decisiones aprobadas se conservan.
- Git: rama local `feat/crossfit-weekly-programming-stage-2`, `HEAD 51f9c9a`, sin push; PR #5 e Issues sin tocar.
