# Report: Ingreso máximo (030)

**Fecha**: 2026-12-21 · **Estado**: commiteado `3571e49`, CI `50901404216` success, desplegado y verificado en `altheafit.pages.dev`

## Resumen

Entregado: **M6** (fuentes con cache `immutable`), **M7** (mp4 en precache del SW), **M9** (retiro temprano del splash al liberarse el gate + 600 ms).
**M5 evaluado y descartado con datos** (ver detalle): no hay ganancia de ingreso porque el gate es _restore-bound_, no de red.

## Impacto en ingreso (mismo método Playwright de 029: 4G 150 ms/4 Mbps, siembra IndexedDB)

| Métrica                         | 029 (publicado)         | 030 final                                                              | Δ                   |
| ------------------------------- | ----------------------- | ---------------------------------------------------------------------- | ------------------- |
| Splash → retiro, móvil local    | 3.567 ms                | **1.466 ms**                                                           | **−2.100 ms**       |
| Splash → retiro, móvil 4G       | 3.567 ms                | **2.259 ms**                                                           | **−1.300 ms**       |
| Contenido tras splash, local    | 166-203 ms (sin splash) | 467 ms (contenido listo, splash lo cubre 521 ms por el suelo de marca) | —                   |
| Contenido detrás del splash, 4G | —                       | 1.520 ms (listo; splash retira a 2.069)                                | —                   |
| FCP desktop 4G caliente         | 396-412 ms              | 484-508 ms*                                                            | ver nota*           |
| Gate liberado, caliente         | 593-613 ms              | 667-668 ms*                                                            | ver nota*           |
| Contenido, caliente             | 752-785 ms              | 818-819 ms*                                                            | ver nota*           |
| Contenido, frío (nav1)          | 1.252 ms                | 1.072-1.534 ms (ruidoso: instala el SW con +371 KB)                    | sin regresión clara |

\* **Nota de sesión**: a mitad de la jornada la máquina ralentizó ~+90-250 ms en **todas** las configuraciones (constatado con A/B interleaved: la sesión rápida daba FCP 412, las posteriores 484-520 con configs distintas e idénticas). Las comparaciones válidas son **dentro de la misma sesión**; por eso M5 se decidió con A/B interleaved y no contra cifras de sesión anterior. Las mediciones de splash (el win principal) son robustas: −1,3 a −2,1 s.

## M5 — por qué se descartó (tres variantes, tres datos)

1. **Import estático** de `config`+`auth` en `main.tsx`: bloquea la ejecución del entry esperando los 780 KB → FCP 396→620 ms, contenido 752→959 ms. **Peor que 029.** Descartado.
2. **Plugin `modulepreload`** en el HTML (`transformIndexHtml` + `ctx.bundle`, nombres hasheados): la descarga empieza al parsear (firebase arranca a 158-240 ms en vez de 463-620 ms) y termina 130-300 ms antes… **pero el gate no se mueve** (A/B interleaved mismo sesión: contenido 859-984 con plugin vs 850-875 sin él; gate 710-835 vs 695-709). Motivo: en caliente el gate es **restore-bound** — la restauración local (~350 ms) termina a ~700 ms y es el cuello de botella; la red ya terminó antes. Único efecto real: FCP frío −70 ms. **Sin ganancia de ingreso → descartado.**
3. **`fetchpriority="high"`** en el link: contiende con el entry → FCP +100 ms. **Descartado.**

Se eliminó el plugin y **se restauró el contrato T032 original** de `bundleBudget.test.ts` (Firebase NO declarado en el set inicial; presupuesto 152 KB; invariantes de IA intactos).
**Hallazgo para futura spec**: el siguiente lever de velocidad del gate es la **restauración local** (~350 ms en caliente), no la descarga de Firebase.

## M6 · fuentes immutable — verificado

- 20 woff2 movidos `public/fonts/` → `src/assets/fonts/`; 40 URLs reescritas en `althea-fonts.css`.
- Build: **0** refs `/fonts/`, **40** refs `/assets/*-<hash>.woff2` en el CSS; `public/fonts/` eliminado.
- Cabecera `/assets/*: immutable` ya existente en `_headers` → 0 RTTs de revalidación en visitas sin SW.
- Siguen en el precache del SW (20 refs woff2 en `sw.js`). CSP `font-src 'self'` sin cambios.

## M7 · mp4 en precache — verificado

- `globPatterns` +`mp4`: **1 ref** al mp4 en `sw.js`; precache **172 entradas** (+1, 371 KB).
- Efecto: splash **funciona offline** (antes el `handleError` lo retiraba al instante) y el video se sirve de caché en aperturas repetidas.
- Coste: +371 KB en la instalación del SW (ventana que solapa con la 1ª visita; se amortiza en cada visita posterior).

## M9 · retiro temprano del splash — verificado

- Effect en `Layout` (`App.tsx`): gate liberado (`authChecked` y recuperación no en `restoring`/`recovery-required`) + **600 ms** de suelo de marca → `SPLASH_SKIP_EVENT` (mismo patrón que el effect de recuperación existente, con cleanup).
- `SplashScreen` sin cambios: si el evento llega antes de montar, degrada al comportamiento actual.
- Medido: local contenido listo a 467 ms → splash retira a 1.466 ms (antes: 3.567 = duración del vídeo); 4G contenido a 1.520 → retiro 2.069. El vídeo completo solo se ve si la app tarda más que él.
- Escenarios intactos: desktop (sin splash), segundas aperturas (splash consumido por sesión), recuperación con su propio skip de 1.200 ms.

## Cero pérdida de datos (regla 1)

- **No se toca** Dexie/schema/sync/auth/storage/restore ni reglas Firestore. Solo: rutas de assets estáticos (aditivo), precache del SW (+mp4, nada se borra; `cleanupOutdatedCaches` ya existente) y un evento decorativo de overlay.
- Clientes con SW viejo: actualizan caché de bundle/assets al ⟳; sus datos locales no se tocan.
- **Rollback**: `git revert` (sin migraciones, sin datos en juego).

## Verificación (verde)

`tsc --noEmit` ✓ · `lint` 0 warnings ✓ · `test:ci` **270 archivos / 2.217 tests** ✓ (incluye e2e de splash) · `build` ✓ · `check:release` ✓ (172 archivos, sin claves) · `dist/index.html`: 0 `vendor-firebase`, 0 `googleapis`, 5 modulepreloads (contrato original) ✓.

## Qué no verificó / riesgo residual

- **Sin medir en dispositivo físico ni CrUX**; fuentes y tiempos solo en Chromium (método de 029).
- La sesión se ralentizó a mitad de jornada (~+90-250 ms en todas las configs): las cifras absolutas de desktop tienen esa incertidumbre; las comparaciones intra-sesión y el win de splash son sólidos.
- La diferencia caliente 752→818 ms no separa M7 (contención de instalación +371 KB) de la deriva de sesión; en régimen (SW ya instalado) M7 solo resta tiempo (vídeo en caché).
- Primer arranque tras este deploy: el SW precachea +371 KB (instalación algo más larga una vez).
