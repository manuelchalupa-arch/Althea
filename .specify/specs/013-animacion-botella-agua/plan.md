# Implementation Plan: Animación realista de botella de agua

**Spec**: `.specify/specs/013-animacion-botella-agua/spec.md`

## Technical Context

React 18 + TypeScript + Vite; shared CSS `src/styles/althea-components.css`; inline SVG; no new packages, images, tokens, routes, stores or schemas. Existing `shift`, `frac`, `BODY`, `WATER_TOP`, `WATER_BOTTOM`, `RANGE`, `uid`, `bottleBodyClip`, `bottleWater`, `bottleGlass`, `BottleConfig`, `hydrationTotalMl`, `hydrationGoalMl`, `handleAddBottle`, `handleAddMl`, `completeBottle`, `addHydrationMl`, `hydrationBusy`, `hydrationError` remain.

## Constitution Check

- **Offline-first**: pure local rendering; no external runtime dependency.
- **Privacy**: no data exposed; hydration writes unchanged.
- **Mobile-first / performance**: CSS/SVG only; SVG/icons first; no heavy assets; no layout changes.
- **Deterministic rules**: no calculation or measurement changes.
- **User control / transparency**: no recommendation or data behavior changes.
- **Accessibility**: preserve `aria`, `role`, labels, `min-h-[44px]`, `disabled`; decorative splash `aria-hidden`; `prefers-reduced-motion`.
- **Minimal diff**: reuse current structure; no abstraction.

## Design

### Shared CSS (`src/styles/althea-components.css`, HYDRATION BOTTLE)

Insert `.althea-bottle__water-group`, `.althea-bottle__wave-back`, `.althea-bottle__wave-front`, `.althea-bottle__splash-droplet`, `.althea-bottle__splash-ring`, `@keyframes althea-wave-slide`, `@keyframes althea-splash-pop`, `@keyframes althea-splash-ripple`, reduced-motion overrides. Keep `.althea-bottle__water` backwards compatibility; `.althea-bottle__water-group` controls fill + wave transition.

### `WaterBottle.tsx`

- `useState` `splashKey`.
- `onComplete` increments `splashKey`.
- Apply `.althea-bottle__water-group`.
- Replace current rect/menisco with `wave-back`, `wave-front`, preserve `data-testid="water-bottle-fill"`.
- Keep original transform `translateY(${shift}px)`.
- Enrich `bottleWater`; add `bottleWaterBack`; enrich `bottleGlass`.
- Conditional splash `<g key={splashKey}>`, `splash-ring`, 3 `splash-droplet`, preserve `bottleBodyClip`, fill, glass, lines, cap.
- Keep `onStaticAdd`, `onManualAdd`, `onComplete`, `reload`, `completeBottle`, `addHydrationMl`, `disabled`, `rendered output`, `props`, `data-testid`, `data-*`, `aria`.

### `HydrationBottle.tsx`

- `splashTrigger?: number`, default `0`.
- Apply `.althea-bottle__water-group` while retaining `.althea-bottle__water`.
- Replace current rect/menisco with `wave-back`, `wave-front`, preserve `WATER_TOP`, `WATER_BOTTOM`, `RANGE`, `shift`, `frac`, `BODY`, `uid`.
- Keep original transform `translateY(${shift}px)`.
- Add `water-back-${uid}` gradient; enrich `water-${uid}`; enrich `glass-${uid}`.
- Conditional splash `<g key={splashTrigger}>`, `splash-ring`, 3 `splash-droplet`, preserve `bottleBodyClip` equivalent `clip-${uid}`, glass, lines, cap, label.

### `Nutricion.tsx`

- `splashTrigger` state.
- `handleAddBottle` increments `splashTrigger`.
- Both `HydrationBottle` instances receive `splashTrigger={splashTrigger}`.
- No `handleAddMl`, `handleAddBottle`, `completeBottle`, `addHydrationMl`, persistence, rendered output, routes changes beyond prop wiring.

### `HydrationQuickAdd`

No structural changes; `onAddBottle(b)` already dispatches per-bottle registration. `onAddMl` untouched. `bottles.slice(0,3)`, `disabled`, `form`, `aria`, `rendered output` unchanged.

### `Inicio.tsx`

No change; `WaterBottle` internal trigger.

## Verification

1. Add `WaterBottle` test: per-bottle click renders `water-group`, `wave-back`, `wave-front`, splash; no extra hydration row.
2. Add `HydrationBottle` test: `wave-back`, `wave-front`, `splash`, `water-group`, `splashTrigger` splash + level; preserve `frac/shift`.
3. Relevant existing `WaterBottle`, `HydrationBottle`, Nutricion botellas/layout, Inicio hidratación, reduced/shared CSS tests.
4. `npx tsc --noEmit`, `npm run lint`, relevant Vitest, `npm run test:ci`, `npm run build`.
5. Browser real render check Inicio + Nutrición, click per-bottle, inspect classes + splash + no duplicates; check console; reduced-motion if possible.
6. Verify `git diff` only intended files; protected/unrelated uncommitted work untouched.

## Known Constraints

- No commit/push/deploy.
- Browser rendering only if local server + browser tooling permit; report honestly.
- Pre-existing uncommitted user work in repo; diff only own intended edits.
