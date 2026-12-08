# Feature 014 — Cronómetro de duración y mapa muscular temporal

## Problema

Los ejercicios `DURATION` ya se registran con segundos reales, pero:

- la rutina no permite planificar segundos por serie (solo un valor por ejercicio);
- Entrenar no ofrece cronómetro: el usuario debe escribir los segundos a mano;
- al llegar al objetivo no hay aviso claro mirando el teléfono;
- el peso (lastre) se descarta en `REPS` y `DURATION`, aunque algunos ejercicios
  de peso corporal lo usan;
- el atlas muscular solo agrega volumen, series y repeticiones: el tiempo
  registrado no impacta en ningún grupo muscular.

## Requisitos funcionales

1. **Rutina — plan por serie**
   - Los ejercicios `DURATION` muestran y editan segundos (con `s`) por serie.
   - `REPS` y `DURATION` conservan un campo de peso opcional (lastre).
   - El plan por serie de `DURATION` guarda `targetDurationSec` por serie.

2. **Entrenar — cronómetro**
   - Solo los ejercicios `DURATION` muestran botón de inicio.
   - El cronómetro usa tiempo real (`Date.now()`), no acumulación por intervalos.
   - Al alcanzar el objetivo, la serie se confirma sola con `finishReason:
target_reached`; detener antes confirma `finished_early`.
   - Al finalizar el tiempo se muestra una marca inequívoca: parpadeo de pantalla
     y confetti multicolor. Respeta `prefers-reduced-motion` (sin animación,
     aviso estático).
   - Después se inicia el descanso existente y solo la próxima serie pendiente
     queda editable (reps, peso o segundos según el ejercicio).

3. **Entrenar — peso opcional**
   - `REPS` y `DURATION` envían el lastre cuando el usuario lo informa y `null`
     cuando está vacío. `WEIGHT_REPS` no cambia.
   - `validateSetRecord` acepta peso opcional en esas dos modalidades.

4. **Atlas muscular — métrica de tiempo**
   - Cada serie registra `durationSec` en la lectura unificada del historial.
   - Las contribuciones por región suman tiempo ponderado por rol muscular
     (primario ×1, secundarios ×0.5/×0.25 o porcentajes explícitos).
   - El atlas ofrece la métrica `Tiempo (s)` además de volumen, series y reps.
   - El detalle de región muestra el tiempo atribuido y el resumen del período
     muestra el tiempo total. Sin datos → 0, nunca valores inventados.

## Fuera de alcance

- Cambiar la modalidad dentro de una misma sesión.
- Convertir tiempo a kilogramos o mezclarlo con volumen.
- Modificar datos históricos, sesiones ajenas o registros existentes.
- Nuevas dependencias.

## Criterios de aceptación

- Un ejercicio `DURATION` planifica, ejecuta y registra segundos por serie.
- El cronómetro confirma solo y muestra parpadeo + confetti al terminar.
- Durante el descanso ninguna otra serie ni campo queda editable.
- `REPS` y `DURATION` guardan lastre opcional; vacío sigue siendo `null`.
- El atlas colorea por tiempo con cálculos reales y respeta las reglas de
  atribución muscular existentes.
- Tests, `tsc`, lint y build en verde; sin cambios en datos ajenos.
