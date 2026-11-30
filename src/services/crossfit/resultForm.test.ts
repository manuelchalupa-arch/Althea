import { describe, expect, it } from 'vitest'
import { buildScoreText, EMPTY_FORM, formFromGroupResult, positiveInt } from './resultForm'
import type { CfGroupResult } from './groups/resultTypes'

const loaded = (overrides: Partial<CfGroupResult>): CfGroupResult => ({
  resultId: 'gr__g1__u1__2026-12-07__b1', groupId: 'g1', athleteId: 'u1',
  weekStart: '2026-12-07', programDate: '2026-12-07', dayIndex: 0,
  versionId: 'v1', versionNumber: 1, blockId: 'b1', resultType: 'wod',
  wodName: 'WOD', format: 'FOR_TIME', status: 'completed', level: 'rx',
  scoreText: '07:32', createdAt: '2026-12-07T10:00:00.000Z',
  updatedAt: '2026-12-07T10:00:00.000Z', revision: 1,
  operationId: 'op_12345678', schemaVersion: 1,
  ...overrides,
})

describe('buildScoreText', () => {
  it('prefiere el marcador escrito a mano', () => {
    expect(buildScoreText({ ...EMPTY_FORM, scoreText: '7:32' }, 400)).toBe('7:32')
  })

  it('arma el texto con rondas y reps cuando no hay marcador', () => {
    expect(buildScoreText({ ...EMPTY_FORM, rounds: '8', reps: '12' }, null)).toBe('8 rondas + 12 reps')
  })

  it('cae al cronómetro y después a texto vacío', () => {
    expect(buildScoreText(EMPTY_FORM, 452)).toBe('07:32')
    expect(buildScoreText(EMPTY_FORM, null)).toBe('')
  })

  it('ignora ceros y valores no numéricos', () => {
    expect(positiveInt('0')).toBeUndefined()
    expect(positiveInt('abc')).toBeUndefined()
    expect(positiveInt('3.6')).toBe(4)
  })
})

describe('B-1 — marcador calculado vs. personalizado en correcciones grupales', () => {
  it('carga un resultado y recalcula el marcador al cambiar solo el tiempo', () => {
    const form = formFromGroupResult(loaded({ timeSec: 452, scoreText: '07:32' }), '', '')
    expect(form.scoreIsCustom).toBe(false)
    expect(form.time).toBe('07:32')
    expect(buildScoreText(form, 452)).toBe('07:32')

    const edited = { ...form, time: '08:10' }
    expect(buildScoreText(edited, 490)).toBe('08:10')
  })

  it('recalcula al cambiar rondas o reps sin conservar el marcador viejo', () => {
    const form = formFromGroupResult(loaded({ resultType: 'wod', format: 'AMRAP', rounds: 3, timeSec: undefined, scoreText: '3 rondas' }), '', '')
    expect(form.scoreIsCustom).toBe(false)
    expect(buildScoreText({ ...form, rounds: '4' }, null)).toBe('4 rondas')
    expect(buildScoreText({ ...form, rounds: '', reps: '12' }, null)).toBe('12 reps')
  })

  it('recupera el tiempo del marcador cuando el remoto no trae timeSec', () => {
    const form = formFromGroupResult(loaded({ timeSec: undefined, scoreText: '12:00' }), '', '')
    expect(form.time).toBe('12:00')
    expect(form.scoreIsCustom).toBe(false)
    expect(buildScoreText({ ...form, time: '13:00' }, 780)).toBe('13:00')
  })

  it('respeta un marcador personalizado mientras no cambien los datos de origen', () => {
    const form = formFromGroupResult(loaded({ timeSec: 452, scoreText: 'PRUEBA LIBRE' }), '', '')
    expect(form.scoreIsCustom).toBe(true)
    expect(buildScoreText(form, 452)).toBe('PRUEBA LIBRE')
    expect(buildScoreText({ ...form, time: '08:10' }, 490)).toBe('PRUEBA LIBRE')
  })

  it('el entrenamiento individual conserva su comportamiento previo', () => {
    expect(buildScoreText({ ...EMPTY_FORM, scoreText: 'ejercicio manual', time: '08:10' }, 490)).toBe('ejercicio manual')
    expect(buildScoreText({ ...EMPTY_FORM, time: '08:10' }, 490)).toBe('08:10')
  })
})
