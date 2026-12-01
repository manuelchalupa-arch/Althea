# Tasks: 011 — Auditoría global de controles visibles

**Estado:** pendiente de ejecución. **Spec** y **plan** de esta carpeta aprobados (2026-11-30).
**Rama:** `feat/crossfit-weekly-programming-stage-2`. No crear ramas.
**Regla:** sin push, PR, deploy ni publicación sin autorización expresa del usuario (commit local al cierre de cada fase).
**Gate:** `npm run test:ci` (≈1840 tests) debe quedar en verde; nuevas pruebas se añaden sin romper las previas.

**Formato:** `T# [P?] [US#]` — historias de la spec; `[P]` = paralelizable.

---

## Fase 1 — Causa raíz CSS global (US1, US3)

- [ ] **T1 [US1] Áreas seguras y viewport dinámico**
  - **Archivos:** `src/index.html`, `src/index.css`.
  - **Acción:** `viewport-fit=cover` en el meta viewport; `env(safe-area-inset-bottom/left/right/top)` aplicado a nav inferior, header y controles fijos; alturas de contenedores fijos/modales con `dvh` (fallback `vh`). Verificar `--mobile-nav-offset` (AppNav) se aplique en todos los scrollables.
  - **Validación:** `npx tsc --noEmit`, eslint en archivos tocados; Playwright T8 verifica no-obstrucción.
  - **Depende de:** nada. **Bloquea:** T8.

- [ ] **T2 [US1] Offset de capas fijas (nav inferior + FAB)**
  - **Archivos:** `src/index.css`, `src/styles/althea-mobile-stitch.css`.
  - **Acción:** reservar espacio de la nav inferior en el contenido (padding-bottom global) y garantizar que el FAB del chat no tape controles accionables (offset/regla de no-solape). Sin cambiar posición visual actual más que lo necesario.
  - **Validación:** revisión visual en browser (Inicio, Entrenar, CrossFit) + T8.
  - **Depende de:** T1. **Bloquea:** T8.

- [ ] **T3 [P] [US3] Targets táctiles ≥44px y anti-overflow globales**
  - **Archivos:** `src/index.css` (completar reglas en línea ~1337), `src/styles/althea-components.css`.
  - **Acción:** `min-height/min-width` efectivo 44px para botones, `[role=button]`, checkbox/radio, chips y nav; `flex-wrap` + `max-width:100%` en grupos de botones/chips en fila; textos largos con wrap sin romper layout.
  - **Validación:** T8 (matriz 320–430px sin overflow) + T9.
  - **Depende de:** nada. **Bloquea:** T8.

## Fase 2 — Legibilidad y estados (US2)

- [ ] **T4 [US2] Estados de botón legibles (disabled/focus/active)**
  - **Archivos:** `src/index.css` (`.btn-*`), `src/components/althea/AltheaButton.tsx`.
  - **Acción:** `.btn-*:disabled` con colores propios legibles en claro/oscuro (sin opacidad global; quitar `opacity-50` de AltheaButton cuando `disabled` ya tiene estilo); `:focus-visible` visible; `:active` distinguible. Verificar `--althea-btn-primary*` en `:root`/`.dark` sin conflictos de cascade (bloques duplicados en 25/210/695).
  - **Validación:** test Vitest nuevo de reglas clave (T9) + medición de contraste en T8; revisión visual del caso "REGISTRAR".
  - **Depende de:** nada. **Bloquea:** T9.

- [ ] **T5 [P] [US2] Contraste de chips, tabs, nav-acento e inputs**
  - **Archivos:** `src/styles/althea-components.css`, `src/index.css`, `tailwind.config.js` (solo si hace falta un token).
  - **Acción:** verificar/computar contraste ≥4.5:1 (texto) y ≥3:1 (UI) de chips/tabs/nav con `data-section` e inputs en ambos temas; corregir valores que fallen.
  - **Validación:** T8 (medición automática) en claro y oscuro.
  - **Depende de:** T4 (patrón de medición). **Bloquea:** T8.

## Fase 3 — Modales, formularios y desplegables (US4)

- [ ] **T6 [US4] Modales, pickers y dropdowns utilizables en pantalla chica**
  - **Archivos:** modales existentes (`SessionModals`, modales de Rutina/Mas/Biblioteca, date/time pickers), `src/styles/althea-components.css`.
  - **Acción:** `max-height` en `dvh` + scroll interno en cuerpo; footer de acciones siempre visible (sticky/fijo dentro del modal); dropdowns posicionados dentro del viewport; con teclado abierto (viewport reducido) el input y las acciones siguen visibles.
  - **Validación:** T8 (escenarios de modal en 320×568 y landscape) + revisión visual.
  - **Depende de:** T1 (dvh). **Bloquea:** T8.

## Fase 4 — Auditoría por pantalla (US5)

- [ ] **T7 [US5] Auditoría automatizada + inventario + excepciones**
  - **Archivos:** `tests/controls-audit.spec.ts`, `tests/helpers/contrast.ts`, `tests/fixtures/controls-whitelist.json`.
  - **Acción:** spec que recorre rutas principales y mide por control: caja ≥44px, contraste computado (WCAG), overflow/superposición, obstrucción por capas fijas. Whitelist de excepciones justificadas con motivo. Recorrer además visualmente cada pantalla (browser) y corregir excepciones puntuales en sus archivos (ajustes mínimos por pantalla, sin parches de estilo global).
  - **Validación:** auditoría en verde con 0 hallazgos no whitelistados; inventario versionado.
  - **Depende de:** T1–T6. **Bloquea:** T9.

## Fase 5 — Regresión multi-dispositivo (US6)

- [ ] **T8 [US6] Suite Playwright multi-viewport/orientación/tema**
  - **Archivos:** `tests/controls-regression.spec.ts`, `playwright.emulator.config.ts` (agregar viewports si hace falta).
  - **Acción:** matriz `320×568`, `390×844`, `430×932`, `844×390` × claro/oscuro; aserciones: sin overflow horizontal, targets ≥44, contraste AA, controles no cubiertos por nav/FAB, acciones de modal alcanzables; escenario de viewport reducido (simulación de teclado).
  - **Validación:** `npx playwright test` en verde.
  - **Depende de:** T1–T7. **Bloquea:** T10.

- [ ] **T9 [US6] Tests Vitest de regresión de estilos + gate completo**
  - **Archivos:** `src/index.css` (reglas clave) + test nuevo p.ej. `src/styles/button-styles.test.ts`.
  - **Acción:** aserciones de presencia de reglas (disabled legible, focus-visible, safe-area, 44px) para fallar rápido si se borran; correr `npm run test:ci` **dos veces consecutivas** en verde.
  - **Validación:** dos corridas de gate sin timeouts/fallos.
  - **Depende de:** T4, T7. **Bloquea:** T10.

## Fase 6 — Cierre

- [ ] **T10 Cierre con evidencias y commit local**
  - **Archivos:** `tasks.md` (este archivo), `plan.md` si hubo desvíos.
  - **Acción:** registrar resultados (hallazgos corregidos, whitelist, recuentos de gate, matriz Playwright), commit local de todo el trabajo. **Push/deploy solo con orden expresa del usuario.**
  - **Validación:** `git status` limpio tras commit; gate final en verde.
  - **Depende de:** T8, T9.

---

**Criterio de aceptación global (spec §1):** 0 controles inaccesibles/tapados/recortados/ilegibles en la matriz; contraste ≥4.5:1/≥3:1; ≥44×44px en el 100% de controles (o área efectiva); sin overflow 320–430px; acciones de modal siempre alcanzables; gate completo verde ×2.
