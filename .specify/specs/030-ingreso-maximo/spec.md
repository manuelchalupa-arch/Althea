# Feature Specification: Ingreso máximo — preload, precache y retiro temprano del splash (030)

**Feature Branch**: `main` (entrega directa)

**Created**: 2026-12-21

**Status**: Implementada (M6+M7+M9); M5 evaluado y descartado con datos — ver report.md

**Input**: "Revisar todos los aspectos que pueden surgir de las modificaciones [029]; necesito maximizar el tiempo de ingreso. Una vez garantizado el funcionamiento, proceder a trabajar." Alcance aprobado por el propietario: **M5 + M6 + M7 + M9**.

## Contexto

- **029 ya está en producción** (deploy automático en cada push a `main`; job `deploy-production` success con `verify-deployed-assets`). Verificado en vivo: HTML sin links de Google Fonts, bundle nuevo.
- **Revisión de aspectos (evidencia en producción con `curl -I`)**:
  1. `/fonts/*` y `/videos/*` sirven `Cache-Control: public, max-age=0, must-revalidate` → 1 RTT de revalidación por visita sin SW; el mp4 **no está en el precache del SW** (0 refs en `sw.js`) → sin splash offline (el `handleError` de `SplashScreen` lo retira al instante: degradación elegante ya existente).
  2. El gate espera los 780 KB de `vendor-firebase`, que empiezan a descargarse al evaluar `main.js` (~385 ms en 4G). **Validado empíricamente**: import estático de `@/services/firebase/config` + `@/services/firebase/auth` en `main.tsx` → build emite `<link rel="modulepreload">` de `vendor-firebase` (+`vendor-other`) → descarga al parsear el HTML. `auth.ts` sin efectos de nivel de módulo; `package.json` sin `sideEffects:false` (no se pierde por tree-shaking).
  3. `netlify.app` (legacy) sirve bundle anterior **por diseño** (es el origen que migra a pages.dev) — sin acción.
- **M9 (splash)**: el mecanismo `SPLASH_SKIP_EVENT` ya existe (lo usa la recuperación con retardo de 1200 ms). Hoy el splash de 2,9 s es un piso de ~3,5 s en móvil aunque el contenido esté listo a ~0,5 s. Con M9 el video completo solo se ve si la app tarda más que él.
- **029 mantenido sin cambios**: recorte del video, kick de `import('@/pages/Inicio')`, fuentes auto-hospedadas.
- `verify-deployed-assets.mjs` no referencia `/fonts/` ni `/videos/` ✓. Solo `althea-fonts.css` referencia `/fonts/` ✓.

## Requisitos

- **FR-001 (M5 · preload del gate) — EVALUADO Y DESCARTADO (2026-12-21)**: se implementó y midió en A/B interleaved sobre el mismo entorno (Playwright, 4G 150 ms/4 Mbps, 2 runs por configuración). Resultado: **sin ganancia en ingreso** — el gate es _restore-bound_ (~700 ms en caliente), no de red: con preload `vendor-firebase` termina 130-300 ms antes pero `gateGone` y contenido no se mueven (contenido 850-984 ms con preload vs 850-875 ms sin él; solapamiento total). Único efecto real: FCP en visita fría −70 ms (640-652→568-580), contrapesado por frío ruidoso sin mejora de gate/contenido. Variantes probadas y descartadas: import estático en `main.tsx` (bloquea la ejecución del entry: FCP 396→620 ms) y `fetchpriority="high"` en el link (contiene con el entry: FCP +100 ms). Se elimina el plugin `althea-preload-gate` y **se restaura el contrato T032 original** de `bundleBudget.test.ts` (Firebase NO declarado en el set inicial, presupuesto 152 KB). Quedan los kicks de 029 (M2/M3) como mecanismo. Hallazgo para futura spec: el cuello de botella del gate en caliente es la restauración local (~350 ms), no la descarga de Firebase.
- **FR-002 (M6 · fuentes immutable)**: mover `public/fonts/*.woff2` → `src/assets/fonts/`; reescribir las URLs de `src/styles/althea-fonts.css` a rutas relativas (`../assets/fonts/…`) para que Vite las hashee en `/assets/*` (cabecera `immutable` ya configurada en `_headers`); eliminar `public/fonts/`. Verificar: 20 woff2 emitidos con hash en `dist/assets/`, siguen en el precache del SW, y el CSS construido las referencia con hash.
- **FR-003 (M7 · video en precache)**: añadir `mp4` a `workbox.globPatterns` en `vite.config.ts` → el splash funciona offline y se sirve desde caché en aperturas repetidas. Verificar la URL del mp4 en `sw.js` y el tamaño del precache (≈ +371 KB).
- **FR-004 (M9 · retiro temprano del splash)**: en `Layout` (`src/App.tsx`), effect que despacha `SPLASH_SKIP_EVENT` a los **600 ms** de liberarse el gate (`authChecked && appRecovery` no es `restoring`/`recovery-required`), con cleanup del timer (mismo patrón que el effect de recuperación existente). El retardo de 600 ms es suelo de marca (evita parpadeo en aperturas ultrarrápidas). `SplashScreen` sin cambios: su listener ya existe; si el evento llega antes de montar, no pasa nada (degrada al comportamiento actual). Desktop, segundas aperturas (splash consumido) y flujos de recuperación intactos.
- **FR-005 (cero pérdida)**: sin cambios de datos, schema, sync, auth ni storage. Solo orden de descarga, rutas de assets estáticos y un evento decorativo de overlay. Rollback = `git revert`.
- **FR-006 (verificación)**: `tsc --noEmit`, lint 0 warnings, `test:ci` (270/2217+), `build`, `check:release` + re-medición Playwright con el mismo método de 029: gate 4G caliente ≤ ~400 ms, contenido ≤ ~550 ms, ingreso móvil (splash → contenido) ≤ ~1,5 s; e2e de splash en verde.

## Fuera de alcance

- Dividir `vendor-firebase` (auth-first, M10) — solo si tras M5 los números no alcanzan.
- Poster del vídeo del splash.
- Cambiar el recorte de 029 ni la lógica de consumo del splash (una vez por sesión).
- Headers de `/videos/*` (el precache del SW lo cubre para la PWA).

## Riesgos

- **M5 en visita fría**: el preload de 780 KB compite con `index.js`/CSS por ancho de banda en el primer arranque (HTTP/1.1 local = peor caso; producción = HTTP/2). Se mide antes/después; si el FCP frío regresa de forma relevante, se documenta (los usuarios reales repiten visita con SW).
- **M9**: en dispositivos rápidos el splash dura ~0,7-1,2 s en vez de 3,5 s (decisión explícita del propietario: ingreso máximo). Si la app tarda más que el video, el video manda (comportamiento natural de `ended`).
