# Plan: 011 — Auditoría global de controles visibles, legibles y accesibles

**Estado:** borrador SDD. **Spec:** `spec.md` de esta carpeta (aprobada por el usuario 2026-11-30).
**Rama:** `feat/crossfit-weekly-programming-stage-2`. No crear ramas.
**Entrega:** este plan describe los cambios; la ejecución se hace por fases en `tasks.md`. **No se hace push, PR ni deploy sin autorización expresa del usuario.**

## 1. Resumen

Corregir la causa raíz de visibilidad/accesibilidad de controles en estilos y componentes **globales** (`index.css`, `src/styles/althea-*.css`, `AltheaButton`, modales), auditar cada pantalla para detectar excepciones puntuales y añadir una suite de regresión multi-dispositivo (Playwright + Vitest) que impida que futuros rediseños vuelvan a romper el criterio: **ningún control tapado, recortado o ilegible**.

No se cambia navegación, lógica de negocio, datos ni identidad visual (solo legibilidad/posicionamiento).

## 2. Contexto técnico

- **Stack:** React 18 + TypeScript + Vite + Tailwind CSS + Vitest 5 + Playwright (`playwright.emulator.config.ts`, specs en `tests/`), gate `npm run test:ci` (= `vitest run --maxWorkers=4`).
- **Archivos de causa raíz:**
  - `src/index.css` — tokens de tema (`:root`, `.dark`), clases `.btn-primary/.btn-secondary/.btn-ghost/.btn-danger` (líneas ~289–326), media queries, reglas de texto en botones.
  - `src/styles/althea-components.css`, `althea-mobile-stitch.css`, `althea-tokens.css` — componentes y stitch móvil (nav inferior, modales).
  - `src/components/althea/AltheaButton.tsx` — único componente de botón (variantes primary/secondary/ghost/danger).
- **Hallazgos verificados en la revisión previa (2026-11-30):**
  1. Estado deshabilitado: `.btn-*:disabled` usa `opacity` combinada con `AltheaButton` (`opacity-50`), resultado≈0.4 → texto lavado, ilegible (caso "REGISTRAR" de hidratación).
  2. Accesos rápidos de hidratación ("Registrar vaso/botella") existen y tienen estilo correcto, pero quedan bajo el pliegue de la tarjeta en pantallas chicas → sensación de "botones que no se ven".
  3. Variables `--althea-btn-primary*` definidas en `:root` (línea ~787) y `.dark` (~894) con bloques `:root` duplicados (líneas 25, 210, 695) — riesgo de que un orden de cascade pise un tema.
  4. No se detectaron reglas globales de `safe-area-inset` ni uso de `dvh` para viewport dinámico; el FAB del chat y la nav inferior se posicionan fijos sin offset verificado contra el contenido.
  5. No existe auditoría automatizada de contraste/tamaño/obstrucción de controles; los tests actuales (1840) no cubren estos criterios.
- **Playwright ya operativo** con emulador Firebase para specs de Etapa 4A — se reutiliza sin dependencias nuevas.

## 3. Constitution Check

| Principio | Cumplimiento |
|---|---|
| I. Offline-First | Solo CSS/componentes de presentación; sin datos ni sync. |
| II. Local-Privacy | Sin nuevos datos personales ni telemetría. |
| III. Mobile-First 320–430px, 2–3 taps | Núcleo del alcance: targets ≥44px, responsive real, navegación inferior respetada. |
| IV. Deterministic Rules | Sin IA ni cálculos; reglas CSS deterministas. |
| V. User Control | Sin cambios de flujos ni decisiones del usuario. |
| Accesibilidad (WCAG AA) | Requisito directo de la constitución: contraste ≥4.5:1 / ≥3:1, labels, foco visible. |
| Rendimiento | Sin dependencias nuevas; Playwright ya instalado. |

Sin violaciones.

## 4. Diseño de las correcciones

### 4.1 F1 — Causa raíz CSS global (US1, US2, US3)

**Archivo:** `src/index.css` (+ ajustes mínimos en `src/styles/althea-*.css`).

1. **Estados de botón legibles:** redefinir `.btn-*:disabled` sin opacidad global (color de texto/fondo propios con contraste AA en ambos temas; `AltheaButton` deja de aplicar `opacity-50` cuando `disabled` ya tiene estilo propio). Añadir `:focus-visible` visible para todas las variantes y `:active` distinguible.
2. **Áreas seguras:** `viewport-fit=cover` en `index.html` + `env(safe-area-inset-*)` en paddings de nav inferior, header y controles fijos.
3. **Viewport dinámico:** alturas de contenedores fijos/modales con `dvh` (fallback `vh`) para que el teclado Gboard no tape controles.
4. **Offset de capas fijas:** el contenido principal reserva espacio para la nav inferior (`--mobile-nav-offset` ya existe en `AppNav`; verificar que todos los scrollables lo respeten) y el FAB no tapa controles (padding/offset global o regla de no-solape).
5. **Targets globales:** regla base `min-height/min-width: 44px` efectivos para `button`, `[role=button]`, `input[type=checkbox/radio]`, enlaces de nav y chips (respetando tamaños `sm` donde el área efectiva (padding) alcance 44px).
6. **Anti-overflow:** grupos de botones/chips en fila con `flex-wrap` y `max-width:100%` (regla global ya parcial en `index.css:1337` — completarla para grupos).

### 4.2 F2 — Componentes globales (US2, US4)

1. **`AltheaButton.tsx`:** quitar `opacity-50` duplicado en disabled; mantener contrato de API.
2. **Modales/pickers** (`SessionModals`, modales de Rutina/Mas, date/time pickers): `max-height` con `dvh`, scroll interno en el cuerpo y footer de acciones siempre visible (sticky/`flex-shrink:0`); dropdowns con posicionamiento dentro del viewport.
3. **Inputs/checkbox/select:** tamaño táctil ≥44px y contraste de borde/texto en ambos temas (revisar `althea-components.css`).

### 4.3 F3 — Auditoría por pantalla + inventario (US5)

- Script/ spec Playwright `tests/controls-audit.spec.ts` que recorre las rutas principales (Inicio, Entrenar, Nutrición, CrossFit, Rutinas, Biblioteca, Perfil, Más, Calendario, Progreso, Recuperación, Coach, Feedback) y mide por cada control interactivo: caja táctil ≥44px, contraste (fondo/texto computado, fórmula WCAG), overflow horizontal/superposición, y obstrucción por capas fijas (nav, FAB).
- Salida: inventario de hallazgos; excepciones justificadas en whitelist versionada `tests/fixtures/controls-whitelist.json` con motivo por control.
- Cada pantalla se revisa además visualmente (browser) para detectar excepciones que el DOM no muestre (orden, pliegues).

### 4.4 F4 — Regresión multi-dispositivo (US6)

- **Playwright:** matriz de viewports `320×568`, `390×844`, `430×932`, `844×390` (landscape) × (claro, oscuro) en las specs de controles; aserciones: sin overflow, targets ≥44, contraste AA, controles no cubiertos por nav/FAB, acciones de modal alcanzables.
- **Teclado:** Playwright no abre Gboard real; se cubre con (a) reducción de altura de viewport simulando teclado y (b) aserción de uso de `dvh`/`safe-area` en CSS (limitación documentada en spec/plan).
- **Vitest:** tests de regresión de estilo (presencia de reglas clave: disabled legible, focus-visible, safe-area, 44px) para fallar rápido si alguien las borra.
- **Gate:** `npm run test:ci` dos corridas consecutivas en verde (criterio de estabilidad ya usado en SDD 010).

## 5. Estructura de archivos

```text
.specify/specs/011-auditoria-controles-visibles/
├── spec.md          # aprobada
├── plan.md          # este archivo
└── tasks.md         # desglose T1–T10
src/index.css                       # F1: estados, safe-area, dvh, targets
src/index.html                      # viewport-fit=cover
src/styles/althea-*.css             # F1/F2: ajustes de componentes
src/components/althea/AltheaButton.tsx  # F2: disabled sin opacidad
src/pages/** (excepciones puntuales)    # F3: fixes localizados
tests/controls-audit.spec.ts        # F3: auditoría
tests/controls-regression.spec.ts   # F4: matriz de viewports
tests/fixtures/controls-whitelist.json  # F3: excepciones justificadas
tests/helpers/contrast.ts           # F3/F4: fórmula WCAG en página
```

## 6. Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| Cambios CSS globales rompen estilos existentes | Gate completo `test:ci` + revisión visual por pantalla antes de cerrar cada fase. |
| Contraste medido en jsdom no refleja render real | Medición en Playwright sobre el render real (computed styles). |
| Teclado real (Gboard) no reproducible en CI | Simulación de altura + aserciones CSS (`dvh`, safe-area); limitación documentada. |
| Superficie grande (todas las pantallas) | Fases independientes por historia; inventario versionado para medir avance. |
| Rediseños futuros rompen criterio | Suite de regresión en CI (gate `test:ci`). |

## 7. Orden de ejecución

T1–T2 (US1: safe-area, dvh, offsets) → T3–T4 (US2: estados y contraste) → T5 (US3: targets/overflow) → T6 (US4: modales/pickers) → T7 (US5: auditoría + inventario + excepciones por pantalla) → T8–T9 (US6: regresión multi-viewport + gate) → T10 (cierre con evidencias, commit local; push/deploy solo con orden del usuario).
