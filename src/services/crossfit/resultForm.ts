/**
 * Helpers puros del formulario de resultados, compartidos entre el
 * entrenamiento individual y la ejecución grupal (Etapa 3).
 */

import type { CfLevel } from './types'
import type { CfGroupResult } from './groups/resultTypes'
import { formatClock } from './wodTimer'

export interface ResultForm {
  scoreText: string
  time: string
  rounds: string
  reps: string
  rpe: string
  level: CfLevel
  scalingNotes: string
  notes: string
  standardModified: boolean
  /** Marcador escrito a mano: no se recalcula aunque cambien tiempo/rondas/reps. */
  scoreIsCustom: boolean
  /** Firma de los valores estructurados al cargar el resultado. */
  structuredKey: string
  /** Solo las correcciones grupales descartan marcadores calculados obsoletos. */
  enforceScoreSync: boolean
}

export const EMPTY_FORM: ResultForm = {
  scoreText: '', time: '', rounds: '', reps: '', rpe: '', level: 'rx',
  scalingNotes: '', notes: '', standardModified: false,
  scoreIsCustom: false, structuredKey: '', enforceScoreSync: false,
}

export function structuredKeyOf(form: Pick<ResultForm, 'time' | 'rounds' | 'reps'>): string {
  return `${form.time}|${form.rounds}|${form.reps}`
}

const CLOCK = /^\d{1,2}:\d{2}(?::\d{2})?$/
/** Resultados corregidos por el servidor pueden traer marcador sin `timeSec`. */
function clockFromScore(scoreText: string): string {
  const value = scoreText.trim()
  return CLOCK.test(value) ? value : ''
}

/** Carga un resultado grupal distinguiendo marcador calculado de personalizado. */
export function formFromGroupResult(
  result: CfGroupResult | null,
  mirrorNotes: string,
  mirrorRpe: string,
): ResultForm {
  if (!result) { return { ...EMPTY_FORM, notes: mirrorNotes, rpe: mirrorRpe } }
  const base: ResultForm = {
    ...EMPTY_FORM,
    scoreText: result.scoreText,
    time: result.timeSec !== undefined ? formatClock(result.timeSec * 1000) : clockFromScore(result.scoreText),
    rounds: result.rounds ? String(result.rounds) : '',
    reps: result.reps ? String(result.reps) : '',
    level: result.level,
    scalingNotes: result.scalingNotes ?? '',
    notes: mirrorNotes,
    rpe: mirrorRpe,
    enforceScoreSync: true,
  }
  const derived = result.timeSec === undefined && clockFromScore(result.scoreText)
    ? clockFromScore(result.scoreText)
    : buildScoreText({ ...base, scoreText: '' }, result.timeSec ?? null)
  return {
    ...base,
    scoreIsCustom: !!base.scoreText.trim() && base.scoreText.trim() !== derived,
    structuredKey: structuredKeyOf(base),
  }
}

/** Entero positivo, o undefined para dejar el campo fuera del resultado. */
export function positiveInt(raw: string): number | undefined {
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined
}

export function buildScoreText(form: ResultForm, fallbackSec: number | null): string {
  const trimmed = form.scoreText.trim()
  // En correcciones grupales, un marcador calculado no sobrevive a un cambio
  // de sus datos de origen. El texto escrito a mano sí se respeta.
  const keepsScore = !form.enforceScoreSync
    || form.scoreIsCustom
    || structuredKeyOf(form) === form.structuredKey
  if (trimmed && keepsScore) { return trimmed }
  const rounds = positiveInt(form.rounds)
  const reps = positiveInt(form.reps)
  if (rounds || reps) {
    return [rounds ? `${rounds} rondas` : '', reps ? `${reps} reps` : ''].filter(Boolean).join(' + ')
  }
  if (fallbackSec !== null) { return formatClock(fallbackSec * 1000) }
  return ''
}
