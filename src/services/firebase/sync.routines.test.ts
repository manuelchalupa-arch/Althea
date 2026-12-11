import { describe, expect, it } from 'vitest';
import { mergeRoutines } from './sync';

const r = (id: string, updatedAt: string, name = id) => ({ id, name, updatedAt });

describe('mergeRoutines — meta/routines sin pérdida + borrados explícitos', () => {
  it('remoto + local con ids distintos se conservan', () => {
    const merged = mergeRoutines(
      [r('local', '2026-01-01')],
      [r('remote', '2026-01-02')],
      new Set()
    );
    expect(merged.map(x => x.id).sort()).toEqual(['local', 'remote']);
  });

  it('mismo id: local más nuevo gana; remoto más nuevo no se pisa; empate conserva local', () => {
    expect(
      mergeRoutines(
        [r('x', '2026-02-01', 'local-new')],
        [r('x', '2026-01-01', 'remote-old')],
        new Set()
      )[0].name
    ).toBe('local-new');
    expect(
      mergeRoutines(
        [r('x', '2026-01-01', 'local-old')],
        [r('x', '2026-02-01', 'remote-new')],
        new Set()
      )[0].name
    ).toBe('remote-new');
    expect(
      mergeRoutines(
        [r('x', '2026-01-01', 'local-tie')],
        [r('x', '2026-01-01', 'remote-tie')],
        new Set()
      )[0].name
    ).toBe('local-tie');
  });

  it('solo un tombstone explícito quita una rutina remota', () => {
    const merged = mergeRoutines(
      [],
      [r('keep', '2026-01-01'), r('gone', '2026-01-02')],
      new Set(['gone'])
    );
    expect(merged.map(x => x.id)).toEqual(['keep']);
  });

  it('una rutina local no puede "recuperar" por accidente un id borrado sin quitar tombstone', () => {
    const merged = mergeRoutines(
      [r('gone', '2026-01-03')],
      [r('gone', '2026-01-02')],
      new Set(['gone'])
    );
    expect(merged).toEqual([]);
  });
});
