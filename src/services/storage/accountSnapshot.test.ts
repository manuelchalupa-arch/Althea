import { beforeEach, describe, expect, it } from 'vitest';
import {
  createAccountSnapshot,
  getLatestAccountSnapshot,
  recoverAccountSnapshot,
} from './accountSnapshot';
import { clearUserDataOnAccountDelete } from './accountWipe';
import { db } from './db';
import { getActiveRoutineId, getAllRoutineRows, saveAllRoutines } from './routineStore';

const UID = 'uid-a';

const routine = (id: string, updatedAt = '2026-12-10T10:00:00.000Z') => ({
  id,
  name: `Rutina ${id}`,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt,
  rotationDays: 30,
  cycle: {} as never,
  dayExercises: {
    1: [{ id: `${id}-e1`, exId: 'press', sets: 3, reps: 8, weight: 60 }],
  },
});

describe('accountSnapshot — copia local antes del cambio de cuenta', () => {
  beforeEach(async () => {
    localStorage.clear();
    await db.delete();
    await db.open();
  });

  it('guarda rutinas, perfil, cola y claves de usuario; sobrevive al wipe de cambio', async () => {
    await saveAllRoutines([routine('r1')], 'r1');
    await db.userProfile.put({ id: 'me', onboardingDone: true } as never);
    await db.syncQueue.put({
      id: 'trainingSessions:ts1',
      uid: UID,
      table: 'trainingSessions',
      key: 'ts1',
      status: 'pending',
      attempts: 0,
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
    } as never);
    await db.syncDeletes.add({
      uid: UID,
      table: 'routineMeta',
      docId: 'r2',
      deletedAt: '2026-12-10T10:00:00.000Z',
    });
    localStorage.setItem('rutinas:list', '[{"id":"legacy"}]');
    localStorage.setItem('althea:theme', 'dark');

    const snap = await createAccountSnapshot(UID);
    expect(snap?.complete).toBe(true);
    expect((snap?.tables.routineStore as any[]).some(r => r.id === 'r1')).toBe(true);
    expect((snap?.tables.routineStore as any[]).some(r => r.id === 'meta:activeId')).toBe(true);
    expect(snap?.tables.userProfile?.length).toBe(1);
    expect(snap?.tables.syncQueue?.length).toBe(1);
    expect(snap?.tables.syncDeletes?.length).toBe(1);
    expect(snap?.localStorage['rutinas:list']).toBe('[{"id":"legacy"}]');
    // Preferencias UI y claves ajenas no son datos de usuario: no se copian.
    expect(snap?.localStorage['althea:theme']).toBeUndefined();

    const wipe = await clearUserDataOnAccountDelete(globalThis.localStorage, {
      preserveSnapshots: true,
    });
    expect(wipe.dexieDeleted).toBe(true);
    expect(await getAllRoutineRows()).toHaveLength(0);
    expect(await db.userProfile.count()).toBe(0);
    expect(await getLatestAccountSnapshot(UID)).not.toBeNull();
  });

  it('recupera solo para el mismo uid: rutinas, activeId, perfil, cola y tombstones', async () => {
    await saveAllRoutines([routine('r1')], 'r1');
    await db.userProfile.put({ id: 'me', onboardingDone: true } as never);
    await db.syncQueue.put({
      id: 'trainingSessions:ts1',
      uid: UID,
      table: 'trainingSessions',
      key: 'ts1',
      status: 'pending',
      attempts: 0,
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
    } as never);
    await db.syncDeletes.add({
      uid: UID,
      table: 'routineMeta',
      docId: 'r2',
      deletedAt: '2026-12-10T10:00:00.000Z',
    });
    await createAccountSnapshot(UID);
    await clearUserDataOnAccountDelete(globalThis.localStorage, { preserveSnapshots: true });

    const rec = await recoverAccountSnapshot(UID);
    expect(rec.routines).toBe(1);
    expect(rec.profile).toBe(true);
    expect(rec.queued).toBe(1);
    expect(rec.deletes).toBe(1);
    expect((await getAllRoutineRows()).map(r => r.id)).toEqual(['r1']);
    expect(await getActiveRoutineId()).toBe('r1');
    expect((await db.userProfile.get('me'))?.onboardingDone).toBe(true);
    expect(await db.syncQueue.count()).toBe(1);
    expect(await db.syncDeletes.count()).toBe(1);

    // Otro uid nunca recibe datos ajenos.
    const other = await recoverAccountSnapshot('uid-b');
    expect(other).toEqual({ routines: 0, profile: false, queued: 0, deletes: 0 });
    expect((await getAllRoutineRows()).map(r => r.id)).toEqual(['r1']);
  });

  it('un tombstone del snapshot impide resucitar la rutina borrada', async () => {
    await saveAllRoutines([routine('r1'), routine('r2')], 'r1');
    await db.syncDeletes.add({
      uid: UID,
      table: 'routineMeta',
      docId: 'r2',
      deletedAt: '2026-12-10T10:00:00.000Z',
    });
    await createAccountSnapshot(UID);
    await clearUserDataOnAccountDelete(globalThis.localStorage, { preserveSnapshots: true });

    await recoverAccountSnapshot(UID);
    expect((await getAllRoutineRows()).map(r => r.id)).toEqual(['r1']);
  });

  it('borrar cuenta o reset limpia snapshots; el borrado de cuenta solo los de su uid', async () => {
    await createAccountSnapshot(UID);
    await createAccountSnapshot('uid-b');

    await clearUserDataOnAccountDelete(globalThis.localStorage, {
      includeGroupQueue: true,
      uid: UID,
    });
    expect(await getLatestAccountSnapshot(UID)).toBeNull();
    expect(await getLatestAccountSnapshot('uid-b')).not.toBeNull();

    // Factory reset / borrado total local: sin preserve, se limpian todos.
    await clearUserDataOnAccountDelete(globalThis.localStorage);
    expect(await getLatestAccountSnapshot('uid-b')).toBeNull();
  });
});
