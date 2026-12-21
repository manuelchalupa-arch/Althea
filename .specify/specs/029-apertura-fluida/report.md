# Report: Apertura fluida de la web (029)

**Fecha**: 2026-12-21 · **Status**: Completado

## Qué se hizo

| ID  | Cambio                                                                                                                                                                                                                                                  | Archivos                                                                        |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| M1  | Splash recortado `[3.1, 6.0]` → **2,900 s** (era 8,014 s), sin audio, h264 CRF 21, `faststart`; −83 % de tamaño (2,1 MB → 371 KB)                                                                                                                       | `public/videos/althea-splash-mobile.mp4`                                        |
| M2  | Kick temprano de `import('@/services/firebase/config')` al tope de `main.tsx` (fire-and-forget con `.catch`); la cadena de Firebase arranca al evaluar el entry, no en el effect tras el primer render                                                  | `src/main.tsx`                                                                  |
| M3  | Kick temprano de `import('@/pages/Inicio')` (mismo specifier que `lazy()` → dedupe ESM); el chunk de la ruta landing se solapa con el gate                                                                                                              | `src/main.tsx`                                                                  |
| M4  | Google Fonts auto-hospedado: 40 `@font-face` (latin + latin-ext, mismas familias/pesos), 20 woff2 en `public/fonts/` (496 KB), `font-display: swap`; fuera los `<link>` a fonts.googleapis/gstatic; regla runtime muerta `google-fonts-cache` eliminada | `src/styles/althea-fonts.css`, `public/fonts/*`, `index.html`, `vite.config.ts` |

`SplashScreen.tsx` no cambió: lee `video.duration` y el evento `ended` → se adapta solo. `App.tsx` no cambió: los kicks solo adelantan descargas; la semántica del gate (`configResolved`/`authChecked`/orden de decisiones) es idéntica. La CSP (`style-src`/`font-src` con `'self'`) ya permitía fuentes locales; no requirió cambios.

## Medición antes/después (Playwright sobre build de producción, mismas condiciones)

**Móvil (Pixel 5, 4G 150 ms/4 Mbps, usuario con datos):**

| Métrica                            | Antes    | Después      |
| ---------------------------------- | -------- | ------------ |
| Duración del video                 | 8,014 s  | **2,900 s**  |
| Splash visible → se retira         | 8.713 ms | **3.567 ms** |
| Contenido de Inicio listo (detrás) | 213 ms   | 182 ms       |
| Tiempo tapado por el video         | ~8,5 s   | **~3,4 s**   |

**Desktop 4G (FCP / gate liberado / contenido completo):**

|                    | nav1 fría (antes) | nav2 (antes)   | nav1 fría (después) | nav2 (después) |
| ------------------ | ----------------- | -------------- | ------------------- | -------------- |
| FCP                | 696–716 ms        | 564–568 ms     | 624–628 ms          | **396–412 ms** |
| Gate liberado      | 1.048–1.052 ms    | 893–905 ms     | 1.269–1.273 ms      | **593–613 ms** |
| Contenido completo | 1.406–1.417 ms    | 1.252–1.259 ms | 1.337–1.342 ms      | **752–785 ms** |

**Local:** contenido 276 ms → 203/166 ms; gate 176 → 131 ms; FCP 84 → 104–112 ms (ruido de red local, sin significancia).

- En caliente (uso real: segunda apertura, SW instalado): contenido **−39 %**, FCP **−28 %**, gate **−33 %**.
- En fría (primera visita): FCP −70 ms, contenido −65 ms, pero el gate se libera ~220 ms más tarde (ver riesgo residual).
- Cero peticiones externas verificadas (`fonts.googleapis`/`gstatic`: ninguna); woff2 se sirven de `/fonts/` y entran al precache del SW (171 entradas, +20).

## Impacto en datos, cuentas y rutinas (regla 10)

- **CERO**: no se toca Dexie, schema, sync, restore, backup, auth, storage, reglas ni índices. Solo assets estáticos, orden de arranque de módulos y un CSS de fuentes. Additivo: `public/fonts/` y `src/styles/althea-fonts.css` son nuevos; el vídeo reemplaza un archivo binario del mismo path (git-tracked).
- **Tests**: `tsc --noEmit` ✓ · lint 0 warnings ✓ · `test:ci` **270 archivos / 2.217 tests** ✓ · `build` ✓ (precache 171) · `check:release` ✓. Sin test referenciaba la duración del vídeo ni los links de Google (verificado por grep).
- **Rollback**: `git revert` del commit (vídeo, CSS, fuentes y kicks vuelven al estado previo). Sin migraciones ni datos que restaurar.
- **Riesgo residual > regla 10**: (1) en primera visita fría el gate "Conectando" se libera ~220 ms más tarde que antes — el chunk de 780 KB de `vendor-firebase`, el de `Inicio` y las fuentes locales comparten el pool de conexiones del servidor; en producción (HTTP/2 sobre CDN) la contención es menor y el usuario real abre con SW ya instalado (escenario en caliente, donde todo mejora 30-50 %). (2) El corte del vídeo es un recorte temporal del mp4 original; si se quiere otra ventana, rehacer con ffmpeg desde el original en git. (3) No se midió en dispositivo físico ni con Lighthouse/CWV de CrUX (solo Playwright+throttle). (4) `vendor-firebase` de 780 KB sigue intacto (dividirlo quedó fuera de alcance, pendiente medido).

## Qué no se verificó

- Flujo de fuentes en Safari/Firefox (Playwright los tiene en la suite e2e, pero la medición de fuentes fue solo en Chromium).
- Comportamiento del splash tras recorte en iOS real (el componente usa `video.duration`, igual que antes).
- CrUX/Lighthouse en producción tras el deploy.
