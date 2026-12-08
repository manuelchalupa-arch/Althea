# Tasks: Animación realista de botella de agua

## Order

1. [x] Verify `.specify`, read constitution, existing `WaterBottle`, `HydrationBottle`, `HydrationQuickAdd`, `Nutricion`, `Inicio`, shared CSS, tests, current references, protected/uncommitted work.
2. [x] Create approved spec + plan + tasks (Spec Kit; no re-init).
3. [x] T1 Add shared SVG/CSS animation (`water-group`, two waves, splash, ring, keyframes, glass/reflex, fill transition, reduced motion).
4. [x] T2 `WaterBottle`: `splashKey`; `onComplete` trigger; replace simple water; preserve `water-bottle-fill`, `shift`, `frac`, `bottleBodyClip`, `bottleWater`, `bottleGlass`, props/data/aria/tests.
5. [x] T3 `HydrationBottle`: `splashTrigger`; `key` remount; replace simple water; preserve `.althea-bottle__water`, `WATER_TOP`, `WATER_BOTTOM`, `RANGE`, `BODY`, `shift`, `frac`, `uid`, `clip`, `water`, `glass`, props/data/aria.
6. [x] T4 Nutrición: `splashTrigger`; `handleAddBottle` increment; wire both `HydrationBottle`; leave `HydrationQuickAdd`, `handleAddMl`, persistence untouched.
7. [x] T5 Tests: `WaterBottle` splash + one record; `HydrationBottle` waves/splash/trigger + level; run existing relevant tests.
8. [x] T6 Verification: `npx tsc --noEmit`, `npm run lint`, `npm run test:ci`, `npm run build`.
9. [x] T7 Real browser Inicio + Nutrición + per-bottle click + inspect console + reduced-motion CSS; verify no duplicate registration. (No emulación disponible de `prefers-reduced-motion`.)
10. [x] T8 `git diff` scoped; verify no protected/unrelated files; report exact skipped checks + residual risks; no commit/push.
