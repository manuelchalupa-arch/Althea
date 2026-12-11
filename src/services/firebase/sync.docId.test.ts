import { idFieldFor } from '@/services/sync/syncTables';
import { describe, expect, it } from 'vitest';
import { remoteDocId } from './sync';

describe('remoteDocId — id estable POR TABLA (no pisar por sessionId)', () => {
  it('sessionExercises usa sessionExerciseId, no sessionId', () => {
    const a = remoteDocId('sessionExercises', { sessionId: 's1', sessionExerciseId: 'se1' }, 0);
    const b = remoteDocId('sessionExercises', { sessionId: 's1', sessionExerciseId: 'se2' }, 1);
    expect(a).toBe('se1');
    expect(b).toBe('se2');
    expect(a).not.toBe(b);
    expect(idFieldFor('sessionExercises')).toBe('sessionExerciseId');
  });

  it('setRecords usa setRecordId, no sessionId', () => {
    const a = remoteDocId('setRecords', { sessionId: 's1', setRecordId: 'set1' }, 0);
    const b = remoteDocId('setRecords', { sessionId: 's1', setRecordId: 'set2' }, 1);
    expect(a).toBe('set1');
    expect(b).toBe('set2');
    expect(a).not.toBe(b);
    expect(idFieldFor('setRecords')).toBe('setRecordId');
  });

  it('sessionEvents usa eventId', () => {
    expect(remoteDocId('sessionEvents', { sessionId: 's1', eventId: 'e1' }, 0)).toBe('e1');
  });

  it('postWorkoutSurveys usa surveyId', () => {
    expect(remoteDocId('postWorkoutSurveys', { sessionId: 's1', surveyId: 'survey1' }, 0)).toBe(
      'survey1'
    );
  });

  it('trainingSessions: id, o sessionId como alias histórico', () => {
    expect(remoteDocId('trainingSessions', { id: 's1', sessionId: 's1' }, 0)).toBe('s1');
    expect(remoteDocId('trainingSessions', { sessionId: 's1' }, 0)).toBe('s1');
  });

  it('docs antiguos por sesión NO colisionan entre ejercicios si traen id propio', () => {
    const rows = [
      { sessionId: 's1', sessionExerciseId: 'x1' },
      { sessionId: 's1', sessionExerciseId: 'x2' },
      { sessionId: 's1', sessionExerciseId: 'x3' },
    ];
    const ids = rows.map((r, i) => remoteDocId('sessionExercises', r, i));
    expect(new Set(ids).size).toBe(3);
  });
});
