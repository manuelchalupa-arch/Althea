import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { factoryResetKeepOnboarding } from './factoryReset';

beforeEach(async () => {
  localStorage.clear();
  await db.open();
  await db.transaction('rw', db.tables, async () => {
    for (const t of db.tables) {
      await t.clear();
    }
  });
});

describe('factoryResetKeepOnboarding — restauración de fábrica conservando onboarding', () => {
  it('borra todo salvo lo generado en onboarding; re-seed; deja listo para crear rutina', async () => {
    const createdAt = '2025-01-01T00:00:00.000Z';
    // Perfil con campos de onboarding + posteriores + campos ajenos.
    await db.userProfile.put({
      id: 'me',
      createdAt,
      onboardingDone: true,
      goal: 'hipertrofia',
      goalPrimary: ['masa'],
      equipment: ['barra', 'mancuernas'],
      sessionDurationMin: 60,
      trainingModality: 'gym',
      schedule: { availableDays: [1, 3], preferredTime: '18:00' },
      excludedExercises: ['x'],
      // campos posteriores al onboarding (deben borrarse)
      extraField: 'no-onboarding',
      hydrationGoalMl: 2500,
      photoDataUrl: 'data:...',
      // histórico mínimo
    } as never);

    // Datos de usuario en varias tablas.
    await db.sessions.put({ id: 's1' } as never).catch(() => null);
    await db.setRecords.put({ setRecordId: 'r1' } as never);
    await db.routineStore.put({
      id: 'r1',
      createdAt,
      updatedAt: createdAt,
      dayExercises: {},
    } as never);
    await db.customExercises.put({ id: 'custom/1', name: 'X' } as never);
    await db.notifConfigs.put({ id: 'n1' });
    await db.syncQueue.put({ id: 'q1' } as never);
    await db.bodyMeasurements.put({ id: 'b1' } as never).catch(() => null);

    // localStorage: datos de usuario + preservados + ajenos.
    localStorage.setItem('rutinas:list', 'x');
    localStorage.setItem('nutri:diario:1', 'x');
    localStorage.setItem('althea:session:activeId', 's1');
    localStorage.setItem('exstate:1', 'x');
    localStorage.setItem('althea:theme', 'dark');
    localStorage.setItem('althea:textscale', 'm');
    localStorage.setItem('clave-ajena', 'no-tocar');
    localStorage.setItem('firebase:authUser:x', 'keep');

    await factoryResetKeepOnboarding(localStorage);

    const p = (await db.userProfile.get('me')) as unknown as Record<string, unknown>;
    expect(p).toBeTruthy();
    expect(p.id).toBe('me');
    expect(p.createdAt).toBe(createdAt);
    expect(p.onboardingDone).toBe(true);
    // onboarding-generated conservados
    expect(p.goal).toBe('hipertrofia');
    expect(p.goalPrimary).toEqual(['masa']);
    expect(p.equipment).toEqual(['barra', 'mancuernas']);
    expect(p.sessionDurationMin).toBe(60);
    expect(p.trainingModality).toBe('gym');
    expect(p.schedule).toEqual({ availableDays: [1, 3], preferredTime: '18:00' });
    expect(p.excludedExercises).toEqual(['x']);
    // no-onboarding eliminados
    expect(p.extraField).toBeUndefined();
    expect(p.hydrationGoalMl).toBeUndefined();
    expect(p.photoDataUrl).toBeUndefined();

    // todo lo demás vacío
    expect(await db.setRecords.count()).toBe(0);
    expect(await db.routineStore.count()).toBe(0);
    expect(await db.customExercises.count()).toBe(0);
    expect(await db.notifConfigs.count()).toBe(0);
    expect(await db.syncQueue.count()).toBe(0);
    expect(await db.bodyMeasurements.count()).toBe(0);
    expect(await db.sessions.count()).toBe(0);
    // routineStore no tiene rutina; lista vacía para crear
    const routines = (await db.routineStore.toArray()).filter(
      (r: unknown) => typeof r === 'object' && r !== null && 'dayExercises' in (r as object)
    );
    expect(routines).toHaveLength(0);

    // re-seed de catálogo
    expect(await db.exercises.count()).toBeGreaterThan(0);

    // localStorage
    expect(localStorage.getItem('rutinas:list')).toBeNull();
    expect(localStorage.getItem('nutri:diario:1')).toBeNull();
    expect(localStorage.getItem('althea:session:activeId')).toBeNull();
    expect(localStorage.getItem('exstate:1')).toBeNull();
    expect(localStorage.getItem('althea:theme')).toBe('dark'); // preferencia UI preservada
    expect(localStorage.getItem('althea:textscale')).toBe('m');
    expect(localStorage.getItem('clave-ajena')).toBe('no-tocar'); // ajeno intacto
    expect(localStorage.getItem('firebase:authUser:x')).toBe('keep');
  });

  it('funciona con perfil incompleto sin inventar datos', async () => {
    await db.userProfile.put({ id: 'me', onboardingDone: true, name: 'x' } as never);
    await factoryResetKeepOnboarding(localStorage);
    const p = (await db.userProfile.get('me')) as unknown as Record<string, unknown>;
    expect(p.onboardingDone).toBe(true);
    expect(p.id).toBe('me');
    expect(p.name).toBeUndefined();
  });
});
