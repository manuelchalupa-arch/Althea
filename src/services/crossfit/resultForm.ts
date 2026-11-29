/**
 * Helpers puros del formulario de resultados, compartidos entre el
 * entrenamiento individual y la ejecución grupal (Etapa 3).
 */

import type { CfLevel } from './types'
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
}

export const EMPTY_FORM: ResultForm = {
  scoreText: '', time: '', rounds: '', reps: '', rpe: '', level: 'rx',
  scalingNotes: '', notes: '', standardModified: false,
}

/** Entero positivo, o undefined para dejar el campo fuera del resultado. */
export function positiveInt(raw: string): number | undefined {
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined
}

export function buildScoreText(form: ResultForm, fallbackSec: number | null): string {
  const trimmed = form.scoreText.trim()
  if (trimmed) { return trimmed }
  const rounds = positiveInt(form.rounds)
  const reps = positiveInt(form.reps)
  if (rounds || reps) {
    return [rounds ? `${rounds} rondas` : '', reps ? `${reps} reps` : ''].filter(Boolean).join(' + ')
  }
  if (fallbackSec !== null) { return formatClock(fallbackSec * 1000) }
  return ''
}
