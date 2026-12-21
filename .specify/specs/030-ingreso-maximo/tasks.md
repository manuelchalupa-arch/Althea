# Tasks: Ingreso máximo (030)

**Created**: 2026-12-21

- [x] T001 (M5) **Evaluado y descartado**: import estático bloquea el entry (FCP +224 ms); plugin `modulepreload` sin ganancia (gate restore-bound; A/B interleaved: contenido idéntico 850-984 vs 850-875); `fetchpriority="high"` contiende con el entry (+100 ms FCP). Plugin eliminado; contrato T032 original restaurado en `bundleBudget.test.ts`.
- [x] T002 (M6) Fuentes movidas a `src/assets/fonts/` con URLs relativas; `public/fonts/` eliminado. Verificado: 40 refs hasheadas en CSS (0 `/fonts/`), 20 woff2 en `dist/assets/`, refs en `sw.js`.
- [x] T003 (M7) `mp4` añadido a `workbox.globPatterns`. Verificado: 1 ref en `sw.js`, precache 172 entradas (+371 KB).
- [x] T004 (M9) Effect en `Layout` (`src/App.tsx`): skip del splash a los 600 ms de liberarse el gate, con cleanup.
- [x] T005 Verificación: `tsc --noEmit` ✓, lint 0 warnings ✓, `test:ci` 270/2.217 ✓, `build` ✓, `check:release` ✓.
- [x] T006 Re-medición Playwright: splash móvil 3.567→**1.466 ms** local / **2.259 ms** 4G; desktop caliente contenido 818 ms (nota de sesión en report); e2e splash en verde.
- [x] T007 Report + commit con impacto/rollback/riesgo + push + CI + deploy automático + verificación en producción (`curl`: HTML sin googleapis ni vendor-firebase, 5 modulepreloads, sw.js con mp4+20 woff2 / 172 entradas, woff2 hasheado con `immutable`, vídeo 200). Commit `3571e49`, CI run `50901404216` success.
