import { describe, expect, it } from 'vitest'
import { EMPTY_FORM, buildScoreText, positiveInt } from './resultForm'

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
