# Feature Specification: Ranking general, podio y IP desde el primer entrenamiento

**Feature Branch**: `020-ranking-general`

**Created**: 2026-12-14

**Status**: Aprobada e implementada

**Input**: "El IP tiene que empezar a sumarse desde los primeros entrenamientos para motivar. El podio: uno general de la aplicación, y dentro de cada grupo privado. La racha es privada. El ranking general es con todos los participantes y mi ubicación dentro de la app."

## Contexto

Hoy:

- El IP no aparecía hasta "calibrar" (6 sesiones o 14 días), así que una persona nueva veía un guion durante semanas.
- El podio de 019 comparaba **grupos** por IP promedio.
- La racha ya es privada (018).
- El ranking dentro del grupo ya ordena por IP.

Lo que cambia:

1. El IP se muestra desde el primer entrenamiento: 50 en la primera sesión y movimiento real desde la segunda.
2. El ranking general es de **personas** y muestra la posición propia dentro de toda la app.
3. El podio general muestra los 3 primeros del ranking general.
4. Dentro de cada grupo privado, el podio muestra los 3 integrantes con mejor IP.
5. Se retira el podio "grupos contra grupos" de 019.
6. La racha queda igual: privada, solo para la persona.

## Decisiones de producto

1. **IP**: primera sesión = **50 (base)**. Desde la segunda sesión se mueve con crecimiento y constancia. Sin sesiones no hay IP.
2. **Visibilidad**: todos los participantes con IP aparecen por defecto. Solo se publican **nombre, iniciales e IP**. Nunca email, foto, peso, sesiones, racha ni datos de salud.
3. **Publicación**: automática al abrir Inicio (cuando hay IP) y al abrir Comunidad. Sin acción manual.
4. **Ranking general**: top 50 por IP + **puesto propio** (`#12 de 87`) calculado con conteos del servidor.
5. **Podio general**: los 3 primeros del ranking.
6. **Podio de grupo**: los 3 integrantes con mejor IP, arriba del ranking completo del grupo.
7. **Grupo privado**: se crea con nombre, se invita por código y se sigue invitando. Ya existe; no cambia.
8. **Racha**: privada, días de entrenamiento y descanso cumplidos. Ya existe; no cambia.

## User Scenarios & Testing

### User Story 1 - IP desde el primer entrenamiento (Priority: P1)

Una persona nueva termina su primera sesión y ya ve un IP de 50 con la etiqueta "base". En la segunda sesión el número se mueve según su rendimiento.

**Independent Test**: cuenta nueva + una sesión completada → la app muestra IP 50; segunda sesión → IP distinto de 50.

**Acceptance Scenarios**:

1. **Given** una cuenta sin sesiones, **When** completa su primera sesión, **Then** ve IP 50 marcado como "base".
2. **Given** una cuenta con una sesión base, **When** completa la segunda, **Then** el IP refleja crecimiento y constancia, entre 0 y 100.
3. **Given** una cuenta con IP 50 base, **When** abre el ranking general, **Then** aparece con 50 y no queda excluida.

### User Story 2 - Ranking general y mi posición (Priority: P1)

Cualquier persona entra a Comunidad y ve el podio de la app (top 3) y su posición entre todos los participantes.

**Independent Test**: con 3+ usuarios con IP, abrir Comunidad y ver el top 3 y la posición propia correcta.

**Acceptance Scenarios**:

1. **Given** 5 usuarios con IP, **When** se abre Comunidad, **Then** se ven los 3 primeros con nombre e iniciales.
2. **Given** un usuario en el puesto 12, **When** se abre Comunidad, **Then** ve "#12 de N" y su fila resaltada.
3. **Given** un usuario sin IP, **When** se abre Comunidad, **Then** no aparece en el ranking y se le invita a entrenar.
4. **Given** sin conexión, **When** se abre Comunidad, **Then** se ve el último ranking guardado con su fecha.

### User Story 3 - Podio dentro de mi grupo (Priority: P2)

Dentro de un grupo privado, los 3 primeros integrantes por IP aparecen en un podio arriba del ranking completo.

**Independent Test**: grupo con 3 integrantes con IP → podio de 3 + lista completa debajo.

**Acceptance Scenarios**:

1. **Given** un grupo con 5 integrantes con IP, **When** se abre el grupo, **Then** se ven los 3 primeros en formato podio y la lista completa debajo.
2. **Given** un grupo con 2 integrantes, **When** se abre, **Then** se muestran los 2 que hay, sin huecos.

### User Story 4 - La racha sigue siendo privada (Priority: P1)

La racha de días cumplidos solo la ve su dueño. No aparece en el ranking general ni en el de grupo.

**Independent Test**: dos cuentas en el mismo grupo; ninguna ve la racha de la otra.

**Acceptance Scenarios**:

1. **Given** dos integrantes del mismo grupo, **When** cualquiera abre el grupo, **Then** no se muestra la racha de nadie.
2. **Given** el ranking general, **When** se revisa la ficha de una persona, **Then** solo hay nombre, iniciales e IP.

### Edge Cases

- Primera sesión: IP 50 exacto, aunque la constancia dé 100 ese día.
- Sin sesiones: no aparece en el ranking (no hay IP que publicar).
- IP viejo de una persona inactiva: se muestra el último publicado, con su fecha de actualización.
- Empate de IP: comparten puesto; el orden visual desempata por nombre.
- Nombre vacío o raro: se usa "Atleta" y las iniciales "AL".
- Más de 50 participantes: el ranking muestra el top 50 y la fila propia aparte con el puesto real.
- Offline: ranking cacheado por cuenta, con fecha, sin escrituras.
- El usuario cambia de nombre: la ficha se actualiza en la próxima publicación.
- Cuenta eliminada: la baja está deshabilitada hoy; si se habilita, el Admin SDK borra la ficha junto con la cuenta.

## Requirements

### Functional Requirements

- **FR-001**: El sistema DEBE calcular y mostrar IP desde la primera sesión, con 50 como base.
- **FR-002**: El sistema DEBE mover el IP desde la segunda sesión usando crecimiento y constancia.
- **FR-003**: El sistema DEBE publicar una ficha pública por persona con nombre, iniciales, IP y fecha al abrir Inicio o Comunidad.
- **FR-004**: El sistema DEBE ordenar el ranking general por IP descendente y mostrar la posición propia.
- **FR-005**: El sistema DEBE mostrar un podio con los 3 primeros del ranking general.
- **FR-006**: El sistema DEBE mostrar un podio con los 3 primeros integrantes de cada grupo.
- **FR-007**: El sistema DEBE permitir leer el ranking a cualquier usuario autenticado.
- **FR-008**: El sistema DEBE permitir escribir solo la ficha propia.
- **FR-009**: El sistema NO DEBE publicar racha, sesiones, peso ni datos de salud en el ranking.
- **FR-010**: El sistema DEBE funcionar sin conexión con el último ranking guardado y su fecha.
- **FR-011**: El sistema DEBE retirar el podio de grupos contra grupos de 019.
- **FR-012**: El sistema DEBE mantener la racha privada, sin cambios.

### Key Entities

- **Ficha pública**: nombre, iniciales, IP y fecha de actualización de una persona (`publicRanking/{uid}`).
- **Ranking general**: fichas ordenadas por IP; top 50 + puesto propio.
- **Podio**: los 3 primeros de un ranking (general o de grupo).

## Success Criteria

### Measurable Outcomes

- **SC-001**: Una cuenta nueva ve un IP en su primera sesión (antes: nunca hasta 6 sesiones o 14 días).
- **SC-002**: La posición propia coincide con el orden real (verificado con 3, 5 y 20 fichas).
- **SC-003**: Ninguna respuesta del ranking contiene racha, sesiones, peso ni email.
- **SC-004**: El ranking se lee con el top 50 y dos conteos (mi posición y total), sin traer todos los documentos.
- **SC-005**: Sin conexión el último ranking sigue visible.
- **SC-006**: La suite existente sigue en verde.

## Assumptions

- El ranking general se ordena por IP; no hay puntos acumulativos ni temporadas.
- Todos los usuarios con IP aparecen por defecto; no hay opt-out en esta versión.
- El ranking se lee en el cliente; no requiere Cloud Functions ni plan Blaze.
- No hay premios, notificaciones ni historial de posiciones en esta versión.
- Los grupos CrossFit quedan fuera de esta versión.
