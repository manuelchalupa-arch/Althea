import { describe, expect, it } from 'vitest'
import { buildCorrection, buildNewResult, buildResultDetail, executionSnapshot } from './resultBuilder'
import { buildResultPayload } from './resultPayload'
import type { CfGroupProgramDay } from './programmingTypes'
import type { CfGroupResult } from './resultTypes'

const day: CfGroupProgramDay = {
  dayIndex: 0, date: '2026-12-07', kind: 'session',
  session: { title: 'Sesión', objective: 'Objetivo', estimatedDurationMin: 60, equipment: [], instructions: [], blocks: [] },
}

const base = {
  uid: 'u1', groupId: 'g1', weekStart: '2026-12-07', dayIndex: 0,
  versionId: 'v1', versionNumber: 1, snapshot: executionSnapshot(day, null),
  status: 'completed' as const, level: 'rx' as const,
  scoreText: '7:32', timeSec: 452, now: '2026-12-07T10:00:00.000Z',
}

describe('constructor de resultados grupales', () => {
  it('una sesión sin WOD usa bloque y formato session, sin métricas', () => {
    const result = buildNewResult({
      ...base, blockId: 'session', resultType: 'session', wodName: '',
      format: 'none', scoreText: 'Sesión completada', timeSec: undefined,
    })
    const payload = buildResultPayload({ ...result, operationId: 'op_test1234' })
    expect(payload.blockId).toBe('session')
    expect(payload.format).toBe('none')
    expect('timeSec' in payload).toBe(false)
    expect(result.resultId).toBe('gr__g1__u1__2026-12-07__session')
  })

  it('un WOD conserva el bloque y la fecha derivada de la programación', () => {
    const block = { id: 'b-1-1000', type: 'wod' as const, title: 'WOD', content: '', order: 0 }
    const result = buildNewResult({
      ...base, blockId: block.id, resultType: 'wod', wodName: 'WOD', format: 'FOR_TIME',
      snapshot: executionSnapshot(day, block),
    })
    expect(result.programDate).toBe('2026-12-07')
    expect(buildResultPayload({ ...result, operationId: 'op_test1234' }).blockId).toBe('b-1-1000')
  })

  it('una corrección mantiene identidad, versión y createdAt', () => {
    const remote = buildNewResult({
      ...base, blockId: 'b-1-1000', resultType: 'wod', wodName: 'WOD', format: 'FOR_TIME',
    })
    const next = buildCorrection(remote, {
      status: 'partial', level: 'scaled', scoreText: '8:10', timeSec: 490,
    }, '2026-12-07T11:00:00.000Z')
    expect(next.resultId).toBe(remote.resultId)
    expect(next.versionId).toBe('v1')
    expect(next.createdAt).toBe(remote.createdAt)
    expect(next.revision).toBe(2)
    expect(next.operationId).toBe('')
    expect(buildResultPayload({ ...next, operationId: 'op_test1234' }).scoreText).toBe('8:10')
  })

  it('el snapshot del detalle sale de la ejecución fijada, no de la versión vigente', () => {
    const result = buildNewResult({
      ...base, blockId: 'session', resultType: 'session', wodName: '', format: 'none',
      scoreText: 'Sesión completada', timeSec: undefined,
    })
    const detail = buildResultDetail({ result, snapshot: base.snapshot })
    expect(detail.snapshot).toEqual(base.snapshot)
    expect(detail.versionId).toBe('v1')
  })

  it('un score vacío se rechaza antes de encolar', () => {
    const result: CfGroupResult = buildNewResult({
      ...base, blockId: 'b-1-1000', resultType: 'wod', wodName: 'WOD', format: 'FOR_TIME', scoreText: '',
    })
    expect(() => buildResultPayload({ ...result, operationId: 'op_test1234' })).toThrow(/scoreText/)
  })
})
