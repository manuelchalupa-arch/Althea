# Tasks — 025 Restore en segundo plano

- [x] T001 Analizar `App.tsx`/`AppRecoveryScreen`/`sync.ts` y confirmar que el bloqueo es solo UI y que el restore es solo-descarga con mezcla LWW.
- [x] T002 Especificar el cambio (spec 025).
- [x] T003 `App.tsx`: liberar `authChecked` con locales; bloquear solo con `restoreFirst`.
- [x] T004 `App.tsx`: no bloquear en fallo/excepción si hay datos locales; quitar `setAppRecovery('restoring')` redundante de la migración Netlify; limpiar `restoringUids` en el catch.
- [x] T005 Test `App.restauracion.test.tsx` (4 casos: fondo OK, bloqueo sin locales, fallo con locales, fallo sin locales).
- [x] T006 Verificación: `tsc --noEmit`, lint, suite completa, build, `check:release`.
