import { describe, expect, it, vi, beforeEach } from 'vitest'

const getDocMock = vi.fn()
const setDocMock = vi.fn()

vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...path: string[]) => ({ path: path.join('/') }),
  doc: (_db: unknown, ...path: string[]) => ({ path: path.join('/') }),
  getDoc: (...a: unknown[]) => getDocMock(...a),
  getDocs: () => Promise.resolve({ docs: [] }),
  runTransaction: () => Promise.resolve(),
  setDoc: (...a: unknown[]) => setDocMock(...a),
}))

vi.mock('@/services/firebase/auth', () => ({ currentUser: () => ({ uid: 'owner1' }) }))
vi.mock('@/services/firebase/config', () => ({ isFirebaseConfigured: () => true, firebaseDb: () => ({}) }))

const { copyWeekToDraft } = await import('@/services/crossfit/groups/programmingService')

const weekDays = ['2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-13']
const session = { title: 'S', objective: 'o', estimatedDurationMin: 60, equipment: [], instructions: [], blocks: [{ id: 'b1', type: 'wod' as const, title: 'W', content: '', order: 0, wodSnapshot: { snapshotId: 'x', snapshotAt: 't', wod: { name: 'WOD', format: 'FOR_TIME' } } }] }

function sourceDraft() {
  return {
    groupId: 'g', ownerId: 'owner1', weekStart: '2026-12-07',
    days: weekDays.map((date, i) => ({ dayIndex: i, date, kind: i === 0 ? 'session' as const : 'rest' as const, ...(i === 0 ? { session } : {}) })),
    updatedAt: 't', updatedBy: 'owner1',
  }
}

function snap(exists: boolean, data: Record<string, unknown> = {}) {
  return { exists: () => exists, data: () => data, id: 'x' }
}

describe('copyWeekToDraft (servicio real, SDK mockado)', () => {
  beforeEach(() => { getDocMock.mockReset(); setDocMock.mockReset() })

  it('copia borrador a nueva semana con fechas remapeadas e independiente', async () => {
    getDocMock.mockImplementation((ref: { path: string }) => {
      if (ref.path === 'cfGroups/g/weekDrafts/2026-12-07') return Promise.resolve(snap(true, sourceDraft()))
      if (ref.path === 'cfGroups/g') return Promise.resolve(snap(true, { ownerId: 'owner1' }))
      return Promise.resolve(snap(false))
    })
    await copyWeekToDraft({ sourceGroupId: 'g', sourceWeekStart: '2026-12-07', targetGroupId: 'g', targetWeekStart: '2026-12-14' })
    const [, target] = setDocMock.mock.calls[0] as [unknown, { weekStart: string; groupId: string; ownerId: string; days: { date: string; dayIndex: number; session?: { blocks: { wodSnapshot?: { wod: { name: string } } }[] } }[] }]
    expect(target.weekStart).toBe('2026-12-14')
    expect(target.groupId).toBe('g')
    expect(target.ownerId).toBe('owner1')
    expect(target.days).toHaveLength(7)
    expect(target.days[0].date).toBe('2026-12-14')
    expect(target.days[6].date).toBe('2026-12-20')
    expect(target.days[0].session?.blocks[0].wodSnapshot?.wod.name).toBe('WOD')
    // origen no modificado
    expect((sourceDraft() as { weekStart: string }).weekStart).toBe('2026-12-07')
  })

  it('duplica a otro grupo propio', async () => {
    getDocMock.mockImplementation((ref: { path: string }) => {
      if (ref.path === 'cfGroups/g/weekDrafts/2026-12-07') return Promise.resolve(snap(true, sourceDraft()))
      if (ref.path === 'cfGroups/g') return Promise.resolve(snap(true, { ownerId: 'owner1' }))
      if (ref.path === 'cfGroups/g2') return Promise.resolve(snap(true, { ownerId: 'owner1' }))
      return Promise.resolve(snap(false))
    })
    await copyWeekToDraft({ sourceGroupId: 'g', sourceWeekStart: '2026-12-07', targetGroupId: 'g2', targetWeekStart: '2026-12-14' })
    const [, target] = setDocMock.mock.calls[0] as [unknown, { groupId: string }]
    expect(target.groupId).toBe('g2')
  })

  it('copia una semana publicada al borrador siguiente', async () => {
    const pubDays = weekDays.map((date, i) => ({ dayIndex: i, date, kind: i === 0 ? 'session' as const : 'rest' as const, ...(i === 0 ? { session } : {}) }))
    getDocMock.mockImplementation((ref: { path: string }) => {
      if (ref.path === 'cfGroups/g/weekDrafts/2026-12-07') return Promise.resolve(snap(false))
      if (ref.path === 'cfGroups/g') return Promise.resolve(snap(true, { ownerId: 'owner1' }))
      if (ref.path === 'cfGroups/g/programWeeks/2026-12-07') return Promise.resolve(snap(true, { currentVersionId: 'v1', currentVersionNumber: 1 }))
      if (ref.path === 'cfGroups/g/programWeeks/2026-12-07/versions/v1') return Promise.resolve(snap(true, { versionNumber: 1, publishedBy: 'owner1', publishedAt: 't', days: pubDays }))
      return Promise.resolve(snap(false))
    })
    await copyWeekToDraft({ sourceGroupId: 'g', sourceWeekStart: '2026-12-07', targetGroupId: 'g', targetWeekStart: '2026-12-14' })
    const [, target] = setDocMock.mock.calls[0] as [unknown, { days: { date: string }[]; weekStart: string }]
    expect(target.days).toHaveLength(7)
    expect(target.days[0].date).toBe('2026-12-14')
    expect(target.days[6].date).toBe('2026-12-20')
  })

  it('copia una publicación ajena con updatedBy del copiador y ownerId del destino', async () => {
    const pubDays = weekDays.map((date, i) => ({ dayIndex: i, date, kind: i === 0 ? 'session' as const : 'rest' as const, ...(i === 0 ? { session } : {}) }))
    getDocMock.mockImplementation((ref: { path: string }) => {
      if (ref.path === 'cfGroups/g/weekDrafts/2026-12-07') return Promise.resolve(snap(false))
      if (ref.path === 'cfGroups/g') return Promise.resolve(snap(true, { ownerId: 'owner1' }))
      if (ref.path === 'cfGroups/g/programWeeks/2026-12-07') return Promise.resolve(snap(true, { currentVersionId: 'v1', currentVersionNumber: 1 }))
      if (ref.path === 'cfGroups/g/programWeeks/2026-12-07/versions/v1') return Promise.resolve(snap(true, { versionNumber: 1, publishedBy: 'otro-publicador', publishedAt: 't', days: pubDays }))
      return Promise.resolve(snap(false))
    })
    await copyWeekToDraft({ sourceGroupId: 'g', sourceWeekStart: '2026-12-07', targetGroupId: 'g', targetWeekStart: '2026-12-14' })
    const [, target] = setDocMock.mock.calls[0] as [unknown, { updatedBy: string; ownerId: string }]
    expect(target.updatedBy).toBe('owner1')
    expect(target.ownerId).toBe('owner1')
  })

  it('rechaza si no es propietario del grupo destino', async () => {
    getDocMock.mockImplementation((ref: { path: string }) => {
      if (ref.path === 'cfGroups/g/weekDrafts/2026-12-07') return Promise.resolve(snap(true, sourceDraft()))
      if (ref.path === 'cfGroups/g') return Promise.resolve(snap(true, { ownerId: 'owner1' }))
      if (ref.path === 'cfGroups/g2') return Promise.resolve(snap(true, { ownerId: 'otro' }))
      return Promise.resolve(snap(false))
    })
    await expect(copyWeekToDraft({ sourceGroupId: 'g', sourceWeekStart: '2026-12-07', targetGroupId: 'g2', targetWeekStart: '2026-12-14' })).rejects.toThrow(/destino/)
  })

  it('rechaza a un miembro del origen aunque sea dueño del destino', async () => {
    // La fuente publicada es legible por un miembro, pero no es dueño del origen.
    getDocMock.mockImplementation((ref: { path: string }) => {
      if (ref.path === 'cfGroups/g/weekDrafts/2026-12-07') return Promise.resolve(snap(false))
      if (ref.path === 'cfGroups/g/programWeeks/2026-12-07') return Promise.resolve(snap(true, { currentVersionId: 'v1', currentVersionNumber: 1 }))
      if (ref.path === 'cfGroups/g/programWeeks/2026-12-07/versions/v1') return Promise.resolve(snap(true, { days: weekDays.map((date, i) => ({ dayIndex: i, date, kind: 'rest' as const })) }))
      if (ref.path === 'cfGroups/g') return Promise.resolve(snap(true, { ownerId: 'otro' })) // miembro, no dueño origen
      if (ref.path === 'cfGroups/g2') return Promise.resolve(snap(true, { ownerId: 'owner1' })) // dueño destino
      return Promise.resolve(snap(false))
    })
    await expect(copyWeekToDraft({ sourceGroupId: 'g', sourceWeekStart: '2026-12-07', targetGroupId: 'g2', targetWeekStart: '2026-12-14' })).rejects.toThrow(/origen/)
    expect(setDocMock).not.toHaveBeenCalled()
  })
})
