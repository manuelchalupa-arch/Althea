import { beforeEach, describe, expect, it } from 'vitest'
import { getWeekCache, listWeekCache, pruneWeekCache, saveWeekCache } from './weekCache'
import { clearExecution, executionMatches, getExecution, pinExecution } from './executionPin'
import type { CfGroupWeekPointer, CfGroupWeekVersion } from './programmingTypes'

const pointer = (weekStart: string, versionId = 'v1', versionNumber = 1): CfGroupWeekPointer => ({
  weekStart, currentVersionId: versionId, currentVersionNumber: versionNumber,
  publishedAt: '2026-12-07T09:00:00.000Z', publishedBy: 'owner',
})
const version = (groupId: string, weekStart: string, versionId = 'v1', versionNumber = 1): CfGroupWeekVersion => ({
  groupId, weekStart, versionId, versionNumber,
  publishedAt: '2026-12-07T09:00:00.000Z', publishedBy: 'owner', days: [],
})

beforeEach(() => localStorage.clear())

describe('caché semanal', () => {
  it('guarda y lee solo el puntero y la versión vigente del uid', () => {
    saveWeekCache('u1', pointer('2026-12-07'), version('g1', '2026-12-07'))
    expect(getWeekCache('u1', 'g1', '2026-12-07')?.version.versionId).toBe('v1')
    expect(getWeekCache('u2', 'g1', '2026-12-07')).toBeNull()
    expect(getWeekCache('u1', 'g2', '2026-12-07')).toBeNull()
  })

  it('rechaza puntero y versión que no coinciden; no cachea borradores', () => {
    expect(() => saveWeekCache('u1', pointer('2026-12-07'), version('g1', '2026-12-08'))).toThrow()
    expect(() => saveWeekCache('u1', pointer('2026-12-07'), version('g1', '2026-12-07', 'v2', 2))).toThrow()
    expect(listWeekCache('u1').some((row) => 'days' in row.version === false)).toBe(false)
  })

  it('poda por uid sin tocar otras semanas ni otros uid', () => {
    saveWeekCache('u1', pointer('2026-12-07'), version('g1', '2026-12-07'))
    saveWeekCache('u1', pointer('2026-12-14'), version('g1', '2026-12-14'))
    saveWeekCache('u2', pointer('2026-12-07'), version('g1', '2026-12-07'))
    expect(pruneWeekCache('u1', [{ groupId: 'g1', weekStart: '2026-12-07' }])).toBe(1)
    expect(getWeekCache('u1', 'g1', '2026-12-14')).toBeNull()
    expect(getWeekCache('u2', 'g1', '2026-12-07')).not.toBeNull()
  })
})

describe('ejecución fijada', () => {
  const pin = {
    uid: 'u1', groupId: 'g1', weekStart: '2026-12-07', dayIndex: 0,
    programDate: '2026-12-07', versionId: 'v1', versionNumber: 1, blockId: 'b-1-1000',
    snapshot: { dayDate: '2026-12-07', dayKind: 'session' as const },
    startedAt: '2026-12-07T10:00:00.000Z',
  }

  it('restaura día, bloque, versión y snapshot tras recargar', () => {
    pinExecution(pin)
    const restored = getExecution('u1')
    expect(restored?.snapshot).toEqual(pin.snapshot)
    expect(executionMatches(restored, {
      groupId: 'g1', programDate: '2026-12-07', blockId: 'b-1-1000', versionId: 'v1',
    })).toBe(true)
    expect(getExecution('u2')).toBeNull()
  })

  it('una publicación nueva no cambia la ejecución fijada', () => {
    pinExecution(pin)
    expect(executionMatches(getExecution('u1'), {
      groupId: 'g1', programDate: '2026-12-07', blockId: 'b-1-1000', versionId: 'v2',
    })).toBe(false)
  })

  it('rechaza un snapshot de otro día y se limpia al confirmar', () => {
    expect(() => pinExecution({ ...pin, snapshot: { dayDate: '2026-12-08', dayKind: 'session' } })).toThrow()
    pinExecution(pin)
    clearExecution('u1')
    expect(getExecution('u1')).toBeNull()
  })
})
