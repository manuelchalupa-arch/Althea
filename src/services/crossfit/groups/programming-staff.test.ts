import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  uid: { value: 'owner1' },
  txSet: vi.fn(),
}))

vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...parts: string[]) => ({ path: parts.join('/') }),
  doc: (ref: { path?: string }, ...parts: string[]) =>
    ({ path: [ref?.path, ...parts].filter(Boolean).join('/') }),
  getDoc: (ref: { path: string }) => {
    if (ref.path === 'cfGroups/g1') {
      return Promise.resolve({ exists: () => true, data: () => ({ ownerId: 'owner1', memberIds: ['owner1', 'coach'] }) })
    }
    if (ref.path === 'cfGroups/g1/coaches/coach') {
      return Promise.resolve({ exists: () => mocks.uid.value === 'coach', data: () => ({ uid: 'coach', groupId: 'g1', schemaVersion: 1 }) })
    }
    if (ref.path === 'cfGroups/g1/programWeeks/2026-12-07') {
      return Promise.resolve({ exists: () => true, data: () => ({ weekStart: week, currentVersionId: 'v1', currentVersionNumber: 1, publishedBy: mocks.uid.value, publishedAt: 't' }) })
    }
    if (ref.path === 'cfGroups/g1/programWeeks/2026-12-07/versions/v1') {
      return Promise.resolve({ exists: () => true, data: () => ({ groupId: 'g1', weekStart: week, versionId: 'v1', versionNumber: 1, publishedBy: mocks.uid.value, publishedAt: 't', days }) })
    }
    return Promise.resolve({ exists: () => false, data: () => ({}) })
  },
  getDocs: () => Promise.resolve({ docs: [] }),
  runTransaction: (_db: unknown, fn: (tx: { get: unknown; set: unknown }) => unknown) =>
    fn({ get: (ref: { path: string }) => {
      if (ref.path === 'cfGroups/g1') {
        return Promise.resolve({ exists: () => true, data: () => ({ ownerId: 'owner1' }) })
      }
      if (ref.path === 'cfGroups/g1/weekDrafts/2026-12-07') {
        return Promise.resolve({ exists: () => true, data: () => draft() })
      }
      return Promise.resolve({ exists: () => false, data: () => ({}) })
    }, set: mocks.txSet }),
  setDoc: vi.fn(),
}))

vi.mock('@/services/firebase/auth', () => ({ currentUser: () => ({ uid: mocks.uid.value }) }))
vi.mock('@/services/firebase/config', () => ({ isFirebaseConfigured: () => true, firebaseDb: () => ({}) }))

const { publishWeekDraft } = await import('@/services/crossfit/groups/programmingService')
const { weekDays } = await import('@/services/crossfit/groups/programmingDates')

const week = '2026-12-07'
const days = weekDays(week).map((date, i) => ({ dayIndex: i, date, kind: 'rest' as const }))
const draft = () => ({
  groupId: 'g1', ownerId: 'owner1', weekStart: week, days,
  updatedAt: 't', updatedBy: 'owner1',
})

beforeEach(() => {
  mocks.uid.value = 'owner1'
  mocks.txSet.mockReset()
  mocks.txSet.mockImplementation((ref: { path: string }, payload: Record<string, unknown>) => {
    if (ref.path.includes('/versions/')) {
      return { exists: () => true, data: () => ({ ...payload, versionId: 'v1', days }) }
    }
    return undefined
  })
})

describe('publishWeekDraft — autor real', () => {
  it('el coach publica con publishedBy = su uid y conserva el ownerId del grupo', async () => {
    mocks.uid.value = 'coach'
    // La lectura posterior de getPublishedWeek se sirve de lo escrito.
    mocks.txSet.mockImplementation((ref: { path: string }, payload: Record<string, unknown>) => {
      if (ref.path.includes('/versions/')) {
        return { exists: () => true, data: () => ({ ...payload, versionId: 'v1', days }) }
      }
      return undefined
    })
    await publishWeekDraft('g1', week)
    expect(mocks.txSet).toHaveBeenCalledTimes(2)
    const version = mocks.txSet.mock.calls[0][1] as Record<string, unknown>
    const pointer = mocks.txSet.mock.calls[1][1] as Record<string, unknown>
    expect(version.publishedBy).toBe('coach')
    expect(pointer.publishedBy).toBe('coach')
    expect(draft().ownerId).toBe('owner1')
  })

  it('un atleta no publica', async () => {
    mocks.uid.value = 'athlete'
    await expect(publishWeekDraft('g1', week)).rejects.toThrow(/staff/)
    expect(mocks.txSet).not.toHaveBeenCalled()
  })
})
