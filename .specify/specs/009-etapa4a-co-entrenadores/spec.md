# Spec: 009 — Etapa 4A — Co-entrenadores y ACL por grupo

**Estado:** borrador SDD. Artefactos creados con autorización para `Constitution → Specify → Plan → Tasks`; **implementación no autorizada**.
**Fuente canónica:** `docs/ETAPA4_DISENO.md` (§1.2, §2.3-2.4, §3, §7.1-7.2, §8, §9.1-9.2, §9.5-9.6, §12, §13.2.1-4, §13.3.1-2, §14, §15, §16 D1/D2/D10). Ante cualquier diferencia manda el documento congelado; esta spec no modifica ni reinterpreta sus decisiones.
**Convención:** los requisitos con `[CONGELADO]` reproducen decisiones aprobadas del propietario y no son negociables en esta subetapa.

## 1. Objetivo y alcance

Incorporar un rol de **co-entrenador** explícito, por grupo y revocable, que pueda editar y publicar la programación y acceder solo a los datos permitidos, sin convertirlo en propietario ni alterar el contrato de resultados de Etapa 3.

Incluye: modelo `coaches/{uid}`, nombramiento/revocación por el propietario, helpers de rol, permisos por operación, publicación con `publishedBy` = autor real, UI de administración e insignia, y verificación en emulador del presupuesto 10/20 y de la revocación inmediata.

Fuera de alcance: anuncios/comentarios (4B), adaptaciones (4C), equilibrio semanal (4D), cierre (4E), Dexie, resultados/snapshots/versiones existentes, notificaciones, transferencia de propiedad, co-propietarios y jerarquías adicionales.

## 2. User stories

### US1 — Nombrar y revocar co-entrenadores (P1) 🎯 MVP

El propietario abre `Grupos → [grupo] → Entrenadores`, ve solo miembros vigentes, marca uno como co-entrenador y puede revocarlo. La insignia del co-entrenador aparece o desaparece sin recargar la aplicación.

**Independent Test:** con un grupo sembrado en emulador, nombrar un miembro, verificar su documento `coaches/{uid}`, revocarlo y comprobar que el siguiente acceso del antiguo coach es `permission-denied`.

**Acceptance Scenarios:**

1. **Given** un miembro vigente y el propietario autenticado, **when** marca «Co-entrenador», **then** se crea `cfGroups/{g}/coaches/{uid}` con `uid`, `groupId`, `addedBy = uid` del propietario, `addedAt`, `schemaVersion = 1`.
2. **Given** un uid que no está en `memberIds`, **when** el propietario intenta nombrarlo, **then** la escritura es denegada y no se crea el documento.
3. **Given** un coach vigente, **when** el propietario lo revoca, **then** se borra su documento y pierde el rol en la siguiente evaluación de reglas, sin depender de la UI.
4. **Given** un coach, **when** intenta nombrar/revocar a otro coach, transferir propiedad, cambiar `memberIds`, invitaciones o datos del grupo, **then** recibe `permission-denied` (incluso con acceso directo a Firestore).

### US2 — Programar y publicar como staff (P1)

El propietario o un co-entrenador vigente edita el borrador semanal y publica una versión; `publishedBy` es siempre el UID de quien ejecuta la publicación.

**Independent Test:** publicar con propietario y con coach en semanas distintas y comprobar que el puntero y la versión conservan el UID del autor real en cada caso.

**Acceptance Scenarios:**

1. **Given** un borrador de la semana, **when** el coach lo edita, **then** `ownerId` del borrador sigue siendo el del grupo y se permiten `get/list/create/update` por `isGroupStaff`.
2. **Given** un coach vigente, **when** publica, **then** `publishedBy == request.auth.uid` y la versión creada usa el mismo UID del puntero.
3. **Given** un atleta miembro, **when** intenta leer o editar `weekDrafts` o publicar, **then** recibe `permission-denied`.
4. **Given** una publicación del propietario, **when** se consulta `publishedBy`, **then** es el UID del propietario, nunca un valor fijo ni el del coach.

### US3 — Aislamiento por grupo y revocación efectiva (P2)

Un usuario puede tener roles distintos en grupos distintos. Ser coach en A no concede nada en B, y la revocación en A no altera B.

**Independent Test:** sembrar usuario `U` como propietario en A y coach en B; revocar en B; verificar que sigue siendo propietario en A y que en B es atleta.

**Acceptance Scenarios:**

1. **Given** `U` owner de A y coach de B, **when** `U` accede a A y B, **then** en A tiene permisos de propietario y en B los de coach, evaluados por `groupId` de la ruta.
2. **Given** `U` revocado en B, **when** intenta escribir en B con cliente directo, **then** `permission-denied`; en A sigue operando como propietario.
3. **Given** un documento `coaches/{uid}` huérfano en B, **when** el uid ya no está en `memberIds`, **then** `isGroupCoach(B)` es `false` aunque el documento exista.

### US4 — Lecturas permitidas al staff sin filtrar datos personales (P2)

El coach vigente ve programación privada de staff, resultados/snapshot del grupo y agregados de Etapa 3; los atletas siguen viendo solo los suyos.

**Independent Test:** con tres usuarios (owner, coach, atleta) comprobar lecturas directas y listados en emulador, incluida la denegación del atleta a resultados ajenos.

**Acceptance Scenarios:**

1. **Given** un coach vigente, **when** lee `results`/`resultDetails` y marca/quita ausencias, **then** se permite por `isGroupStaff`.
2. **Given** un atleta, **when** lista resultados filtrando `athleteId == uid`, **then** ve solo los suyos; sin ese filtro o con uid ajeno, `permission-denied`.
3. **Given** un coach revocado, **when** relee un resultado del grupo, **then** `permission-denied` salvo que sea su propio resultado individual.

---

## 3. Requisitos

### 3.1 Requisitos funcionales

- **FR-01 [CONGELADO D1]**: el rol `coach` se persiste en `cfGroups/{groupId}/coaches/{uid}`; nunca en un campo de `cfGroups` ni en `memberIds`.
- **FR-02 [CONGELADO D1]**: solo el propietario nombra y revoca; nombrar exige que el uid esté en `memberIds`, sea distinto del propietario y `addedBy == request.auth.uid`.
- **FR-03 [CONGELADO D1]**: `update` del documento de coach está prohibido; revocar es `delete`.
- **FR-04 [CONGELADO D1]**: quitar un miembro que es coach borra su documento en la misma operación; la regla de `cfGroups` exige `!existsAfter(coachPath(...))`.
- **FR-05 [CONGELADO D1/D2]**: `isGroupCoach(groupId)` exige sesión activa, pertenencia actual y existencia del documento; `isGroupStaff = isGroupOwner || isGroupCoach`.
- **FR-06 [CONGELADO D1/D2]**: `isGroupStaff` habilita exclusivamente: `weekDrafts` (get/list/create/update y copiar semana), publicación de `programWeeks`/`versions` y lectura de versiones no vigentes, ausencias, lectura de resultados y detalle, y capacidades de anuncios/adaptaciones/agregados que se implementarán en 4B-4D pero **no se crean ahora**. Los atletas siguen leyendo solo la versión vigente.
- **FR-07 [CONGELADO D1/D2]**: propiedad, `memberIds`, `memberNames`, invitaciones, solicitudes y la propia colección `coaches` permanecen bajo `isGroupOwner`; la transferencia de propiedad sigue prohibida para todos.
- **FR-08 [CONGELADO D2]**: `publishedBy` del puntero y de la versión es el UID del autor efectivo; en una publicación del coach es el UID del coach.
- **FR-09 [CONGELADO D1]**: la UI de «Entrenadores» es visible solo para el propietario; la insignia «Co-entrenador» se deriva del documento y se refresca al nombrar/revocar.
- **FR-10 [CONGELADO D1]**: los roles se evalúan siempre por el `groupId` de la ruta; no hay herencia entre grupos.
- **FR-11**: la UI de cliente usa el mismo helper de rol que las decisiones de permiso, sin sustituir `owner` por `staff` en operaciones owner-only.

### 3.2 Requisitos de seguridad

- **SR-01 [CONGELADO D10]**: las reglas nuevas se cargan en Firebase Emulator y se versionan en commits locales; **no se publican en producción** ni se despliega.
- **SR-02**: la autoridad final son las reglas, no el estado de la interfaz; cualquier acceso directo a Firestore tras una revocación es denegado.
- **SR-03**: un documento huérfano de coach no concede privilegios porque la pertenencia se comprueba en vivo.
- **SR-04**: la baja de miembro y la baja de coach son atómicas; no queda rol activo sin membresía.
- **SR-05**: las listas blancas de `coaches` y de las colecciones tocadas se validan en regla; el servicio no compensa una regla laxa.
- **SR-06**: el coach no puede escribir `publishedBy` de otro UID; la regla lo iguala a `request.auth.uid`.
- **SR-07**: se comprueba `get`/`list` directo, consultas con filtro y transacciones después de revocar, con usuarios con roles distintos en dos grupos.
- **SR-08 [aclaración del cierre 010]**: `coachLinksCleared` admite **0 o 1 baja por actualización**; con 2 o más la operación completa se deniega (fail-closed). La UI hace bajas individuales. No se amplía la regla sin justificación técnica y autorización explícita.

### 3.3 Requisitos de privacidad

- **PR-01 [CONGELADO D2]**: los atletas no ven resultados ni snapshots ajenos; la ampliación a staff no se deriva de `memberIds`.
- **PR-02**: `notes` y `rpe` siguen fuera de `cfGroups` y de cualquier documento nuevo; la spec no crea superficie donde aparezcan.
- **PR-03**: la insignia y el nombre del coach se resuelven desde el documento y `memberNames`; no se duplica información personal en Firestore ni se escribe en `users/{uid}`.

### 3.4 Requisitos de compatibilidad

- **CR-01**: Dexie permanece en v29; las cinco tablas CrossFit y el flujo individual `CrossFit → WOD` no cambian.
- **CR-02**: el contrato de Etapa 3 (`gr__`, `resultId`, `operationId`, `resultDetails.snapshot`, sync `ADD_ONLY`) no se modifica; solo cambia quién puede leer.
- **CR-03**: `cfGroups/{groupId}` conserva su lista blanca actual; el único cambio previsto es la guarda `existsAfter` al quitar miembros.
- **CR-04**: no se crea `firestore.indexes.json`, no se hacen migraciones y no se tocan PR #5, Issues, specs anteriores ni reglas desplegadas.

### 3.5 Requisitos de pruebas

- **TR-01**: unitarias para helpers de rol con pertenencia actual, sin documento, con documento huérfano y con revocación.
- **TR-02**: emulador para cada celda de la matriz §4, incluidos accesos directos denegados y usuarios con roles distintos en dos grupos.
- **TR-03**: emulador para baja atómica de miembro+coach y para `publishedBy` con propietario y con coach.
- **TR-04**: medición real en emulador de accesos de `isGroupStaff`, `isGroupOwner` e `isGroupMember`, en `get`, `list`, transacciones y tras revocación; comparación con límites 10/20. El resultado se registra como medición, nunca como supuesto.
- **TR-05**: Playwright autenticado para nombrar/revocar, insignia sin recarga y ausencia de controles de propiedad en la vista del coach.
- **TR-06**: puertas locales `tsc --noEmit`, lint, build, Vitest, `check:release` y suite de emulador, sin push ni publicación.

## 4. Matriz de permisos de 4A (criterios comprobables)

`Sí` = permitido; `No` = `permission-denied`; `—` = no aplica en esta subetapa. Co-entrenador = miembro vigente con `coaches/{uid}` vigente.

| Operación | Propietario | Co-entrenador | Atleta miembro | Otro grupo | Anónimo |
|---|---|---|---|---|---|
| Leer datos del grupo | Sí | Sí | Sí | No | No |
| Editar nombre/horario/descripción | Sí | No | No | No | No |
| Crear/revocar invitación | Sí | No | No | No | No |
| Aprobar/rechazar solicitud | Sí | No | No | No | No |
| Añadir/quitar miembro | Sí | No | No | No | No |
| Nombrar/revocar coach | Sí | No | No | No | No |
| Transferir propiedad | No | No | No | No | No |
| Leer `weekDrafts` | Sí | Sí | No | No | No |
| Editar/copiar borrador | Sí | Sí | No | No | No |
| Publicar `programWeeks`/`versions` | Sí | Sí | No | No | No |
| `publishedBy` = autor real | Sí | Sí | — | — | — |
| Leer versión vigente | Sí | Sí | Sí | No | No |
| Leer versión no vigente | Sí | Sí | No | No | No |
| Leer resultado propio | Sí | Sí | Sí | No | No |
| Listar resultados del grupo | Sí | Sí | No (solo `athleteId == uid`) | No | No |
| Leer detalle/snapshot ajeno | Sí | Sí | No | No | No |
| Crear/corregir resultado propio | No | No | Sí | No | No |
| Editar/borrar resultado ajeno | No | No | No | No | No |
| Marcar/quitar ausencia | Sí | Sí | No | No | No |
| Anuncios, adaptaciones, panel 4D | — | — | — | — | — |

La última fila es recordatorio de alcance: las capacidades `✔*` de §8 del documento congelado quedan definidas aquí, pero sus colecciones se implementan en 4B-4D.

## 5. Key entities

- **Coach**: documento `cfGroups/{g}/coaches/{uid}` con `uid`, `groupId`, `addedBy`, `addedAt`, `schemaVersion = 1`. No es miembro, no es propietario, no es transferible.
- **Membership**: `cfGroups/{g}.memberIds` + `memberNames`; sigue siendo la única fuente de pertenencia.
- **Staff**: `isGroupOwner(g) || isGroupCoach(g)`; evaluado por regla en cada operación.
- **Publication author**: UID autenticado que publica; se refleja en `publishedBy` del puntero y de la versión.

## 6. Criterios de éxito medibles

- **SC-01**: 100 % de las operaciones de la matriz §4 se comprueban en emulador con el resultado esperado.
- **SC-02**: tras revocar, el siguiente acceso directo a Firestore es denegado sin recarga ni cambio de UI.
- **SC-03**: cero documentos `coaches` huérfanos tras quitar un miembro en la prueba de baja atómica.
- **SC-04**: `publishedBy` coincide con el autor real en el 100 % de las publicaciones de propietario y coach.
- **SC-05**: el presupuesto 10/20 queda **medido** en emulador con reglas y fixtures reales; si se excede, se ajusta el diseño antes de cerrar 4A.
- **SC-06 [aclaración del cierre 010]**: una actualización con dos bajas se deniega sin cambios parciales: `memberIds`/`memberNames` intactos y ambos documentos `coaches/{uid}` siguen existiendo; la baja individual atómica sigue permitida.

## 7. Supuestos y dependencias

- Firebase Auth y el grupo sembrado de Etapa 3 están disponibles en el emulador; no se crea sistema de autenticación nuevo.
- La identidad de rol sigue siendo derivada de `ownerId`/`memberIds` más el documento nuevo; no se migran datos.
- `docs/ETAPA4_DISENO.md` es la fuente canónica y permanece intacto; esta spec solo lo indexa.
- La autorización para implementar se solicitará por separado al completar `Tasks`.
