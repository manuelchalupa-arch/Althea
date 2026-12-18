# Plan de implementación — 023

## Enfoque

Dos pasos en orden: **(A)** consolidar la edición de botellas en Inicio, verificar; **(B)** recién entonces limpiar Nutrición. Nada de datos: solo JSX, imports, estado de presentación y tests. Sin nuevas dependencias.

## Componentes

1. **Inicio (`src/pages/Inicio.tsx`)**
   - Importar `BottleConfigEditor` y montarlo bajo `<WaterBottle size="sm" allowQuickAdd />` en la tarjeta `domain-hydration`.
   - Actualizar el comentario "solo visual: la configuración vive en Nutrición".
   - `WaterBottle` ya escucha `bottleConfigChange`: sin cambios de lógica.

2. **Nutrición (`src/pages/Nutricion.tsx`)**
   - Quitar sección de hidratación (ambos markups): estado `hydration*`, `splashTrigger`, `loadHydration`, `handleAddBottle`, `handleAddMl`, listener `bottleConfigChange` y sus imports (`HydrationBottle`, `HydrationQuickAdd`, `BottleConfigEditor`, `addHydrationMl`, `completeBottle`, `getBottleConfigs`, `getBottleDailySummary`, `getCalculatedHydrationGoal`).
   - Quitar "Comidas del día" (ambos markups), `mealEntries`, `Trash2`, `diaryEntryTime`.
   - Quitar `MacroPlate` de la tarjeta izquierda; conservar el grid `nutricion-top-grid` con la celda derecha vacía (móvil: se apila sin celda extra).
   - `directMacroCard` compacto: sin `AltheaSection` (título/subtítulo) ni párrafo de ayuda; labels por macro sobre el input; `min-h-[44px]` intacto.
   - Quitar imports huérfanos (`MacroPlate`, `AltheaEmpty` solo si queda sin uso — sigue usándose en sugerencias).

3. **Archivos eliminados**
   - `src/components/nutrition/HydrationBottle.tsx` y `HydrationBottle.test.tsx` (sin consumidores tras el cambio; FR-009).

4. **Tests**
   - `Inicio.hidratacion.test.tsx`: deja de afirmar "sin editor"; cubre editor presente + guardar persiste + `WaterBottle` refleja el cambio (migrado desde `Nutricion.botellas.test.tsx`).
   - `Nutricion.botellas.test.tsx`: eliminado (su alcance pasó a Inicio).
   - `Nutricion.layout.test.tsx`: sin botella ni plato; grilla con celda derecha vacía; contexto presente.
   - `Nutricion.aceptacion.test.tsx`: quita caso de hidratación; la comida histórica sigue sumando (sin UI de borrado).
   - `Nutricion.dishes.test.tsx`: sin `.althea-plate` ni lista de comidas; carga directa y totales intactos.

## Riesgos y rollback

- **Sin pérdida de datos**: ningún `clear`/`delete`; los registros previos siguen leyéndose (FR-008). Verificado con test de siembra previa.
- **Rollback**: revert de los commits de A y B; no hay migración ni schema.
- **Riesgo residual**: las comidas reales cargadas desde el buscador global siguen sumando pero ya no tienen UI de borrado en Nutrición (quedará cubierto con el recetario); se documenta en el informe final.
