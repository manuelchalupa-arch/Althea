import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  set: vi.fn(),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  setDoc: vi.fn(),
  deleteDoc: vi.fn(),
  uid: { value: 'u1' },
}))

vi.mock('firebase/firestore', () => ({
  doc: (a: { path?: string }, ...rest: string[]) =>
    ({ path: a?.path !== undefined ? `${a.path}/${rest[0]}` : rest.join('/') }),
  collection: (_db: unknown, ...segments: string[]) => ({ path: segments.join('/') }),
  query: (ref: unknown, ...constraints: unknown[]) => ({ ref, constraints }),
  where: (field: string, op: string, value: unknown) => ({ field, op, value }),
  getDoc: mocks.getDoc,
  getDocs: mocks.getDocs,
  setDoc: mocks.setDoc,
  deleteDoc: mocks.deleteDoc,
  runTransaction: (_db: unknown, fn: (tx: { get: typeof mocks.get; set: typeof mocks.set }) => unknown) =>
    fn({ get: mocks.get, set: mocks.set }),
}))

vi.mock('@/services/firebase/auth', () => ({ currentUser: () => ({ uid: mocks.uid.value }) }))
vi.mock('@/services/firebase/config', () => ({
  firebaseDb: () => ({}),
  isFirebaseConfigured: () => true,
}))

import {
  clearAbsence,
  getMyResult,
  listAbsences,
  listWeekResults,
  markAbsence,
  saveGroupResult,
} from './resultsService'
import type { CfGroupAttendance, CfGroupResult, CfGroupResultDetail } from './resultTypes'

const result = (overrides: Partial<CfGroupResult> = {}): CfGroupResult => ({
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
  wodName: 'WOD',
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
})

const detail = (): CfGroupResultDetail => ({
  resultId: result().resultId,
  groupId: 'g1',
  athleteId: 'u1',
  programDate: '2026-12-07',
  blockId: 'b-1-1000',
  versionId: 'v1',
  versionNumber: 1,
  snapshot: { dayDate: '2026-12-07', dayKind: 'session', sessionTitle: 'T' },
  createdAt: '2026-12-07T10:00:00.000Z',
})

const missing = { exists: () => false, data: () => ({}) }
const existing = (data: object) => ({ exists: () => true, data: () => data as Record<string, unknown> })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.uid.value = 'u1'
  mocks.get.mockResolvedValue(missing)
  mocks.getDoc.mockImplementation((ref: { path: string }) =>
    ref.path === 'cfGroups/g1'
      ? Promise.resolve(existing({ ownerId: 'u1', memberIds: ['u1'] }))
      : Promise.resolve(missing))
  mocks.getDocs.mockResolvedValue({ docs: [] })
})

describe('idempotencia y una sola lectura', () => {
  it('una alta escribe resultado + snapshot con revision 1', async () => {
    const outcome = await saveGroupResult({ payload: result(), detail: detail(), baseRevision: 0 })
    expect(outcome).toMatchObject({ status: 'applied', revision: 1 })
    expect(mocks.set).toHaveBeenCalledTimes(2)
  })

  it('hace exactamente una lectura y de ella salen operationId y revision', async () => {
    const remote = result()
    mocks.get.mockResolvedValue(existing(remote))
    await saveGroupResult({
      payload: result({ timeSec: 400, scoreText: '6:40', revision: 2, operationId: 'op_new12345' }),
      detail: detail(),
      baseRevision: 1,
    })
    expect(mocks.get).toHaveBeenCalledTimes(1)
  })

  it('reenviar la misma operación no escribe y no incrementa la revision', async () => {
    mocks.get.mockResolvedValue(existing(result()))
    const outcome = await saveGroupResult({ payload: result(), detail: detail(), baseRevision: 0 })
    expect(outcome).toMatchObject({ status: 'already-applied', revision: 1, operationId: 'op_abc12345' })
    expect(mocks.set).not.toHaveBeenCalled()
  })

  it('dos operaciones con el mismo updatedAt se distinguen por operationId', async () => {
    const sameTime = '2026-12-07T10:00:00.000Z'
    const outcome = await saveGroupResult({
      payload: result({ updatedAt: sameTime }), detail: detail(), baseRevision: 0,
    })
    expect(outcome.status).toBe('applied')
    expect(mocks.get).toHaveBeenCalledTimes(1)
  })

  it('mismo operationId con contenido distinto -> integrity-mismatch sin escribir', async () => {
    mocks.get.mockResolvedValue(existing(result()))
    const outcome = await saveGroupResult({
      payload: result({ scoreText: 'OTRO', revision: 2 }), detail: detail(), baseRevision: 1,
    })
    expect(outcome.status).toBe('integrity-mismatch')
    expect(mocks.set).not.toHaveBeenCalled()
  })

  it('la revision remote se consulta antes de aplicar una corrección', async () => {
    const remote = result({ operationId: 'op_remote01', revision: 3, scoreText: '8:00' })
    mocks.get.mockResolvedValue(existing(remote))
    const outcome = await saveGroupResult({
      payload: result({ revision: 2, operationId: 'op_mine001', scoreText: '7:00' }),
      detail: detail(),
      baseRevision: 1,
    })
    expect(outcome).toMatchObject({ status: 'conflict', remote })
    expect(mocks.set).not.toHaveBeenCalled()
  })

  it('conservar el mío usa la revision remota y un operationId nuevo', async () => {
    const remote = result({ operationId: 'op_remote01', revision: 3 })
    mocks.get.mockResolvedValue(existing(remote))
    const outcome = await saveGroupResult({
      payload: result({ revision: 4, operationId: 'op_mine001', scoreText: '7:00' }),
      detail: detail(),
      baseRevision: 3,
    })
    expect(outcome).toMatchObject({ status: 'applied', revision: 4, operationId: 'op_mine001' })
    expect(mocks.set).toHaveBeenCalledTimes(1)
  })

  it('un alta duplicada desde otro dispositivo es conflicto, no dos documentos', async () => {
    mocks.get.mockResolvedValue(existing(result()))
    const outcome = await saveGroupResult({
      payload: result({ operationId: 'op_other001' }), detail: detail(), baseRevision: 0,
    })
    expect(outcome.status).toBe('conflict')
    expect(mocks.set).not.toHaveBeenCalled()
  })

  it('rechaza escribir un resultado de otro uid', async () => {
    await expect(saveGroupResult({
      payload: result({ athleteId: 'otro' }), detail: detail(), baseRevision: 0,
    })).rejects.toThrow(/propio/)
  })
})

describe('lecturas y ausencias', () => {
  it('un atleta no lee el resultado de otro', async () => {
    mocks.getDoc.mockResolvedValue(existing(result({ athleteId: 'otro' })))
    expect(await getMyResult('g1', result().resultId)).toBeNull()
  })

  it('la query de atleta exige el filtro por athleteId', async () => {
    await listWeekResults('g1', '2026-12-07', 'u1')
    const queryArg = mocks.getDocs.mock.calls[0][0] as { constraints: { field: string }[] }
    expect(queryArg.constraints.map((c) => c.field)).toEqual(['weekStart', 'athleteId'])
  })

  it('el propietario lista la semana sin filtro de atleta', async () => {
    await listWeekResults('g1', '2026-12-07')
    const queryArg = mocks.getDocs.mock.calls[0][0] as { constraints: { field: string }[] }
    expect(queryArg.constraints.map((c) => c.field)).toEqual(['weekStart'])
  })

  it('marca y quita una ausencia por atleta y fecha', async () => {
    const attendance: CfGroupAttendance = {
      groupId: 'g1', athleteId: 'u2', date: '2026-12-07', weekStart: '2026-12-07',
      absent: true, updatedAt: '2026-12-07T10:00:00.000Z', updatedBy: 'u1',
    }
    await markAbsence(attendance)
    expect((mocks.setDoc.mock.calls[0][0] as { path: string }).path).toBe('cfGroups/g1/attendance/u2__2026-12-07')
    await clearAbsence('g1', 'u2', '2026-12-07')
    expect(mocks.deleteDoc).toHaveBeenCalledTimes(1)
  })

  it('lee solo ausencias marcadas de la semana', async () => {
    await listAbsences('g1', '2026-12-07')
    const queryArg = mocks.getDocs.mock.calls[0][0] as { constraints: { field: string }[] }
    expect(queryArg.constraints.map((c) => c.field)).toEqual(['weekStart', 'absent'])
  })

  it('un atleta no puede pedir resultados de otro uid aunque lo pase como filtro', async () => {
    mocks.uid.value = 'athlete'
    mocks.getDoc.mockImplementation((ref: { path: string }) =>
      ref.path === 'cfGroups/g1'
        ? Promise.resolve(existing({ ownerId: 'u1', memberIds: ['u1', 'athlete'] }))
        : Promise.resolve(missing))
    await listWeekResults('g1', '2026-12-07', 'otro')
    const queryArg = mocks.getDocs.mock.calls[0][0] as { constraints: { field: string; value: unknown }[] }
    expect(queryArg.constraints[1]).toMatchObject({ field: 'athleteId', value: 'athlete' })
  })

  it('un coach vigente lista la semana y gestiona ausencias; un atleta no', async () => {
    mocks.uid.value = 'coach'
    mocks.getDoc.mockImplementation((ref: { path: string }) => {
      if (ref.path === 'cfGroups/g1') {
        return Promise.resolve(existing({ ownerId: 'u1', memberIds: ['u1', 'coach', 'athlete'] }))
      }
      if (ref.path === 'cfGroups/g1/coaches/coach') {
        return Promise.resolve(existing({ uid: 'coach', groupId: 'g1', schemaVersion: 1 }))
      }
      return Promise.resolve(missing)
    })
    await listWeekResults('g1', '2026-12-07')
    expect((mocks.getDocs.mock.calls[0][0] as { constraints: unknown[] }).constraints).toHaveLength(1)
    await markAbsence({
      groupId: 'g1', athleteId: 'athlete', date: '2026-12-07', weekStart: '2026-12-07',
      absent: true, updatedAt: 't', updatedBy: 'coach',
    })
    expect(mocks.setDoc).toHaveBeenCalledTimes(1)

    mocks.uid.value = 'athlete'
    await expect(listAbsences('g1', '2026-12-07')).rejects.toThrow(/staff/)
    await expect(clearAbsence('g1', 'athlete', '2026-12-07')).rejects.toThrow(/staff/)
  })
})
