# Etapa 3 — Ejecución de sesiones grupales y registro de resultados

**Estado:** diseño **aprobado por el propietario** (decisiones A-F resueltas en §16). **No implementado.**
**Base:** rama `feat/crossfit-weekly-programming-stage-2`, SHA `164507f`, Etapa 2 aprobada técnicamente.
**Referencias:** Issue #2 (plan maestro), Issue #4 (Etapa 2), código en `src/services/crossfit`, `firestore.rules`, `scripts/*-e2e.mjs`.

> Convención:
> **[ARQ]** = decisión respaldada por la arquitectura ya implementada.
> **[APROBADO]** = decisión aprobada por el propietario; se implementa tal como está aquí.
> **[LÍMITE]** = limitación conocida y aceptada, o pendiente de aprobación explícita.

---

## 0. Auditoría del estado actual (punto de partida)

### 0.1 Dominios que ya existen

| Dominio | Ubicación | Autorización | Observación |
|---|---|---|---|
| Grupos, invitaciones, solicitudes | `cfGroups/{groupId}`, `cfInvites/{token}`, `cfGroups/{g}/requests/{uid}` | Reglas por pertenencia; `ownerId` manda | Etapa 1 |
| Programación: borrador | `cfGroups/{g}/weekDrafts/{weekStart}` | Solo dueño | Etapa 2 |
| Programación: puntero | `cfGroups/{g}/programWeeks/{weekStart}` | Miembros leen, dueño escribe | Etapa 2 |
| Programación: versiones | `.../programWeeks/{w}/versions/{versionId}` | Dueño lee todas; miembro **solo la vigente** | Etapa 2 |
| Historial personal CrossFit | Dexie `cfResults` → `users/{uid}/cfResults` | Solo el dueño de la cuenta | v29, append-only |
| WODs personales | Dexie `cfWods` → `users/{uid}/cfWods` | Solo el dueño | v29 |
| Programación personal | Dexie `cfSchedule` → `users/{uid}/cfSchedule` | Solo el dueño | v29 |
| Marcas personales | Dexie `cfMarks` → `users/{uid}/cfMarks` | Solo el dueño | v29 |
| Cronómetro | Dexie `cfTimerState`, id `active` | Local-only, no sincroniza | v29 |
| Sincronización privada | `syncAll(uid)` + `opQueue` | `users/{uid}/{tabla}` | No sirve para datos compartidos |

### 0.2 Piezas reutilizables verificadas

| Pieza | Archivo | Uso en Etapa 3 |
|---|---|---|
| `getPublishedWeek(groupId, weekStart)` | `programmingService.ts:357` | Leer la versión vigente (puntero + versión) |
| `CfGroupProgramDay/Session/Block/WodSnapshot` | `programmingTypes.ts` | Contenido exacto del día y del WOD |
| `weekDays`, `getLocalWeekStart`, `addDaysToLocalDate` | `programmingDates.ts` | Fechas locales sin desfase UTC |
| `groupRoleFor`, `isGroupMember` (reglas) | `groupAccess.ts`, `firestore.rules:162` | Rol efectivo por grupo |
| `CfWodDetail` | `pages/crossfit/CfWodDetail.tsx` | Detalle de solo lectura del WOD |
| `useWodTimer`, `timerDisplay`, `formatClock` | `hooks/useWodTimer.ts`, `wodTimer.ts` | Cronómetro persistente y lógica pura |
| `parseTimeInput`, `wodToTimerConfig` | `CrossfitWod.tsx` (exportadas) | Parseo de tiempo y config por formato |
| `newResult` / `saveResult` | `cfStore.ts:115-135` | Historial personal (se conserva) |
| `applyDownloadPolicy` | `sync.ts:130` | Punto único donde vive la política append-only |
| Patrón de E2E emulador | `scripts/firestore-programming-e2e.mjs`, `tests/grupos-programacion-emulator.spec.ts` | Base de la nueva batería |

### 0.3 Hallazgos que condicionan el diseño

1. **La lectura de versiones está limitada a la vigente** (`firestore.rules:438-444`). Si el entrenador publica v2 mientras un atleta ejecuta v1, el atleta ya no puede releer v1 desde Firestore.
2. **El caché de Firestore es en memoria** (`config.ts:63` usa `getFirestore` sin `persistentLocalCache`). Sin conexión, tras recargar, no hay programación ni escrituras pendientes. Por eso el outbox propio.
3. **`cfResults` es append-only en la descarga** (`sync.ts:63-70` y `applyDownloadPolicy:144-147`). La subida ya usa `setDoc` con merge por id, así que una edición **sí** sube; lo que se descarta es la bajada de un id ya existente.
4. **`cfTimerState` tiene un único registro `active`** (`cfStore.ts:170`). Un cronómetro grupal reemplaza al individual.
5. **La navegación al detalle del grupo es estado en memoria**, no URL (`CrossfitGrupos.tsx:18`). Solo `?seccion=grupos` es direccionable.
6. **Dexie v29 no admite tablas nuevas** sin subir versión, lo que la restricción prohíbe.
7. **El borrado local es selectivo**: `clearUserDataOnAccountDelete` solo elimina claves de `USER_DATA_PREFIXES` (`accountWipe.ts:27-76`) y vacía Dexie. Se ejecuta al **cambiar de cuenta** (`App.tsx:171-174`) y al **eliminar la cuenta** (`Perfil.tsx:456`), nunca al cerrar sesión. Una clave nueva fuera de esa lista **sobrevive** al cambio de cuenta.
8. **Las reglas ya usan `get`/`exists`/`getAfter`** (`firestore.rules:22-23`, `458-463`) y por lo tanto ya consumen el presupuesto de accesos a documentos por request.

---

## 1. Objetivos y límites de la Etapa 3

### Objetivos

1. Que un atleta **abra la sesión publicada de su grupo, la ejecute con el cronómetro actual y registre su resultado**, ligado al grupo, al día, al bloque y a la versión exacta.
2. Que ese resultado **no pierda ni reemplace el historial personal**.
3. Que el entrenador vea **participación y cumplimiento**, distinguiendo *registró*, *sin registro* y *no asistió*.
4. Que los resultados sigan siendo **privados**: el atleta ve los suyos, el entrenador los del grupo, ningún atleta ve los de otro.
5. Que funcione **sin conexión** sin perder registros ni duplicarlos.

### Límites explícitos (no se hace en esta etapa)

- Sin co-entrenadores, anuncios, comentarios, chat ni notificaciones push.
- Sin rankings, tablas comparativas ni exposición de cargas/tiempos al grupo.
- Sin adaptaciones individuales del plan ni edición del plan por parte del atleta.
- Sin reprogramación automática ni análisis de equilibrio semanal.
- Sin cambios en Dexie v29, `cfWods`, `cfSchedule`, `cfResults` (estructura), `cfMarks`, `cfTimerState`, onboarding ni perfiles.
- Sin tocar la programación individual ni el flujo `CrossFit → WOD`.
- Sin `persistentLocalCache` de Firestore y sin Dexie v30.
- Sin TTL ni purga por antigüedad de la cola local: los pendientes no se eliminan por tiempo, falta de conexión ni cambio de sesión.
- Sin migraciones ni cambios en tablas individuales.

---

## 2. Recorridos

### 2.1 Atleta — ejecutar la sesión del día

1. `CrossFit → Grupos → [grupo]`.
2. En «Programación semanal», el día de hoy aparece destacado. Si el día es `session`, cada bloque WOD muestra una acción primaria **«Entrenar»**; si la sesión no tiene WOD, muestra **«Registrar sesión»**.
3. Al abrir, se **fija la versión y el snapshot** que está viendo (`versionId`, `versionNumber`, día, bloque, WOD) y se muestra la cabecera: grupo, fecha, `Programación v1 · publicada 28/11`.
4. Contenido del día en solo lectura: título, objetivo, duración, equipamiento, instrucciones y bloques con `CfWodDetail`.
5. **Iniciar** → cronómetro (mismo componente y persistencia que el WOD individual).
6. **Finalizar** → formulario de resultado precargado con el tiempo real para formatos de tiempo.
7. **Guardar resultado** → estado de éxito con `Resultado guardado · v1` y accesos a «Ver mi resultado» y «Volver al grupo». Si no hay red: `Pendiente de envío`.
8. **Mi resultado** permite consultar y **editar** (mismo formulario). No permite borrar.

### 2.2 Atleta — estados especiales

| Situación | Comportamiento |
|---|---|
| Sin programación publicada | Aviso claro; sin acciones de ejecución. |
| Día `rest` / `recovery` | Solo lectura; sin acción de entrenar y sin registro de cumplimiento. |
| Sesión sin WOD (`session` sin bloques WOD) | Acción **«Registrar sesión»**: cumplimiento sin métricas (§7). |
| Sesión ya registrada hoy | La acción pasa a **«Ver mi resultado»** con el marcador resumido. |
| Sesión incompleta (time cap, abandono) | Se guarda con `status: 'partial'` y lo alcanzado (rondas/reps/tiempo). |
| Cronómetro individual en curso | Confirmación explícita antes de reemplazarlo. |
| Sin conexión | Aviso «se guardará en el dispositivo»; el resultado queda **pendiente** y se envía al reconectar. |
| Recarga en medio de la ejecución | Se restaura la ejecución fijada (grupo, día, bloque, versión, snapshot) y el cronómetro. |
| El entrenador publica v2 mientras ejecuta v1 | La ejecución **no se interrumpe**: el resultado queda en v1 y conserva su snapshot (§6). |
| Ejecución iniciada sin conexión | Se permite si la semana está en caché; si no lo está, se avisa y no se inicia. |

### 2.3 Entrenador — panel de participación

1. `CrossFit → Grupos → [grupo] → Resultados` (solo propietario).
2. Selector de semana (lunes-domingo, mismo criterio que la programación) y de día.
3. Resumen: `Registraron 8 · Sin registro 2 · No asistió 1` y `Cumplimiento 89 %` sobre días de sesión.
4. Por día de sesión, lista **alfabética** de integrantes con estado: `Registró` (marcador resumido), `Sin registro`, `No asistió`.
5. Tocar un integrante abre el detalle: marcador, nivel, escalado, versión, hora de registro y el WOD ejecutado (snapshot). **No** muestra notas personales ni RPE.
6. El entrenador puede **marcar/desmarcar ausencia** por integrante y día. No puede editar ni crear resultados por el atleta.
7. Sin ranking y sin orden por rendimiento.
8. **Actualización manual**: botón «Actualizar» y marca `Actualizado a las HH:MM`. Sin listeners en vivo.

### 2.4 Superficies separadas (no se mezclan)

| Superficie | Dónde vive | Datos |
|---|---|---|
| Entrenamiento individual | `CrossFit → Hoy / WOD / Progreso` | Dexie personal, sin cambios |
| Ejecución de sesión de grupo | `Grupos → [grupo] → día` | Firestore del grupo + historial personal |
| Consulta del resultado propio | `Grupos → [grupo] → día → Ver mi resultado` | Firestore del grupo |
| Consulta del entrenador | `Grupos → [grupo] → Resultados` | Firestore del grupo |

---

## 3. Modelo de datos propuesto

### 3.1 Identidad del resultado (corregida)

```
resultId = gr__{groupId}__{athleteId}__{programDate}__{blockId}
```

| Componente | Formato | Motivo |
|---|---|---|
| `gr` | literal | Namespace propio: distingue de cualquier id personal y permite detectar el origen sin leer el documento |
| `groupId` | id de documento Firestore (20 alfanuméricos) | Evita colisión entre grupos: el mismo `blockId` puede repetirse por `copyWeekToDraft` |
| `athleteId` | uid de Firebase | El documento es del atleta; el id lo demuestra |
| `programDate` | `YYYY-MM-DD` local | Día ejecutado, sin desfase UTC |
| `blockId` | `b-{seq}-{epoch}` o `session` | Bloque concreto del día |

**Reglas de la identidad:**

- **Separador** `__`. Ningún componente puede contenerlo: el servicio valida cada uno y **rechaza** el guardado si aparece, en vez de transformarlo en silencio (codificar cambiaría el id de un resultado ya escrito y crearía dos identidades para el mismo hecho).
- **Codificación segura de cada componente** (lista blanca, sin escapes):

  | Componente | Validación | Nota |
  |---|---|---|
  | `gr` | literal | Namespace, no se valida contra datos |
  | `groupId` | `^[A-Za-z0-9_-]{1,64}$` y sin `__` | Los ids actuales son autogenerados (`[A-Za-z0-9]{20}`); el `_` simple se admite porque no rompe el `split` |
  | `athleteId` | `^[A-Za-z0-9]{1,128}$` | uid de Firebase |
  | `programDate` | `^\d{4}-\d{2}-\d{2}$` | Fecha local, nunca ISO con hora |
  | `blockId` | `^[A-Za-z0-9._-]{1,64}$` y sin `__`, o el literal `session` | El generador produce `b-{seq}-{epoch}` |

  Como ningún componente admite `__`, la concatenación es **inequívoca**: no hay dos tuplas distintas que produzcan el mismo string.
- **Lectura por posición, no por prefijo**: `split('__')` debe dar exactamente 5 partes y cada una debe coincidir con su campo (`[0]=='gr'`, `[1]==groupId`, `[2]==athleteId`, `[3]==programDate`, `[4]==blockId`). Un id con 4 o 6 partes se rechaza en el servicio y en la regla.
- **Sin colisión con `cfResults` personal**: el historial individual usa `uuid()` v4 (hexadecimal y guiones, sin `__`). Un id `gr__…` es imposible de generar por el flujo individual, y el prefijo lo hace reconocible.
- **Fecha de programación estable**: `programDate` se deriva de la programación (`programDate = addDaysToLocalDate(weekStart, dayIndex)`, funciones puras de `programmingDates.ts`), **no** de `new Date()` al guardar ni de `toISOString().slice(0,10)`. La zona horaria del dispositivo solo decide qué día se resalta como «hoy»; nunca altera la identidad ni la fecha guardada.
- **Un único resultado lógico por atleta + grupo + fecha + bloque** (§3.1.1). Reintentar, corregir o repetir la ejecución escribe el mismo documento con `revision + 1`: no hay duplicados ni intentos paralelos en esta etapa.
- `versionId` y `versionNumber` son **inmutables** una vez creado el documento; identifican la ejecución, no la programación vigente.

#### 3.1.1 Un solo resultado por bloque y fecha

| Situación | Comportamiento |
|---|---|
| El atleta ejecuta dos veces el mismo bloque el mismo día | **No** se crea un segundo resultado: la segunda ejecución es una **corrección** del mismo documento (`revision + 1`). La UI deja de ofrecer «Entrenar» en cuanto existe resultado y pasa a «Ver/editar mi resultado». |
| Se publica v2 con una ejecución v1 ya guardada | El resultado conserva v1 y su snapshot. Al volver al día se muestra v2 como programación vigente, pero la acción sigue siendo «Ver/editar mi resultado»: la versión ejecutada no se reescribe (la regla la declara inmutable). |
| Se publica v2 antes de que el atleta empiece | La ejecución nueva fija v2 y así queda registrada. |
| El atleta quiere un segundo intento independiente | Fuera de alcance (Etapa 4). En Etapa 3 el registro es único por bloque y fecha; el segundo intento reemplaza el marcador, no se acumula. |

**Consecuencia explícita:** la identidad **no** incluye `versionId`. Si se incluyera, publicar v2 permitiría dos resultados para el mismo bloque y fecha, y el cumplimiento se podría duplicar. La versión queda como atributo inmutable del resultado, no como parte de su identidad.

Esta definición no cambia tablas individuales ni su esquema.

#### 3.1.2 IDs de grupo: rutas de creación revisadas

| Ruta | Genera | Observación |
|---|---|---|
| App: `groupsService.createGroup` (`groupsService.ts:140`) | `doc(collection(firestore(), 'cfGroups'))` → **auto-ID de Firestore** | 20 caracteres `[A-Za-z0-9]`. Es la única ruta de la app y ya era así en el commit que introdujo los grupos (`ac5f79d`) |
| Invitaciones (`invite.ts`, `CrossfitInvitacion`) | No crea grupos | Solo tokens e ingreso |
| Emulador: `scripts/firestore-groups-e2e.mjs` | `grupo-a`, `grupo-b` (Admin SDK / REST) | Solo pruebas; cumplen la lista blanca |
| Emulador: `scripts/firestore-programming-e2e.mjs` | `prog-grupo-{stamp}`, `prog-grupo-b-{stamp}` | Solo pruebas; cumplen |
| Emulador: `scripts/firestore-groups-transaction-e2e.mjs` | `tx-grupo-{stamp}` | Solo pruebas; cumplen |
| Playwright: `tests/grupos-programacion-emulator.spec.ts` | `qa-grupo-e2e` | Solo pruebas; cumple |
| Worker / backend | No toca `cfGroups` | Verificado: no hay referencias en `worker/` |

- **No existe en el historial del repositorio una ruta de creación con ID personalizado.** Todos los ids reales son auto-generados.
- **Grupos con id ajeno a la lista blanca** (por ejemplo, creados a mano en Firebase Console): el grupo sigue funcionando para todo lo de Etapas 1-2 (sus ids son opacos), pero **el alta de un resultado de Etapa 3 se rechaza con un error explícito** que nombra el grupo. No se renombra, no se migra y no se codifica en silencio: aceptar el id produciría una identidad ambigua.
- Si en el futuro se admiten ids personalizados, habrá que decidir una codificación explícita y versionar la identidad; no se hace en esta etapa.

### 3.2 Resultado de grupo (nuevo)

```
cfGroups/{groupId}/results/{resultId}
```

| Campo | Tipo | Notas |
|---|---|---|
| `resultId` | string | Igual al id del documento |
| `groupId` | string | Debe coincidir con el path |
| `athleteId` | string | Debe ser `request.auth.uid` |
| `weekStart` | string | `YYYY-MM-DD` lunes |
| `programDate` | string | `YYYY-MM-DD` del día ejecutado |
| `dayIndex` | number | 0-6 |
| `versionId` / `versionNumber` | string / number | Inmutables |
| `blockId` | string | Bloque WOD o `'session'` |
| `resultType` | `'wod' \| 'session'` | Cumplimiento diferenciado (§7) |
| `wodName` / `format` | string | Resumen autocontenido; `format` = `'none'` para `session` |
| `status` | `'completed' \| 'partial'` | Incompleta = `partial` |
| `level` | `rx \| scaled \| beginner \| adapted` | |
| `scoreText` | string ≤ 120 | Marcador legible |
| `timeSec` / `rounds` / `reps` | number? | Solo `resultType: 'wod'` |
| `loadText` | string? | Carga usada, si aplica |
| `scalingNotes` | string? ≤ 300 | Escalado aplicado (visible al entrenador) |
| `startedAt` / `finishedAt` | string? | ISO |
| `createdAt` / `updatedAt` | string | ISO. `updatedAt` es **informativo**, nunca identificador de idempotencia |
| `revision` | number | Entero ≥ 1; se incrementa en cada corrección (§4.3) |
| `operationId` | string | Id de la **última operación aplicada** (`op_…`, ≤ 64). Es el testigo de idempotencia (§4.3) |
| `schemaVersion` | number | `1` |

**Privacidad por diseño:** `notes` (sensaciones, lesiones) y `rpe` **no** se guardan aquí; quedan solo en el resultado personal. Así el entrenador ve rendimiento sin leer notas íntimas, sin necesidad de reglas por campo (Firestore no las soporta).

### 3.3 Snapshot ejecutado (nuevo, inmutable)

```
cfGroups/{groupId}/resultDetails/{resultId}
```

| Campo | Tipo | Notas |
|---|---|---|
| `resultId`, `groupId`, `athleteId` | string | Coinciden con el resultado |
| `programDate`, `blockId`, `versionId`, `versionNumber` | string/number | Coinciden con el resultado |
| `snapshot` | map | Copia del día/bloque ejecutado: WOD completo (nombre, formato, tiempos, movimientos, equipamiento, instrucciones) + título y objetivo de la sesión |
| `createdAt` | string | ISO |

- Se escribe **en el mismo `writeBatch`** que el resumen: o existen los dos, o ninguno. Es la única atomicidad real de la que disponemos, y basta porque ambos son Firestore.
- Es **inmutable** (`update, delete: if false`). Editar el marcador no lo toca.
- Resuelve el requisito de «consultar el entrenamiento ejecutado aunque la versión ya no sea accesible» sin ampliar la lectura de versiones históricas.
- Tamaño acotado por el servicio: se rechaza un snapshot serializado mayor a 100 KB (un WOD real ronda 2-10 KB). El límite de Firestore es 1 MiB por documento.
- Sin datos personales: no contiene notas ni RPE.

### 3.4 Ausencias (corregidas: una por atleta y fecha)

```
cfGroups/{groupId}/attendance/{athleteId}__{date}
```

| Campo | Tipo | Notas |
|---|---|---|
| `athleteId` | string | Debe coincidir con la primera parte del id y estar en `memberIds` |
| `date` | string | `YYYY-MM-DD`, debe coincidir con la segunda parte del id |
| `weekStart` | string | Permite leer la semana con una sola consulta |
| `absent` | boolean | Siempre `true`; el documento es un marcador explícito |
| `updatedAt` / `updatedBy` | string | Auditoría |

- **Una escritura por atleta y día**: dos propietarios o dos pestañas nunca se pisan una lista compartida, porque no hay lista.
- Solo el propietario lee y escribe. **Quitar la ausencia = borrar el documento** (el propietario sí puede borrar aquí; en resultados, nadie).
- El documento no se crea para «presente»: la ausencia de documento significa «no consta», que se muestra como `Sin registro` salvo que haya resultado.
- El `date` del path se valida contra el campo: no se puede escribir la ausencia de un día en el documento de otro.

### 3.5 Espejo personal (sin cambios de esquema)

Al guardar, se crea además un `CfResult` en Dexie con **el mismo id** (`date = programDate`), reutilizando `newResult({ id: resultId, ... })`.

- No se agregan campos a `CfResult`.
- No se toca `cfWods`, `cfSchedule`, `cfMarks` ni `cfTimerState`.
- `wodId` queda sin definir para no dejar referencias colgantes a WODs que el atleta no tiene; se conserva `wodName`, `format` y `benchmarkId`.
- `notes` y `rpe` viven aquí y en `users/{uid}/cfResults`, nunca en el documento de grupo.
- El historial personal sigue funcionando y sincronizando como hoy.
- **Sesiones sin WOD (`resultType: 'session'`) no generan espejo**: `CfResult` exige `format` y métricas que una jornada de cumplimiento no tiene, y rellenarlas inventaría datos. El registro de cumplimiento vive solo en el grupo (§7).

### 3.6 Estado local (fuera de Dexie)

| Clave | Contenido | Motivo |
|---|---|---|
| `althea:cfGroupOutbox:v1:{uid}:{resultId}` | Entrada de envío pendiente (payload compartido) | Escritura offline durable sin tocar Dexie |
| `althea:cfGroupOutbox:v1:{uid}:index` | Lista de `resultId` pendientes de ese uid | Evita recorrer todo `localStorage` |
| `althea:cfGroupPrivate:v1:{uid}:{resultId}` | `{ notes?, rpe? }` | Información privada separada del payload compartido |
| `althea:cfGroupWeek:v1:{uid}:{groupId}:{weekStart}` | Última versión leída (JSON) | Leer la programación sin conexión |
| `althea:cfGroupExec:v1:{uid}` | Ejecución fijada (grupo, día, bloque, versión, snapshot) | Restaurar tras recarga |

**Ninguna de estas claves está en `USER_DATA_PREFIXES`**, así que sobreviven al cambio de cuenta; el namespace por `uid` impide que otro usuario las lea o las envíe (§5.4).

---

## 4. Contrato de doble escritura y sincronización

### 4.1 Fuentes de verdad

| Dato | Fuente de verdad | Copia |
|---|---|---|
| Resultado compartido (marcador, nivel, escalado) | **Firestore** `cfGroups/{g}/results/{resultId}` | Espejo en Dexie `cfResults` |
| WOD ejecutado | Firestore `resultDetails/{resultId}` | Snapshot en `cfGroupExec` mientras se ejecuta |
| Notas y RPE | **Dexie** `cfResults` → `users/{uid}` | Ninguna en el grupo |
| Ausencia | **Firestore** `attendance/{athleteId}__{date}` | Ninguna local (se lee al abrir el panel) |
| Programación del día | Firestore (versión publicada) | Caché de semana en `localStorage` |

Regla de oro: **el grupo manda sobre el resultado compartido; lo personal manda sobre lo privado.** Nunca se resuelve un conflicto entre ambos porque no comparten campos.

### 4.2 Orden de escritura y recuperación de fallos

Los tres almacenamientos (Firestore, Dexie, `localStorage`) **no son atómicos entre sí**. El orden es deliberado y cada paso es idempotente:

```
saveGroupResult(input)
  0. Generar `operationId` único (op_…) para esta operación lógica
  1. localStorage: entrada de outbox (state: 'pending', operationId) + privados si los hay
  2. Dexie: put del espejo CfResult con el mismo id
  3. Firestore: transacción que verifica `operationId` y `baseRevision`,
     y escribe en batch [results/{id}, resultDetails/{id}]
  4. Confirmado el servidor: reconciliar espejo con la revisión devuelta
  5. localStorage: borrar entrada + privados
```

El `operationId` se genera **una sola vez**, al crear la entrada del outbox, y **no cambia** en ningún reintento. Es el testigo que distingue «esta operación ya se aplicó» de «esta operación es nueva».

| Corte | Estado que queda | Recuperación |
|---|---|---|
| Tras (0), antes de (1) | Nada escrito | Se pierde la operación; el usuario vuelve a guardar (no hay dato a medias) |
| Tras (1), antes de (2) | Outbox pendiente, sin espejo | Al arrancar: la entrada reconstruye el espejo desde el payload (idempotente) |
| Tras (2), antes de (3) | Outbox pendiente + espejo | Reintento normal: reenvía el **mismo** `operationId` |
| Tras (3), antes de (4) | Outbox pendiente + servidor escrito | El remoto ya registra ese `operationId` → se considera aplicado, se confirma y se retira de la cola. **No incrementa la revisión otra vez** |
| Tras (4), antes de (5) | Outbox pendiente + servidor y espejo correctos | Mismo `operationId` → confirmación idempotente y borrado |
| Sin red en (3) | Outbox pendiente | Backoff y reintento con el mismo `operationId` (§5.5) |
| Falla (2) (Dexie lleno/bloqueado) | Outbox pendiente + servidor escrito | El espejo se reconstruye al arrancar desde el outbox o desde el documento del servidor |

**Nunca se escribe el espejo después de confirmar el servidor sin verificar la revisión**: si el servidor tiene una revisión mayor (otro dispositivo), el espejo se actualiza con la del servidor, no con la local.

### 4.3 Idempotencia por `operationId` y control de revisión

**Contrato de la operación lógica**

- Cada escritura lógica (alta o corrección) tiene un `operationId` único: `op_` + uuid, generado al crear la entrada del outbox.
- El `operationId` viaja en la entrada local **y** se escribe en el documento remoto (`results/{id}.operationId`).
- Los reintentos conservan el `operationId` **sin modificarlo**. Un reintento nunca es una operación nueva.
- Resolver un conflicto («Conservar el mío») **sí** crea una operación nueva: nuevo `operationId`, `baseRevision = remote.revision`.
- `updatedAt` es **informativo**: se muestra y se audita, pero **no** identifica operaciones ni decide nada.

**Una operación es inmutable: identificador + contenido**

| Regla | Comportamiento |
|---|---|
| Un reintento | Conserva `operationId` **y** el payload exacto de la entrada. El reintento no transforma ni completa la operación ya creada |
| Una operación nueva (alta, corrección o «Conservar el mío») | Recibe un `operationId` nuevo; nunca reutiliza el de una operación anterior |
| `remote.operationId == local.operationId` y el contenido remoto coincide con el local | La operación **ya se aplicó**: se confirma y se retira la entrada |
| `remote.operationId == local.operationId` pero algún campo escrito por la operación difiere del payload local | **Error de integridad** (`integrity-mismatch`): no se confirma, no se reescribe y la entrada local **se conserva** en `blocked` con el error visible. No se reintenta sola |
| Cambiar el contenido de una entrada existente | Prohibido por diseño: el payload se escribe una vez y solo se actualizan `state`, `attempts`, `nextAttemptAt`, `lastError` y `conflict` (§5.1) |

El contenido se compara con los **mismos campos que la operación escribe** (la lista blanca de la regla de update), más `revision == baseRevision + 1`. `updatedAt` no participa en la comparación. Un `operationId` coincidente con contenido distinto nunca se da por aplicado.

**Transacción de envío** (`runTransaction`, online o al vaciar la cola):

1. Lee **una sola vez** el documento remoto (o confirma que no existe, para un alta). Esa lectura basta para `operationId` y `revision`: no hace falta un segundo `transaction.get()`.
2. **Idempotencia primero**: si `remote.operationId == local.operationId` → comparar contenido (tabla anterior). Si coincide, la operación **ya se aplicó**; se confirma y se retira la entrada. No se reescribe y la revisión **no** vuelve a incrementarse. Si no coincide → error de integridad, sin escribir y sin confirmar.
3. **Control de revisión después**: si `remote.revision == baseRevision` (o `baseRevision == 0` y el documento no existe) → escribe el nuevo estado con `revision = baseRevision + 1`, el `operationId` local y `updatedAt` nuevo.
4. Si no coincide → **no escribe nada** y devuelve `{ conflict: true, remote, local }`.
5. Si la operación era un alta (`baseRevision: 0`) y el documento ya existe → conflicto: otro dispositivo lo creó primero.

**Ante conflicto**

- La entrada **permanece en la cola** con `state: 'conflict'` y su payload **congelado**.
- El documento remoto **no** se sobrescribe y el espejo local **no** se pisa.
- **La edición queda bloqueada mientras exista un conflicto**: la interfaz muestra las dos versiones (local y remota) con marcador, revisión y hora, y no ofrece «Editar» hasta resolverlo. Una nueva edición **no puede reemplazar** el contenido conflictivo.
- El atleta decide:
  - **«Conservar el mío»** → nueva operación lógica (`operationId` nuevo, payload copiado del conflictivo) con `baseRevision = remote.revision` vigente; la transacción escribe `remote.revision + 1`.
  - **«Conservar el remoto»** → se adopta el remoto en el espejo y la entrada se cierra de forma segura.
- **Orden obligatorio en «Conservar el remoto»**: (1) escribir el remoto en el espejo Dexie, (2) confirmar que la escritura se completó, (3) recién entonces borrar la entrada del outbox. Si (1) falla, la entrada **no se borra** y el conflicto sigue visible.
- **Ninguna resolución borra la entrada antes de confirmarse.** Un corte a mitad deja el conflicto intacto y se puede reintentar la resolución.
- Si la nueva escritura de «Conservar el mío» vuelve a encontrar una revisión remota distinta (otro dispositivo escribió mientras tanto), la operación vuelve a `state: 'conflict'` con el **mismo contenido local** y la nueva versión remota. No se pierde nada ni se crea un segundo borrador.
- **No hay historial de intentos ni múltiples borradores conflictivos**: sigue habiendo **una sola entrada por `resultId`** y un solo resultado lógico por bloque y fecha (§3.1.1).
- **No hay merge automático por campo** ni LWW por `updatedAt`.
- **Un conflicto nunca elimina un resultado pendiente** ni provoca pérdida automática: la cola solo se vacía al confirmar el servidor o al completar «Conservar el remoto».
- Offline no se ejecuta transacción (fallaría): la edición se encola con su `operationId` y su `baseRevision`, y se resuelve al reconectar.

**Por qué `operationId` y no `revision + updatedAt`**

| Caso | Con `revision + updatedAt` | Con `operationId` |
|---|---|---|
| Respuesta perdida tras escribir | Ambiguo: dos operaciones podrían compartir revisión y milisegundo | Inequívoco: el remoto registra exactamente ese id |
| Dos operaciones distintas con el mismo `updatedAt` (relojes iguales, guardado doble) | Se confundirían | Se distinguen |
| Reintento tras reiniciar | Depende de que `updatedAt` no cambie | El id se conserva en la entrada |
| Dos dispositivos, misma `baseRevision` | Ambigüedad si empatan revisión y hora | Solo una gana por revisión; la otra va a conflicto |

**Invariante que sostiene el diseño:** hay **una sola entrada pendiente por `resultId` y por uid**, y su payload es inmutable. Mientras exista esa entrada no se crea otra operación para el mismo resultado: en `conflict` la edición está bloqueada (§4.3, §5.1). Si alguna vez se reprodujera a mano una operación vieja, el paso 2 la reconocería o daría `integrity-mismatch`, y el paso 3 la rechazaría por `baseRevision` (conflicto); nunca la aplicaría en silencio.

- **[LÍMITE]** Un cliente podría enviar `revision + 1` sin haber leído la revisión real; la regla lo permite porque es su propio documento. Lo que la regla impide es **saltar o retroceder** revisiones y **reutilizar un `operationId`**, y la transacción impide la pérdida accidental. No hay protección contra un cliente malicioso que se sabotee a sí mismo, y no hace falta: el dato es suyo y no afecta a terceros.

### 4.4 Excepción controlada al append-only

`cfResults` es `ADD_ONLY` en `applyDownloadPolicy` (`sync.ts:144`). La subida ya propaga la edición (`setDoc` con merge por id); lo que falta es aceptar la bajada.

**Cambio mínimo propuesto** (una condición, antes del chequeo de `ADD_ONLY`):

```ts
// Los espejos de resultados grupales se corrigen entre dispositivos; el
// historial no grupal sigue siendo append-only.
if (table === 'cfResults' && id.startsWith('gr__')) {
  // El espejo sigue al servidor por `revision`; `updatedAt` no decide.
  // Remoto más nuevo -> se adopta. Local más nuevo (edición pendiente) ->
  // se conserva y el conflicto se resuelve al enviar. Nunca se descarta
  // una edición local pendiente por una descarga.
}
```

- Solo ids `gr__`: ningún registro histórico no grupal cambia de comportamiento.
- Sin migración: no se reescribe ni se borra nada existente.
- La descarga **nunca** descarta una entrada de la cola ni una edición pendiente; solo actualiza el espejo cuando el remoto tiene revisión mayor.
- El resto del motor (`opQueue`, `syncAll`, borrados) no se toca.

### 4.5 Escenarios verificables del contrato

| Escenario | Resultado esperado |
|---|---|
| Guardar online | 1 doc de resultado + 1 doc de snapshot + 1 fila en `cfResults`, mismo id |
| Guardar offline y reconectar | Se envía una vez; el espejo queda con la revisión del servidor |
| Editar el marcador en el dispositivo A | `revision` 2; el dispositivo B la recibe al sincronizar |
| A y B editan sin red desde la misma revisión | El segundo en enviar recibe **conflicto explícito**; no hay sobrescritura; su edición queda en cola hasta que decida |
| El atleta elige «Conservar el mío» tras un conflicto | Nueva operación (`operationId` nuevo) que escribe `remote.revision + 1` con su marcador |
| El atleta elige «Conservar el remoto» | El espejo se escribe primero y la entrada sale de la cola solo después de confirmarse |
| El atleta intenta editar mientras hay conflicto | La UI lo bloquea; el contenido conflictivo no se reemplaza |
| Otro dispositivo escribe durante la resolución | La operación vuelve a `conflict` con el mismo contenido local y la nueva versión remota |
| Mismo `operationId` con contenido distinto | Error de integridad: no se confirma, no se escribe y la entrada se conserva |
| Alta duplicada desde otro dispositivo | Conflicto de alta (`baseRevision: 0`), no dos documentos |
| Respuesta perdida tras escribir | Reenvío con el mismo `operationId` → se reconoce como aplicado y se retira de la cola, sin subir la revisión |
| Reintentar 5 veces | Un solo documento y una sola revisión |
| Dos operaciones con el mismo `updatedAt` | No se confunden: las distingue el `operationId` |
| Resultado grupal editado | Se propaga entre dispositivos del atleta; el resto del historial sigue append-only |

---

## 5. Funcionamiento offline (detallado)

Sin Dexie v30 y sin `persistentLocalCache`. Todo el estado offline vive en `localStorage` con namespace por usuario.

### 5.1 Formato versionado de una entrada

```jsonc
{
  "v": 1,                       // versión del formato; una entrada con v desconocida no se procesa ni se borra
  "uid": "…",                   // dueño de la entrada; debe coincidir con la sesión para enviarse
  "groupId": "…",
  "resultId": "gr__…",
  "op": "upsert",               // solo hay upsert; no hay delete de resultados
  "operationId": "op_…",        // identidad de la operación; se genera una vez y no cambia en los reintentos
  "payload": { /* documento de §3.2, sin notas ni RPE */ },
  "snapshot": { /* contenido de §3.3 */ },
  "revision": 2,                // revisión que este dispositivo pretende escribir
  "baseRevision": 1,            // revisión sobre la que se editó; 0 si es un alta
  "state": "pending",           // pending | inflight | blocked | conflict | resolving
  "attempts": 0,
  "nextAttemptAt": "ISO",
  "lastError": null,            // { code, message, at }
  "conflict": null,             // { remoteRevision, remoteUpdatedAt, remotePayload } al detectarse
  "createdAt": "ISO",
  "updatedAt": "ISO"
}
```

- `operationId` es **inmutable** en toda la vida de la entrada: es lo que hace idempotente el reenvío. Solo se genera uno nuevo al resolver un conflicto con «Conservar el mío».
- **`payload` y `operationId` se escriben una sola vez.** Un reintento solo actualiza `state`, `attempts`, `nextAttemptAt`, `lastError` y `conflict`; nunca el contenido. Cambiar el payload exigiría una operación nueva, y una operación nueva sobre el mismo `resultId` no existe mientras haya una entrada pendiente.
- En `conflict`, el payload queda **congelado** y la edición está bloqueada en la UI: no se puede reemplazar el borrador conflictivo. `resolving` marca la resolución en curso y evita que la cola normal la reenvíe o que se pulse dos veces.
- `baseRevision` es **local**: no forma parte del documento de Firestore (§4.3).
- `revision` siempre es `baseRevision + 1`; el servicio lo verifica antes de encolar.
- `conflict` guarda la versión remota para que el atleta pueda comparar sin volver a leer (y aunque esté sin conexión después).
- `updatedAt` de la entrada es informativo: sirve para ordenar y depurar, nunca para decidir idempotencia.

- La entrada se escribe **completa** (no se parchea): un `localStorage` a medio escribir no puede dejar un payload mezclado.
- Al leer, se valida `v`, `uid`, `resultId` y la forma del payload. Una entrada inválida se marca `blocked` con error visible; **no se borra**.
- Tope: 50 entradas por uid y 1 MB total del namespace. Al superarlo se rechaza el guardado nuevo con un mensaje claro (nunca se descarta una entrada existente para hacer lugar).

### 5.2 Claves por usuario, grupo y resultado

- El `uid` va en la clave **y** en la entrada: la cola de otro usuario es invisible e inenviable.
- `groupId` y `resultId` van en la clave: no hay índice compartido que se corrompa, y borrar una entrada no requiere reescribir las demás.
- El índice (`…:{uid}:index`) se reconstruye si falta, listando claves con el prefijo exacto del uid. Nunca es la única fuente de verdad.

### 5.3 Separación de la información privada

| Dato | Dónde | Se envía a Firestore del grupo |
|---|---|---|
| Marcador, tiempo, rondas, reps, nivel, escalado | entrada de outbox → doc de resultado | Sí |
| Notas, RPE | `althea:cfGroupPrivate:v1:{uid}:{resultId}` → Dexie `cfResults` → `users/{uid}` | **No** |
| Snapshot del WOD | entrada de outbox → `resultDetails` | Sí (es el plan, no es personal) |

El payload compartido se construye con una lista blanca de campos: aunque el formulario tenga notas, el serializador no las copia. La clave privada se borra solo después de que el `put` en Dexie se complete.

### 5.4 Cierre de sesión, otro UID y eliminación de cuenta

| Evento | Comportamiento |
|---|---|
| Cerrar sesión | La cola **no se toca**: no se borra `localStorage` al cerrar sesión, y las claves no están en `USER_DATA_PREFIXES`. Al volver a entrar el mismo uid, se reanuda el envío. |
| Iniciar sesión con otro UID | `App.tsx:171` vacía Dexie y las claves de `USER_DATA_PREFIXES`; las entradas del uid anterior **no están en esa lista y sobreviven**. No se muestran, no se envían y no se mezclan: se envían solo entradas con `uid === auth.uid`. |
| Volver al uid original | Su cola sigue intacta y se vacía al abrir el grupo o al recuperar conexión. |
| Eliminar la cuenta | `Perfil.tsx:456` llama a `clearUserDataOnAccountDelete`. En la implementación se agregan los prefijos `althea:cfGroupOutbox:v1:` y `althea:cfGroupPrivate:v1:` a `USER_DATA_PREFIXES`, para que la eliminación de cuenta borre también los pendientes de ese uid. |
| Entradas huérfanas de una cuenta que no vuelve | Quedan inertes. El tope por uid y el tope global acotan el espacio; no se envían nunca a otra cuenta. **Aprobado: sin TTL.** No se eliminan por antigüedad, falta de conexión ni cambio de sesión; solo por confirmación del servidor, decisión de conflicto o eliminación de cuenta. |

### 5.5 Reintentos y errores permanentes

| Error | Clase | Acción |
|---|---|---|
| `unavailable`, `deadline-exceeded`, `network-request-failed`, `aborted` | Transitorio | Backoff exponencial 2 s → 4 s → 8 s… tope 5 min, con jitter. Sin límite de intentos. |
| `resource-exhausted` | Transitorio largo | Backoff con tope 15 min. |
| `unauthenticated` | Sesión | Se detiene el envío; se reanuda al volver a autenticarse. La entrada sigue `pending`. |
| `permission-denied` | Permanente para ese payload | `blocked`, visible como «No se pudo enviar», con acción «Reintentar». Se reintenta solo a pedido o al cambiar de versión de la app. **No se borra.** |
| `integrity-mismatch` (mismo `operationId`, contenido remoto distinto) | Permanente | `blocked` con mensaje de integridad; **no** se confirma como aplicado, **no** se reescribe y la entrada local se conserva. Requiere revisión manual. |
| `invalid-argument`, `failed-precondition` (p. ej. versión ya inexistente) | Permanente | `blocked`, con mensaje que explica el motivo. **No se borra.** |
| Revisión remota distinta de `baseRevision` | **Conflicto** (no es error) | `conflict`, sin reintento automático; el atleta compara y decide (§4.3). **No se borra.** |

**La cola nunca elimina una entrada por un error de red, de permisos, de integridad o por un conflicto.** Solo se elimina tras confirmación del servidor (§5.6), al completar «Conservar el remoto», o por eliminación de cuenta.

### 5.6 Confirmación del servidor antes de retirar

- Se retira la entrada únicamente cuando la promesa de `writeBatch`/`runTransaction` **resuelve** (sin persistencia habilitada, resuelve con el acuse del servidor) y el `operationId` aplicado coincide con el de la entrada.
- Un timeout **no** es confirmación: la entrada queda `pending` y se reintenta con el mismo `operationId`.
- Si el remoto ya registraba ese `operationId` (respuesta perdida), la transacción compara el contenido: si coincide, confirma sin escribir y la entrada sale de la cola; si no coincide, `integrity-mismatch` y la entrada se conserva (§4.3).
- En una resolución de conflicto, la entrada pasa a `resolving` y **no se borra hasta que la resolución esté confirmada**: en «Conservar el remoto» primero se escribe el espejo y luego se retira; en «Conservar el mío» primero confirma la transacción y luego se retira.
- Tras confirmar, se reconcilia el espejo con la revisión del servidor y recién entonces se borran las claves del outbox y de privados.

### 5.7 Recuperación después de reiniciar el navegador

Al arrancar la app, con sesión iniciada:

1. Leer el índice del uid actual y reconstruirlo si falta.
2. Descartar entradas `v` desconocida → `blocked` visible.
3. `inflight` → volver a `pending` (un proceso que se cortó no confirma nada). `conflict` se conserva tal cual, con payload congelado; `resolving` → volver a `conflict` (una resolución a medias no se da por hecha y la entrada **no se borra**).
4. Para cada `pending` vencida (`nextAttemptAt`), intentar el envío. `blocked` por `integrity-mismatch` no se reintenta automáticamente.
5. Los `conflict` **no** se reenvían solos ni se pueden editar: se muestran con las dos versiones para que el atleta decida (comparación remoto/local guardada en la entrada). Si otra escritura concurrente vuelve a provocar conflicto al resolver, se actualiza la versión remota y se conserva el contenido local, sin crear otra entrada.
6. Reconciliar espejos: si existe `cfGroupExec` con una ejecución abierta, restaurar la vista de ejecución; si existe un resultado en el servidor con revisión mayor, actualizar el espejo local (salvo que haya una edición pendiente).
7. Si la ejecución estaba abierta y el cronómetro también, `useWodTimer` restaura el tiempo por reloj de pared (ya implementado).

### 5.8 Indicación visual

- En el día del grupo y en el resultado: chip **«Pendiente de envío»** con el conteo de pendientes del uid.
- En el panel del entrenador: los resultados pendientes **no aparecen** (no están en el servidor); no se inventa un estado «pendiente» para el entrenador.
- En `CrossFit → Grupos`: aviso discreto `1 resultado sin enviar` con acción «Reintentar».
- Los `blocked` muestran el motivo y la acción; nunca desaparecen solos. `integrity-mismatch` se muestra como error de integridad, sin acción de reintento automático.
- En `conflict` y `resolving`: comparación local/remota, **sin campo editable ni CTA «Editar»**; solo «Conservar el mío» / «Conservar el remoto». Así una nueva edición no puede sobrescribir el borrador conflictivo.
- Los `conflict` muestran **«Hay otra versión de este resultado»** con las dos opciones («Conservar el mío» / «Conservar el remoto») y la comparación de marcador, revisión y hora. Nunca se resuelven solos.

---

## 6. Versiones y ejecución

1. Al abrir el día, se lee la versión vigente y se **fija**: `versionId`, `versionNumber`, `programDate`, `dayIndex`, `blockId` y el **snapshot completo del WOD**.
2. El fijado se persiste en `cfGroupExec` **antes** de permitir iniciar el cronómetro. Si el atleta recarga, se restaura exactamente eso.
3. El resultado guarda `versionId`/`versionNumber` inmutables y el snapshot va a `resultDetails`.
4. **Publicar v2 no altera nada**: la ejecución en curso y los resultados ya guardados conservan su versión y su snapshot. El atleta ve v2 recién al volver al día.
5. **Ejecución interrumpida** (cierra la app, se queda sin batería): `cfGroupExec` + `cfTimerState` permiten retomar. Si el atleta decide descartarla, se borra `cfGroupExec` y no se crea resultado: el día queda `Sin registro`.
6. **Ejecución iniciada sin conexión**: permitida solo si la semana está en `cfGroupWeek`. Se fija la versión cacheada y se avisa `Programación guardada · sin conexión`. Si no hay caché, se bloquea el inicio con un mensaje claro (no se ejecuta «a ciegas»).
7. **Versión ya no accesible**: el resultado y su snapshot siguen legibles. El atleta ve el WOD que ejecutó, no el vigente.
8. **Un resultado existente cierra la ejecución**: si ya hay resultado para el bloque y la fecha, no se ofrece «Entrenar» de nuevo; se ofrece «Ver/editar mi resultado». La versión de ese resultado no cambia nunca, aunque la vigente sea otra (§3.1.1).

---

## 7. Sesiones sin WOD

| Tipo de día | `resultType` | Acción del atleta | Métricas | Cuenta en cumplimiento |
|---|---|---|---|---|
| `session` con bloques WOD | `wod` | «Entrenar» | Marcador, tiempo, rondas, reps | Sí |
| `session` sin WOD (movilidad, técnica, tarea) | `session` | «Registrar sesión» | **Ninguna** | Sí |
| `rest` | — | Ninguna | Ninguna | **No** (fuera del denominador) |
| `recovery` | — | Ninguna | Ninguna | **No** (fuera del denominador) |

- Para `resultType: 'session'`, el servicio fija `blockId = 'session'`, `format = 'none'`, `scoreText = 'Sesión completada'` o `'Sesión parcial'`, y **no escribe** `timeSec`, `rounds`, `reps` ni `loadText`.
- `status` sigue siendo `completed`/`partial`: «parcial» significa que no completó lo programado, no un tiempo.
- No se crea ningún documento para `rest` o `recovery`: no hay resultado que inventar y no deben contar como incumplimiento.
- La regla de Firestore refuerza la coherencia mínima: `resultType == 'session'` ⇒ `blockId == 'session'` y sin campos de métricas.
- **Sin espejo en `cfResults`**: no hay WOD ni métricas que copiar, y `CfResult` exige un `format` real. El cumplimiento se consulta en el grupo, no en el historial personal.

---

## 8. Matriz de permisos

| Acción | Propietario del grupo | Atleta miembro | Miembro de otro grupo | No miembro / anónimo |
|---|---|---|---|---|
| Leer programación vigente | ✔ | ✔ | ✘ | ✘ |
| Leer versión no vigente | ✔ | ✘ **[LÍMITE]** | ✘ | ✘ |
| Crear resultado propio | ✘ (no escribe por atletas) | ✔ (solo `athleteId == uid`) | ✘ | ✘ |
| Leer resultado propio | ✔ (todos) | ✔ (solo el suyo) | ✘ | ✘ |
| Editar resultado propio | ✘ | ✔ (solo campos mutables) | ✘ | ✘ |
| Editar resultado ajeno | ✘ | ✘ | ✘ | ✘ |
| Borrar resultado | ✘ | ✘ | ✘ | ✘ |
| Leer snapshot ejecutado | ✔ | ✔ (solo el suyo) | ✘ | ✘ |
| Crear snapshot | ✘ | ✔ (junto con su resultado) | ✘ | ✘ |
| Editar/borrar snapshot | ✘ | ✘ | ✘ | ✘ |
| Listar resultados del grupo | ✔ | ✘ (solo con filtro `athleteId == uid`) | ✘ | ✘ |
| Marcar ausencia | ✔ | ✘ | ✘ | ✘ |
| Quitar ausencia | ✔ | ✘ | ✘ | ✘ |
| Leer ausencias | ✔ | ✘ | ✘ | ✘ |
| Panel de cumplimiento | ✔ | ✘ | ✘ | ✘ |

**Multi-grupo:** los permisos se evalúan por `groupId`. Ser propietario de A no concede nada en B; ser atleta en B no concede nada en A. Ya probado en Etapa 2 (escenario 19) y se repite en Etapa 3.

**Notas y RPE:** no existen en ningún documento del grupo, así que ningún rol puede leerlos desde ahí. Solo el atleta los ve, en su historial personal.

---

## 9. Reglas Firestore que habría que incorporar (propuesta, **no publicada**)

Se añaden tres bloques dentro de `match /cfGroups/{groupId}`. Reutilizan `isGroupOwner`, `isGroupMember`, `groupData` y `versionPath` existentes.

```js
// ── Identidad del resultado: 5 partes exactas, validadas por posición ──
function resultIdOk(resultId, groupId, programDate, blockId) {
  return resultId.split('__').size() == 5
    && resultId.split('__')[0] == 'gr'
    && resultId.split('__')[1] == groupId
    && resultId.split('__')[2] == request.auth.uid
    && resultId.split('__')[3] == programDate
    && resultId.split('__')[4] == blockId;
}

function resultPath(groupId, resultId) {
  return /databases/$(database)/documents/cfGroups/$(groupId)/results/$(resultId);
}

match /results/{resultId} {
  // El dueño ve todos; el atleta solo el suyo.
  allow get: if isGroupOwner(groupId)
    || (isGroupMember(groupId) && resource.data.athleteId == request.auth.uid);

  // La consulta del atleta debe filtrar por athleteId; la regla es la que lo exige.
  allow list: if isGroupOwner(groupId)
    || (isGroupMember(groupId) && resource.data.athleteId == request.auth.uid);

  allow create: if isGroupMember(groupId)
    && request.resource.data.keys().hasOnly([
      'resultId', 'groupId', 'athleteId', 'weekStart', 'programDate', 'dayIndex',
      'versionId', 'versionNumber', 'blockId', 'resultType', 'wodName', 'format',
      'status', 'level', 'scoreText', 'timeSec', 'rounds', 'reps', 'loadText',
      'scalingNotes', 'startedAt', 'finishedAt', 'createdAt', 'updatedAt',
      'revision', 'operationId', 'schemaVersion'
    ])
    && request.resource.data.resultId == resultId
    && request.resource.data.groupId == groupId
    && request.resource.data.athleteId == request.auth.uid
    && resultIdOk(resultId, groupId,
         request.resource.data.programDate, request.resource.data.blockId)
    && request.resource.data.resultType in ['wod', 'session']
    && (request.resource.data.resultType == 'wod'
        || (request.resource.data.blockId == 'session'
            && request.resource.data.format == 'none'
            && !('timeSec' in request.resource.data)
            && !('rounds' in request.resource.data)
            && !('reps' in request.resource.data)))
    && request.resource.data.status in ['completed', 'partial']
    && request.resource.data.level in ['rx', 'scaled', 'beginner', 'adapted']
    && request.resource.data.scoreText is string
    && request.resource.data.scoreText.size() <= 120
    && request.resource.data.weekStart is string
    && request.resource.data.programDate is string
    && request.resource.data.revision == 1
    && request.resource.data.operationId is string
    && request.resource.data.operationId.matches('^op_[A-Za-z0-9_-]{8,64}$')
    // Un solo get cubre existencia y contenido: si no existe, la regla falla.
    && get(versionPath(groupId, request.resource.data.weekStart,
         request.resource.data.versionId)).data.groupId == groupId
    && get(versionPath(groupId, request.resource.data.weekStart,
         request.resource.data.versionId)).data.versionNumber
         == request.resource.data.versionNumber;

  // Corrección propia: identidad y versión inmutables; la revisión solo sube.
  // La regla exige +1 exacto (no se salta ni retrocede) y un `operationId`
  // NUEVO (no se reutiliza el testigo de una escritura anterior). La
  // precondición `baseRevision == remote.revision` la aplica la transacción
  // del cliente, porque `baseRevision` es local y no se guarda en el documento.
  allow update: if isGroupMember(groupId)
    && resource.data.athleteId == request.auth.uid
    && request.resource.data.athleteId == resource.data.athleteId
    && request.resource.data.groupId == resource.data.groupId
    && request.resource.data.resultId == resource.data.resultId
    && request.resource.data.programDate == resource.data.programDate
    && request.resource.data.blockId == resource.data.blockId
    && request.resource.data.resultType == resource.data.resultType
    && request.resource.data.versionId == resource.data.versionId
    && request.resource.data.versionNumber == resource.data.versionNumber
    && request.resource.data.revision == resource.data.revision + 1
    && request.resource.data.operationId is string
    && request.resource.data.operationId.matches('^op_[A-Za-z0-9_-]{8,64}$')
    && request.resource.data.operationId != resource.data.operationId
    && request.resource.data.diff(resource.data).affectedKeys().hasOnly([
      'status', 'level', 'scoreText', 'timeSec', 'rounds', 'reps',
      'loadText', 'scalingNotes', 'startedAt', 'finishedAt', 'updatedAt',
      'revision', 'operationId'
    ])
    && request.resource.data.status in ['completed', 'partial']
    && request.resource.data.scoreText is string
    && request.resource.data.scoreText.size() <= 120;

  // Los resultados no se borran: el cumplimiento no puede maquillarse.
  allow delete: if false;
}

match /resultDetails/{resultId} {
  allow get: if isGroupOwner(groupId)
    || (isGroupMember(groupId) && resource.data.athleteId == request.auth.uid);
  allow list: if false;
  // Se crea junto con el resumen, en el mismo batch: getAfter lo verifica.
  allow create: if isGroupMember(groupId)
    && request.resource.data.resultId == resultId
    && request.resource.data.groupId == groupId
    && request.resource.data.athleteId == request.auth.uid
    && getAfter(resultPath(groupId, resultId)).data.athleteId == request.auth.uid
    && getAfter(resultPath(groupId, resultId)).data.versionId
         == request.resource.data.versionId
    && getAfter(resultPath(groupId, resultId)).data.blockId
         == request.resource.data.blockId;
  allow update, delete: if false;
}

// ── Ausencias: una por atleta y fecha, marcador del propietario ──────
match /attendance/{attendanceId} {
  allow get, list: if isGroupOwner(groupId);
  allow create: if isGroupOwner(groupId)
    && attendanceId.split('__').size() == 2
    && attendanceId.split('__')[0] == request.resource.data.athleteId
    && attendanceId.split('__')[1] == request.resource.data.date
    && request.resource.data.groupId == groupId
    && request.resource.data.absent == true
    && request.resource.data.athleteId in groupData(groupId).memberIds
    && request.resource.data.athleteId != groupData(groupId).ownerId
    && request.resource.data.keys().hasOnly([
      'athleteId', 'date', 'weekStart', 'absent', 'updatedAt', 'updatedBy'
    ]);
  allow update: if false;
  allow delete: if isGroupOwner(groupId);
}
```

### 9.1 `get`, `exists` y `getAfter`: uso y límites

| Función | Dónde se usa | Coste | Nota |
|---|---|---|---|
| `exists(path)` | `isGroupMember`/`isGroupOwner` (ya existente) | 1 acceso | No usar además `get` sobre el mismo path si alcanza con uno |
| `get(path)` | `groupData`, `versionPath` | 1 acceso | Un `get` que no existe **falla la regla**: no hace falta `exists` previo |
| `getAfter(path)` | Alta del snapshot | 1 acceso | Solo para verificar el estado **post-batch**; no disponible en `list` |

- **Límites de Firestore**: 10 accesos a documentos por request de un documento y 20 por consulta o transacción. Cada `get`/`exists`/`getAfter` cuenta; los paths repetidos dentro de una misma evaluación se cachean.
- **El 10/20 son llamadas de acceso a documentos de las reglas**, no operaciones del cliente ni comparaciones de campos.
- **Una sola lectura en la transacción**: el servicio hace un `transaction.get()` del resultado y lee de **ese mismo snapshot** tanto `operationId` como `revision`. No hace falta un segundo `transaction.get()` para comparar ambos campos. La comprobación de contenido (§4.3) se hace sobre los campos ya leídos.
- **`resource.data` no cuesta acceso**: las expresiones sobre `resource.data` (y sobre `request.resource.data`) son comparaciones en memoria, **no** equivalentes a una nueva llamada `get()`.
- **Estimación, no medición**: los conteos de abajo son cálculo de diseño; se verifican en el emulador según §9.3. **No se presenta el presupuesto como comprobado antes de ejecutar esas pruebas.**
- **Sin coste extra**: `operationId`, `revision` y los campos de identidad se validan con comparaciones de campos; no consumen accesos a documentos.
- **Presupuesto real de un alta** (batch de 2 documentos): resultado = `isGroupMember` (2) + 1 `get` de versión = 3; snapshot = `isGroupMember` (2, cacheados) + 1 `getAfter` = 1 nuevo. Total ≤ 4 de 10. Holgado.
- **Consulta del panel**: `isGroupOwner` son 2 accesos por evaluación de query; el límite es 20. Holgado.
- **Evitar validaciones repetitivas**: por eso el alta valida la versión con **un solo `get`** (existencia + `groupId` + `versionNumber`) y no con `exists` + `get` + `getAfter`. Igual en el update: no se revalida la versión, porque es inmutable y ya se validó al crear.
- `getAfter` **no** se usa en `results`: no hay nada que verificar en el post-estado de un documento aislado.
- **[LÍMITE]** Las reglas no pueden hacer aritmética de fechas: que `programDate` caiga dentro de `weekStart..+6` lo valida el servicio. Un atleta solo puede generar ruido en su propio registro, nunca en el de otro.

### 9.2 Consultas diseñadas para cumplir las reglas

| Consumidor | Consulta | Por qué cumple |
|---|---|---|
| Atleta, su resultado del día | `getDoc(results/{resultId})` | `athleteId == uid` en el documento |
| Atleta, sus resultados de la semana | `where('athleteId','==',uid).where('weekStart','==',w)` | La regla exige el filtro; sin él, Firestore rechaza la query |
| Entrenador, semana | `where('weekStart','==',w)` | `isGroupOwner` autoriza el listado completo |
| Entrenador, ausencias | `where('weekStart','==',w).where('absent','==',true)` | Devuelve solo las marcadas; sin índice compuesto (filtros de igualdad) |
| Nadie | `collectionGroup('results')` | No existe regla que lo permita: denegado |

**No se confía en el filtrado del cliente**: la regla es la que obliga a filtrar. Un atleta que omita `athleteId` recibe un error, no los resultados de otros.

### 9.3 Verificación obligatoria en el emulador

El presupuesto de §9.1 es una **estimación de diseño, no una medición comprobada**. La implementación debe verificarlo en Firebase Emulator antes de dar la tarea por terminada:

| # | Verificación | Cómo se comprueba |
|---|---|---|
| 1 | Alta atómica de resultado + snapshot | `writeBatch` de 2 documentos: ambos existen o ninguno; un batch con solo el snapshot se deniega |
| 2 | Accesos de las reglas por documento | El alta del resultado funciona (si excediera el límite, sería `permission-denied`); se documenta el conteo declarado de §9.1 |
| 3 | Límite de 10 accesos por request de un documento | Fixture de reglas de prueba (`tests/fixtures/firestore.rules.limits`) con N `get`; con 10 permite y con 11 deniega |
| 4 | Límite de 20 accesos por operación múltiple | Mismo fixture aplicado a un batch: 20 permite, 21 deniega |
| 5 | Denegación al exceder los límites | El fixture anterior debe fallar con `permission-denied`, no con un error genérico |
| 6 | Permisos por propietario y atleta | Matriz de §12.2 completa (atleta propio sí, ajeno no, propietario lista, propietario no escribe) |
| 7 | Sin acceso a borradores privados | Un miembro (y el propio atleta) no puede leer `weekDrafts` ni versiones no vigentes: `permission-denied` |
| 8 | Una sola lectura del resultado por transacción | Test unitario con `get` espía: exactamente 1 `transaction.get()` por envío, del que salen `operationId` y `revision`; sin segundo `get()` |

- El fixture de límites se ejecuta en un proyecto de emulador aparte (`demo-althea-limits`) y **nunca** se despliega: caracteriza el comportamiento de la plataforma, no cambia las reglas del producto.
- La prueba de volumen de 60 integrantes × 5 días (§12.4) forma parte de los criterios de aceptación y se corre contra el emulador con las reglas reales.

---

## 10. Componentes existentes que se reutilizan

| Componente / servicio | Reutilización | Cambio |
|---|---|---|
| `getPublishedWeek` | Leer la versión del día | Ninguno |
| `CfGroupProgramDay/Session/Block` | Modelo del contenido | Ninguno |
| `programmingDates` | Semana local, 7 días | Ninguno |
| `CfWodDetail` | Detalle del WOD en ejecución y en el resultado | Ninguno |
| `useWodTimer` + `wodTimer` | Cronómetro y lógica por formato | Ninguno |
| `formatClock`, `parseTimeInput`, `wodToTimerConfig` | Formato y parseo | Ninguno |
| `cfStore.newResult` | Historial personal | Solo se le pasa `id` y `date` |
| `applyDownloadPolicy` | Política de descarga | Una condición para ids `gr__` (§4.4) |
| `AltheaCard/Button/Badge/Input/Select/Textarea/Empty` | UI | Ninguno |
| `groupRoleFor` | Rol por grupo | Ninguno |
| Reglas `isGroupOwner` / `isGroupMember` / `versionPath` | Autorización | Se usan desde los nuevos bloques |
| Patrón de spec Playwright con emulador | QA visual | Se extiende |

**Extracción mínima propuesta:** mover `buildScoreText` y el tipo `ResultForm` de `CrossfitWod.tsx` a `src/services/crossfit/resultForm.ts` para compartirlos sin duplicar. Refactor pequeño, cubierto por los tests existentes de `CrossfitWod`.

---

## 11. Componentes y servicios nuevos

| Archivo nuevo | Responsabilidad |
|---|---|
| `src/services/crossfit/groups/resultTypes.ts` | Tipos `CfGroupResult`, `CfGroupResultDetail`, `CfGroupAttendance`, estados derivados |
| `src/services/crossfit/groups/resultIds.ts` | `buildResultId`, `parseResultId`, `buildAttendanceId`, `newOperationId` (puro, valida 5 partes) |
| `src/services/crossfit/groups/resultPayload.ts` | Lista blanca de campos, serialización sin `undefined`, validación por formato y tamaño |
| `src/services/crossfit/groups/resultsService.ts` | `saveGroupResult`, `getMyResult`, `listWeekResults`, `markAbsence`, `clearAbsence`, `listAbsences`; transacción con un solo `get`, idempotencia por `operationId` y error `integrity-mismatch` |
| `src/services/crossfit/groups/resultOutbox.ts` | Entradas versionadas con `operationId` + payload inmutables, índice, backoff, clasificación de errores, conflicto congelado, resolución segura y reconciliación |
| `src/services/crossfit/groups/weekCache.ts` | Caché de la semana publicada + poda por uid |
| `src/services/crossfit/groups/executionPin.ts` | Fijar/restaurar la ejecución con snapshot |
| `src/services/crossfit/resultForm.ts` | Helpers puros compartidos del formulario |
| `src/pages/crossfit/CrossfitGrupoEjecucion.tsx` | Vista de ejecución + cronómetro + formulario |
| `src/pages/crossfit/CrossfitGrupoResultados.tsx` | Panel del entrenador + marcar/quitar ausencia |
| `scripts/firestore-results-e2e.mjs` | Matriz de permisos y contrato en emulador |
| `tests/grupos-resultados-emulator.spec.ts` | QA autenticada + capturas + galería |

**Modificaciones mínimas a archivos existentes**

- `CrossfitGrupoProgramacion.tsx`: acción «Entrenar» / «Registrar sesión» / «Ver mi resultado» en el día de hoy (solo miembro), con comparación local/remota y edición bloqueada si hay conflicto; sin cambiar la edición del entrenador.
- `CrossfitGrupoDetalle.tsx`: renderizar el panel «Resultados» cuando `isOwner`.
- `CrossfitWod.tsx`: importar los helpers extraídos (sin cambio funcional).
- `sync.ts`: la condición `gr__` en `applyDownloadPolicy`.
- `accountWipe.ts`: dos prefijos nuevos en `USER_DATA_PREFIXES` (solo afecta la eliminación de cuenta).
- `firestore.rules`: los tres bloques de §9 (**no se publican** sin autorización).
- `.github/workflows/ci.yml`: sumar el script de emulador y el spec nuevo.

---

## 12. Estrategia de pruebas

### 12.1 Unitarias (Vitest, sin red)

1. `buildResultId`: 5 partes, determinístico, distinto por grupo/atleta/fecha/bloque; rechaza `blockId` con `__`.
2. `parseResultId`: rechaza 4 o 6 partes, prefijo distinto de `gr`, y cualquier id `uuid` del historial individual.
3. Payload sin `undefined` en ningún nivel (regresión del defecto de Etapa 2).
4. Validación por formato: tiempo en `FOR_TIME`/`CHIPPER`, rondas+reps en `AMRAP`; `session` sin métricas.
5. `status` incompleto conserva lo alcanzado; `completed` exige marcador.
6. Snapshot: se serializa, se rechaza > 100 KB, no incluye notas ni RPE.
7. Outbox: entrada versionada, índice reconstruible, `v` desconocida → `blocked`, tope de 50.
8. Outbox: `inflight` vuelve a `pending` al arrancar; `permission-denied` no borra.
9. Backoff: secuencia 2/4/8… con tope; `unauthenticated` detiene sin borrar.
10. Idempotencia: dos envíos con el mismo `operationId` → el segundo se reconoce como aplicado, no escribe y no incrementa la revisión.
11. Operaciones distintas con el mismo `updatedAt` → no se confunden (las separa el `operationId`).
12. Revisiones: crear = 1; update = `baseRevision + 1`; un envío con `baseRevision` distinto **no escribe** y devuelve conflicto.
13. Conflicto: la entrada queda en cola con `state: 'conflict'`; «Conservar el mío» genera **nuevo** `operationId` y `baseRevision = remote.revision`; «Conservar el remoto» sale de la cola y actualiza el espejo; nunca hay merge por campo ni decisión por `updatedAt`.
14. Alta duplicada: `baseRevision: 0` con documento existente → conflicto, no sobrescritura.
15. `applyDownloadPolicy`: id `gr__` se actualiza por revisión; id `uuid` sigue `history-preserved`; una edición local pendiente nunca se descarta por una descarga.
16. Caché de semana: guardar, leer, podar, namespace por uid, no cachear borradores.
17. Estados derivados: resultado > ausencia > sin registro; `rest`/`recovery` fuera del denominador.
18. Privacidad: el payload de grupo nunca incluye `notes` ni `rpe`.
19. Sesión sin WOD: `resultType: 'session'` no crea espejo en `cfResults` ni escribe métricas.
20. Identidad: componentes con `__` o fuera de la lista blanca se rechazan; la fecha se deriva de `weekStart + dayIndex` y no del reloj del dispositivo (misma fecha con TZ distinta).
21. Un resultado existente no permite iniciar otra ejecución; la corrección conserva `versionId`.
22. Operación inmutable: reenviar con el mismo `operationId` no altera ni el id ni el payload; todos los campos de la operación se comparan con el remoto.
23. `integrity-mismatch`: mismo `operationId` con contenido distinto → error de integridad, sin confirmar, sin escribir y con la entrada conservada en `blocked`.
24. Conflicto congelado: con `state: 'conflict'` una nueva edición se rechaza y el payload sigue byte a byte igual; solo «Conservar el mío» / «Conservar el remoto» pueden cambiarlo.
25. Resolución: «Conservar el remoto» escribe el espejo antes de borrar la entrada; si falla la escritura, la entrada sigue ahí. «Conservar el mío» borra solo tras confirmar la transacción.
26. Conflicto en cadena: durante la resolución otra escritura cambia la revisión → vuelve a `conflict` con el mismo contenido local, sin segunda entrada.
27. Transacción con un solo `transaction.get()`: de esa misma lectura salen `operationId` y `revision`; no hay segundo `get()`.

### 12.2 Emulador (Auth + Firestore, `scripts/firestore-results-e2e.mjs`)

1. Atleta miembro crea resultado + snapshot en batch → 200.
2. Atleta con `athleteId` ajeno → 403.
3. Atleta escribe el id de otro → 403.
4. Id con 4 o 6 partes, o sin el grupo correcto → 403.
5. Usuario ajeno no lee ni escribe → 403.
6. Atleta lee el suyo; sin filtro `athleteId` la query falla → 403.
7. Entrenador lista todos los de la semana → 200.
8. Entrenador no puede crear ni actualizar resultados → 403.
9. `versionId` inexistente o de otro grupo → 403.
10. Update de identidad/versión → 403; de marcador con `revision + 1` → 200; sin incrementar `revision` → 403.
11. Delete por cualquiera → 403.
12. Publicar v2 no altera el resultado en v1; el snapshot sigue legible.
13. Repetir el alta desde el servicio con el mismo `operationId`: la transacción lo detecta, no escribe y no sube la revisión. Un `create` crudo sobre el documento existente se deniega (la regla de update exige `revision + 1` y `operationId` nuevo).
14. `session` con `timeSec` → 403; `session` válido → 200.
15. Ausencias: solo dueño; atleta → 403; `athleteId` fuera de `memberIds` → 403; borrar → 200 para el dueño.
16. Cuenta propietaria de A y atleta en B: permisos distintos por grupo.
17. El servicio no escribe en `users/{uid}` (aislamiento de dominios).
18. Snapshot huérfano (sin resultado en el batch) → 403.
19. Alta atómica: el batch escribe resultado + snapshot; con el snapshot solo, 403 y ningún documento.
20. Límite de 10 accesos por documento y 20 por operación múltiple: fixture de límites permite 10/20 y deniega 11/21 (§9.3).
21. Miembro y atleta no pueden leer `weekDrafts` ni versiones no vigentes → 403.
22. Dos dispositivos, edición concurrente: A escribe `revision 2`; B, con `baseRevision: 1`, recibe conflicto y el documento remoto queda intacto.
23. Sincronización tras un período sin conexión: A y B editan offline desde la misma revisión; el primero que envía gana, el segundo queda en `conflict` sin pérdida.
24. «Conservar el mío» tras conflicto: nuevo `operationId`, escribe `remote.revision + 1` → 200. «Conservar el remoto»: no hay escritura en Firestore; el espejo local se escribe con el remoto y la entrada se cierra después.
25. Revisión que salta más de +1 o retrocede → 403.
26. Update que reutiliza el `operationId` existente → 403.
27. `operationId` mal formado (sin `op_`, > 64) → 403.
28. Mismo `operationId` con contenido distinto, enviado desde el servicio: no se confirma como aplicado, devuelve `integrity-mismatch` y el documento remoto sigue igual.
29. Conflicto en cadena en emulador: A y B parten de la misma revisión; C escribe durante la resolución de B; B recibe otro conflicto y su contenido local permanece intacto.
30. «Conservar el remoto» con la escritura del espejo forzada a fallar: no se borra la entrada del outbox y el conflicto sigue visible.

### 12.3 Playwright autenticado (emulador, 390×844 y 1440×900)

1. Atleta: grupo → hoy → entrenar → cronómetro → finalizar → guardar → éxito; «Ver mi resultado».
2. Recarga en ejecución: se restaura día, bloque, versión, snapshot y cronómetro.
3. Sin conexión: guardar → «pendiente»; reconectar → sincroniza y el aviso desaparece.
4. Recarga sin conexión: el pendiente sigue y se envía después.
5. Editar resultado propio y ver el cambio (y el espejo en Progreso).
6. Atleta no ve resultados de otro ni controles de edición del plan.
7. Entrenador: panel con los tres estados; marcar y quitar ausencia; no puede editar marcadores.
8. Resultado + ausencia previa: el panel muestra `Registró`, no `No asistió`.
9. Publicar v2 durante una ejecución v1: el resultado queda en v1 y el panel lo muestra así.
10. Conflicto entre dos dispositivos: se muestra «Hay otra versión de este resultado», se comparan ambas y se elige; el aviso desaparece solo al resolverlo.
11. Capturas + galería por rol/pantalla/tamaño, como en Etapa 2.
12. Sin desbordamiento horizontal, sin solapamientos, botones ≥ 44 px, sin `pageerror` ni `console.error` inesperados.

### 12.4 Prueba de volumen (más de 30 integrantes)

- **Escenario**: 60 integrantes × 5 días de sesión = 300 resultados y hasta 300 ausencias.
- **Presupuesto objetivo**: ~310 lecturas por actualización manual (1 puntero de semana + hasta 300 resultados + solo ausencias marcadas). Es una **estimación de diseño**, no una medición comprobada; se valida en el emulador con las reglas reales.
- **Unitario**: el servicio emite exactamente **2 consultas** (resultados de la semana + ausencias marcadas) y **0 lecturas por atleta**; el render del día seleccionado no supera 60 filas.
- **Emulador**: 60 integrantes × 5 días escriben resultados; el dueño los obtiene con una consulta y la actualización manual se mantiene dentro del presupuesto; sin listeners y sin lecturas por integrante.
- **Condición aprobada**: sin actualizaciones en tiempo real y con actualización manual. Si el grupo crece a cientos, la vista agregada por día (contadores) se difiere a Etapa 4.

### 12.5 Puertas generales del CI

`npm ci` · `npm audit --audit-level=low` · `tsc --noEmit` · `lint` · `build` · `vitest run` · `check:release` · Playwright Chromium (subconjunto) · emuladores (4 suites actuales + la nueva).

### 12.6 Idempotencia y conflictos — escenarios obligatorios

Los nueve escenarios son requisito de aceptación. Los siete primeros son los acordados; los dos últimos cubren la integridad de la operación y el bloqueo de la edición durante un conflicto. Cada uno indica dónde se prueba; ninguno se puede omitir.

| # | Escenario | Dónde | Resultado exigido |
|---|---|---|---|
| 1 | Escritura remota correcta y **respuesta perdida** antes de limpiar el outbox | Unitario (transacción simulada) + emulador | La entrada sigue pendiente; al reintentar se reconoce por `operationId`, no se reescribe y se retira de la cola |
| 2 | **Reenvío de la misma operación** | Unitario + emulador | Se reconoce por `operationId`; la revisión queda en el valor ya escrito y no incrementa de nuevo |
| 3 | Dos operaciones **distintas con el mismo `updatedAt`** | Unitario | No se confunden: se distinguen por `operationId`; ambas pueden aplicar si las revisiones lo permiten |
| 4 | Dos dispositivos con la **misma `baseRevision`** | Emulador + Playwright | Solo una escritura gana; la segunda recibe conflicto |
| 5 | La segunda operación queda en `conflict` | Emulador + Playwright | `state: 'conflict'`, contenido local intacto, remoto sin cambios |
| 6 | **Conservar el mío** | Unitario + emulador + Playwright | Nueva operación (`operationId` nuevo) condicionada a `remote.revision`; escribe `remote.revision + 1` |
| 7 | **Conservar el remoto** | Unitario + emulador + Playwright | El espejo local se escribe con el remoto y solo después se cierra la entrada; si falla la escritura, el outbox sigue intacto |
| 8 | Mismo `operationId` con contenido distinto | Unitario + emulador | `integrity-mismatch`: no se confirma como aplicado, no se escribe y la entrada local se conserva |
| 9 | Intento de editar durante un conflicto | Unitario + Playwright | Sin campo editable: el payload conflictivo no se reemplaza; tras una escritura concurrente vuelve a `conflict` con el mismo contenido local |

- Reinicios: los escenarios 1, 2 y 5 se repiten recargando la app entre el envío y la limpieza (la entrada se lee de `localStorage`).
- Cortes de red: los escenarios 4 y 5 se ejecutan con `context.setOffline(true)` y reconexión posterior.
- Doble dispositivo: 4, 5, 6 y 7 usan dos contextos de navegador con el mismo uid.

---

## 13. Riesgos técnicos y medidas preventivas

| Riesgo | Impacto | Medida |
|---|---|---|
| Reglas de `list` mal filtradas | Fuga de resultados entre atletas | Regla exige `athleteId == uid`; prueba negativa en emulador |
| Escritura no atómica entre Firestore, Dexie y `localStorage` | Registro perdido o duplicado | Orden fijo, pasos idempotentes por `operationId` y recuperación por tabla (§4.2) |
| Outbox corrupto o lleno | Pérdida de registros | Validación al leer, tope por uid, `blocked` visible, nunca borrar por error |
| `localStorage` desalojado por el navegador | Pérdida de pendientes | Vaciar apenas haya red; el espejo en Dexie y el servidor son la copia |
| Espejo divergente tras editar | Historial personal desactualizado | El grupo es autoritativo; reconciliación por revisión al confirmar y al arrancar |
| Edición concurrente entre dispositivos | Pérdida silenciosa de una corrección | Transacción con `baseRevision`, conflicto explícito y decisión del atleta (§4.3); nunca LWW |
| Respuesta perdida tras escribir | Duplicado o revisión inflada | `operationId` persistido en el remoto: el reenvío se reconoce y no reescribe (§4.3) |
| Confundir dos operaciones distintas | Pérdida o doble aplicación | `operationId` único por operación; `updatedAt` nunca identifica (§4.3) |
| Mismo `operationId` con payload modificado | Confirmar como aplicado un contenido ajeno | Comparación campo por campo con el snapshot leído; `integrity-mismatch` y entrada conservada (§4.3) |
| Editar mientras hay conflicto | Sobrescribir el borrador conflictivo | Payload congelado, UI sin edición, una sola entrada por `resultId` (§4.3, §5.1) |
| Borrar el outbox a mitad de una resolución | Pérdida del pendiente antes de resolver | `resolving`: borrar solo tras confirmar escritura del espejo o transacción (§5.6) |
| Conflicto en cadena durante la resolución | Pérdida de la corrección local | Vuelta a `conflict` con el mismo payload y la revisión remota actualizada |
| Excepción `gr__` mal aplicada | Romper el append-only histórico | Condición limitada al prefijo + test de regresión de ids `uuid` |
| Cronómetro único `active` | Se pierde un entreno individual en curso | Confirmación antes de reemplazar |
| Zona horaria / cruce de medianoche | Resultado en el día equivocado | `programDate` se fija al iniciar; nunca `toISOString().slice(0,10)` |
| Snapshot grande | Documento rechazado | Límite de 100 KB validado antes de enviar |
| Ausencia marcada y resultado posterior | Estado contradictorio | El resultado prevalece; el panel avisa y ofrece quitar la ausencia |
| Índices compuestos | Consultas que fallan en producción | Solo filtros de igualdad; sin `orderBy`; orden en cliente |
| Panel con muchos integrantes | Lecturas excesivas | 2 consultas por semana, sin tiempo real, día seleccionado acotado |
| Publicación durante ejecución | Confusión de versión | Fijado explícito + versión visible en cabecera y resultado |
| Cambios en el flujo individual | Regresión del entrenamiento personal | No se toca `cfWods/cfSchedule/cfResults/cfMarks/cfTimerState`; tests existentes obligatorios |
| Reglas con demasiados accesos | Denegaciones inesperadas | Presupuesto verificado en emulador (§9.3) con fixture que deniega 11/21 accesos |

---

## 14. Criterios verificables de aceptación

1. El `resultId` tiene 5 partes y coincide con grupo, atleta, fecha y bloque; dos grupos con el mismo `blockId` generan ids distintos.
2. Un atleta miembro ejecuta la sesión de hoy y guarda un resultado; aparecen `results/{id}` y `resultDetails/{id}` con `versionId`, `versionNumber` y `programDate` correctos.
3. El resultado se refleja en `Crossfit → Progreso` con el mismo id, sin cambios de esquema.
4. Editar el marcador propaga la edición al historial personal y a otros dispositivos del atleta; el resto del historial sigue append-only.
5. Un segundo atleta **no** puede leer el resultado del primero (UI y REST directo → 403).
6. Un usuario ajeno no puede leer ni escribir nada del grupo (403).
7. El entrenador ve `Registró / Sin registro / No asistió`, el porcentaje de cumplimiento y la marca de hora de la última actualización.
8. Marcar y quitar una ausencia no altera ningún resultado; un resultado posterior prevalece sobre la ausencia y el panel lo refleja.
9. Guardar sin conexión deja el resultado `pendiente`; al reconectar se envía una sola vez y el aviso desaparece.
10. Recargar el navegador con un pendiente lo conserva y lo envía al reconectar.
11. Recargar durante la ejecución restaura día, bloque, versión, snapshot y cronómetro.
12. Publicar v2 mientras un atleta ejecuta v1 no cambia el resultado ni su versión; el WOD ejecutado sigue consultable.
13. Un día `session` sin WOD se registra como cumplimiento sin métricas y sin espejo en `cfResults`; `rest` y `recovery` no generan resultado ni cuentan.
14. Ningún atleta puede crear, editar ni borrar resultados de otro; nadie puede borrar resultados; el propietario tampoco puede editar por el atleta.
15. `notes` y `rpe` no aparecen en ningún documento de `cfGroups`.
16. La prueba de volumen con 60 integrantes × 5 días se ejecuta en el emulador y se mantiene dentro del presupuesto objetivo (~310 lecturas), sin tiempo real y con actualización manual.
17. `tsc`, `lint`, `vitest`, `build`, `check:release`, emuladores y Playwright pasan en CI.
18. Dexie sigue en v29 y `cfWods/cfSchedule/cfResults/cfMarks/cfTimerState` conservan su estructura.
19. No hay escrituras en `users/{uid}` originadas por el servicio de resultados de grupo (salvo el espejo `cfResults` del propio atleta).
20. Capturas móvil y escritorio revisadas, con galería local por rol y tamaño.
21. Editar el mismo resultado desde dos dispositivos sin red produce un **conflicto explícito**; ninguna edición se pierde y el documento remoto no se sobrescribe sin decisión del atleta.
22. La identidad rechaza componentes con `__` o fuera de la lista blanca; la misma semana produce la misma `programDate` con zonas horarias distintas.
23. Los límites de 10 accesos por documento y 20 por operación múltiple se verifican en el emulador, y las reglas reales no los exceden (§9.3).
24. Ningún resultado pendiente se elimina por antigüedad, falta de conexión, cierre de sesión o cambio de UID.
25. Un reenvío con el mismo `operationId` no incrementa la revisión ni duplica el documento; el remoto conserva el `operationId` de la última operación aplicada.
26. Dos operaciones distintas con el mismo `updatedAt` no se confunden: se identifican por `operationId`.
27. Tras un conflicto, «Conservar el mío» usa un `operationId` nuevo condicionado a la revisión remota actual; «Conservar el remoto» escribe el espejo con el remoto y solo después cierra la entrada (sin escribir en Firestore).
28. Un grupo con id fuera de la lista blanca no rompe nada existente: solo el alta de resultados se rechaza con un error explícito, sin migrar ni renombrar.
29. Durante un conflicto no hay edición posible: el payload local queda congelado, la UI solo ofrece las dos opciones y existe una sola entrada por `resultId`.
30. La entrada del outbox no se elimina antes de confirmar la resolución; si falla la escritura del espejo o la transacción, el conflicto sigue visible con su contenido.
31. Un `operationId` coincide con contenido distinto → error de integridad: no se confirma como aplicado, no se escribe y la entrada se conserva.
32. Si otra escritura concurrente provoca un segundo conflicto durante la resolución, la operación vuelve a `conflict` con el mismo contenido local y la revisión remota actualizada; no se crean intentos ni borradores nuevos.
33. El envío hace **una sola lectura** del documento en la transacción y obtiene de ella `operationId` y `revision`; los límites 10/20 se atribuyen a llamadas de acceso de las reglas, no a `resource.data`.

---

## 15. Secuencia de implementación (tareas pequeñas)

| # | Tarea | Entregable | Prueba |
|---|---|---|---|
| 1 | `resultTypes` + `resultIds` (incluye `newOperationId`) + `resultPayload` + `resultForm` | Servicios puros | Unitarias 1-6, 20 |
| 2 | `resultsService` (guardar/leer/listar/ausencias) con transacción, un solo `get`, `operationId`, comparación de contenido, `baseRevision` y conflicto | Servicio Firestore | Unitarias 10-15, 22-23, 27 |
| 3 | Bloques de reglas + `firestore-results-e2e.mjs` + fixture de límites | Matriz de permisos y accesos | Emulador 1-30 |
| 4 | `resultOutbox` + `weekCache` + `executionPin` | Offline, conflicto congelado, resolución segura y fijado | Unitarias 7-9, 16, 24-26, §12.6 |
| 5 | Condición `gr__` en `applyDownloadPolicy` + prefijos en `accountWipe` | Contrato de sync | Unitarias 15 |
| 6 | `CrossfitGrupoEjecucion` + CTA en el día de hoy | Recorrido del atleta | Playwright 1-2 |
| 7 | «Ver mi resultado» + edición bloqueada en conflicto + resolución | Consulta y corrección | Playwright 5, 10, §12.6 (6-9) |
| 8 | `CrossfitGrupoResultados` + marcar/quitar ausencia | Panel del entrenador | Playwright 7-8 |
| 9 | Spec Playwright + capturas + galería + prueba de volumen | QA visual y rendimiento | Playwright 1-12, volumen, §12.6 completo |
| 10 | CI, puertas completas, revisión visual, informe | PR de Etapa 3 | Todas |

Cada tarea entra en un commit local revisable. Sin push, sin merge, sin despliegue.

---

## 16. Decisiones del propietario y estado de aprobación

### 16.1 Decisiones aprobadas (se implementan así)

| # | Decisión | Resolución aprobada |
|---|---|---|
| 1 | Identidad del resultado | `gr__{groupId}__{athleteId}__{programDate}__{blockId}`, 5 partes validadas por posición, lista blanca por componente y sin `__` interno; `versionId`/`versionNumber` inmutables; **un solo resultado lógico por bloque y fecha** (§3.1.1) |
| 2 | Doble escritura | Grupo = fuente de verdad; espejo `cfResults` con el mismo id; orden fijo, pasos idempotentes, reconciliación por revisión; append-only intacto salvo ids `gr__` |
| 3 | Offline | `localStorage` versionado, namespace por uid, privados separados, backoff, `blocked`/`conflict` sin borrado, confirmación del servidor, restauración al arrancar |
| 4 | Versiones | Versión + snapshot fijados al iniciar; snapshot inmutable en `resultDetails`; publicar no altera ejecuciones |
| 5 | Ausencias | Un documento por atleta y fecha; solo el propietario marca y quita; el resultado prevalece |
| 6 | Reglas | Matriz completa, consultas que cumplen, presupuesto de `get`/`exists`/`getAfter` verificado en emulador (§9.3) |
| 7 | Sesiones sin WOD | `resultType: 'session'` sin métricas; `rest`/`recovery` no cuentan |
| 8 | Panel | Sin tiempo real, actualización manual con hora, 2 consultas por semana, prueba con 60 integrantes |
| 9 | Espejo de sesiones sin WOD | No se crea: no hay WOD ni métricas que copiar y `CfResult` exige `format`; el cumplimiento queda en el grupo |
| 10 | Idempotencia | `operationId` único por operación lógica, generado al crear la entrada del outbox, inmutable en los reintentos y registrado en el documento remoto; la transacción lo comprueba **antes** de `baseRevision` (§4.3) |
| 11 | Identidad de resultado (producto) | **Aprobado:** una identidad por grupo, atleta, fecha programada y bloque |
| 12 | Repetición del bloque | **Aprobado:** repetir el mismo bloque en esa fecha significa **corregir** el resultado, no crear otro |
| 13 | Intentos independientes | **Aprobado:** no se admiten en esta etapa |
| 14 | `versionId` | **Aprobado:** queda **fuera** de la identidad; es atributo inmutable del resultado |
| 15 | Snapshot | **Aprobado:** el snapshot inmutable conserva la versión ejecutada y es suficiente para reconstruir el WOD |
| 16 | Edición durante un conflicto | **Aprobado:** una sola entrada por `resultId`, payload conflictivo congelado, UI sin edición, solo «Conservar el mío» / «Conservar el remoto»; el outbox no se elimina antes de confirmar la resolución; si vuelve a haber conflicto, se conserva el mismo contenido local (§4.3) |
| 17 | Inmutabilidad de la operación | **Aprobado:** `operationId` + payload se escriben juntos una sola vez; el reintento no cambia el contenido; una operación nueva tiene id nuevo; id coincidente con contenido distinto = `integrity-mismatch`, entrada conservada (§4.3) |
| 18 | Presupuesto de lecturas | **Aclarado aprobado:** un solo `transaction.get()` aporta `operationId` y `revision`; el 10/20 cuenta llamadas de acceso de las reglas, no expresiones sobre `resource.data`; verificación en emulador sigue siendo obligatoria (§9.1, §9.3) |
| A | Lectura de versiones anteriores | **Aprobado: no se amplía.** El snapshot inmutable de `resultDetails` es suficiente para reconstruir el WOD ejecutado |
| B | Conflictos entre dispositivos | **Resuelto: sin LWW.** `revision` incremental + `baseRevision` local + transacción que compara la revisión actual; si no coincide, conflicto explícito sin sobrescribir, la operación queda en cola y el atleta elige (§4.3). Sin merge por campo; `updatedAt` es informativo |
| C | Cola local | **Aprobado: sin TTL.** Los pendientes no se eliminan por antigüedad, falta de conexión ni cambio de sesión |
| D | Presupuesto del panel | **Aprobado con condición:** objetivo ~310 lecturas para 60 integrantes × 5 días, sin tiempo real y con actualización manual; se verifica en el emulador |
| E | Snapshot visible al propietario | **Aprobado:** puede consultar el WOD ejecutado, sin acceso a notas privadas ni otros datos personales del atleta |
| F | Aislamiento de la cola | **Aprobado:** cada cola pertenece a un UID; nunca se envían operaciones de otro UID con la sesión actual |

### 16.2 Condiciones y límites que permanecen

| # | Condición / límite | Estado |
|---|---|---|
| D | El presupuesto de ~310 lecturas es una **estimación de diseño**, no una medición comprobada; debe validarse en el emulador con 60 × 5 (§9.3, §12.4) | Aprobado como objetivo; verificación pendiente de la implementación |
| E | El propietario ve el snapshot del WOD ejecutado; **no** ve `notes`, `rpe` ni datos privados. Las notas viven solo en `users/{uid}` | Aprobado; cubierto por diseño y por pruebas negativas |
| C | Sin TTL: una cola de una cuenta que no vuelve queda inerte e invisible para otros UID. El tope por uid y global acota el espacio | Aprobado |
| B | El conflicto se resuelve a mano (dos opciones). No hay merge por campo ni resolución automática; mientras dura, la edición está bloqueada y no se crean borradores nuevos | Aprobado; detallado en §4.3 y §5.1 |
| — | El presupuesto de 10/20 accesos no está comprobado: es estimación de diseño hasta correr las reglas reales en el emulador | Aprobado como objetivo; verificación pendiente de la implementación (§9.3) |
| — | El atleta no puede releer el plan completo de una versión no vigente (sí el WOD ejecutado, vía snapshot) | Aprobado (A) |
| — | Un segundo intento independiente del mismo bloque y fecha no existe: la repetición corrige el resultado único | Aprobado; si se quiere historial de intentos, va a Etapa 4 |
| — | `resultType: 'session'` no aparece en el historial personal (`cfResults`) | Aprobado; se consulta en el grupo |
| — | Grupos con id fuera de la lista blanca (p. ej. creados a mano en Console): el alta de resultados se rechaza con error explícito; no se migra ni se renombra (§3.1.2) | Aprobado; ninguna ruta del código genera ids así |

**Nada de esta lista bloquea la implementación.** Queda pendiente únicamente la autorización expresa para comenzar la Etapa 3.

---

## Anexo — Lo que **no** cambia

- Dexie v29 y sus cinco tablas CrossFit.
- `users/{uid}` y el motor de sincronización privado (salvo la condición `gr__` en la política de descarga).
- `cfWods`, `cfSchedule`, `cfResults` (estructura), `cfMarks`, `cfTimerState`.
- Programación individual, benchmarks, biblioteca y constructor.
- Onboarding, perfiles y datos personales existentes.
- Reglas Firestore actuales (solo se **propone** un bloque nuevo; no se publica).
- Sin migraciones, sin reescritura de registros históricos, sin cambios de ids existentes.
