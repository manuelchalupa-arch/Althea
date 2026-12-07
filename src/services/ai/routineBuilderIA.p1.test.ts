import { db } from '@/services/storage/db';
import type { MeasurementMode } from '@/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// P1 IA — Etapa 6: pruebas integrales y de regresión del generador de rutinas.
// Catálogo determinista con modalidades. No se toca código de producción aquí.

const WEIGHT_REPS_MODES: MeasurementMode[] = ['WEIGHT_REPS'];
const REPS_MODES: MeasurementMode[] = ['REPS'];
const DURATION_MODES: MeasurementMode[] = ['DURATION'];

type CatalogEx = {
  id: string;
  name: string;
  muscle: string;
  bodyPart: string;
  equipment: string;
  category: string;
  secondaryMuscles: string[];
  instructions: string[];
  file: string;
  gifUrl: string;
  measurementModes?: MeasurementMode[];
  defaultMeasurementMode?: MeasurementMode;
  targetDurationSec?: number;
  targetWeightKg?: number;
  targetReps?: number;
  purpose?: string;
};

const ex = (
  id: string,
  name: string,
  muscle: string,
  modes: MeasurementMode[],
  extra: Partial<CatalogEx> = {}
): CatalogEx => ({
  id,
  name,
  muscle,
  bodyPart: 'chest',
  equipment: 'barbell',
  category: 'strength',
  secondaryMuscles: [],
  instructions: [],
  file: '',
  gifUrl: '',
  measurementModes: modes,
  defaultMeasurementMode: modes[0],
  ...extra,
});

// Un ejercicio por modalidad + warmup/cardio para preparación.
const CATALOG: Record<string, CatalogEx[]> = {};

function resetCatalog(modes: { strength?: MeasurementMode[] } = {}) {
  const strength = modes.strength ?? WEIGHT_REPS_MODES;
  for (const k of Object.keys(CATALOG)) {
    delete CATALOG[k];
  }
  const muscles = [
    'pectorals',
    'lats',
    'quads',
    'hamstrings',
    'delts',
    'triceps',
    'biceps',
    'abs',
    'glutes',
    'calves',
    'upper-back',
    'traps',
    'forearms',
    'spine',
  ];
  for (const m of muscles) {
    CATALOG[m] = Array.from({ length: 4 }, (_, i) =>
      ex(`${m}/ex${i}`, `${m} ejercicio ${i}`, m, strength)
    );
  }
}

vi.mock('@/services/exerciseGym', () => ({
  fetchByMuscle: async (muscle: string) => ({
    muscle,
    count: (CATALOG[muscle] || []).length,
    exercises: CATALOG[muscle] || [],
  }),
  fetchAll: async () => ({ exercises: [] }),
  fetchOne: async () => null,
}));

vi.mock('./groqConfig', () => ({
  getProxyUrl: vi.fn(() => 'https://proxy.test'),
  getGroqHeaders: () => ({ 'Content-Type': 'application/json' }),
}));

vi.mock('./aiAuth', () => ({
  getAiAuthHeaders: async () => ({ Authorization: 'Bearer test-token' }),
  aiLimitMessage: () => null,
  isLimitError: () => false,
  stripLimitPrefix: (m: string) => m,
  hasAiSession: () => true,
  limitError: (m: string) => m,
}));

import {
  estimateRoutineMinutes,
  generateRoutineWithAI,
  validateGeneratedRoutine,
  type GeneratedRoutine,
  type RoutineInstructions,
  type UserWants,
} from './routineBuilderIA';

const wants = (over: Partial<UserWants> = {}): UserWants => ({
  goal: 'hipertrofia',
  daysPerWeek: 1,
  focus: 'general',
  injuryNote: '',
  description: '',
  ...over,
});

const emptyInstructions = (over: Partial<RoutineInstructions> = {}): RoutineInstructions => ({
  days: 1,
  split: null,
  sessionMinutes: 60,
  priorities: [],
  equipment: null,
  includes: [],
  excludes: [],
  level: null,
  lowVolumeHighIntensity: false,
  gradualProgression: false,
  ...over,
});

const aiPayload = (day1: unknown[]) => ({
  name: 'P1',
  cycle: {
    startDate: '2026-01-01',
    trainingDays: [{ n: 1, name: 'Día 1' }],
    weekMap: [null, 1, null, null, null, null, null],
    methodId: 'hypertrophy',
    methodJustification: 'x',
  },
  dayExercises: { 1: day1 },
  explanation: {
    goal: 'g',
    method: 'm',
    distribution: 'd',
    intensity: 'i',
    progression: 'p',
    keyFeatures: [],
  },
});

const okResponse = (payload: unknown) => ({
  ok: true,
  status: 200,
  json: async () => ({ choices: [{ message: { content: JSON.stringify(payload) } }] }),
});

async function runAI(payload: unknown, over: Partial<UserWants> = {}) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okResponse(payload)));
  return generateRoutineWithAI(wants(over));
}

const allEx = (r: GeneratedRoutine) => Object.values(r.dayExercises).flat();

describe('P1 IA — integrales: las tres modalidades en todo el flujo', () => {
  beforeEach(async () => {
    localStorage.clear();
    await db.delete();
    await db.open();
    resetCatalog();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('WEIGHT_REPS: propaga modalidad, normaliza y valida reps+peso por serie', async () => {
    const r = await runAI(aiPayload([{ exId: 'pectorals/ex0', sets: 3, reps: 10, weight: 40 }]));
    const e = allEx(r).find(x => x.exId === 'pectorals/ex0')!;
    expect(e.measurementMode).toBe('WEIGHT_REPS');
    expect(e.measurementModes).toEqual(['WEIGHT_REPS']);
    expect(e.defaultMeasurementMode).toBe('WEIGHT_REPS');
    expect(e.reps).toBe(10);
    expect(e.weight).toBe(40);
    expect(e.normalizedSet).toEqual({
      measurementMode: 'WEIGHT_REPS',
      targetWeightKg: 40,
      targetReps: 10,
    });
    expect(e.modeContext?.measurementMode).toBe('WEIGHT_REPS');
  });

  it('REPS: sin exigir peso; rechaza serie con peso incompatible', async () => {
    resetCatalog({ strength: REPS_MODES });
    const r = await runAI(aiPayload([{ exId: 'pectorals/ex0', sets: 3, reps: 12 }]));
    const e = allEx(r).find(x => x.exId === 'pectorals/ex0')!;
    expect(e.measurementMode).toBe('REPS');
    expect(e.reps).toBe(12);
    expect(e.weight).toBeUndefined();
    expect(e.normalizedSet).toEqual({ measurementMode: 'REPS', targetReps: 12 });
  });

  it('DURATION: no inventa reps/peso; estimación de duración usa targetDurationSec', async () => {
    // Catálogo DURATION con duración objetivo por serie.
    for (const k of Object.keys(CATALOG)) {
      CATALOG[k] = CATALOG[k].map(c => ({
        ...c,
        measurementModes: DURATION_MODES,
        defaultMeasurementMode: 'DURATION',
        targetDurationSec: 45,
      }));
    }
    const r = await runAI(aiPayload([{ exId: 'pectorals/ex0', sets: 3, targetDurationSec: 45 }]));
    const e = allEx(r).find(x => x.exId === 'pectorals/ex0')!;
    expect(e.measurementMode).toBe('DURATION');
    expect(e.reps).toBeUndefined();
    expect(e.weight).toBeUndefined();
    expect(e.targetDurationSec).toBe(45);
    expect(e.normalizedSet).toEqual({ measurementMode: 'DURATION', targetDurationSec: 45 });
    // estimación DURATION: 3 series × 45s + descanso, no reps×3
    const minutes = estimateRoutineMinutes(r);
    expect(minutes[0]).toBeGreaterThan(0);
  });

  it('rechaza serie IA incompatible con la modalidad del catálogo (req 9)', async () => {
    resetCatalog({ strength: REPS_MODES });
    // peso incompatible con REPS -> la serie se descarta; no se acepta en silencio
    const r = await runAI(aiPayload([{ exId: 'pectorals/ex0', sets: 3, reps: 12, weight: 99 }]));
    const e = allEx(r).find(
      x => x.exId === 'pectorals/ex0' && x.sets === 3 && x.reps === 12 && x.weight === 99
    );
    expect(e).toBeUndefined();
  });

  it('rechaza serie DURATION con reps/peso incompatibles', async () => {
    for (const k of Object.keys(CATALOG)) {
      CATALOG[k] = CATALOG[k].map(c => ({
        ...c,
        measurementModes: DURATION_MODES,
        defaultMeasurementMode: 'DURATION',
        targetDurationSec: 45,
      }));
    }
    const r = await runAI(
      aiPayload([{ exId: 'pectorals/ex0', sets: 3, reps: 10, targetDurationSec: 45 }])
    );
    const e = allEx(r).find(x => x.exId === 'pectorals/ex0' && x.reps === 10);
    expect(e).toBeUndefined();
  });

  it('rechazo de modalidad ausente en el catálogo (req 8)', async () => {
    // Sin measurementModes declarados. El clasificador central resuelve por
    // id/nombre/equipo/categoría; sin ningún metadato clasificable la
    // modalidad sigue ausente y la rutina debe rechazarse.
    for (const k of Object.keys(CATALOG)) {
      CATALOG[k] = CATALOG[k].map(c => {
        const { measurementModes: _m, defaultMeasurementMode: _d, ...rest } = c;
        return { ...rest, name: '', equipment: '', category: '' };
      });
    }
    await expect(
      runAI(aiPayload([{ exId: 'pectorals/ex0', sets: 3, reps: 10, weight: 0 }]))
    ).rejects.toThrow();
  });

  it('inclusión de modalidad en el prompt (req 2)', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        okResponse(aiPayload([{ exId: 'pectorals/ex0', sets: 3, reps: 10, weight: 0 }]))
      );
    vi.stubGlobal('fetch', fetchMock);
    await generateRoutineWithAI(wants());
    const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string);
    const prompt = body.messages[1].content as string;
    expect(prompt).toContain('WEIGHT_REPS');
    // el prompt instruye params por modalidad y no inventar
    expect(prompt.toLowerCase()).toContain('modalidad');
  });

  it('entrenamiento P1: system + prompt exigen protocolo de medición por ejercicio y prohíben emitir textos de error', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        okResponse(aiPayload([{ exId: 'pectorals/ex0', sets: 3, reps: 10, weight: 0 }]))
      );
    vi.stubGlobal('fetch', fetchMock);
    await generateRoutineWithAI(wants());
    const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string);
    const system = body.messages[0].content as string;
    const prompt = body.messages[1].content as string;
    // protocolo por ejercicio en el system
    for (const s of [
      'WEIGHT_REPS',
      'REPS',
      'DURATION',
      'modeContext',
      'measurementMode',
      'targetDurationSec',
      'targetWeightKg',
      'targetReps',
    ]) {
      expect(system).toContain(s);
    }
    // no emitir errores/Firebase ni romper JSON; canónico del catálogo manda; no inventar
    expect(system).toMatch(/no emitas/i);
    expect(system).toMatch(/auth\/missing-initial-state/);
    expect(system).toMatch(/JSON/i);
    expect(system.toLowerCase()).toContain('canónico');
    // regla 3 contradictoria ('poné 0' siempre) reemplazada por protocolo por modo
    expect(prompt).not.toContain('Calculá cargas según historial. Si no hay historial, poné 0.');
    expect(prompt).toContain('WEIGHT_REPS');
    expect(prompt.toLowerCase()).toContain('sin peso');
  });

  it('ejercicios agregados por fillDay / ensureIncludes / applyRequestedSequence / applySessionPreparation conservan modalidad (req 5)', async () => {
    // cardio para la secuencia + applySessionPreparation
    CATALOG['cardio'] = Array.from({ length: 4 }, (_, i) =>
      ex(`cardio/c${i}`, `Cardio suave ${i}`, 'cardio', WEIGHT_REPS_MODES, {
        category: 'cardio',
        bodyPart: 'cardio',
        equipment: 'bodyweight',
      })
    );
    // secuencia solicitada + calentamiento + estiramiento + cardio
    const description = [
      'Un ejercicio de estiramiento calentamiento',
      'Dos ejercicios de un grupo muscular principal con super series',
      'Un ejercicio de grupo muscular secundario',
      'Cardio suave para bajar el ritmo cardíaco',
    ].join('\n');
    const r = await runAI(aiPayload([]), {
      description,
      daysPerWeek: 1,
      warmupEnabled: true,
      stretchingEnabled: true,
    });
    const list = r.dayExercises[1];
    // todo ejercicio (núcleo + agregado) tiene modalidad válida
    for (const e of list) {
      expect(['WEIGHT_REPS', 'REPS', 'DURATION']).toContain(e.measurementMode);
      expect(e.measurementModes?.length).toBeGreaterThan(0);
      expect(e.modeContext).toBeDefined();
    }
  });

  it('validación final antes de devolver la rutina (req 6)', async () => {
    const r = await runAI(aiPayload([{ exId: 'pectorals/ex0', sets: 3, reps: 10, weight: 0 }]));
    const catalog = new Map(
      allEx(r).map(e => [e.exId, { id: e.exId, name: e.name, eq: 'barbell' }])
    );
    const v = validateGeneratedRoutine(r, wants(), emptyInstructions(), catalog);
    expect(v.ok).toBe(true);
    expect(v.issues).toEqual([]);
  });

  it('fallback local (req 7): sin proxy genera rutina válida con modalidad', async () => {
    // sin proxy -> fallback offline
    const { getProxyUrl } = await import('./groqConfig');
    vi.mocked(getProxyUrl).mockReturnValueOnce('');
    const r = await generateRoutineWithAI(wants());
    expect(r.dayExercises[1].length).toBeGreaterThan(0);
    for (const e of allEx(r)) {
      expect(e.measurementMode).toBeTruthy();
    }
  });

  it('compatibilidad de lectura de rutinas históricas (req 11): sin modalidad no se inventa', () => {
    // rutina histórica previa a P1: sin measurementMode/targetDurationSec
    const historic: GeneratedRoutine = {
      name: 'Vieja',
      cycle: {
        startDate: '2020-01-01',
        trainingDays: [{ n: 1, name: 'Día 1' }],
        weekMap: [null, 1, null, null, null, null, null],
        methodId: 'hypertrophy',
        methodJustification: 'x',
      },
      dayExercises: { 1: [{ id: 'a', exId: 'pectorals/ex0', sets: 3, reps: 10, weight: 40 }] },
      explanation: {
        goal: 'g',
        method: 'm',
        distribution: 'd',
        intensity: 'i',
        progression: 'p',
        keyFeatures: [],
      },
    };
    // no se inventan tiempos/cargas/reps; sólo lectura segura
    const minutes = estimateRoutineMinutes(historic);
    expect(minutes).toHaveLength(1);
    expect(minutes[0]).toBeGreaterThan(0);
    const catalog = new Map([['pectorals/ex0', { id: 'pectorals/ex0', name: 'x', eq: 'barbell' }]]);
    expect(() =>
      validateGeneratedRoutine(historic, wants(), emptyInstructions(), catalog)
    ).not.toThrow();
    const v = validateGeneratedRoutine(historic, wants(), emptyInstructions(), catalog);
    // modalidad histórica ausente no se rechaza al leer (compat) salvo que sea incompatible
    expect(v.issues.every(i => !i.includes('modalidad'))).toBe(true);
  });
});

describe('P1 IA — estimación de duración DURATION (req 10)', () => {
  it('usa targetDurationSec por serie en vez de reps×3', () => {
    const routine: GeneratedRoutine = {
      name: 'd',
      cycle: {
        startDate: '2026-01-01',
        trainingDays: [{ n: 1, name: 'x' }],
        weekMap: [null, 1, null, null, null, null, null],
        methodId: 'hypertrophy',
        methodJustification: 'x',
      },
      dayExercises: {
        1: [
          {
            id: 'a',
            exId: 'x',
            sets: 3,
            measurementMode: 'DURATION',
            targetDurationSec: 60,
            restSec: 30,
          } as never,
        ],
      },
      explanation: {
        goal: '',
        method: '',
        distribution: '',
        intensity: '',
        progression: '',
        keyFeatures: [],
      },
    };
    const minutes = estimateRoutineMinutes(routine);
    expect(minutes[0]).toBeGreaterThan(0);
    const dur = minutes[0];
    expect(Number.isFinite(dur)).toBe(true);
    // aumentar targetDurationSec aumenta la estimación (no se usa reps×3)
    const longer: GeneratedRoutine = {
      ...routine,
      dayExercises: {
        1: [
          {
            id: 'a',
            exId: 'x',
            sets: 3,
            measurementMode: 'DURATION',
            targetDurationSec: 120,
            restSec: 30,
          } as never,
        ],
      },
    };
    expect(estimateRoutineMinutes(longer)[0]).toBeGreaterThan(dur);
  });
});
