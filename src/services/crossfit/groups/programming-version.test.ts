import { describe, expect, it } from 'vitest'
import { versionFromDoc } from '@/services/crossfit/groups/programmingService'

const ws = '2026-12-07'
const days = ['2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-13']
const validDays = days.map((date, i) => ({ dayIndex: i, date, kind: 'rest' as const }))
const base = { groupId: 'g', weekStart: ws, versionId: 'v1', versionNumber: 1, publishedAt: 't', publishedBy: 'u', days: validDays }

describe('versionFromDoc — validación estricta', () => {
  it('acepta versión válida con 7 días', () => {
    const v = versionFromDoc(ws, base)
    expect(v.days).toHaveLength(7)
  })

  it('rechaza cantidad de días distinta de 7', () => {
    expect(() => versionFromDoc(ws, { ...base, days: validDays.slice(0, 6) })).toThrow(/7 días/)
    expect(() => versionFromDoc(ws, { ...base, days: [] })).toThrow(/7 días/)
    expect(() => versionFromDoc(ws, { ...base, days: 'x' as unknown as typeof validDays })).toThrow(/7 días/)
  })

  it('rechaza índices no consecutivos', () => {
    expect(() => versionFromDoc(ws, { ...base, days: validDays.map((d, i) => i === 3 ? { ...d, dayIndex: 9 } : d) })).toThrow(/índice/)
  })

  it('rechaza fechas que no son lunes-domingo de la semana', () => {
    expect(() => versionFromDoc(ws, { ...base, days: validDays.map((d, i) => i === 0 ? { ...d, date: '2026-01-01' } : d) })).toThrow(/fecha/)
  })

  it('rechaza tipo de día desconocido (no lo convierte en descanso)', () => {
    expect(() => versionFromDoc(ws, { ...base, days: validDays.map((d, i) => i === 0 ? { ...d, kind: 'xyz' } : d) })).toThrow(/tipo/)
  })

  it('rechaza sesión mal formada o bloque inválido', () => {
    expect(() => versionFromDoc(ws, { ...base, days: validDays.map((d, i) => i === 0 ? { ...d, kind: 'session', session: null } : d) })).toThrow(/sesión/)
    expect(() => versionFromDoc(ws, { ...base, days: validDays.map((d, i) => i === 0 ? { ...d, kind: 'session', session: { title: 'X', blocks: 'no' } } : d) })).toThrow(/sesión/)
    expect(() => versionFromDoc(ws, { ...base, days: validDays.map((d, i) => i === 0 ? { ...d, kind: 'session', session: { title: 'X', blocks: [{ id: 'b', order: 0, type: 'xxx', title: '', content: '' }] } } : d) })).toThrow(/bloque/)
  })

  it('rechaza día no-objeto', () => {
    expect(() => versionFromDoc(ws, { ...base, days: validDays.map((d, i) => i === 2 ? null : d) })).toThrow(/inválido/)
  })
})
