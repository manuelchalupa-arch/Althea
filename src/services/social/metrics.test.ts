import { describe, expect, it } from 'vitest';
import {
  aggregateMetrics,
  computeSessionMetrics,
  rpeFactor,
  type MetricSessionInput,
} from './metrics';

const TODAY = '2026-12-09';

function session(
  id: string,
  date: string,
  overrides: Partial<MetricSessionInput> = {}
): MetricSessionInput {
  return {
    sessionId: id,
    date,
    startedAt: `${date}T10:00:00.000Z`,
    endedAt: `${date}T11:00:00.000Z`,
    status: 'COMPLETED',
    sets: [{ reps: 10, weightKg: 100, status: 'COMPLETED' }],
    ...overrides,
  };
}

describe('computeSessionMetrics', () => {
  it('suma solo series completadas y separa peso corporal', () => {
    const metrics = computeSessionMetrics(
      session('s1', '2026-12-08', {
        sets: [
          { reps: 10, weightKg: 100, status: 'COMPLETED' },
          { reps: 10, weightKg: 100, status: 'COMPLETED' },
          { reps: 10, weightKg: 100, status: 'COMPLETED' },
          { reps: 10, weightKg: 100, status: 'SKIPPED' },
          { reps: 15, weightKg: null, status: 'COMPLETED' },
        ],
      })
    );
    expect(metrics.volumeKg).toBe(3000);
    expect(metrics.reps).toBe(45);
    expect(metrics.bodyweightReps).toBe(15);
    expect(metrics.durationMin).toBe(60);
    expect(metrics.densityKgPerMin).toBe(50);
    expect(metrics.e1rmKg).toBeCloseTo(133.3, 1);
  });

  it('no inventa densidad sin duración válida', () => {
    const metrics = computeSessionMetrics(
      session('s1', '2026-12-08', { startedAt: undefined, endedAt: undefined })
    );
    expect(metrics.durationMin).toBe(0);
    expect(metrics.densityKgPerMin).toBe(0);
  });

  it('limita el factor de RPE a 0,75–1,25', () => {
    expect(rpeFactor(undefined)).toBe(1);
    expect(rpeFactor(1)).toBe(0.8);
    expect(rpeFactor(5)).toBe(1);
    expect(rpeFactor(10)).toBe(1.25);
    expect(rpeFactor(99)).toBe(1);
  });
});

describe('aggregateMetrics', () => {
  it('no muestra crecimiento durante la calibración', () => {
    const totals = aggregateMetrics([session('s1', '2026-12-08')], TODAY);
    expect(totals.calibrated).toBe(false);
    expect(totals.growthPct).toBeNull();
    expect(totals.sessions7d).toBe(1);
  });

  it('calcula crecimiento tras la base de 6 sesiones', () => {
    const baseline = Array.from({ length: 6 }, (_, index) =>
      session(`b${index}`, `2026-11-${String(index + 1).padStart(2, '0')}`, {
        sets: [{ reps: 10, weightKg: 100, status: 'COMPLETED' }],
      })
    );
    const current = session('c1', '2026-12-08', {
      sets: [{ reps: 10, weightKg: 110, status: 'COMPLETED' }],
    });
    const totals = aggregateMetrics([...baseline, current], TODAY);
    expect(totals.calibrated).toBe(true);
    expect(totals.growthPct).toBeCloseTo(10, 1);
  });

  it('recorta outliers al ±50 %', () => {
    const baseline = Array.from({ length: 6 }, (_, index) =>
      session(`b${index}`, `2026-11-${String(index + 1).padStart(2, '0')}`, {
        sets: [{ reps: 10, weightKg: 50, status: 'COMPLETED' }],
      })
    );
    const current = session('c1', '2026-12-08', {
      sets: [{ reps: 10, weightKg: 500, status: 'COMPLETED' }],
    });
    const totals = aggregateMetrics([...baseline, current], TODAY);
    expect(totals.growthPct).toBe(50);
  });

  it('no cuenta sesiones sin carga como e1RM cero en la base', () => {
    const baseline = [
      ...[0, 1, 2].map(index =>
        session(`l${index}`, `2026-11-0${index + 1}`, {
          sets: [{ reps: 10, weightKg: 100, status: 'COMPLETED' }],
        })
      ),
      ...[3, 4, 5].map(index =>
        session(`b${index}`, `2026-11-0${index + 1}`, {
          sets: [{ reps: 10, weightKg: null, status: 'COMPLETED' }],
        })
      ),
    ];
    const current = session('c1', '2026-12-08', {
      sets: [{ reps: 10, weightKg: 100, status: 'COMPLETED' }],
    });
    const totals = aggregateMetrics([...baseline, current], TODAY);
    // Volumen: +100 % recortado a +50; e1RM: 133,3 vs 133,3 = 0. Media: 25.
    expect(totals.growthPct).toBeCloseTo(25, 0);
  });
});
