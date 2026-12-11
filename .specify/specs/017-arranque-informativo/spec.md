# Spec: 017 — Arranque informativo (splash que cede y conexión visible)

**Estado:** pedido directo del usuario (pregunta respondida y aprobada con "hacelo").
**Constitución:** I offline-first, III mobile-first, V control del usuario.

## Objetivo

Que la espera de arranque muestre el estado real (recuperación de datos y conexión con Firebase) en vez de un splash opaco seguido de "Cargando…", sin tocar ninguna lógica de datos.

## Alcance

1. **Splash con salida temprana**: si la app entra en `restoring` o `recovery-required` por más de ~1,2 s, el splash decorativo se retira vía evento y deja ver la pantalla de recuperación (con estado de conexión y botón Reintentar).
2. **Pantalla de conexión**: mientras se verifica la sesión (`!authChecked`) se muestra la misma pantalla estructurada con "Conectando…" y "Conexión activa." / "Sin conexión.", con rol accesible `status` (no `alertdialog`).

## Fuera de alcance

- Auth, sincronización, restore, borrado o almacenamiento: **cero cambios**.
- Duración del video del splash y diseño de marca.

## Criterios de aceptación

- El splash sigue apareciendo una vez por sesión y termina solo (video, error o timeout) cuando no hay recuperación pendiente.
- Con recuperación demorada, la pantalla de recuperación queda visible antes de que termine el video.
- `tsc`, lint, tests y build en verde; el bundle inicial no crece.
