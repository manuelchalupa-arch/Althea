# Plan: Apertura fluida de la web (029)

**Created**: 2026-12-21 · **Status**: En implementación

## Diseño (cambio mínimo, sin tocar semántica del gate)

| Capa               | Archivo                                                            | Cambio                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------ | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1 · splash        | `public/videos/althea-splash-mobile.mp4`                           | Recorte `[3.1, 6.0]` con ffmpeg: `-ss 3.1 -to 6.0 -an -c:v libx264 -crf 21 -movflags +faststart`. Sin cambios en `SplashScreen.tsx` (lee `video.duration` y el evento `ended` → ya se adapta solo).                                                                                                                                                                                                |
| M2 · kick temprano | `src/main.tsx`                                                     | Dos kicks fire-and-forget al tope del módulo (tras los imports estáticos): `import('@/services/firebase/config')` y `import('@/pages/Inicio')` (FR-002/FR-003), ambos con `.catch(() => {})`. `App.tsx` NO cambia: sus `import(...)` resuelven el módulo ya en vuelo (dedupe de módulos ESM).                                                                                                      |
| M4 · fuentes       | `index.html` + CSS nuevo                                           | Script temporal descarga el CSS de Google (UA moderno → woff2), se filtran bloques `/* latin */` y `/* latin-ext */`, se bajan los woff2 a `public/fonts/` y se genera `src/styles/althea-fonts.css` con `@font-face` + `font-display: swap`. `index.html`: quitar los 2 `<link>` de preconnect + el stylesheet de Google; `main.tsx` importa el CSS nuevo (entra al bundle y al precache del SW). |
| Verificación       | scripts temporales `perf-arranque.tmp.mjs` / `perf-splash.tmp.mjs` | Re-medición前后 con las mismas condiciones; se comparan FCP, gate y contenido (4G y local) + duración del splash. Los scripts temporales NO se commitean.                                                                                                                                                                                                                                          |

## Riesgos y mitigación

- **Gate de sesión**: FR-002 solo adelanta la descarga; las condiciones `configResolved`/`authChecked`/`authChecked` del effect de `App.tsx` no se modifican (los tests `App.restauracion.test.tsx` y `auth.test.ts` lo verifican).
- **Fuentes**: si un `@font-face` queda incompleto, el texto usa fallback (swap) — sin bloqueo visual. Se verifican los archivos referenciados vs descargados.
- **Video**: archivo git-tracked → rollback = revert; el componente ya tolera duración distinta (timeout = duración + 1 s, tope 15 s).
- **Cero pérdida**: sin toques a Dexie, sync, storage, auth ni reglas.

## Verificación

`npx tsc --noEmit` → `npm run lint` → `npm run test:ci` → `npm run build` → `npm run check:release` → re-medición Playwright (4G + local + splash móvil) → commit con impacto/rollback/riesgo → push → CI verde.
