/**
 * Orquestación de la operación lógica de un resultado grupal: outbox → espejo
 * personal → Firestore → reconciliación → retirada de la cola. Cada paso es
 * idempotente y la entrada solo se elimina después de la confirmación.
 */

import { saveGroupResult } from './resultsService'
import {
  adoptRemote,
  blockEntry,
  detailFor,
  dueEntries,
  enqueueGroupResult,
  getEntry,
  keepMine,
  markConflict,
  markInflight,
  recoverQueue,
  removeEntry,
  requeueBlocked,
  retryLater,
  writeMirror,
  type PrivateResultFields,
  type ResultOutboxEntry,
} from './resultOutbox'
import { clearExecution, executionPinMatchesResult } from './executionPin'
import type { CfGroupResult, CfGroupResultDetail } from './resultTypes'

export interface QueueGroupResultInput {
  uid: string
  payload: CfGroupResult
  detail: CfGroupResultDetail
  privateFields?: PrivateResultFields
  baseRevision: number
}

/** Alta o corrección: la entrada se crea antes de cualquier escritura externa. */
export async function queueGroupResult(input: QueueGroupResultInput): Promise<ResultOutboxEntry> {
  const entry = enqueueGroupResult(input)
  return (await deliverEntry(entry)) ?? entry
}

/**
 * Envía una entrada con su `operationId` inmutable. Devuelve la entrada
 * actualizada, o `null` cuando la confirmación permitió retirarla.
 */
export async function deliverEntry(entry: ResultOutboxEntry): Promise<ResultOutboxEntry | null> {
  const current = getEntry(entry.uid, entry.resultId)
  if (!current || current.state === 'conflict' || current.state === 'resolving' || current.state === 'inflight') {
    return current
  }
  if (current.state === 'blocked' && current.lastError?.code === 'integrity-mismatch') { return current }
  markInflight(current.uid, current.resultId)

  let mirrorSynced = current.payload.resultType === 'session'
  if (!mirrorSynced) {
    try { await writeMirror(current); mirrorSynced = true } catch { /* se reintenta tras confirmar */ }
  }

  try {
    const outcome = await saveGroupResult({
      payload: current.payload,
      detail: detailFor(current),
      baseRevision: current.baseRevision,
    })
    if (outcome.status === 'conflict') {
      const remote = outcome.remote
      return markConflict(
        current.uid,
        current.resultId,
        remote ?? { revision: 0, updatedAt: '' },
        remote ?? current.payload,
      ) ?? current
    }
    if (outcome.status === 'integrity-mismatch') {
      return blockEntry(current.uid, current.resultId, Object.assign(new Error('integrity-mismatch'), { code: 'integrity-mismatch' }))
    }

    if (!mirrorSynced) {
      // Solo se reescribe si falló el espejo antes del envío; la primera
      // escritura ya usó la revisión que el servidor confirma.
      try {
        await writeMirror(current, { revision: outcome.revision, updatedAt: new Date().toISOString() })
        mirrorSynced = true
      } catch { /* sigue pendiente */ }
    }
    if (!mirrorSynced) {
      // El servidor ya acusó la operación; el espejo se reintentará igual.
      return retryLater(current.uid, current.resultId, {
        code: 'unavailable',
        message: 'El servidor confirmó, pero no se pudo actualizar el espejo local.',
      })
    }
    removeEntry(current.uid, current.resultId)
    clearMatchingExecution(current)
    return null
  } catch (error) {
    return retryLater(current.uid, current.resultId, error)
  }
}

/** Recuperación al abrir el grupo o volver la conexión. Nunca toma conflictos. */
export async function flushGroupOutbox(uid: string): Promise<ResultOutboxEntry[]> {
  recoverQueue(uid)
  const entries: ResultOutboxEntry[] = []
  for (const entry of dueEntries(uid)) {
    const next = await deliverEntry(entry)
    if (next) { entries.push(next) }
  }
  return entries
}

/** Reintento manual de un bloqueo; `integrity-mismatch` requiere revisión humana. */
export async function retryBlockedResult(uid: string, resultId: string): Promise<ResultOutboxEntry | null> {
  const entry = requeueBlocked(uid, resultId)
  return entry ? await deliverEntry(entry) : getEntry(uid, resultId)
}

/** «Conservar el mío»: nueva operación sobre la revisión remota vigente. */
export async function resolveKeepMine(uid: string, resultId: string): Promise<ResultOutboxEntry | null> {
  const entry = getEntry(uid, resultId)
  if (entry?.state !== 'conflict' || !entry.conflict) { return entry }
  const mine = keepMine(uid, resultId, { revision: entry.conflict.remoteRevision })
  return mine ? await deliverEntry(mine) : entry
}

/** «Conservar el remoto»: el espejo se confirma antes de retirar la entrada. */
export async function resolveKeepRemote(uid: string, resultId: string): Promise<boolean> {
  const entry = getEntry(uid, resultId)
  if (entry?.state !== 'conflict' || !entry.conflict) { return false }
  return adoptRemote(uid, resultId, entry.conflict.remotePayload)
}

function clearMatchingExecution(entry: ResultOutboxEntry): void {
  if (executionPinMatchesResult(entry.uid, entry.payload)) { clearExecution(entry.uid) }
}
