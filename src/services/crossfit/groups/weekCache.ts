/**
 * Caché de la programación publicada, por uid / grupo / semana. Solo se
 * guardan el puntero y la versión vigente: nunca borradores ni versiones
 * anteriores. Fuera de Dexie para no tocar el esquema v29.
 */

import type { CfGroupWeekPointer, CfGroupWeekVersion } from './programmingTypes'

const PREFIX = 'althea:cfGroupWeek:v1:'

export interface CachedWeek {
  uid: string
  groupId: string
  weekStart: string
  pointer: CfGroupWeekPointer
  version: CfGroupWeekVersion
  cachedAt: string
}

function key(uid: string, groupId: string, weekStart: string): string {
  return `${PREFIX}${uid}:${groupId}:${weekStart}`
}

export function saveWeekCache(
  uid: string,
  pointer: CfGroupWeekPointer,
  version: CfGroupWeekVersion,
): CachedWeek {
  if (pointer.weekStart !== version.weekStart || pointer.currentVersionId !== version.versionId
    || pointer.currentVersionNumber !== version.versionNumber) {
    throw new Error('El puntero y la versión cacheados no coinciden.')
  }
  const cached: CachedWeek = {
    uid,
    groupId: version.groupId,
    weekStart: pointer.weekStart,
    pointer,
    version,
    cachedAt: new Date().toISOString(),
  }
  const store = globalThis.localStorage
  if (!store) { throw new Error('Sin almacenamiento local para la caché semanal.') }
  store.setItem(key(uid, cached.groupId, cached.weekStart), JSON.stringify(cached))
  return cached
}

export function getWeekCache(uid: string, groupId: string, weekStart: string): CachedWeek | null {
  const raw = globalThis.localStorage?.getItem(key(uid, groupId, weekStart)) ?? null
  if (!raw) { return null }
  try {
    const cached = JSON.parse(raw) as CachedWeek
    if (cached.uid !== uid || cached.groupId !== groupId || cached.weekStart !== weekStart
      || cached.version?.weekStart !== weekStart || cached.pointer?.currentVersionId !== cached.version?.versionId) {
      return null
    }
    return cached
  } catch {
    return null
  }
}

export function listWeekCache(uid: string): CachedWeek[] {
  const store = globalThis.localStorage
  const prefix = `${PREFIX}${uid}:`
  const rows: CachedWeek[] = []
  if (!store) { return rows }
  for (let i = 0; i < store.length; i++) {
    const itemKey = store.key(i)
    if (!itemKey?.startsWith(prefix)) { continue }
    try {
      const cached = JSON.parse(store.getItem(itemKey) ?? '') as CachedWeek
      if (cached.uid === uid) { rows.push(cached) }
    } catch { /* una clave corrupta no invalida las demás */ }
  }
  return rows
}

/** Conserva solo las semanas indicadas; el resto del uid se poda. */
export function pruneWeekCache(uid: string, keep: { groupId: string; weekStart: string }[]): number {
  const store = globalThis.localStorage
  if (!store) { return 0 }
  const retained = new Set(keep.map((item) => `${item.groupId}:${item.weekStart}`))
  let removed = 0
  for (const cached of listWeekCache(uid)) {
    if (!retained.has(`${cached.groupId}:${cached.weekStart}`)) {
      store.removeItem(key(uid, cached.groupId, cached.weekStart))
      removed++
    }
  }
  return removed
}
