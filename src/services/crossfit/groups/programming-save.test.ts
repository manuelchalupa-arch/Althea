import { describe, expect, it, vi, beforeEach } from 'vitest'

const setDocMock = vi.fn()

vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...path: string[]) => ({ path: path.join('/') }),
  doc: (_db: unknown, ...path: string[]) => ({ path: path.join('/') }),
  getDoc: () => Promise.resolve({ exists: () => false, data: () => ({}), id: 'x' }),
  getDocs: () => Promise.resolve({ docs: [] }),
  runTransaction: () => Promise.resolve(),
  setDoc: (...a: unknown[]) => setDocMock(...a),
}))

vi.mock('@/services/firebase/auth', () => ({ currentUser: () => ({ uid: 'owner1' }) }))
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
  beforeEach(() => setDocMock.mockReset())

  it('omite session undefined de los días sin sesión', async () => {
    await saveWeekDraft(draftWithUndefinedSession())
    const [, payload] = setDocMock.mock.calls[0] as [unknown, { days: Record<string, unknown>[] }]
    expect(hasUndefined(payload)).toBe(false)
    expect(payload.days[1]).not.toHaveProperty('session')
    expect(payload.days[0]).toHaveProperty('session')
  })
})
