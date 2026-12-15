# Feature Specification: Podio entre grupos

**Feature Branch**: `019-podio-entre-grupos`

**Created**: 2026-12-14

**Status**: Reemplazada por `020-ranking-general` (el podio de grupos contra grupos quedó obsoleto; se conserva como historial)

**Input**: "Por dentro del grupo los participantes compiten entre ellos; el ranking general se visualiza siempre. Entre grupos lo que se visualiza es el podio: los más comprometidos al entrenamiento y con mayor crecimiento."

## Contexto

El ranking dentro del grupo ya existe y ordena por **IP** (`progressIndex`): el IP es la valoración que combina compromiso y crecimiento. Esta feature agrega lo que falta **entre** grupos: un **podio de 3 puestos** por IP promedio.

- Dentro del grupo: ranking completo de integrantes por IP, siempre visible. No se toca.
- Entre grupos: podio de los 3 grupos con mejor IP promedio de la semana. Solo nombre del grupo y número.

No hay un segundo ranking ni una métrica nueva: el IP ya mide compromiso (pilares) y crecimiento (contra la calibración).

## Parámetros de producto

1. **Período**: semana ISO actual (lunes a domingo). El podio se reinicia cada semana.
2. **Puntaje del grupo**: promedio del IP de sus integrantes calibrados, redondeado a un decimal.
3. **Elegibilidad**: 2 o más integrantes **y** 2 o más con IP calculado. Un grupo de uno, o con casi todos calibrando, no entra.
4. **Puestos**: 3. Si hay menos grupos elegibles, se muestran los que haya.
5. **Empate**: mismo IP redondeado comparte puesto.
6. **Quién publica**: cualquier integrante al abrir su grupo. Publica el resumen agregado de su grupo.
7. **Qué se muestra**: nombre del grupo, IP promedio y cantidad de integrantes con IP. Nunca integrantes ni identidades.

## User Scenarios & Testing

### User Story 1 - Ver el podio entre grupos (Priority: P1)

Un integrante entra a Social y ve, arriba de sus grupos, el podio semanal: los 3 grupos con mejor IP promedio.

**Why this priority**: es el valor central de la feature.

**Independent Test**: con dos grupos de 2+ integrantes calibrados que publicaron datos, abrir Social y ver el podio con nombre y número.

**Acceptance Scenarios**:

1. **Given** dos grupos elegibles con datos de la semana, **When** se abre Social, **Then** se ven hasta 3 grupos ordenados por IP promedio.
2. **Given** un grupo con 1 integrante, **When** se calcula el podio, **Then** ese grupo no aparece.
3. **Given** un grupo con 3 integrantes pero solo 1 con IP, **When** se calcula el podio, **Then** ese grupo no aparece.
4. **Given** que el usuario pertenece a un grupo del podio, **When** lo ve, **Then** su grupo aparece resaltado.
5. **Given** una semana sin grupos elegibles, **When** se abre Social, **Then** se muestra "Todavía no hay grupos en el podio esta semana".

### User Story 2 - Publicar el resumen del grupo (Priority: P2)

Al abrir su grupo, cualquier integrante publica el resumen agregado del grupo para esa semana.

**Why this priority**: sin publicación el podio queda vacío, pero depende de que exista el podio.

**Independent Test**: abrir un grupo con 3 integrantes calibrados y ver el resumen actualizado en Firestore.

**Acceptance Scenarios**:

1. **Given** un grupo con 3 integrantes y sus IP, **When** un integrante abre el grupo, **Then** el resumen queda con el promedio correcto y la semana actual.
2. **Given** sin conexión, **When** se abre el grupo, **Then** no se publica y se mantiene el último podio guardado.

### User Story 3 - El ranking interno sigue igual (Priority: P1)

El ranking completo de integrantes dentro del grupo no cambia: mismo orden por IP, mismo desglose.

**Why this priority**: una regresión acá rompe la función que ya usan.

**Independent Test**: la suite de `gymRanking` y la vista de grupo siguen pasando sin cambios.

**Acceptance Scenarios**:

1. **Given** un grupo con integrantes, **When** se abre, **Then** se ve el ranking completo igual que antes y el podio aparece como sección aparte.

### Edge Cases

- Grupo de 1 integrante: no entra al podio, pero sigue viendo su ranking interno.
- Integrante sin IP (calibrando): no suma al promedio ni al conteo.
- Todos los IP en 0: el podio se muestra con 0 y el copy aclara que nadie tiene IP todavía.
- Grupo que cambia de nombre: el podio muestra el nombre vigente al publicar.
- Integrante que sale del grupo: deja de contar desde la próxima publicación.
- Grupo eliminado: su resumen queda huérfano y se excluye al no poder resolver el grupo.
- Semana nueva: los resúmenes viejos no se mezclan; el podio filtra por `weekStart`.
- Reloj del dispositivo mal configurado: la semana se calcula con la fecha local y se corrige al abrir con la fecha correcta.

## Requirements

### Functional Requirements

- **FR-001**: El sistema DEBE calcular y publicar un resumen semanal por grupo con IP promedio, integrantes con IP, integrantes totales y semana.
- **FR-002**: El sistema DEBE publicar el resumen al abrir el grupo, sin acción manual, por cualquier integrante.
- **FR-003**: El sistema DEBE mostrar el podio de los 3 grupos con mejor IP promedio de la semana.
- **FR-004**: El sistema DEBE excluir a los grupos con menos de 2 integrantes o menos de 2 con IP.
- **FR-005**: El sistema DEBE mostrar solo nombre de grupo, IP promedio y cantidad de integrantes con IP.
- **FR-006**: El sistema DEBE resaltar el grupo del usuario cuando aparece en el podio.
- **FR-007**: El sistema DEBE filtrar por la semana actual y no mezclar semanas.
- **FR-008**: El sistema DEBE permitir leer los resúmenes a cualquier usuario autenticado.
- **FR-009**: El sistema DEBE permitir escribir el resumen solo a integrantes del grupo y solo con los campos permitidos.
- **FR-010**: El sistema DEBE funcionar sin conexión mostrando el último podio guardado, con su fecha.
- **FR-011**: El sistema NO DEBE exponer integrantes, nombres de personas ni datos individuales en el podio.
- **FR-012**: El sistema DEBE mantener intacto el ranking interno por IP.

### Key Entities

- **Resumen de grupo**: agregado semanal por grupo (IP promedio, integrantes con IP, integrantes totales, semana).
- **Podio**: los 3 grupos con mejor IP promedio de la semana.

## Success Criteria

### Measurable Outcomes

- **SC-001**: Con dos grupos elegibles, el podio se ve correcto en menos de 1 segundo desde el caché y se actualiza al publicar.
- **SC-002**: Un grupo de 1 integrante o con un solo IP nunca aparece (verificado con datos y en tests).
- **SC-003**: El ranking interno no cambia: la suite existente sigue en verde sin modificar expectativas.
- **SC-004**: Las reglas rechazan el 100 % de los intentos de escribir el resumen de un grupo ajeno.
- **SC-005**: Sin conexión, el último podio sigue visible con su fecha.

## Assumptions

- Los grupos de gimnasio (`socialGroups`) y sus `entries` ya existen y se publican al abrir el grupo.
- El IP ya combina compromiso y crecimiento; no se guarda historial de semanas anteriores.
- La confianza es la misma que el ranking actual: cada cliente publica su propio número.
- Los grupos CrossFit quedan fuera de esta versión.
- No hay notificaciones ni premios; el podio es informativo.
