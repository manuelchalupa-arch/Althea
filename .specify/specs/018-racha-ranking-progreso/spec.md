# Feature Specification: Racha individual con pausa y ranking de progreso justo

**Feature Branch**: `018-racha-ranking-progreso`

**Created**: 2026-12-12

**Status**: Draft revisión 4 — lista para aprobación

**Input**: Decisiones del usuario: IP híbrido (0-100 + fichas), percentil global por Cloud Function, ranking por IP, hidratación proporcional sin tolerancia, **nutrición fuera de toda medición**, racha individual que sigue el programa (el descanso suma), fichas cada 7 días (máx. 5), **pausa libre con fecha de inicio y fin**, **entrenar en pausa no altera la racha** y **el peso corporal normaliza el progreso**.

## Contexto y problema

Hoy el ranking del grupo compara **volumen absoluto** (`groups.ts:247-250`, `weekVolumeKg`). Eso premia a quien levanta más kilos, no a quien más mejora, y deja fuera a quien entrena con peso corporal, isométricos o recién empieza. Además:

- `metrics.ts` calcula `bodyweightReps` pero no lo puntúa y no lee `actualDurationSec` de los isométricos.
- `energyData.ts:121` usa la meta de hidratación estática del perfil en vez de `calcHydrationGoalMl`.
- No existe racha real ni progreso relativo al peso corporal.
- La racha en Inicio (`RachaGrupo.tsx`) es una simulación sin datos reales.

La decisión de diseño es **separar dos cosas que estaban mezcladas**:

- **Ranking**: mide mejora contra la propia base, ajustada por peso corporal (IP 0-100). Es la única competencia entre personas.
- **Racha**: mide adherencia al programa, día por día. Es individual, no compite y no se compara.

## Decisiones registradas

| #   | Decisión                                                                                                                 |
| --- | ------------------------------------------------------------------------------------------------------------------------ |
| D1  | Índice híbrido: **IP 0-100** visible + **fichas** como recompensa.                                                       |
| D2  | **Percentil global** para todos los usuarios, con o sin grupo, vía **Cloud Function**.                                   |
| D3  | **Nutrición fuera de todas las mediciones**: no cuenta en el IP ni en la racha. Sigue siendo una herramienta opcional.   |
| D4  | El ranking del grupo se ordena por **IP de mejora**.                                                                     |
| D5  | Hidratación **sin tolerancia**, con puntaje proporcional al % de la meta personal, solo dentro del IP.                   |
| D6  | **Separación**: el ranking se calcula solo con el IP; la racha es independiente.                                         |
| D7  | La racha es **individual**. Los grupos **no tienen racha**: solo competencia por IP.                                     |
| D8  | La racha sigue el programa: entrenamiento cumplido suma; **descanso planificado también suma**.                          |
| D9  | **Sin rutina activa** (tradicional o CrossFit) no hay racha.                                                             |
| D10 | Ruptura: falta un día = −5; falta consecutiva = −10; piso 0.                                                             |
| D11 | Fichas: cada 7 días válidos = 1 ficha, máximo 5; la usada se recarga con otros 7 días válidos.                           |
| D12 | **Pausa libre**: el usuario elige fecha de inicio y fin, sin cupo ni tope. Congela la racha por completo.                |
| D13 | **Entrenar en pausa no influye**: el usuario puede entrenar o no; la racha no cambia.                                    |
| D14 | La pausa se marca **con al menos un día de anticipación**; no hay retroactivos.                                          |
| D15 | **El peso corporal normaliza el IP**: fuerza relativa (e1RM ÷ peso), reps × peso, segundos × peso.                       |
| D16 | Sin mediciones de peso se usa el valor absoluto y se indica en el desglose.                                              |
| D17 | El marcador muestra el valor **verdadero actual**; puede bajar de rango. El máximo histórico queda como dato secundario. |
| D18 | Pesos del IP: fuerza 45, reps peso corporal 15, isométricos 15, constancia 15, hidratación 10.                           |

## User Scenarios & Testing

### User Story 1 — Racha individual en Inicio (Priority: P1)

Como persona con una rutina activa, abro Inicio y veo mi racha en días. Un día de entrenamiento cumplido suma; un día de descanso planificado también; un día fallado resta, salvo que lo cubra una ficha.

**Why this priority**: es lo visible y lo que da sentido diario al hábito.

**Independent Test**: con historial local de sesiones y un ciclo activo, la tarjeta muestra el número correcto; al cruzar 50 cambia el estilo; no muestra comparación con nadie.

**Acceptance Scenarios**:

1. **Given** 12 días consecutivos siguiendo el programa, **When** abre Inicio, **Then** ve "12" y el formato 1-49.
2. **Given** 50 días, **When** abre Inicio, **Then** ve "50" y el formato 50-99.
3. **Given** un día de descanso planificado, **When** no entrena, **Then** la racha suma 1.
4. **Given** un día de entrenamiento planificado sin cumplir y sin ficha, **When** se cierra el día, **Then** la racha resta 5 (10 si el día anterior también falló), sin bajar de 0.
5. **Given** un usuario sin rutina activa, **When** abre Inicio, **Then** ve "Sin rutina activa" y ningún número.
6. **Given** un usuario sin grupo, **When** abre Inicio, **Then** ve exactamente la misma racha.

### User Story 2 — Ranking de grupo por mejora (Priority: P2)

Como miembro de un grupo, veo el ranking ordenado por IP de mejora, ajustado por peso corporal. No hay racha grupal ni penalizaciones de grupo.

**Independent Test**: dos entradas sintéticas, una con volumen alto y estancada, otra con volumen bajo y +30 % de mejora; la segunda queda arriba.

**Acceptance Scenarios**:

1. **Given** un grupo con 3 miembros calibrados, **When** se abre el ranking, **Then** ordena por IP descendente y desempata por constancia y nombre.
2. **Given** un miembro sin sesiones suficientes para calibrar, **When** se abre el ranking, **Then** aparece como "Calibrando" y no ocupa el primer puesto.
3. **Given** cualquier grupo, **When** se abre su pantalla, **Then** no muestra racha, fichas ni penalizaciones grupales.

### User Story 3 — Percentil global sin grupo (Priority: P3)

Como usuario sin grupo, veo un porcentaje que me ubica frente al total de la app, calculado sobre mi IP, sin exponer mi identidad.

**Acceptance Scenarios**:

1. **Given** un usuario con IP 76 y 66 % de la población por debajo, **When** abre Inicio, **Then** ve "Mejor que el 66 %".
2. **Given** el usuario sin conexión y sin percentil cacheado, **When** abre Inicio, **Then** no muestra número y explica que se calcula al conectar.
3. **Given** el interruptor de percentil apagado, **When** se calcula el IP, **Then** no se publica nada al agregado.

### User Story 4 — Pausa de la racha (Priority: P4)

Como persona que se va de viaje o vacaciones, elijo desde y hasta cuándo pausar mi racha. Esos días no suman ni restan, entrene o no, y mi IP sigue midiéndose con normalidad.

**Acceptance Scenarios**:

1. **Given** una racha de 80 días, **When** activo una pausa de 10 días, **Then** al volver la racha sigue en 80.
2. **Given** una pausa activa, **When** entreno o no entreno, **Then** la racha no cambia.
3. **Given** una pausa activa, **When** abro Inicio, **Then** veo "Pausa hasta el {fecha}" y puedo cancelarla.
4. **Given** que intento pausar desde hoy, **When** confirmo, **Then** el sistema exige que el inicio sea mañana o más adelante.
5. **Given** una pausa activa, **When** se calcula el IP, **Then** el IP no se altera.

### User Story 5 — Progreso ajustado por peso corporal (Priority: P2)

Como persona que baja o sube de peso, mi progreso se mide en relación con mi cuerpo: mantener la fuerza al bajar de peso cuenta como mejora, y subir de peso exige un aumento proporcional para no retroceder.

**Acceptance Scenarios**:

1. **Given** una persona que baja de 70 a 66 kg y mantiene su e1RM, **When** se calcula el IP, **Then** la fuerza relativa sube ~6 %.
2. **Given** una persona que sube de 70 a 77 kg y aumenta su e1RM un 10 %, **When** se calcula el IP, **Then** la fuerza relativa queda neutra y las reps/isométricos capturan el trabajo extra.
3. **Given** un usuario sin mediciones de peso, **When** se calcula el IP, **Then** se usa el valor absoluto y el desglose lo indica.
4. **Given** cualquier cambio de peso, **When** se calcula la racha, **Then** la racha no cambia.

### Edge Cases

- Sin rutina o ciclo activo: no hay racha (estado "Sin rutina activa").
- Cambio de rutina: los días anteriores al ciclo actual solo suman si hubo entrenamiento; los días sin entrenar son neutrales.
- Dos sesiones el mismo día: cuenta como un día.
- Actividad libre: cuenta como entrenamiento cumplido (igual que `energyData` hoy).
- Día de descanso en el que igual entrena: suma 1.
- Varios días fallados seguidos: −5 el primero, −10 cada uno de los siguientes.
- Ficha disponible: se consume automáticamente y el día queda neutral.
- Pausa y ficha el mismo día: la pausa tiene prioridad; no se consume ficha.
- Pausa que empieza mañana y hoy hay falta: la falta de hoy cuenta.
- Pausas superpuestas: se rechazan.
- Sin peso en una ventana: se usa la medición más cercana anterior; sin ninguna, valor absoluto.
- Cambio de peso a mitad de ventana: se promedian las mediciones de cada ventana.
- Reloj/zona horaria: todas las fechas son claves locales (`todayKey`).

## Requirements

### Functional Requirements — ranking (IP)

- **FR-001**: El sistema DEBE calcular un **IP 0-100** por persona sobre una ventana móvil de 28 días, comparando cada métrica contra la línea base propia (primeras 6 sesiones o 14 días, `metrics.ts`).
- **FR-002**: El IP DEBE componerse de: fuerza con carga 45, repeticiones a peso corporal 15, isométricos 15, constancia 15, hidratación 10.
- **FR-003**: Los pilares **sin datos** DEBEN excluirse y renormalizar los pesos restantes a 100.
- **FR-004**: Cada pilar de progreso DEBE mapear el cambio porcentual contra la base con tope ±50 %: 0 % = 50 puntos, +50 % = 100, −50 % = 0.
- **FR-005**: La fuerza DEBE medirse como **e1RM ÷ peso corporal** (Epley) por ejercicio.
- **FR-006**: Las repeticiones a peso corporal DEBEN medirse como **reps × peso corporal** (trabajo realizado).
- **FR-007**: Los isométricos DEBEN medirse como **segundos × peso corporal**, usando `actualDurationSec`.
- **FR-008**: Si no hay mediciones de peso, el pilar DEBE usar el valor absoluto y marcarlo como tal.
- **FR-009**: La constancia DEBE ser sesiones completadas ÷ sesiones planificadas en la ventana, tope 100.
- **FR-010**: La hidratación DEBE puntuar `min(consumo / meta personal, 1) × 100` por día evaluable, usando `calcHydrationGoalMl`, sin tolerancia.
- **FR-011**: La nutrición NO DEBE puntuar en el IP ni en ninguna otra medición.
- **FR-012**: El ranking del grupo DEBE ordenar por IP descendente; desempate por constancia y luego nombre.

### Functional Requirements — racha individual

- **FR-013**: La racha DEBE ser individual y contarse en días; no existe racha grupal ni comparación de rachas.
- **FR-014**: Sin rutina activa (tradicional o CrossFit) NO DEBE existir racha.
- **FR-015**: Un día de entrenamiento planificado y cumplido DEBE sumar 1.
- **FR-016**: Un día de descanso planificado DEBE sumar 1.
- **FR-017**: Un día de entrenamiento planificado sin cumplir DEBE restar 5; si el día anterior también falló, 10; el total no baja de 0.
- **FR-018**: Una ficha DEBE cubrir un día fallado antes de aplicar la resta. Cada 7 días válidos consecutivos se gana 1 ficha (máximo 5); la usada se recarga con otros 7 días válidos.
- **FR-019**: La hidratación, la nutrición y el peso NO DEBEN afectar la racha.
- **FR-020**: Los días de pausa DEBEN ser neutrales, incluso si el usuario entrena, y no consumen fichas.
- **FR-021**: La pausa DEBE definirse por fecha de inicio y fecha de fin, sin cupo ni tope de días.
- **FR-022**: La pausa DEBE empezar como mínimo al día siguiente de ser creada; no admite retroactivos ni inicio el mismo día.
- **FR-023**: Las pausas superpuestas DEBEN rechazarse. Cancelar una pausa solo recorta los días futuros; los días ya pausados NO se recalculan.
- **FR-024**: La racha DEBE recalcularse desde el historial local y no depender de un contador persistido.

### Functional Requirements — percentil y datos

- **FR-025**: El percentil DEBE existir para todos los usuarios, con o sin grupo, calculado sobre el IP publicado por el conjunto de usuarios activos.
- **FR-026**: El percentil DEBE ser un entero 0-100 ("mejor que el X %") y NO DEBE exponer identidades.
- **FR-027**: El envío del IP DEBE ser opt-in explícito, guardar solo el número y la semana, y poder desactivarse.
- **FR-028**: Sin conexión, la app DEBE mostrar el último percentil cacheado; si no existe, "se calcula al conectar".
- **FR-029**: Los nuevos campos DEBEN ser opcionales y aditivos (`progressIndex`, `percentileOptIn`, `streakPauses`); entradas y perfiles antiguos se leen con valores por defecto.
- **FR-030**: Las reglas de Firestore DEBEN ampliarse solo para permitir `progressIndex` en el entry.

### Functional Requirements — visual

- **FR-031**: La tarjeta de racha DEBE ir debajo de la botella de agua y encima del gasto calórico, con el número en días y el rango visual (1-49, 50-99, 100-149, 150+).
- **FR-032**: La tarjeta DEBE reservar un espacio central fijo para animación futura (mínimo 80×80 px en móvil, ampliable a 120×120 px).
- **FR-033**: La tarjeta DEBE indicar el estado de hoy, las fichas, el máximo histórico y el estado de pausa.
- **FR-034**: El marco visual DEBE reflejar la racha actual (puede bajar de rango); el máximo histórico nunca reemplaza al número actual.
- **FR-035**: El desglose del IP DEBE mostrar el peso usado y si el cálculo fue relativo o absoluto.

### Key Entities

- **ProgressIndex**: IP 0-100 por usuario y ventana; pilares, pesos activos, peso corporal usado y estado de calibración.
- **StreakState**: días de racha, días válidos consecutivos, fichas, máximo histórico y estado de pausa. Solo individual.
- **StreakPause**: rango de fechas con inicio y fin libres; congela la racha.
- **ProgressPercentile**: agregado anónimo por bandas de IP y semana; sin identidad.
- **BodyWeightSeries**: mediciones de peso existentes (`bodyMeasurements`) usadas para normalizar; no se crea almacenamiento nuevo.

## Success Criteria

- **SC-001**: Un usuario con 7 días siguiendo el programa ve exactamente 7 en Inicio, sin datos simulados.
- **SC-002**: El ranking de un grupo de 3 personas con niveles distintos ordena por mejora y no por kilos.
- **SC-003**: El IP de un usuario sin peso registrado no castiga hidratación (pilar excluido, no 0) e indica cálculo absoluto.
- **SC-004**: Un usuario sin grupo ve percentil o el aviso de que se calcula al conectar.
- **SC-005**: Una pausa de 10 días deja la racha intacta, entrene o no, y no altera el IP.
- **SC-006**: Bajar de peso manteniendo fuerza sube la fuerza relativa; subir de peso y fuerza en la misma proporción la deja neutra.
- **SC-007**: Ningún documento existente se borra ni se reescribe con campos faltantes.
- **SC-008**: `tsc`, build y suite completa pasan.

## Notas de implementación

- La normalización por peso es una decisión de producto: se eligió fuerza relativa porque es el estándar para comparar personas de distinto peso (Wilks/IPF). Si preferís premiar el volumen absoluto en etapas de volumen, se puede cambiar a "el mejor entre absoluto y relativo" sin tocar el resto.
- La racha nunca usa el peso: es independiente del IP.
- El desglose del IP muestra "Peso 70 → 66 kg" para que el número sea explicable.

## Fuera de alcance

- Animación definitiva de la racha (solo se reserva el espacio).
- Rachas grupales, fichas grupales y penalizaciones de grupo.
- Notificaciones push de racha.
- Nutrición como pilar de medición.
- Comparativas históricas entre grupos.

## Assumptions

- El historial local (Dexie) contiene sesiones, series, hidratación y `bodyMeasurements` suficientes.
- El usuario tiene Firebase Auth cuando usa funciones sociales; sin sesión no hay percentil.
- `functions/` se despliega junto con la app.
- Los cambios son aditivos y no alteran documentos, cuentas ni rutinas existentes.
