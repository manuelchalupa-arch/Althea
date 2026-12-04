import { describe, expect, it } from 'vitest';
import { crossfitSportItem } from './activityMuscleMap';

describe('crossfitSportItem', () => {
  it('usa exerciseId del catálogo CrossFit, no catalogId', () => {
    const item = crossfitSportItem({
      result: { id: 'r1', date: '2026-12-07', wodName: 'W' },
      wod: {
        id: 'w1',
        name: 'W',
        movements: [{ exerciseId: 'cf-pull-up', name: 'Pull-Up', modality: 'G', order: 0 }],
      },
    });
    expect(item?.regions.length).toBeGreaterThan(0);
  });

  it('no inventa exposición sin movimiento conocido', () => {
    const item = crossfitSportItem({
      result: { id: 'r1', date: '2026-12-07', wodName: 'W' },
      wod: {
        id: 'w1',
        name: 'W',
        movements: [{ name: 'Movimiento desconocido', modality: 'G', order: 0 }],
      },
    });
    expect(item?.regions).toEqual([]);
  });
});
