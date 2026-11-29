import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  calls: [] as string[],
  save: vi.fn(async (_input: unknown): Promise<unknown> => ({})),
  mirrorFail: false,
}))

vi.mock('../cfStore', () => ({
  saveResult: vi.fn(async (row: { id: string }) => {
    if (mocks.mirrorFail) { throw new Error('Dexie lleno') }
    mocks.calls.push(`mirror:${row.id}`)
    return row
  }),
}))

vi.mock('./resultsService', () => ({
  saveGroupResult: vi.fn(async (input: { payload: { operationId: string } }) => {
    mocks.calls.push(`firestore:${input.payload.operationId}`)
    return mocks.save(input)
  }),
}))

import {
  deliverEntry,
  flushGroupOutbox,
  queueGroupResult,
  resolveKeepMine,
  resolveKeepRemote,
  retryBlockedResult,
} from './groupResultFlow'
import { enqueueGroupResult, getEntry, markInflight } from './resultOutbox'
import type { CfGroupResult, CfGroupResultDetail } from './resultTypes'

const uid = 'u1'
const rid = 'gr__g1__u1__2026-12-07__b-1-1000'
const payload = (overrides: Partial<CfGroupResult> = {}): CfGroupResult => ({
  resultId: rid, groupId: 'g1', athleteId: uid, weekStart: '2026-12-07',
  programDate: '2026-12-07', dayIndex: 0, versionId: 'v1', versionNumber: 1,
  blockId: 'b-1-1000', resultType: 'wod', wodName: 'WOD', format: 'FOR_TIME',
  status: 'completed', level: 'rx', scoreText: '7:32', timeSec: 452,
  createdAt: '2026-12-07T10:00:00.000Z', updatedAt: '2026-12-07T10:00:00.000Z',
  revision: 1, operationId: '', schemaVersion: 1,
  ...overrides,
})
const detail: CfGroupResultDetail = {
  resultId: rid, groupId: 'g1', athleteId: uid, programDate: '2026-12-07',
  blockId: 'b-1-1000', versionId: 'v1', versionNumber: 1,
  snapshot: { dayDate: '2026-12-07', dayKind: 'session' },
  createdAt: '2026-12-07T10:00:00.000Z',
}
const input = () => ({ uid, payload: payload(), detail, privateFields: { notes: 'privado' }, baseRevision: 0 })
const remote = (revision = 2): CfGroupResult => payload({
  revision, operationId: 'op_remote123', scoreText: '8:10',
  updatedAt: '2026-12-07T11:00:00.000Z',
})

beforeEach(() => {
  localStorage.clear()
  mocks.calls.length = 0
  mocks.mirrorFail = false
  vi.mocked(mocks.save).mockReset()
})

describe('operación lógica de resultado grupal', () => {
  it('escribe outbox, espejo y Firestore en ese orden, y retira la cola al confirmar', async () => {
    vi.mocked(mocks.save).mockResolvedValue({ status: 'applied', revision: 1, operationId: 'op_local' })
    const entry = await queueGroupResult(input())
    expect(mocks.calls[0]).toBe(`mirror:${rid}`)
    expect(mocks.calls[1]).toMatch(/^firestore:op_/)
    expect(entry.payload.operationId).toBe(entry.operationId)
    expect(getEntry(uid, rid)).toBeNull()
    expect(mocks.calls).toHaveLength(2)
  })

  it('un reenvío ya aplicado confirma sin subir la revisión', async () => {
    vi.mocked(mocks.save).mockResolvedValue({ status: 'already-applied', revision: 1, operationId: 'op_local' })
    await queueGroupResult(input())
    expect(getEntry(uid, rid)).toBeNull()
    expect(mocks.save).toHaveBeenCalledTimes(1)
  })

  it('un conflicto congela el payload y conserva la versión remota', async () => {
    vi.mocked(mocks.save).mockResolvedValue({ status: 'conflict', remote: remote(3) })
    const entry = await queueGroupResult(input())
    expect(entry?.state).toBe('conflict')
    expect(entry?.conflict?.remoteRevision).toBe(3)
    expect(entry?.payload.scoreText).toBe('7:32')
    expect(getEntry(uid, rid)).not.toBeNull()
  })

  it('integrity-mismatch bloquea sin reenviar ni borrar', async () => {
    vi.mocked(mocks.save).mockResolvedValue({ status: 'integrity-mismatch', remote: remote() })
    const entry = await queueGroupResult(input())
    expect(entry?.state).toBe('blocked')
    expect(entry?.lastError?.code).toBe('integrity-mismatch')
    await flushGroupOutbox(uid)
    expect(mocks.save).toHaveBeenCalledTimes(1)
  })

  it('un error transitorio mantiene la entrada con el mismo operationId', async () => {
    vi.mocked(mocks.save).mockRejectedValue({ code: 'unavailable', message: 'sin red' })
    const entry = await queueGroupResult(input())
    expect(entry?.state).toBe('pending')
    expect(entry?.attempts).toBe(1)
    expect(getEntry(uid, rid)?.operationId).toBe(entry?.operationId)
  })

  it('al arrancar recupera inflight y lo reenvía con el mismo operationId', async () => {
    vi.mocked(mocks.save).mockResolvedValue({ status: 'applied', revision: 1, operationId: 'op_local' })
    const queued = enqueueGroupResult(input())
    markInflight(uid, rid)
    mocks.calls.length = 0
    vi.mocked(mocks.save).mockClear()
    await flushGroupOutbox(uid)
    expect(getEntry(uid, rid)).toBeNull()
    expect(mocks.save).toHaveBeenCalledTimes(1)
    const sent = vi.mocked(mocks.save).mock.calls[0][0] as { payload: CfGroupResult }
    expect(sent.payload.operationId).toBe(queued.operationId)
  })

  it('«Conservar el mío» genera nueva operación y usa la revisión remota', async () => {
    vi.mocked(mocks.save)
      .mockResolvedValueOnce({ status: 'conflict', remote: remote(3) })
      .mockResolvedValueOnce({ status: 'applied', revision: 4, operationId: 'op_mine' })
    const conflicted = await queueGroupResult(input())
    const before = conflicted!.operationId
    const mine = await resolveKeepMine(uid, rid)
    expect(mine).toBeNull()
    expect(mocks.save).toHaveBeenCalledTimes(2)
    const sent = vi.mocked(mocks.save).mock.calls[1][0] as { payload: CfGroupResult; baseRevision: number }
    expect(sent.baseRevision).toBe(3)
    expect(sent.payload.operationId).not.toBe(before)
    expect(sent.payload.scoreText).toBe('7:32')
  })

  it('«Conservar el remoto» escribe el espejo antes de retirar la entrada', async () => {
    vi.mocked(mocks.save).mockResolvedValue({ status: 'conflict', remote: remote(3) })
    await queueGroupResult(input())
    mocks.calls.length = 0
    expect(await resolveKeepRemote(uid, rid)).toBe(true)
    expect(mocks.calls[0]).toBe(`mirror:${rid}`)
    expect(getEntry(uid, rid)).toBeNull()
  })

  it('un bloqueo por permisos se reintenta solo a pedido', async () => {
    vi.mocked(mocks.save)
      .mockRejectedValueOnce({ code: 'permission-denied', message: 'no' })
      .mockResolvedValueOnce({ status: 'applied', revision: 1, operationId: 'op_local' })
    const blocked = await queueGroupResult(input())
    expect(blocked?.state).toBe('blocked')
    await flushGroupOutbox(uid)
    expect(mocks.save).toHaveBeenCalledTimes(1)
    expect(await retryBlockedResult(uid, rid)).toBeNull()
    expect(mocks.save).toHaveBeenCalledTimes(2)
  })

  it('si Dexie falla, Firestore se escribe igual y la cola sigue hasta reconciliar', async () => {
    mocks.mirrorFail = true
    vi.mocked(mocks.save).mockResolvedValue({ status: 'applied', revision: 1, operationId: 'op_local' })
    const pending = await queueGroupResult(input())
    expect(pending?.state).toBe('pending')
    expect(mocks.calls.filter((c) => c.startsWith('firestore:'))).toHaveLength(1)
    mocks.mirrorFail = false
    const entry = getEntry(uid, rid)!
    expect(await deliverEntry(entry)).toBeNull()
    expect(mocks.calls.filter((c) => c.startsWith('mirror:'))).toHaveLength(1)
  })
})
