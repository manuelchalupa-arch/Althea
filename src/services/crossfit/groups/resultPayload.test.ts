import { describe, expect, it } from 'vitest';
import {
  RESULT_DOC_FIELDS,
  buildResultDetail,
  buildResultPayload,
  resultContentMatches,
  sanitizePerExercise,
  snapshotBytes,
  stripUndefined,
} from './resultPayload';
import type { CfGroupResult, CfGroupResultDetail } from './resultTypes';

const baseResult = (overrides: Partial<CfGroupResult> = {}): CfGroupResult => ({
  resultId: 'gr__g1__u1__2026-12-07__b-1-1000',
  groupId: 'g1',
  athleteId: 'u1',
  weekStart: '2026-12-07',
  programDate: '2026-12-07',
  dayIndex: 0,
  versionId: 'v1',
  versionNumber: 1,
  blockId: 'b-1-1000',
  resultType: 'wod',
  wodName: 'WOD de prueba',
  format: 'FOR_TIME',
  status: 'completed',
  level: 'rx',
  scoreText: '7:32',
  timeSec: 452,
  createdAt: '2026-12-07T10:00:00.000Z',
  updatedAt: '2026-12-07T10:00:00.000Z',
  revision: 1,
  operationId: 'op_abc12345',
  schemaVersion: 1,
  ...overrides,
});

const baseDetail = (overrides: Partial<CfGroupResultDetail> = {}): CfGroupResultDetail => ({
  resultId: baseResult().resultId,
  groupId: 'g1',
  athleteId: 'u1',
  programDate: '2026-12-07',
  blockId: 'b-1-1000',
  versionId: 'v1',
  versionNumber: 1,
  snapshot: {
    dayDate: '2026-12-07',
    dayKind: 'session',
    sessionTitle: 'Fuerza',
    sessionObjective: 'Técnica',
    block: {
      id: 'b-1-1000',
      type: 'wod',
      title: 'WOD',
      content: 'AMRAP',
      order: 1,
      wodSnapshot: {
        snapshotId: 's1',
        snapshotAt: '2026-12-07T09:00:00.000Z',
        wod: {
          id: 'w1',
          name: 'WOD',
          format: 'FOR_TIME',
          objective: '',
          modalities: [],
          movements: [{ name: 'Burpee', modality: 'M', order: 1 }],
          equipment: [],
          instructions: [],
          level: 'intermedio',
          isTemplate: false,
          source: 'user',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      },
    },
  },
  createdAt: '2026-12-07T10:00:00.000Z',
  ...overrides,
});

describe('stripUndefined', () => {
  it('elimina undefined en cualquier nivel sin tocar los demás valores', () => {
    expect(stripUndefined({ a: 1, b: undefined, c: [{ d: undefined, e: 2 }] })).toEqual({
      a: 1,
      c: [{ e: 2 }],
    });
  });
});

describe('buildResultPayload', () => {
  it('devuelve solo campos de la lista blanca', () => {
    const payload = buildResultPayload(baseResult());
    expect(
      Object.keys(payload).every(key =>
        RESULT_DOC_FIELDS.includes(key as (typeof RESULT_DOC_FIELDS)[number])
      )
    ).toBe(true);
    expect(payload).toMatchObject({
      resultId: baseResult().resultId,
      operationId: 'op_abc12345',
      revision: 1,
    });
    expect(Object.values(payload).every(value => value !== undefined)).toBe(true);
  });

  it('no incluye notes ni rpe aunque vengan en la entrada', () => {
    const input = { ...baseResult(), notes: 'molestia', rpe: 9 } as CfGroupResult;
    expect(buildResultPayload(input)).not.toHaveProperty('notes');
    expect(buildResultPayload(input)).not.toHaveProperty('rpe');
  });

  it('valida formato y longitud del marcador', () => {
    expect(() => buildResultPayload(baseResult({ scoreText: 'x'.repeat(121) }))).toThrow(
      /scoreText/
    );
    expect(() => buildResultPayload(baseResult({ format: 'none' }))).toThrow(/Formato/);
    expect(() => buildResultPayload(baseResult({ operationId: 'nope' }))).toThrow(/operationId/);
  });

  it('un resultado incompleto conserva lo alcanzado; completado exige marcador', () => {
    expect(
      buildResultPayload(baseResult({ status: 'partial', scoreText: '3 rondas' })).scoreText
    ).toBe('3 rondas');
    expect(() => buildResultPayload(baseResult({ scoreText: '' }))).toThrow(/scoreText/);
  });

  it('una sesión sin WOD no admite métricas ni otro bloque', () => {
    const session = baseResult({
      resultId: 'gr__g1__u1__2026-12-07__session',
      blockId: 'session',
      resultType: 'session',
      format: 'none',
      wodName: '',
      scoreText: 'Sesión completada',
      timeSec: undefined,
    } as CfGroupResult);
    expect(buildResultPayload(session).scoreText).toBe('Sesión completada');
    expect(() => buildResultPayload({ ...session, timeSec: 12 })).toThrow(/métricas/);
    expect(() => buildResultPayload({ ...session, blockId: 'b-1-1000' })).toThrow(/session/);
  });

  it('rechaza fechas que no corresponden a la semana', () => {
    expect(() => buildResultPayload(baseResult({ programDate: '2026-12-08' }))).toThrow(
      /identidad/
    );
  });
});

describe('sanitizePerExercise', () => {
  it('conserva actual real y elimina campos privados desconocidos', () => {
    const input = [
      {
        blockId: 'session',
        name: 'Burpee',
        ok: true,
        status: 'partial',
        actualReps: 8,
        notes: 'dolor',
        rpe: 10,
      },
    ];
    const out = sanitizePerExercise(input);
    expect(out).toHaveLength(1);
    expect(out[0]?.actualReps).toBe(8);
    expect(out[0]).not.toHaveProperty('notes');
    expect(out[0]).not.toHaveProperty('rpe');
  });
});

describe('buildResultDetail', () => {
  it('serializa el snapshot y lo limita a 100 KB', () => {
    const detail = buildResultDetail(baseDetail());
    expect(snapshotBytes(detail.snapshot)).toBeGreaterThan(0);
    const huge = baseDetail({
      snapshot: { ...baseDetail().snapshot, sessionObjective: 'x'.repeat(101 * 1024) },
    });
    expect(() => buildResultDetail(huge)).toThrow(/supera el límite/);
  });

  it('rechaza notas o RPE personales en el snapshot', () => {
    expect(() =>
      buildResultDetail(
        baseDetail({
          snapshot: { ...baseDetail().snapshot, notes: ' íntima' },
        } as unknown as CfGroupResultDetail)
      )
    ).toThrow(/notas ni RPE/);
  });

  it('exige que el snapshot sea del mismo día', () => {
    expect(() =>
      buildResultDetail(
        baseDetail({
          snapshot: { ...baseDetail().snapshot, dayDate: '2026-12-08' },
        })
      )
    ).toThrow(/otro día/);
  });
});

describe('resultContentMatches', () => {
  it('ignora updatedAt pero detecta cualquier otro cambio', () => {
    const local = baseResult();
    expect(resultContentMatches(local, { ...local, updatedAt: 'otra' })).toBe(true);
    expect(resultContentMatches(local, { ...local, scoreText: '8:00' })).toBe(false);
    expect(resultContentMatches(local, { ...local, revision: 2 })).toBe(false);
  });
});
