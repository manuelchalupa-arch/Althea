# Plan: Ingreso máximo (030)

**Created**: 2026-12-21 · **Status**: En implementación

## Diseño (cambio mínimo, un archivo por mejora)

| Capa          | Archivo                                                              | Cambio                                                                                                                                                                                                                          |
| ------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M5 · preload  | `src/main.tsx` + `vite.config.ts`                                    | **Descartado tras medición A/B** (ver FR-001): sin ganancia de ingreso; el gate es restore-bound. Se eliminó el plugin `althea-preload-gate` y se restauró el contrato T032 de `bundleBudget.test.ts`. Quedan los kicks de 029. |
| M6 · fuentes  | `public/fonts/` → `src/assets/fonts/`, `src/styles/althea-fonts.css` | Mover los 20 woff2; en el CSS, `url('/fonts/x.woff2')` → `url('../assets/fonts/x.woff2')`; Vite hashea a `/assets/x-<hash>.woff2` (ya `immutable` en `_headers`) y los incluye en el precache. Borrar `public/fonts/`.          |
| M7 · precache | `vite.config.ts`                                                     | `globPatterns: ['**/*.{js,css,html,svg,png,woff2,mp4}']` → +1 entrada (mp4, 371 KB).                                                                                                                                            |
| M9 · skip     | `src/App.tsx` (`Layout`)                                             | Effect junto al de recuperación existente: `authChecked && appRecovery ∉ {restoring, recovery-required}` → `setTimeout(600)` → `dispatchEvent(SPLASH_SKIP_EVENT)` con cleanup.                                                  |
| Re-medición   | scripts temporales (no se commitean)                                 | Mismo método Playwright de 029: 4G (gate/contenido/FCP), móvil (ingreso splash→contenido), verificación de preload en `index.html` construido y de refs en `sw.js`.                                                             |

## Riesgos y mitigación

- **Gate intacto**: M5 solo adelanta descarga; M9 solo despacha un evento decorativo — los tests `App.restauracion.test.tsx`, `auth.test.ts` y los e2e de splash (esperan `hidden ≤15 s`) cubren la semántica.
- **FCP en frío**: se mide nav1 antes/después; si regresa, se documenta en el report (usuarios reales = visita repetida con SW).
- **M6**: rutas antiguas `/fonts/` dejan de existir — nadie las referencia (grep verificado) y 029 nunca se sirvió con esas rutas en un SW previo distinto (mismo deploy).
- **Cero pérdida**: sin toques a Dexie, sync, storage, auth ni reglas.

## Verificación

`tsc --noEmit` → `npm run lint` → `npm run test:ci` → `npm run build` → `npm run check:release` → grep de `modulepreload vendor-firebase` en `dist/index.html` → refs del mp4 en `dist/sw.js` → re-medición Playwright (4G + móvil) → commit con impacto/rollback/riesgo → push → CI verde + deploy automático → verificación en producción.
