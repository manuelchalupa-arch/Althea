// Cobertura de la clasificación central: los 1.323 ids del catálogo fijado
// deben resolver una modalidad canónica o estar documentados como excepción.
import { describe, expect, it } from 'vitest';

import fixture from '@/data/exerciseGymGifsDB-v1.1.0.fixture.json';
import exercisesData from '@/data/exercises.json';
import { TRADITIONAL_SEEDS } from '@/data/traditionalCatalog';
import {
  MEASUREMENT_EXCEPTION_IDS,
  measurementModeFor,
  measurementModesFor,
} from './measurementCatalog';

const VALID_MODES = ['WEIGHT_REPS', 'REPS', 'DURATION'];
const fixtureIds = fixture.exercises.map(e => e.id);

describe('clasificación central — catálogo fijado v1.1.0', () => {
  it('el fixture mantiene los 1.323 identificadores del inventario fijado', () => {
    expect(fixture.count).toBe(1323);
    expect(fixtureIds).toHaveLength(1323);
    expect(new Set(fixtureIds).size).toBe(1323);
  });

  it('todo id del catálogo resuelve modalidad o está documentado como excepción', () => {
    const unresolved: string[] = [];
    for (const entry of fixture.exercises) {
      const mode = measurementModeFor(entry);
      if (mode === null) {
        if (!MEASUREMENT_EXCEPTION_IDS.includes(entry.id)) {
          unresolved.push(entry.id);
        }
        continue;
      }
      if (!VALID_MODES.includes(mode)) {
        unresolved.push(`${entry.id} => ${mode}`);
      }
    }
    expect(unresolved).toEqual([]);
  });

  it('las excepciones documentadas no resuelven modalidad', () => {
    expect([...MEASUREMENT_EXCEPTION_IDS].sort()).toEqual([
      'delts/dumbbell-single-arm-overhead-carry',
      'ex-029',
      'quads/farmers-walk',
    ]);
    for (const id of MEASUREMENT_EXCEPTION_IDS) {
      expect(measurementModeFor({ id })).toBeNull();
    }
  });

  it('los isométricos estáticos de la spec se miden en segundos', () => {
    const isometric = [
      'abs/bodyweight-incline-side-plank',
      'abs/frog-planche',
      'abs/front-lever',
      'abs/full-planche',
      'abs/l-sit-on-floor',
      'abs/lean-planche',
      'abs/straddle-planche',
      'abs/v-sit-on-floor',
      'abs/weighted-front-plank',
      'pectorals/isometric-chest-squeeze',
      'pectorals/isometric-wipers',
      'upper-back/back-lever',
    ];
    for (const id of isometric) {
      expect(measurementModeFor({ id }), id).toBe('DURATION');
    }
    // La plancha con peso también: sin kilogramos ni repeticiones.
    expect(measurementModeFor({ id: 'abs/weighted-front-plank' })).toBe('DURATION');
  });

  it('el cardio continuo se mide en segundos', () => {
    const continuous = [
      'cardio/run',
      'cardio/run-equipment',
      'cardio/short-stride-run',
      'cardio/push-to-run',
      'cardio/wheel-run',
      'cardio/walking-on-incline-treadmill',
      'cardio/walking-on-stepmill',
      'cardio/cycle-cross-trainer',
      'cardio/walk-elliptical-cross-trainer',
      'cardio/stationary-bike-run-v-3',
      'cardio/stationary-bike-walk',
    ];
    for (const id of continuous) {
      expect(measurementModeFor({ id }), id).toBe('DURATION');
    }
  });

  it('burpees y jumping jacks quedan exclusivamente en REPS', () => {
    const burpeesJacks = [
      'cardio/burpee',
      'cardio/jack-burpee',
      'cardio/dumbbell-burpee',
      'cardio/jack-jump-male',
    ];
    for (const id of burpeesJacks) {
      const modes = measurementModesFor({ id });
      expect(modes, id).toEqual({ measurementModes: ['REPS'], defaultMeasurementMode: 'REPS' });
    }
  });

  it('las variantes dinámicas de plancha NO se miden en segundos', () => {
    const dynamicPlanks = [
      'abs/front-plank-with-twist',
      'abs/kneeling-plank-tap-shoulder-male',
      'abs/push-up-to-side-plank',
      'abs/reverse-plank-with-leg-lift',
      'adductors/side-plank-hip-adduction',
      'pectorals/full-planche-push-up',
      'upper-back/dumbbell-side-plank-with-rear-fly',
      'upper-back/front-lever-reps',
    ];
    for (const id of dynamicPlanks) {
      expect(measurementModeFor({ id }), id).not.toBe('DURATION');
    }
  });

  it('los estiramientos estáticos del catálogo se miden en segundos', () => {
    const stretches = fixture.exercises.filter(e => e.category === 'stretching');
    expect(stretches.length).toBeGreaterThan(50);
    for (const e of stretches) {
      expect(measurementModeFor(e), e.id).toBe('DURATION');
    }
  });

  it('las bandas elásticas usan repeticiones sin inventar kilogramos', () => {
    const bands = fixture.exercises.filter(e => e.equipment === 'band');
    expect(bands.length).toBeGreaterThan(50);
    for (const e of bands) {
      expect(measurementModeFor(e), e.id).toBe('REPS');
    }
  });

  it('los implementos con carga externa usan peso + repeticiones', () => {
    const loaded = fixture.exercises.filter(e =>
      [
        'barbell',
        'dumbbell',
        'cable',
        'smith',
        'kettlebell',
        'ez-bar',
        'machine',
        'lever',
        'sled',
      ].includes(e.equipment)
    );
    expect(loaded.length).toBeGreaterThan(700);
    const exceptions = new Set(MEASUREMENT_EXCEPTION_IDS);
    // Reglas explícitas que ganan sobre el equipo: cardio continuo en máquina
    // (segundos), burpee con mancuerna/martillo (conteo natural) y los
    // isométricos front/back lever (segundos).
    const overrides = new Set([
      'cardio/dumbbell-burpee',
      'abs/sledge-hammer',
      'abs/front-lever',
      'upper-back/back-lever',
      'upper-back/front-lever-reps',
      'cardio/cycle-cross-trainer',
      'cardio/walk-elliptical-cross-trainer',
      'cardio/walking-on-incline-treadmill',
      'cardio/walking-on-stepmill',
    ]);
    for (const e of loaded) {
      if (exceptions.has(e.id) || overrides.has(e.id)) {
        continue;
      }
      expect(measurementModeFor(e), e.id).toBe('WEIGHT_REPS');
    }
  });
});

describe('clasificación central — catálogo local Althea', () => {
  const local = exercisesData.exercises as {
    id: string;
    name: string;
    equipment: string;
    measurementModes?: string[];
  }[];

  it('los 62 ejercicios locales resuelven modalidad o están documentados como excepción', () => {
    expect(local).toHaveLength(62);
    const unresolved = local
      .filter(e => measurementModeFor(e) === null && !MEASUREMENT_EXCEPTION_IDS.includes(e.id))
      .map(e => e.id);
    expect(unresolved).toEqual([]);
  });

  it('corrige las modalidades incorrectas del catálogo local', () => {
    const byId = Object.fromEntries(local.map(e => [e.id, e]));
    // Calistenia sin carga → repeticiones.
    expect(measurementModeFor(byId['ex-004'])).toBe('REPS'); // Dominadas
    expect(measurementModeFor(byId['ex-019'])).toBe('REPS'); // Zancada
    expect(measurementModeFor(byId['ex-021'])).toBe('REPS'); // Elevación de talones
    expect(measurementModeFor(byId['ex-026'])).toBe('REPS'); // Crunches
    // Isométrico → segundos.
    expect(measurementModeFor(byId['ex-025'])).toBe('DURATION'); // Plancha
    // Estiramientos y movilidad → segundos.
    expect(measurementModeFor(byId['ex-031'])).toBe('DURATION');
    expect(measurementModeFor(byId['ex-042'])).toBe('DURATION'); // con banda
    expect(measurementModeFor(byId['ex-061'])).toBe('DURATION');
    // Calentamiento dinámico → repeticiones.
    expect(measurementModeFor(byId['ex-041'])).toBe('REPS');
    // Carga externa → peso + repeticiones.
    expect(measurementModeFor(byId['ex-001'])).toBe('WEIGHT_REPS');
    expect(measurementModeFor(byId['ex-005'])).toBe('WEIGHT_REPS');
    // Burpees y jumping jacks: exclusivamente repeticiones.
    expect(measurementModesFor(byId['ex-030'])).toEqual({
      measurementModes: ['REPS'],
      defaultMeasurementMode: 'REPS',
    });
    expect(measurementModesFor(byId['ex-jumping-jacks'])).toEqual({
      measurementModes: ['REPS'],
      defaultMeasurementMode: 'REPS',
    });
    // Caminata del granjero: excepción documentada (carga + distancia).
    expect(measurementModeFor(byId['ex-029'])).toBeNull();
    expect(MEASUREMENT_EXCEPTION_IDS).toContain('ex-029');
  });

  it('las modalidades declaradas en exercises.json coinciden con la clasificación central', () => {
    const mismatches: string[] = [];
    for (const e of local) {
      const declared = e.measurementModes?.[0];
      const resolved = measurementModeFor(e);
      if (declared && resolved && declared !== resolved) {
        mismatches.push(`${e.id}: json=${declared} central=${resolved}`);
      }
    }
    expect(mismatches).toEqual([]);
  });
});

describe('clasificación central — semillas tradicionales', () => {
  it('todas las semillas resuelven modalidad (salvo excepción documentada)', () => {
    const unresolved = TRADITIONAL_SEEDS.filter(
      s =>
        measurementModeFor({ id: s.gymId ?? s.id, name: s.name, equipment: s.equipment }) === null
    ).map(s => s.id);
    expect(unresolved).toEqual([]);
  });

  it('los estiramientos y movilidad de la biblioteca se miden en segundos', () => {
    const stretches = TRADITIONAL_SEEDS.filter(
      s => s.purpose === 'stretch' || s.purpose === 'mobility'
    );
    expect(stretches.length).toBeGreaterThan(15);
    for (const s of stretches) {
      const mode = measurementModeFor({
        id: s.gymId ?? s.id,
        name: s.name,
        equipment: s.equipment,
      });
      expect(mode, s.id).toBe('DURATION');
      expect(s.measurementModes, s.id).toEqual(['DURATION']);
    }
  });

  it('los calentamientos dinámicos usan repeticiones y la plancha segundos', () => {
    const warmups = TRADITIONAL_SEEDS.filter(s => s.purpose === 'warmup');
    for (const s of warmups) {
      expect(
        measurementModeFor({ id: s.gymId ?? s.id, name: s.name, equipment: s.equipment }),
        s.id
      ).toBe('REPS');
    }
    const plank = TRADITIONAL_SEEDS.find(s => s.id === 'trad/plank')!;
    expect(
      measurementModeFor({ id: plank.gymId, name: plank.name, equipment: plank.equipment })
    ).toBe('DURATION');
    expect(plank.measurementModes).toEqual(['DURATION']);
  });

  it('los ejercicios con carga externa resuelven peso + repeticiones', () => {
    const loaded = [
      'trad/back-squat',
      'trad/bench-press',
      'trad/lat-pulldown',
      'trad/barbell-curl',
    ];
    for (const id of loaded) {
      const s = TRADITIONAL_SEEDS.find(x => x.id === id)!;
      expect(
        measurementModeFor({ id: s.gymId ?? s.id, name: s.name, equipment: s.equipment }),
        id
      ).toBe('WEIGHT_REPS');
    }
    // Dominadas (barra fija) y fondos: calistenia → repeticiones.
    for (const id of ['trad/pull-up', 'trad/chest-dip']) {
      const s = TRADITIONAL_SEEDS.find(x => x.id === id)!;
      expect(
        measurementModeFor({ id: s.gymId ?? s.id, name: s.name, equipment: s.equipment }),
        id
      ).toBe('REPS');
    }
  });
});
