# Feature Specification: Limpieza de Nutrición y hidratación consolidada en Inicio (023)

**Feature Branch**: `023-limpieza-nutricion`

**Created**: 2026-12-18

**Status**: En implementación

**Input**: "Limpieza profunda de la pestaña Nutrición: primero el objetivo nutricional, segundo el consumo de hoy con macros; quitar hidratación (sigue en Inicio con edición de botellas), quitar comidas del día, quitar el gráfico circular, achicar la carga directa de macros y dejar el espacio en blanco donde irá el recetario de comidas. No se agrega contenido nuevo."

## Contexto

- Nutrición (`src/pages/Nutricion.tsx`, 1.413 líneas) mezcla cuatro dominios: objetivos, macros del día, hidratación y comidas reales.
- La hidratación ya se registra y se lee en Inicio (`WaterBottle` con `allowQuickAdd`), pero la **edición de botellas** (`BottleConfigEditor`) solo vive en Nutrición. `WaterBottle` ya escucha el evento `bottleConfigChange`, así que el editor puede montarse en Inicio sin tocar la lógica de registro.
- "Comidas del día" se quitó como flujo de carga (el alta real viene del buscador global); la lista quedó solo como visualización/borrado y su lectura es difícil de evaluar por el usuario.
- El gráfico circular (`MacroPlate`) y la sección de hidratación dejan lugar para una futura tarjeta de recetario generada según el objetivo nutricional (aumentar masa, bajar grasa, mantener composición).
- **Ningún dato se borra**: `nutritionDiary`, `hydrationBottles`, `bottleConfigs` y `nutritionPlan` se conservan íntegros; los cambios son de UI y de código de presentación.

## User Scenarios & Testing

### User Story 1 — Inicio edita las botellas (P1)

Desde la tarjeta de hidratación de Inicio el usuario ve el editor de botellas: abre la configuración, cambia nombre/capacidad/color/activa, guarda y la botella de Inicio refleja el cambio al instante.

**Independent Test**: render de Inicio muestra `bottle-config-editor`; activar "Botella 3" y guardar incrementa `getBottleConfigs().filter(c => c.active)` a 3 y el botón rápido aparece; el evento `bottleConfigChange` recarga `WaterBottle`.

### User Story 2 — Nutrición queda en objetivos + consumo (P1)

La pantalla muestra, en orden: objetivo nutricional calculado, consumo del día (tabla + barra), carga directa de macros en versión compacta, bloque de contexto (TDEE/TMB/IMC/peso) con la celda derecha **vacía** reservada al recetario, sugerencias y adherencia (sin cambios).

**Independent Test**: render de Nutrición no muestra sección de hidratación, ni lista de comidas, ni `.althea-plate`; la carga directa sigue guardando gramos en `nutritionDiary` y la tabla refleja los totales.

### User Story 3 — Nada se pierde (P1)

Los registros previos de comidas y de agua siguen existiendo: una comida guardada sigue sumando a los totales del día y sigue visible en Inicio, informe y contexto del Coach; la hidratación registrada sigue leyéndose igual.

**Independent Test**: sembrar una comida y un registro de ml, renderizar Nutrición: `consumed-*` incluye la comida; `getBottleDailySummary().totalMl` y `db.nutritionDiary.count()` sin cambios.

### Edge Cases

- **Sin peso/altura**: las metas de referencia siguen marcándose (`goalsPersonalized=false`); no cambia.
- **Editor de botellas en Inicio sin botellas configuradas**: el editor lista la configuración por defecto igual que en Nutrición.
- **Comidas del diario sin lista visible**: siguen contando en totales; no hay UI de borrado en esta iteración (queda para el recetario).
- **Accesibilidad**: los inputs de carga directa mantienen target ≥44 px (auditoría `tests/controls-audit.spec.ts`); el achicado es de contenedor/espaciado, no de targets.
- **Tests e2e** que visitan `/nutricion` (`controls-audit`, `fase2-qa`, `auditoria-visual`, `verificacion-rediseno`) solo miden táctil/overflow: no afirman botella, comidas ni plato.

## Requirements

- **FR-001**: Inicio monta `BottleConfigEditor` dentro de la tarjeta de hidratación.
- **FR-002**: Nutrición no renderiza hidratación (sección, `HydrationBottle`, `HydrationQuickAdd`, `BottleConfigEditor`) ni su estado/handlers.
- **FR-003**: Nutrición no renderiza la lista "Comidas del día" ni su estado vacío; `Trash2`/`diaryEntryTime` dejan de usarse ahí.
- **FR-004**: Nutrición no renderiza `MacroPlate`; se conserva el bloque de contexto TDEE/TMB/IMC/peso.
- **FR-005**: La carga directa de macros se presenta en formato compacto (sin cabecera de sección ni párrafo de ayuda), manteniendo labels accesibles y target ≥44 px.
- **FR-006**: La celda derecha de la grilla `nutricion-top-grid` queda **vacía** (espacio reservado al recetario). No se agrega ningún contenido nuevo.
- **FR-007**: Sugerencias del día, adherencia y alertas de seguridad no se modifican.
- **FR-008**: Cero pérdida de datos: no se ejecuta ningún `clear`/`delete` sobre `nutritionDiary`, `hydrationBottles`, `bottleConfigs` ni `nutritionPlan`.
- **FR-009**: Código huérfano que resulte de este cambio (`HydrationBottle.tsx` + test) se elimina; no se elimina nada que tenga consumidores.

## Out of scope

- Tarjeta de recetario/generador de recetas (próximo paso, ocupa el espacio reservado).
- Alta o edición de comidas reales desde la pantalla.
- Sugerencias, adherencia, alertas de seguridad y bloque TDEE/TMB/IMC (se conservan como están).
