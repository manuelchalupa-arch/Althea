# Plan de implementación — 024 Recetario semanal

## Enfoque

Feature aditiva de punta a punta: schema Dexie aditivo, lógica de dominio aislada en `src/services/nutrition/`, UI en `WeeklyRecipesCard` (móvil y escritorio), lectura de comidas en Calendario y pulido de modales con el overlay accesible existente. Sin dependencias nuevas.

## Componentes

1. **Schema (`src/services/storage/db.ts`, `diaryStore.ts`)**
   - Dexie v33: `weeklyRecipes`, `recipeFeedback`, `weeklyShoppingList`.
   - Dexie v34: `recipeConfig`.
   - `DiaryEntry`: `estimated?: boolean`, `recipeId?: string`.
   - Sin cambios destructivos ni migraciones de datos existentes.

2. **Dominio (`src/services/nutrition/mealSlots.ts`, `weeklyRecipes.ts`)**
   - Franjas horarias y `mealSlotForTime`.
   - `parseGoalNumber`, `macroPercentages`, `buildShoppingList`, generación IA con fallback local, persistencia, cumplimiento diario/semanal y builders de PDF (`printWeeklyRecipes`, con lista de supermercado al final y textos vía `textContent`).

3. **UI (`src/components/nutrition/WeeklyRecipesCard.tsx`, `Nutricion.tsx`, `Calendario.tsx`)**
   - Tarjeta de recetario con creación, desplegable de recetas, grilla de 7 días, PDF y "Cargar otra comida".
   - `Nutricion`: hero simplificado a "Consumo de hoy"; sin carga directa de macros ni tarjetas de macros; integración de la tarjeta en móvil y escritorio.
   - `Calendario`: lectura de `nutritionDiary` por día, marcador mensual y lista de comidas en el detalle.

4. **Modales (`AltheaOverlay`, `DishComposer`, `FoodSearchPanel`)**
   - `AltheaOverlay`: icono de cierre semántico.
   - `WeeklyRecipesCard`: los 3 modales sobre `AltheaOverlay` con jerarquía y tipografía legibles.
   - `DishComposer`/`FoodSearchPanel`: labels consistentes, campo principal a ancho completo, resultados legibles.

5. **Tests**
   - `weeklyRecipes.test.ts`: parser, proporciones/lista, generación, persistencia, cumplimiento, builders.
   - `Nutricion.recetario.test.tsx`: creación, checkbox único, grilla 7 días sin fechas, cumplimiento derivado, decimales/miles, PDF con supermercado y tarjeta sin lista.
   - `Calendario.comidas.test.tsx`, `cfStore.test.ts` a v34 y actualización de tests de Nutrición (layout/dishes/aceptación).

## Riesgos y rollback

- **Datos**: solo se agregan tablas y campos opcionales; ningún `clear`/`delete` sobre tablas existentes. Tests de siembra previa verifican que comidas históricas siguen sumando.
- **Rollback**: revertir el commit. Las tablas nuevas quedan en IndexedDB local sin uso por el bundle anterior (Dexie reabre en la versión nativa y opera las tablas conocidas); no borrar la base local.
- **Riesgo residual**: las tablas del recetario no están incluidas en `SYNC_TABLES`/exportación/backup remoto (spec fuera de alcance); los datos del recetario viven solo en el dispositivo.
