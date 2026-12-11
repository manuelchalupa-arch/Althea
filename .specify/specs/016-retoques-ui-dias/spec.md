# Spec: 016 — Retoques de vocabulario, días y densidad visual

**Estado:** aprobado por pedido directo del usuario.
**Constitución:** III mobile-first, V control del usuario.

## Objetivo

Tres retoques sobre la app existente, sin cambiar la estructura de navegación ni el funcionamiento de entrenar:

1. **Vocabulario de descansos.** El descanso entre series se llama **Microdescanso** y el descanso entre ejercicios **Macrodescanso** en títulos, chips, resúmenes y etiquetas visibles.
2. **Días del onboarding → rutina.** La guía de creación de rutina debe partir de los días elegidos en el onboarding. Onboarding guarda `0=Lunes..6=Domingo`; Rutina, Perfil y el calendario usan `0=Domingo..6=Sábado`. Se unifica en el formato canónico y se normalizan perfiles viejos una sola vez.
3. **Densidad visual.** Mejorar espacios y resolución de todos los apartados desde los tokens compartidos: gutter, padding de tarjetas, separación de secciones, barra inferior y tabla de series. Sin rediseñar pantallas ni tocar la lógica de entrenamiento.

## Criterios de aceptación

- Al elegir lunes en el onboarding, la guía de rutina muestra lunes (no domingo) y el calendario cae en lunes.
- Perfiles ya guardados con el formato viejo se leen ya normalizados.
- En Entrenar el temporizador dice Microdescanso/Macrodescanso; la configuración de rutina y el resumen usan los mismos términos.
- La tabla de series no parte palabras ni desborda en 360–390 px.
- Las 5 pestañas respiran más: gutter móvil 16 px, tarjeta 14 px, secciones 12 px.
- `tsc`, `lint`, tests y build siguen en verde; el bundle inicial no crece.
