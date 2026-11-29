import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  uid: 'owner',
  group: null as Record<string, unknown> | null,
  coach: null as Record<string, unknown> | null,
}))

const setDocMock = vi.fn()
const deleteDocMock = vi.fn()

vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...path: string[]) => ({ path: path.join('/') }),
  doc: (_db: unknown, ...path: string[]) => ({ path: path.join('/') }),
  getDoc: (ref: { path: string }) => {
    const isCoach = ref.path.includes('/coaches/')
    const data = isCoach ? state.coach : state.group
    return Promise.resolve({ exists: () => data !== null, data: () => data ?? {} })
  },
  getDocs: () => Promise.resolve({ docs: [] }),
  setDoc: (...args: unknown[]) => setDocMock(...args),
  deleteDoc: (...args: unknown[]) => deleteDocMock(...args),
}))
vi.mock('@/services/firebase/auth', () => ({ currentUser: () => ({ uid: state.uid }) }))
vi.mock('@/services/firebase/config', () => ({ isFirebaseConfigured: () => true, firebaseDb: () => ({}) }))

const {
  addGroupCoach, buildCoachDoc, getStaffContext, revokeCoach, validateCoachTarget,
} = await import('@/services/crossfit/groups/coachesService')

beforeEach(() => {
  state.uid = 'owner'
  state.group = {
    id: 'g1', ownerId: 'owner', memberIds: ['owner', 'coach', 'athlete'],
  }
  state.coach = null
  setDocMock.mockClear()
  deleteDocMock.mockClear()
})

describe('co-entrenadores — payload y validación', () => {
  it('el documento solo tiene los campos permitidos', () => {
    expect(buildCoachDoc('g1', 'coach', 'owner', 't')).toEqual({
      uid: 'coach', groupId: 'g1', addedBy: 'owner', addedAt: 't', schemaVersion: 1,
    })
  })

  it('rechaza actor que no es dueño, propio uid y uid ajeno al grupo', () => {
    const group = { ownerId: 'owner', memberIds: ['owner', 'coach'] }
    expect(validateCoachTarget(group, 'coach', 'coach')).toContain('propietario')
    expect(validateCoachTarget(group, 'owner', 'owner')).toContain('propietario')
    expect(validateCoachTarget(group, 'owner', 'outsider')).toContain('integrante vigente')
    expect(validateCoachTarget(group, 'owner', '   ')).toBeTruthy()
    expect(validateCoachTarget(group, 'owner', 'coach')).toBeNull()
  })
})

describe('co-entrenadores — servicio', () => {
  it('el propietario nombra a un miembro con el uid autenticado como addedBy', async () => {
    const coach = await addGroupCoach('g1', 'coach')
    expect(setDocMock).toHaveBeenCalledTimes(1)
    const [ref, payload] = setDocMock.mock.calls[0]
    expect(ref.path).toBe('cfGroups/g1/coaches/coach')
    expect(payload).toEqual({
      uid: 'coach', groupId: 'g1', addedBy: 'owner', addedAt: coach.addedAt, schemaVersion: 1,
    })
  })

  it('niega nombrar desde una cuenta que no es dueña', async () => {
    state.uid = 'coach'
    await expect(addGroupCoach('g1', 'athlete')).rejects.toThrow('Solo el propietario')
    expect(setDocMock).not.toHaveBeenCalled()
  })

  it('no sobrescribe una asignación existente', async () => {
    state.coach = { uid: 'coach', groupId: 'g1', schemaVersion: 1 }
    await expect(addGroupCoach('g1', 'coach')).rejects.toThrow('ya es co-entrenador')
    expect(setDocMock).not.toHaveBeenCalled()
  })

  it('revocar borra el documento y solo lo hace el dueño', async () => {
    await revokeCoach('g1', 'coach')
    expect(deleteDocMock.mock.calls[0][0].path).toBe('cfGroups/g1/coaches/coach')
    state.uid = 'coach'
    await expect(revokeCoach('g1', 'athlete')).rejects.toThrow('Solo el propietario')
    expect(deleteDocMock).toHaveBeenCalledTimes(1)
  })

  it('el contexto distingue dueño, coach vigente, atleta y documento huérfano', async () => {
    const asOwner = await getStaffContext('g1')
    expect(asOwner).toMatchObject({ isOwner: true, isStaff: true, coach: null })

    state.uid = 'coach'
    state.coach = { uid: 'coach', groupId: 'g1', addedBy: 'owner', addedAt: 't', schemaVersion: 1 }
    expect(await getStaffContext('g1')).toMatchObject({ isOwner: false, isStaff: true })

    state.uid = 'athlete'
    expect((await getStaffContext('g1'))?.isStaff).toBe(false)

    state.uid = 'outsider'
    state.coach = { uid: 'outsider', groupId: 'g1', schemaVersion: 1 }
    expect((await getStaffContext('g1'))?.isStaff).toBe(false)
  })
})
