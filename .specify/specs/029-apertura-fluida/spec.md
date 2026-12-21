# Feature Specification: Apertura fluida de la web (029)

**Feature Branch**: `main` (entrega directa)

**Created**: 2026-12-21

**Status**: Completado

**Input**: "Se requiere que se analice una mejora para que la web tenga una apertura fluida, con foco en Inicio y la conexión con Firebase. Análisis medido con Playwright sobre el build de producción: en 4G el contenido completo de Inicio tarda ~1.400 ms y en móvil el splash de video tapa una app lista a los 213 ms durante ~8,5 s (video de 8 s). Paquete aprobado M1-M4."

## Contexto

- **Medición base** (Playwright + throttle 4G 150 ms/4 Mbps, usuario con datos locales, modo offline): FCP 570–720 ms, gate liberado ~1.050 ms, contenido completo ~1.250–1.420 ms. Local: contenido ~250 ms.
- **Móvil**: el splash (`public/videos/althea-splash-mobile.mp4`, 8,014 s, 2,1 MB, 478×850@60, con audio AAC) tapa el contenido listo (213 ms) hasta los 8.713 ms. La marca de sesión hace que se vea en cada apertura del día.
- **Cadena serial del gate**: render → effect `import(config)` → chunk `vendor-firebase` (763 KB: app+auth+firestore+functions juntos) → `import(auth)` ×2 → `import(accountWipe)` → `import(sync)` → `localUserDataEmpty()` → `setAuthChecked(true)` → `lazy(Inicio)` → contenido. El kick de `import(config)` recién ocurre en un `useEffect` tras el primer render (~700 ms en 4G).
- **FCP**: `index.html` carga Google Fonts desde 2 orígenes externos con stylesheet render-blocking.
- **Logo del video**: entra ~3,2 s, completamente visible 3,5–6,0 s, se desvanece 6,3–7,0 s → corte elegido `[3.1, 6.0]` ≈ 2,9 s (revelado completo del logo, sin cola muerta).
- **Ya está bien (no se toca)**: páginas lazy, `ensure()` lazy de Firebase, gate que libera antes del restore con datos locales, `modulepreload` de vendors, SW con 151 entradas de precache, local-first.

## Requisitos

- **FR-001 (M1 · splash)**: recortar `althea-splash-mobile.mp4` al segmento `[3.1, 6.0]` ≈ 2,9 s, re-encode h264 + `faststart`, **sin audio**. Mismo path/uso en `SplashScreen`. Apertura móvil percibida: de ~8,7 s a ≤ ~3,5 s.
- **FR-002 (M2 · arranque paralelo)**: disparar `import('@/services/firebase/config')` al tope de `main.tsx` (paralelo al render, fire-and-forget con `.catch`), de modo que el effect de `App.tsx` resuelva el módulo ya en vuelo. Sin cambios en la semántica del gate (`configResolved`/`authChecked`/orden de decisiones intactos).
- **FR-003 (M3 · preload de Inicio)**: disparar `import('@/pages/Inicio')` al tope de `main.tsx` (misma especificación que usa `lazy()` → cache de módulo compartido) para solapar el chunk de la ruta landing con el gate.
- **FR-004 (M4 · fuentes)**: auto-hospedar las5 familias de Google Fonts (solo subconjuntos `latin` y `latin-ext`): CSS con `@font-face` + `font-display: swap` servido localmente; quitar los `<link>` a fonts.googleapis/gstatic de `index.html` (sin preconnects huérfanos). Mismos pesos: Playfair 500-700, Inter 400-700, Barlow Condensed 400-900, Hanken Grotesk 400-700, JetBrains Mono 400-600.
- **FR-005 (cero pérdida)**: sin cambios de datos, schema, sync ni storage. Solo assets estáticos y orden de arranque de módulos. Rollback = revert del commit.
- **FR-006 (verificación)**: tsc, lint 0 warnings, `test:ci`, `build`, `check:release` + **re-medición con el mismo script Playwright**: splash ≤ ~3 s y contenido 4G < ~900 ms; sin regresión del gate (tests `App.restauracion.test.tsx` y `auth.test.ts` en verde).

## Fora de alcance

- Dividir `vendor-firebase` (app/auth vs firestore/functions) — pendiente medido como opcional.
- Cambiar la lógica de skip del splash (`SPLASH_SKIP_EVENT`); se mantiene tal cual.
- Editar el contenido/estética del video más allá del corte temporal.
