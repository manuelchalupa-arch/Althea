# Feature Specification: Animación realista de botella de agua

**Feature Branch**: `013-animacion-botella-agua`

**Created**: 2026-12-07

**Status**: Approved

**Input**: Usuario pide incorporar olas continuas, cristal, reflejos, splash, transición de nivel y splash por carga en todas las botellas de Inicio y Nutrición, sin romper registros ni lógica.

## User Scenarios & Testing

### User Story 1 - Botella animada en Inicio (Priority: P1)

Una persona registra una botella en Inicio. La botella tiene cristal, reflejos, dos capas de olas; el nivel se ajusta suavemente; al pulsar la botella aparecen gotas y onda expansiva; puede volver a dispararse en cada registro.

**Independent Test**: Renderizar `WaterBottle`, pulsar `water-bottle-add-${bottleId}` y comprobar olas + splash + un solo registro; verificar `prefers-reduced-motion`.

**Acceptance Scenarios**:

1. **Given** una botella activa, **When** se pulsa su botón, **Then** `splashKey` incrementa y la animación se re-dispara sin duplicar hidratación.
2. **Given** consumo real, **When** `totalMl` cambia, **Then** `frac`, `shift`, nivel y `data-*` reflejan el valor real con transición.
3. **Given** reduced motion, **When** se renderiza y se pulsa, **Then** no hay loops/splash infinitos ni transform animado innecesario; permanece agua estática.

### User Story 2 - Todas las botellas en Nutrición (Priority: P1)

Una persona registra una botella configurada o completa una botella en Nutrición. La botella mostrada tiene la misma animación visual y el trigger incrementa por pulsación; no quedan botellas antiguas estáticas.

**Independent Test**: Montar `HydrationBottle` con `splashTrigger`, pulsar `HydrationQuickAdd` conectado a `handleAddBottle`, comprobar `wave-back`, `wave-front`, splash y nivel; verificar registros únicos.

**Acceptance Scenarios**:

1. **Given** `HydrationBottle`, **When** `splashTrigger` incrementa, **Then** splash se remonta/reinicia con `key`.
2. **Given** Nutrición, **When** `handleAddBottle` ejecuta una botella activa, **Then** `splashTrigger` incrementa y `HydrationBottle` recibe el trigger.
3. **Given** layouts responsive de Nutrición, **When** cualquiera monta `HydrationBottle`, **Then** recibe animación y `splashTrigger`.

### Edge Cases

- Botella llena, botella vacía, `goal=0`, `current=0`, `frac` clamped 0–1; no se inventa consumo.
- Múltiples pulsaciones antes de `animationend`; `key` reinicia la animación.
- Botellas múltiples; no se asume que splash sea exclusivo por `bottleId`.
- Registro falla; no hay cambio en hidratación; animación visual no crea registros.
- Reduced motion; contenido de agua permanece visible.
- `allowQuickAdd=false`; no hay trigger de registro.
- `disabled` / `busy`; no se dispara por botón deshabilitado.

## Requirements

### Functional Requirements

- **FR-001**: `WaterBottle`, `HydrationBottle`, `HydrationQuickAdd`, `Inicio`, `Nutricion`, shared SVG structure shall preserve `viewBox="0 0 100 200"`, `bottleBodyClip`, `BODY`, `frac`, `shift`, `aria`, `data-testid`, `data-*`, `props`, `events`, `buttons`, `rendered text`.
- **FR-002**: Agregar `.althea-bottle__water-group`, `.althea-bottle__wave-back`, `.althea-bottle__wave-front`, `.althea-bottle__splash-droplet`, `.althea-bottle__splash-ring`; keyframes `althea-wave-slide`, `althea-splash-pop`, `althea-splash-ripple`.
- **FR-003**: Dos capas de olas, cristal, reflejos, splash, splash ring, nivel suave; `prefers-reduced-motion`.
- **FR-004**: `WaterBottle` `splashKey`; `onComplete` increments `splashKey`; per-bottle buttons `water-bottle-add-${b.id}` trigger it.
- **FR-005**: `HydrationBottle` `splashTrigger?: number`; render splash `key={splashTrigger}` when `splashTrigger > 0`; preserve `.althea-bottle__water`.
- **FR-006**: Nutrición `splashTrigger`; `handleAddBottle` increments it; `HydrationBottle` instances receive it.
- **FR-007**: No change to `hydrationBottles`, `BottleConfig`, Dexie, sync, `completeBottle`, `addHydrationMl`, `handleAddMl`, `hydrationTotalMl`, `hydrationGoalMl`, `bottleConfigs`, rendered text, routes.
- **FR-008**: No external assets/dependencies; no changes to MuscleAtlas, muscleGeometry, assets; no changes to protected user work (`Perfil.tsx`, PNGs, test-results, shots, temp files, uncommitted unrelated files).
- **FR-009**: No commit/push/deploy.

### Success Criteria

- **SC-001**: Relevant tests + typecheck + lint + build pass, or exact pre-existing failures reported.
- **SC-002**: Real browser render check attempted in Inicio + Nutrición, both bottles shown + trigger verified if environment permits.
- **SC-003**: No duplicate hydration records from animation.
- **SC-004**: Minimal diff limited to `WaterBottle.tsx`, `HydrationBottle.tsx`, `Nutricion.tsx`, `althea-components.css`, tests + this spec.

## Assumptions

- User-provided prompt is approved specification.
- Current Spec Kit project already exists; no `specify init`.
- Ponytail `full`; smallest complete change.
- Splash trigger occurs when a per-bottle registration is requested; persistence itself remains unchanged.
