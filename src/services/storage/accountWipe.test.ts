import { describe, it, expect, beforeEach } from 'vitest'
import { db } from './db'
import { clearUserDataOnAccountDelete, shouldWipeOnAccountSwitch, rememberAccountUid, LAST_UID_KEY } from './accountWipe'

describe('accountWipe — borrado selectivo al eliminar cuenta', () => {
  beforeEach(async () => {
    localStorage.clear()
    await db.delete()
    await db.open()
  })

  it('elimina solo claves de usuario y preserva preferencias UI y claves ajenas', async () => {
    localStorage.setItem('althea:theme', 'dark')
    localStorage.setItem('althea:textscale', 'm')
    localStorage.setItem('althea:nav-collapsed', '1')
    localStorage.setItem('third:party:key', 'x')
    localStorage.setItem('firebase:auth:keep', 'y')
    localStorage.setItem('onboard:nombre', 'Ana')
    localStorage.setItem('coachMemory', '[]')
    localStorage.setItem('rutinas:list', '[]')
    localStorage.setItem('session:active:2026-01-01', 's1')
    localStorage.setItem('exstate:2026-01-01:press', '{}')
    localStorage.setItem('recovery:2026-01-01', '{}')
    localStorage.setItem('nutri:diario_v2:2026-01-01', '{}')
    localStorage.setItem('syncQueue', '[]')
    localStorage.setItem('trainpwa-profile', '{}')
    localStorage.setItem('codulia_api_key', 'secret')

    const { removedKeys } = await clearUserDataOnAccountDelete()

    expect(removedKeys).toContain('onboard:nombre')
    expect(removedKeys).toContain('coachMemory')
    expect(removedKeys).toContain('syncQueue')
    expect(removedKeys).toContain('trainpwa-profile')
    expect(localStorage.getItem('onboard:nombre')).toBeNull()
    expect(localStorage.getItem('syncQueue')).toBeNull()

    expect(localStorage.getItem('althea:theme')).toBe('dark')
    expect(localStorage.getItem('althea:textscale')).toBe('m')
    expect(localStorage.getItem('althea:nav-collapsed')).toBe('1')
    expect(localStorage.getItem('third:party:key')).toBe('x')
    expect(localStorage.getItem('firebase:auth:keep')).toBe('y')
  })

  it('vacía Dexie sin usar indexedDB.deleteDatabase con nombre incorrecto', async () => {
    await db.recoveryChecks.put({
      id: '2026-01-01', localDate: '2026-01-01', energy: 7, fatigue: 3,
      stress: 3, motivation: 7, score: 70, color: 'green',
    } as any)
    expect(await db.recoveryChecks.count()).toBe(1)

    const { dexieDeleted } = await clearUserDataOnAccountDelete()
    expect(dexieDeleted).toBe(true)

    await db.open()
    expect(await db.recoveryChecks.count()).toBe(0)
  })

  it('tras el borrado la app rearranca: sync/memoria limpios y perfil reutilizable', async () => {
    await db.syncQueue.put({ id: 'trainingSessions:x', table: 'trainingSessions', key: 'x', status: 'pending', attempts: 0, createdAt: '2026-01-01T10:00:00Z', updatedAt: '2026-01-01T10:00:00Z' } as never)
    await db.coachMemory.put({ id: 'dec-1', date: '2026-01-01', type: 'reject', contextSnapshot: {}, createdAt: '2026-01-01T10:00:00Z' } as never)
    await db.userProfile.put({ id: 'me', favoriteExercises: ['press'] } as never)
    localStorage.setItem('althea:theme', 'dark')

    await clearUserDataOnAccountDelete()
    await db.open()

    expect(await db.syncQueue.count()).toBe(0)
    expect(await db.coachMemory.count()).toBe(0)
    expect(await db.userProfile.count()).toBe(0)
    // Estructuras técnicas intactas: se puede guardar perfil y operar de nuevo
    await db.userProfile.put({ id: 'me', onboardingDone: true } as never)
    expect(await db.userProfile.get('me')).toBeDefined()
    await db.trainingSessions.put({
      id: 'nueva', sessionId: 'nueva', userId: 'me', routineId: 'r1',
      plannedDay: 1, actualDay: 1, calendarDate: '2026-02-01',
      sessionStatus: 'COMPLETED', createdAt: '2026-02-01T10:00:00Z', updatedAt: '2026-02-01T10:00:00Z',
    } as never)
    expect(await db.trainingSessions.count()).toBe(1)
    expect(localStorage.getItem('althea:theme')).toBe('dark')
  })

  it('la cola grupal sobrevive al cambio de cuenta y solo se borra al eliminarla', async () => {
    const outbox = 'althea:cfGroupOutbox:v1:u1:gr__g1__u1__2026-12-07__b1'
    const privateKey = 'althea:cfGroupPrivate:v1:u1:gr__g1__u1__2026-12-07__b1'
    localStorage.setItem(outbox, '{}')
    localStorage.setItem(privateKey, '{}')

    // Cambio de cuenta: mismo borrado selectivo que se usa en App.tsx.
    await clearUserDataOnAccountDelete()
    expect(localStorage.getItem(outbox)).toBe('{}')
    expect(localStorage.getItem(privateKey)).toBe('{}')

    // Eliminación de cuenta: Perfil.tsx activa el conjunto adicional.
    const { removedKeys } = await clearUserDataOnAccountDelete(globalThis.localStorage, { includeGroupQueue: true, uid: 'u1' })
    expect(removedKeys).toContain(outbox)
    expect(removedKeys).toContain(privateKey)
    expect(localStorage.getItem(outbox)).toBeNull()
  })

  it('borra exec y week cache solo del uid eliminado, nunca de otro uid', async () => {
    const ownExec = 'althea:cfGroupExec:v1:u1'
    const ownWeek = 'althea:cfGroupWeek:v1:u1:g1:2026-12-07'
    const otherExec = 'althea:cfGroupExec:v1:u2'
    const otherWeek = 'althea:cfGroupWeek:v1:u2:g1:2026-12-07'
    const otherOutbox = 'althea:cfGroupOutbox:v1:u2:gr__g1__u2__2026-12-07__b1'
    for (const key of [ownExec, ownWeek, otherExec, otherWeek, otherOutbox]) {
      localStorage.setItem(key, '{}')
    }

    // Cerrar sesión / cambiar de cuenta (App.tsx): nada grupal se toca.
    await clearUserDataOnAccountDelete()
    expect(localStorage.getItem(ownExec)).toBe('{}')
    expect(localStorage.getItem(ownWeek)).toBe('{}')

    // Eliminación definitiva restringida al uid de la cuenta borrada.
    const { removedKeys } = await clearUserDataOnAccountDelete(globalThis.localStorage, {
      includeGroupQueue: true, uid: 'u1',
    })
    expect(removedKeys).toEqual(expect.arrayContaining([ownExec, ownWeek]))
    expect(localStorage.getItem(ownExec)).toBeNull()
    expect(localStorage.getItem(ownWeek)).toBeNull()
    expect(localStorage.getItem(otherExec)).toBe('{}')
    expect(localStorage.getItem(otherWeek)).toBe('{}')
    expect(localStorage.getItem(otherOutbox)).toBe('{}')
  })

  it('sin uid conocido no borra cachés grupales aunque se pida includeGroupQueue', async () => {
    const key = 'althea:cfGroupExec:v1:u1'
    localStorage.setItem(key, '{}')
    const { removedKeys } = await clearUserDataOnAccountDelete(globalThis.localStorage, { includeGroupQueue: true })
    expect(removedKeys).not.toContain(key)
    expect(localStorage.getItem(key)).toBe('{}')
  })

  it('un uid prefijo de otro no borra las claves del segundo', async () => {
    const own = 'althea:cfGroupWeek:v1:u1:g1:2026-12-07'
    const other = 'althea:cfGroupWeek:v1:u10:g1:2026-12-07'
    localStorage.setItem(own, '{}')
    localStorage.setItem(other, '{}')

    await clearUserDataOnAccountDelete(globalThis.localStorage, { includeGroupQueue: true, uid: 'u1' })
    expect(localStorage.getItem(own)).toBeNull()
    expect(localStorage.getItem(other)).toBe('{}')
  })

  it('una clave bloqueada no impide borrar el resto ni vaciar Dexie', async () => {
    const blocked = 'althea:cfGroupExec:v1:u1'
    const next = 'althea:cfGroupWeek:v1:u1:g1:2026-12-07'
    localStorage.setItem(blocked, '{}')
    localStorage.setItem(next, '{}')
    let removed = 0
    const storage = {
      getItem: (k: string) => localStorage.getItem(k),
      setItem: (k: string, v: string) => localStorage.setItem(k, v),
      removeItem: (k: string) => {
        if (k === blocked) { throw new Error('storage bloqueado') }
        localStorage.removeItem(k); removed += 1
      },
      clear: () => localStorage.clear(),
      key: (i: number) => localStorage.key(i),
      get length() { return localStorage.length },
    } as Storage

    const { removedKeys, dexieDeleted } = await clearUserDataOnAccountDelete(storage, {
      includeGroupQueue: true, uid: 'u1',
    })
    expect(removedKeys).not.toContain(blocked)
    expect(removed).toBe(1)
    expect(dexieDeleted).toBe(true)
  })
})

describe('accountWipe — cambio de cuenta sin contaminación cruzada', () => {
  it('primer login (sin uid previo) no limpia', () => {
    expect(shouldWipeOnAccountSwitch(null, 'uid-nuevo')).toBe(false)
  })

  it('mismo uid no limpia', () => {
    expect(shouldWipeOnAccountSwitch('uid-a', 'uid-a')).toBe(false)
  })

  it('uid distinto sí limpia', () => {
    expect(shouldWipeOnAccountSwitch('uid-anterior', 'uid-nuevo')).toBe(true)
  })

  it('rememberAccountUid persiste el uid y tolera storage bloqueado', () => {
    const store = new Map<string, string>()
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v) },
      removeItem: (k: string) => { store.delete(k) },
      clear: () => { store.clear() },
      key: (i: number) => [...store.keys()][i] ?? null,
      get length() { return store.size },
    } as Storage
    rememberAccountUid('uid-x', storage)
    expect(storage.getItem(LAST_UID_KEY)).toBe('uid-x')
    expect(() => rememberAccountUid('uid-y', null)).not.toThrow()
  })
})
