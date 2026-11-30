/**
 * Identidad de resultados y ausencias grupales (Etapa 3). Funciones puras:
 * rechazan componentes fuera de la lista blanca en vez de codificarlos en
 * silencio, porque codificar cambiaría el id de un resultado ya escrito.
 */

import { v4 as uuid } from 'uuid'
import { addDaysToLocalDate, isValidWeekStart } from './programmingDates'

const GROUP_ID_RE = /^[A-Za-z0-9_-]{1,64}$/
const ATHLETE_ID_RE = /^[A-Za-z0-9]{1,128}$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const BLOCK_ID_RE = /^[A-Za-z0-9._-]{1,64}$/

export interface CfResultIdentity {
  groupId: string
  athleteId: string
  programDate: string
  blockId: string
}

function isValidDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) { return false }
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(year, month - 1, day)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
}

function validPart(value: unknown, pattern: RegExp): boolean {
  return typeof value === 'string' && pattern.test(value) && !value.includes('__')
}

export function identityIsValid(identity: CfResultIdentity): boolean {
  return (
    validPart(identity.groupId, GROUP_ID_RE) &&
    validPart(identity.athleteId, ATHLETE_ID_RE) &&
    isValidDateKey(identity.programDate) &&
    (identity.blockId === 'session' || validPart(identity.blockId, BLOCK_ID_RE))
  )
}

/** `gr__{groupId}__{athleteId}__{programDate}__{blockId}`. */
export function buildResultId(identity: CfResultIdentity): string {
  if (!identityIsValid(identity)) {
    throw new Error(
      `ID de resultado inválido para el grupo ${String(identity.groupId)}: ` +
      'grupo, atleta, fecha y bloque deben cumplir la lista blanca y no contener "__".',
    )
  }
  return `gr__${identity.groupId}__${identity.athleteId}__${identity.programDate}__${identity.blockId}`
}

/** Devuelve null para ids con 4 o 6 partes, otro prefijo o componentes inválidos. */
export function parseResultId(resultId: string): CfResultIdentity | null {
  const parts = resultId.split('__')
  if (parts.length !== 5 || parts[0] !== 'gr') { return null }
  const identity = {
    groupId: parts[1],
    athleteId: parts[2],
    programDate: parts[3],
    blockId: parts[4],
  }
  return identityIsValid(identity) ? identity : null
}

/** Fecha del día ejecutado: derivada de la programación, nunca del reloj. */
export function programDateFor(weekStart: string, dayIndex: number): string {
  if (!isValidWeekStart(weekStart) || !Number.isInteger(dayIndex) || dayIndex < 0 || dayIndex > 6) {
    throw new Error(`Semana o índice de día inválidos: ${weekStart} / ${dayIndex}`)
  }
  return addDaysToLocalDate(weekStart, dayIndex)
}

/** `{athleteId}__{date}`, con la misma lista blanca que el id de resultado. */
export function buildAttendanceId(athleteId: string, date: string): string {
  if (!validPart(athleteId, ATHLETE_ID_RE) || !isValidDateKey(date)) {
    throw new Error(`ID de ausencia inválido: ${athleteId} / ${date}`)
  }
  return `${athleteId}__${date}`
}

export function parseAttendanceId(attendanceId: string): { athleteId: string; date: string } | null {
  const parts = attendanceId.split('__')
  if (parts.length !== 2) { return null }
  const [athleteId, date] = parts
  return validPart(athleteId, ATHLETE_ID_RE) && isValidDateKey(date) ? { athleteId, date } : null
}

/** Testigo de idempotencia de una operación lógica. Se genera solo al crearla. */
export function newOperationId(): string {
  return `op_${uuid()}`
}
