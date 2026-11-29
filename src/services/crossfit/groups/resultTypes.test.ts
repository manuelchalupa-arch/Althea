import { describe, expect, it } from 'vitest'
import { complianceSummary, isCountableDay, participationState } from './resultTypes'

describe('estados derivados del panel', () => {
  it('un resultado prevalece sobre una ausencia previa', () => {
    expect(participationState(true, true)).toBe('registered')
    expect(participationState(false, true)).toBe('absent')
    expect(participationState(false, false)).toBe('none')
  })

  it('rest y recovery quedan fuera del denominador', () => {
    expect(isCountableDay('session')).toBe(true)
    expect(isCountableDay('rest')).toBe(false)
    expect(isCountableDay('recovery')).toBe(false)
    expect(complianceSummary([
      { kind: 'session', participation: 'registered' },
      { kind: 'session', participation: 'absent' },
      { kind: 'rest', participation: 'none' },
    ])).toEqual({ countable: 2, registered: 1, percent: 50 })
  })
})
