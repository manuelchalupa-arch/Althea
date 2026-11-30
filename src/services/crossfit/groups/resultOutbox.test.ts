import { beforeEach, describe, expect, it, vi } from 'vitest'

const mirror = vi.hoisted(() => ({ calls: [] as string[], fail: false }))
vi.mock('../cfStore', () => ({
  saveResult: vi.fn(async (row: { id: string }) => {
    if (mirror.fail) { throw new Error('Dexie lleno') }
    mirror.calls.push(row.id)
    return row
  }),
}))

import {
  MAX_BACKOFF_MS,
  MAX_OUTBOX_ENTRIES,
  adoptRemote,
  beginResolution,
  blockEntry,
  classifyError,
  detailFor,
  enqueueGroupResult,
  getEntry,
  isEditable,
  keepMine,
  listEntries,
  markConflict,
  markInflight,
  nextAttemptDelay,
  readIndex,
  recoverQueue,
  removeEntry,
  retryLater,
  writeMirror,
} from './resultOutbox'
import type { CfGroupResult, CfGroupResultDetail } from './resultTypes'

const uid = 'u1'
const rid = 'gr__g1__u1__2026-12-07__b-1-1000'
const remote = {
  revision: 3,
  updatedAt: '2026-12-07T11:00:00.000Z',
  operationId: 'op_remote123',
  scoreText: '8:00',
}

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
  snapshot: { dayDate: '2026-12-07', dayKind: 'session', sessionTitle: 'Sesión' },
  createdAt: '2026-12-07T10:00:00.000Z',
}

const enqueue = (baseRevision = 0, overrides: Partial<CfGroupResult> = {}) =>
  enqueueGroupResult({
    uid,
    payload: payload({ revision: baseRevision + 1, ...overrides }),
    detail,
    baseRevision,
    privateFields: { notes: 'molestia', rpe: 8 },
  })

beforeEach(() => {
  localStorage.clear()
  mirror.calls.length = 0
  mirror.fail = false
})

describe('formato versionado, índice y topes', () => {
  it('crea una entrada con operationId propio y reconstruye el índice', () => {
    const entry = enqueue()
    expect(entry.v).toBe(1)
    expect(entry.operationId).toMatch(/^op_/)
    expect(entry.payload.operationId).toBe(entry.operationId)
    expect(readIndex(uid)).toEqual([rid])
    localStorage.removeItem(`althea:cfGroupOutbox:v1:${uid}:index`)
    expect(readIndex(uid)).toEqual([rid])
  })

  it('guarda privados separados del payload compartido', () => {
    enqueue()
    expect(localStorage.getItem(`althea:cfGroupPrivate:v1:${uid}:${rid}`)).toContain('molestia')
    expect(JSON.stringify(getEntry(uid, rid)?.payload)).not.toContain('molestia')
    expect(JSON.stringify(getEntry(uid, rid)?.payload)).not.toContain('rpe')
  })

  it('una versión desconocida queda blocked y no se borra', () => {
    const key = `althea:cfGroupOutbox:v1:${uid}:${rid}`
    localStorage.setItem(key, JSON.stringify({ v: 99, uid, resultId: rid }))
    expect(getEntry(uid, rid)?.state).toBe('blocked')
    expect(localStorage.getItem(key)).toBeTruthy()
  })

  it('rechaza el guardado nuevo al llegar al tope sin descartar entradas', () => {
    for (let i = 0; i < MAX_OUTBOX_ENTRIES; i++) {
      enqueueGroupResult({
        uid,
        payload: payload({ resultId: `gr__g1__u1__2026-12-07__b-${i}`, blockId: `b-${i}`, revision: 1 }),
        detail: { ...detail, resultId: `gr__g1__u1__2026-12-07__b-${i}`, blockId: `b-${i}` },
        baseRevision: 0,
      })
    }
    expect(() => enqueue()).toThrow(/límite/)
    expect(listEntries(uid)).toHaveLength(MAX_OUTBOX_ENTRIES)
  })

  it('el detalle enviado sale de la entrada congelada', () => {
    const entry = enqueue()
    expect(detailFor(entry).snapshot).toEqual(detail.snapshot)
  })
})

describe('reintentos y clasificación de errores', () => {
  it('inflight vuelve a pending al arrancar; conflict se conserva', () => {
    enqueue()
    markInflight(uid, rid)
    expect(recoverQueue(uid)[0].state).toBe('pending')
    markConflict(uid, rid, remote, { ...payload(), ...remote } as CfGroupResult)
    expect(recoverQueue(uid)[0].state).toBe('conflict')
  })

  it('permission-denied bloquea sin borrar; unauth mantiene pending', () => {
    enqueue()
    retryLater(uid, rid, { code: 'permission-denied', message: 'no' })
    expect(getEntry(uid, rid)?.state).toBe('blocked')
    expect(getEntry(uid, rid)?.lastError?.code).toBe('permission-denied')
    removeEntry(uid, rid)
    enqueue()
    retryLater(uid, rid, { code: 'unauthenticated', message: 'sesión' })
    expect(getEntry(uid, rid)?.state).toBe('pending')
    expect(classifyError({ code: 'unauthenticated' })).toBe('session')
  })

  it('backoff 2/4/8… con tope de 5 minutos', () => {
    expect([nextAttemptDelay(1), nextAttemptDelay(2), nextAttemptDelay(3)])
      .toEqual([2000, 4000, 8000])
    expect(nextAttemptDelay(30)).toBe(MAX_BACKOFF_MS)
    expect(classifyError({ code: 'resource-exhausted' })).toBe('long-transient')
  })

  it('un reintento conserva operationId y payload byte a byte', () => {
    const before = enqueue()
    const frozen = JSON.stringify(before.payload)
    retryLater(uid, rid, { code: 'unavailable', message: 'red' })
    const after = getEntry(uid, rid)!
    expect(after.operationId).toBe(before.operationId)
    expect(JSON.stringify(after.payload)).toBe(frozen)
    expect(after.attempts).toBe(1)
  })
})

describe('conflicto congelado y resolución segura', () => {
  it('bloquea la edición y rechaza reemplazar el payload durante el conflicto', () => {
    const before = enqueue()
    const frozen = JSON.stringify(before.payload)
    markConflict(uid, rid, remote, { ...payload(), ...remote } as CfGroupResult)
    expect(isEditable(getEntry(uid, rid))).toBe(false)
    expect(() => enqueue()).toThrow(/pendiente/)
    expect(JSON.stringify(getEntry(uid, rid)?.payload)).toBe(frozen)
  })

  it('«Conservar el mío» crea nuevo operationId con baseRevision remota', () => {
    const before = enqueue()
    markConflict(uid, rid, remote, { ...payload(), ...remote } as CfGroupResult)
    const next = keepMine(uid, rid, remote)!
    expect(next.operationId).not.toBe(before.operationId)
    expect(next.baseRevision).toBe(remote.revision)
    expect(next.revision).toBe(remote.revision + 1)
    expect(next.payload.operationId).toBe(next.operationId)
    expect(next.payload.revision).toBe(remote.revision + 1)
    expect(next.payload.scoreText).toBe(before.payload.scoreText)
    expect(listEntries(uid)).toHaveLength(1)
  })

  it('conflicto en cadena: misma versión local, nueva remota, sin segunda entrada', () => {
    const before = enqueue()
    markConflict(uid, rid, remote, { ...payload(), ...remote } as CfGroupResult)
    const mine = keepMine(uid, rid, remote)!
    const later = { revision: 9, updatedAt: '2026-12-07T12:00:00.000Z' }
    markConflict(uid, rid, later, { ...payload(), ...later } as CfGroupResult)
    const after = getEntry(uid, rid)!
    expect(after.conflict?.remoteRevision).toBe(9)
    expect(after.payload.scoreText).toBe(before.payload.scoreText)
    expect(after.payload.operationId).toBe(mine.operationId)
    expect(after.operationId).toBe(mine.operationId)
    expect(listEntries(uid)).toHaveLength(1)
  })

  it('«Conservar el remoto» escribe el espejo antes de borrar la entrada', async () => {
    enqueue()
    markConflict(uid, rid, remote, { ...payload(), ...remote } as CfGroupResult)
    expect(await adoptRemote(uid, rid, { ...payload(), ...remote } as CfGroupResult)).toBe(true)
    expect(mirror.calls).toContain(rid)
    expect(getEntry(uid, rid)).toBeNull()
  })

  it('si el espejo falla, la entrada sigue en conflicto', async () => {
    enqueue()
    markConflict(uid, rid, remote, { ...payload(), ...remote } as CfGroupResult)
    mirror.fail = true
    expect(await adoptRemote(uid, rid, { ...payload(), ...remote } as CfGroupResult)).toBe(false)
    expect(getEntry(uid, rid)?.state).toBe('conflict')
    expect(mirror.calls).toHaveLength(0)
  })

  it('integrity-mismatch bloquea sin confirmar ni reescribir', () => {
    enqueue()
    blockEntry(uid, rid, { code: 'integrity-mismatch' })
    expect(getEntry(uid, rid)?.state).toBe('blocked')
    expect(isEditable(getEntry(uid, rid))).toBe(false)
    expect(getEntry(uid, rid)?.lastError?.message).toMatch(/identificador/)
    retryLater(uid, rid, { code: 'integrity-mismatch' })
    expect(getEntry(uid, rid)?.state).toBe('blocked')
  })

  it('resolving a medias vuelve a conflict sin borrar', () => {
    enqueue()
    markConflict(uid, rid, remote, { ...payload(), ...remote } as CfGroupResult)
    beginResolution(uid, rid)
    expect(recoverQueue(uid)[0].state).toBe('conflict')
  })
})

describe('espejo y sesión sin WOD', () => {
  it('session no crea fila en cfResults', async () => {
    const sessionRid = 'gr__g1__u1__2026-12-07__session'
    enqueueGroupResult({
      uid,
      payload: payload({
        resultId: sessionRid, blockId: 'session', resultType: 'session', format: 'none',
        wodName: '', scoreText: 'Sesión completada', revision: 1,
        timeSec: undefined, rounds: undefined, reps: undefined,
      }),
      detail: { ...detail, resultId: sessionRid, blockId: 'session' },
      baseRevision: 0,
    })
    expect(await writeMirror(getEntry(uid, sessionRid)!)).toBeNull()
    expect(mirror.calls).toHaveLength(0)
  })
})
