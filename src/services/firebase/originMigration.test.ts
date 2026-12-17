import { describe, expect, it } from 'vitest';
import { isNetlifyOrigin, missingRemoteDocIds, pagesUrlFor } from './originMigration';

describe('originMigration', () => {
  it('reconoce solo el host legado de Netlify', () => {
    expect(isNetlifyOrigin('altheafit.netlify.app')).toBe(true);
    expect(isNetlifyOrigin('altheafit.pages.dev')).toBe(false);
    expect(isNetlifyOrigin('localhost')).toBe(false);
    expect(isNetlifyOrigin('')).toBe(false);
  });

  it('arma la URL destino preservando ruta, query y hash', () => {
    expect(pagesUrlFor('/', '', '')).toBe('https://altheafit.pages.dev/');
    expect(pagesUrlFor('/entrenar', '?x=1', '#s')).toBe(
      'https://altheafit.pages.dev/entrenar?x=1#s'
    );
    expect(pagesUrlFor('', '', '')).toBe('https://altheafit.pages.dev/');
  });

  it('detecta filas locales que no llegaron a Firestore (ids por tabla)', () => {
    const rows = [
      { sessionId: 's1', sessionExerciseId: 'se1' },
      { sessionId: 's1', sessionExerciseId: 'se2' },
      { sessionId: 's1', sessionExerciseId: 'se-demo', isDemo: true },
    ];
    // El bug viejo subía un solo doc por sesión (docId = sessionId).
    const remoteOldBug = new Set(['s1']);
    expect(missingRemoteDocIds('sessionExercises', rows, remoteOldBug)).toEqual(['se1', 'se2']);
    // Con los ids propios subidos, no falta nada; la demo no cuenta.
    const remoteOk = new Set(['se1', 'se2']);
    expect(missingRemoteDocIds('sessionExercises', rows, remoteOk)).toEqual([]);
  });

  it('no da por completa una tabla si falta un setRecord de la misma sesión', () => {
    const rows = [
      { sessionId: 's1', setRecordId: 's1:set:1' },
      { sessionId: 's1', setRecordId: 's1:set:2' },
    ];
    expect(missingRemoteDocIds('setRecords', rows, new Set(['s1:set:1']))).toEqual(['s1:set:2']);
  });
});
