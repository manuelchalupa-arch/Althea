# Tasks: Apertura fluida de la web (029)

**Created**: 2026-12-21

- [x] T001 (M1) Recortar `public/videos/althea-splash-mobile.mp4` a `[3.1, 6.0]` ≈ 2,9 s sin audio, con ffmpeg y `faststart`; verificar duración con ffprobe. → 2,900 s / 371 KB ✓
- [x] T002 (M4) Auto-hospedar Google Fonts: descargar woff2 (latin/latin-ext) a `public/fonts/`, generar `src/styles/althea-fonts.css` con `font-display: swap`, quitar los `<link>` de Google de `index.html` e importar el CSS en `main.tsx`. → 20 woff2 / 40 @font-face / 0 peticiones externas ✓
- [x] T003 (M2+M3) Kicks en `src/main.tsx`: `import('@/services/firebase/config')` e `import('@/pages/Inicio')` al tope, fire-and-forget con `.catch`. Sin cambios en `App.tsx`. ✓
- [x] T004 Verificación: `tsc --noEmit`, `lint` (0 warnings), `test:ci` (270/2217 ✓), `build` (precache 171), `check:release`. ✓
- [x] T005 Re-medición Playwright: splash 8.713 → **3.567 ms**; contenido 4G caliente 1.252 → **752-785 ms**; FCP sin regresión; gate antes que el contenido. ✓
- [x] T006 Report + commit con impacto/rollback/riesgo residual + push + CI en verde.
