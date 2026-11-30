import { describe, expect, it, vi, beforeEach } from 'vitest'

const setDocMock = vi.fn()
const state = vi.hoisted(() => ({
  uid: 'owner1',
  coach: null as Record<string, unknown> | null,
}))

vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...path: string[]) => ({ path: path.join('/') }),
  doc: (_db: unknown, ...path: string[]) => ({ path: path.join('/') }),
  getDoc: (ref: { path: string }) => {
    if (ref.path === 'cfGroups/g') {
      return Promise.resolve({
        exists: () => true,
        data: () => ({ ownerId: 'owner1', memberIds: ['owner1', 'coach'] }),
      })
    }
    if (ref.path === 'cfGroups/g/coaches/coach') {
      return Promise.resolve({ exists: () => state.coach !== null, data: () => state.coach ?? {} })
    }
    return Promise.resolve({ exists: () => false, data: () => ({}), id: 'x' })
  },
  getDocs: () => Promise.resolve({ docs: [] }),
  runTransaction: () => Promise.resolve(),
  setDoc: (...a: unknown[]) => setDocMock(...a),
}))

vi.mock('@/services/firebase/auth', () => ({ currentUser: () => ({ uid: state.uid }) }))
vi.mock('@/services/firebase/config', () => ({ isFirebaseConfigured: () => true, firebaseDb: () => ({}) }))

const { saveWeekDraft } = await import('@/services/crossfit/groups/programmingService')
const { weekDays } = await import('@/services/crossfit/groups/programmingDates')

const WEEK = '2026-12-07'
const session = {
  title: 'Sesión', objective: '', estimatedDurationMin: 60, equipment: [], instructions: [],
  blocks: [{ id: 'b1', type: 'warmup' as const, title: 'Entrada', content: '', order: 0 }],
}

function draftWithUndefinedSession() {
  return {
    groupId: 'g', ownerId: 'owner1', weekStart: WEEK,
    days: weekDays(WEEK).map((date, i) => ({
      dayIndex: i,
      date,
      kind: i === 0 ? 'session' as const : 'rest' as const,
      session: i === 0 ? session : undefined,
    })),
    updatedAt: 't', updatedBy: 'owner1',
  }
}

function hasUndefined(value: unknown): boolean {
  if (value === undefined) { return true }
  if (Array.isArray(value)) { return value.some(hasUndefined) }
  if (value && typeof value === 'object') { return Object.values(value).some(hasUndefined) }
  return false
}

describe('saveWeekDraft (serialización Firestore)', () => {
  beforeEach(() => {
    setDocMock.mockReset()
    state.uid = 'owner1'
    state.coach = null
  })

  it('omite session undefined de los días sin sesión', async () => {
    await saveWeekDraft(draftWithUndefinedSession())
    const [, payload] = setDocMock.mock.calls[0] as [unknown, { days: Record<string, unknown>[] }]
    expect(hasUndefined(payload)).toBe(false)
    expect(payload.days[1]).not.toHaveProperty('session')
    expect(payload.days[0]).toHaveProperty('session')
  })

  it('el coach edita con su uid en updatedBy sin cambiar el ownerId', async () => {
    state.uid = 'coach'
    state.coach = { uid: 'coach', groupId: 'g', schemaVersion: 1 }
    await saveWeekDraft({ ...draftWithUndefinedSession(), ownerId: 'owner1' })
    const [, payload] = setDocMock.mock.calls[0] as [unknown, { ownerId: string; updatedBy: string }]
    expect(payload.ownerId).toBe('owner1')
    expect(payload.updatedBy).toBe('coach')
  })

  it('ignora un updatedBy heredado y escribe el uid autenticado', async () => {
    state.uid = 'coach'
    state.coach = { uid: 'coach', groupId: 'g', schemaVersion: 1 }
    await saveWeekDraft({ ...draftWithUndefinedSession(), updatedBy: 'otro-publicador' })
    const [, payload] = setDocMock.mock.calls[0] as [unknown, { updatedBy: string; ownerId: string }]
    expect(payload.updatedBy).toBe('coach')
    expect(payload.ownerId).toBe('owner1')
  })

  it('un atleta no edita el borrador', async () => {
    state.uid = 'athlete'
    await expect(saveWeekDraft(draftWithUndefinedSession())).rejects.toThrow(/staff/)
    expect(setDocMock).not.toHaveBeenCalled()
  })
})
