# Feature Specification: Recetario semanal, registro de comidas y PDF (024)

**Feature Branch**: `main` (entrega directa)

**Created**: 2026-12-19

**Status**: Implementado y verificado

**Input**: "Recetario semanal generado según objetivo, restricciones, gustos y tipo de comida; registro de consumo desde la receta o comida libre; cumplimiento derivado del diario; PDF semanal con lista de supermercado; comidas visibles en Calendario; modales legibles y accesibles."

## Contexto

- Nutrición queda con objetivo nutricional, consumo del día, contexto TDEE/TMB/IMC/peso, sugerencias y adherencia (spec 023).
- El recetario semanal vive en una tarjeta (`WeeklyRecipesCard`) en móvil y escritorio; el diario (`nutritionDiary`) sigue siendo la fuente única de verdad de lo consumido.
- **Cero pérdida de datos**: las tablas nuevas de IndexedDB se crean en versiones Dexie 33 y 34 de forma aditiva; no se ejecuta ningún `clear`/`delete`/reset sobre tablas existentes. Las entradas históricas de "Carga directa" se conservan y siguen sumando.
- Los campos `estimated` y `recipeId` de `DiaryEntry` son opcionales y aditivos.

## User Scenarios & Testing

### User Story 1 — Generar el recetario semanal (P1)

Desde Nutrición, el botón de crear recetario abre un formulario con objetivo diario precargado y editable (calorías, proteínas, carbohidratos y grasas; acepta enteros, decimales y separador de miles), restricciones/alergias, gustos y tipo de comida (fría, caliente o mixta). La generación usa IA con fallback local y produce un pool semanal sin días fijos.

**Independent Test**: `Nutricion.recetario.test.tsx` abre el formulario, envía `1,822` y verifica que el objetivo se interpreta como 1822 y que las recetas quedan persistidas.

### User Story 2 — Registrar consumo desde una receta o comida libre (P1)

El desplegable de recetas abre un modal con macros, proporción P/C/G, ingredientes, preparación y un único checkbox sin texto que registra el consumo con la fecha activa y la franja horaria automática (05:00–10:00 Desayuno, 10:00–12:00 Snack, 12:00–15:30 Almuerzo, 15:30–19:30 Merienda, 19:30–05:00 Cena). "Cargar otra comida" interpreta una descripción y guarda macros estimados (`estimated: true`) con la misma dinámica de fecha y franja.

**Independent Test**: el checkbox es único, su contenedor no tiene texto y el registro aparece en `nutritionDiary` con fecha y franja; la comida libre queda marcada como estimada.

### User Story 3 — Cumplimiento derivado y consumo único (P1)

Cumplimiento diario y semanal se derivan del diario contra el objetivo: `cumplido` si hay registros con kcal 90–110 %, proteína ≥ 90 % y grasa ≤ 115 %; `parcial` si hay registros sin alcanzar el criterio; `sin_registro` si no hay entradas. La grilla semanal tiene 7 celdas fijas sin fechas por celda. El hero muestra "Consumo de hoy" con kcal, porcentaje, barra y restante, sin tarjetas de proteínas/carbohidratos/grasas ni bloque "Cumplimiento semanal" duplicado.

**Independent Test**: tests de builders/macros en `weeklyRecipes.test.ts` y de render en `Nutricion.recetario.test.tsx`.

### User Story 4 — PDF semanal con lista de supermercado (P2)

Debajo de la semana, "PDF semanal" genera un documento con recetas, proporciones de macros, total diario, total semanal y la lista de supermercado aproximada al final. La lista de supermercado no se muestra dentro de la tarjeta.

**Independent Test**: el PDF contiene las secciones y la lista; la tarjeta no muestra "Lista de supermercado".

### User Story 5 — Comidas visibles en Calendario (P2)

Calendario lee `nutritionDiary` y muestra las comidas registradas junto al entrenamiento (independiente de la sesión), con nombre, tipo, hora, macros y marca de estimación; el día del mes con comidas tiene marcador y leyenda.

**Independent Test**: `Calendario.comidas.test.tsx`.

### User Story 6 — Modales legibles y accesibles (P2)

Los modales de crear recetario, detalle de receta y comida libre usan `AltheaOverlay` (portal, foco atrapado, Escape, clic fuera, scroll bloqueado) con jerarquía, alineación y tamaños de texto legibles; sin paneles anidados del estilo global de diálogos.

**Independent Test**: `AltheaOverlay.a11y.test.tsx`, `DishComposer.test.tsx` y revisión visual en navegador.

### Edge Cases

- IA no disponible o respuesta inválida → plan local de respaldo; errores mostrados con `role="alert"`, sin perder objetivos cargados.
- Historial con entradas "Carga directa" → se conservan y suman; la UI de carga manual de macros en gramos ya no existe.
- Cambio de día con la app abierta → los totales del día nuevo parten de cero; registros previos intactos.
- Modales en móvil (653 px) y escritorio → cabecera con espacio para el botón de cerrar y cuerpo con scroll.

## Requirements

- **FR-001**: Tablas Dexie v33 (`weeklyRecipes`, `recipeFeedback`, `weeklyShoppingList`) y v34 (`recipeConfig`) solo aditivas.
- **FR-002**: `DiaryEntry` agrega `estimated?` y `recipeId?` opcionales.
- **FR-003**: Franjas horarias en `mealSlots.ts`; registro con fecha activa y franja automática.
- **FR-004**: Generación de recetario (`weeklyRecipes.ts`) con IA + fallback local, persistencia con archivo, cumplimiento y lista de supermercado.
- **FR-005**: Un único criterio de consumo y cumplimiento derivado del diario; sin tildes manuales.
- **FR-006**: Lista de supermercado solo en el PDF semanal, no en la tarjeta.
- **FR-007**: Calendario muestra comidas registradas y marcador mensual, sin mezclar con entrenamiento.
- **FR-008**: Campos numéricos del formulario de objetivos como texto decimal con parser propio; labels y aria-labels preservados.
- **FR-009**: Los 3 modales usan `AltheaOverlay`; el checkbox de receta es único y su padre no tiene texto.
- **FR-010**: Cero pérdida de datos: ninguna operación de borrado/limpieza sobre datos existentes.

## Out of scope

- Sincronización remota/backup de las tablas nuevas del recetario (siguen siendo locales en esta entrega).
- Edición manual de recetas generadas o de la lista de supermercado.
- Borrado de comidas históricas desde Nutrición.
