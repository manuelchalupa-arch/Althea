/**
 * Ejecución fijada de la sesión del día: guarda la versión publicada y un
 * snapshot del plan para que una publicación posterior no cambie lo que el
 * atleta está entrenando. Una entrada por uid.
 */

import type { CfGroupResultSnapshot } from './resultTypes'

const KEY = 'althea:cfGroupExec:v1:'

export interface ExecutionPin {
  uid: string
  groupId: string
  weekStart: string
  dayIndex: number
  programDate: string
  versionId: string
  versionNumber: number
  blockId: string
  snapshot: CfGroupResultSnapshot
  startedAt: string
}

export function pinExecution(pin: ExecutionPin): ExecutionPin {
  if (pin.snapshot.dayDate !== pin.programDate) {
    throw new Error('El snapshot de la ejecución corresponde a otro día.')
  }
  globalThis.localStorage?.setItem(KEY + pin.uid, JSON.stringify(pin))
  return pin
}

export function getExecution(uid: string): ExecutionPin | null {
  const raw = globalThis.localStorage?.getItem(KEY + uid) ?? null
  if (!raw) { return null }
  try {
    const pin = JSON.parse(raw) as ExecutionPin
    return pin?.uid === uid && pin.snapshot?.dayDate ? pin : null
  } catch {
    return null
  }
}

export function executionMatches(
  pin: ExecutionPin | null,
  target: Pick<ExecutionPin, 'groupId' | 'programDate' | 'blockId' | 'versionId'>,
): boolean {
  return !!pin && pin.groupId === target.groupId && pin.programDate === target.programDate
    && pin.blockId === target.blockId && pin.versionId === target.versionId
}

/** True cuando la ejecución abierta corresponde exactamente al resultado. */
export function executionPinMatchesResult(
  uid: string,
  result: Pick<ExecutionPin, 'groupId' | 'programDate' | 'blockId' | 'versionId'>,
): boolean {
  return executionMatches(getExecution(uid), result)
}

/** La ejecución sigue fijada hasta que el resultado se confirma o se descarta. */
export function clearExecution(uid: string): void {
  globalThis.localStorage?.removeItem(KEY + uid)
}
