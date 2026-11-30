import { describe, expect, it } from 'vitest'
import {
  buildAttendanceId,
  buildResultId,
  newOperationId,
  parseAttendanceId,
  parseResultId,
  programDateFor,
} from './resultIds'

const identity = {
  groupId: 'g1',
  athleteId: 'u1',
  programDate: '2026-12-07',
  blockId: 'b-1-1000',
}

describe('buildResultId', () => {
  it('concatena exactamente cinco partes por posición', () => {
    expect(buildResultId(identity)).toBe('gr__g1__u1__2026-12-07__b-1-1000')
  })

  it('separa resultados de grupos distintos aunque el bloque sea el mismo', () => {
    expect(buildResultId({ ...identity, groupId: 'g2' })).not.toBe(buildResultId(identity))
  })

  it('rechaza componentes con __ y fuera de la lista blanca', () => {
    expect(() => buildResultId({ ...identity, blockId: 'b__1' })).toThrow(/grupo g1/)
    expect(() => buildResultId({ ...identity, athleteId: 'u 1' })).toThrow()
    expect(() => buildResultId({ ...identity, groupId: 'g/1' })).toThrow()
    expect(() => buildResultId({ ...identity, programDate: '2026-12-07T00:00:00Z' })).toThrow()
  })

  it('admite el bloque literal session', () => {
    expect(buildResultId({ ...identity, blockId: 'session' })).toMatch(/__session$/)
  })
})

describe('parseResultId', () => {
  it('recupera las cuatro partes y round-trip', () => {
    expect(parseResultId(buildResultId(identity))).toEqual(identity)
  })

  it('rechaza 4 o 6 partes, otro prefijo y uuids del historial individual', () => {
    expect(parseResultId('gr__g1__u1__2026-12-07')).toBeNull()
    expect(parseResultId('gr__g1__u1__2026-12-07__b-1-1000__extra')).toBeNull()
    expect(parseResultId('x__g1__u1__2026-12-07__b-1-1000')).toBeNull()
    expect(parseResultId('1e8a6a1c-1111-4111-8111-111111111111')).toBeNull()
  })
})

describe('programDateFor', () => {
  it('deriva la fecha del lunes + índice, no del reloj', () => {
    expect(programDateFor('2026-12-07', 0)).toBe('2026-12-07')
    expect(programDateFor('2026-12-07', 6)).toBe('2026-12-13')
  })

  it('rechaza semanas que no son lunes e índices fuera de 0-6', () => {
    expect(() => programDateFor('2026-12-08', 0)).toThrow()
    expect(() => programDateFor('2026-12-07', 7)).toThrow()
  })
})

describe('ids de ausencia y operación', () => {
  it('usa el separador doble y valida las dos partes', () => {
    expect(buildAttendanceId('u1', '2026-12-07')).toBe('u1__2026-12-07')
    expect(parseAttendanceId('u1__2026-12-07')).toEqual({ athleteId: 'u1', date: '2026-12-07' })
    expect(parseAttendanceId('u1__2026-12-07__extra')).toBeNull()
    expect(() => buildAttendanceId('u_1', '2026-12-07')).toThrow()
  })

  it('genera operationIds con el prefijo esperado y únicos', () => {
    const a = newOperationId()
    expect(a).toMatch(/^op_[A-Za-z0-9_-]{8,64}$/)
    expect(newOperationId()).not.toBe(a)
  })
})
