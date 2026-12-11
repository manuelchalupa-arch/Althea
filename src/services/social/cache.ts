/**
 * Caché de rankings en Dexie. Nunca es fuente de verdad: si una lectura de
 * Firestore falla, se devuelve el último snapshot con su fecha.
 */
import { db } from '@/services/storage/db';
import type { RankingResult, SocialRankingSnapshot } from './types';

export function snapshotId(kind: SocialRankingSnapshot['kind'], groupId: string): string {
  return `${kind}:${groupId}`;
}

export async function saveSnapshot(
  groupId: string,
  kind: SocialRankingSnapshot['kind'],
  rows: SocialRankingSnapshot['rows']
): Promise<void> {
  await db.socialCache
    .put({
      id: snapshotId(kind, groupId),
      groupId,
      kind,
      rows,
      updatedAt: new Date().toISOString(),
    })
    .catch(() => undefined);
}

export async function readSnapshot<T>(
  groupId: string,
  kind: SocialRankingSnapshot['kind']
): Promise<RankingResult<T> | null> {
  const cached = await db.socialCache.get(snapshotId(kind, groupId)).catch(() => null);
  if (!cached) {
    return null;
  }
  return { rows: cached.rows as T[], updatedAt: cached.updatedAt, offline: true };
}

export async function withCache<T>(
  groupId: string,
  kind: SocialRankingSnapshot['kind'],
  loader: () => Promise<T[]>
): Promise<RankingResult<T>> {
  try {
    const rows = await loader();
    await saveSnapshot(groupId, kind, rows as SocialRankingSnapshot['rows']);
    return { rows, updatedAt: new Date().toISOString(), offline: false };
  } catch (error) {
    const cached = await readSnapshot<T>(groupId, kind);
    if (cached) {
      return cached;
    }
    throw error;
  }
}
