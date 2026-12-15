/**
 * Ranking general de la app. Cada persona publica su propia ficha pública
 * (nombre, iniciales e IP); cualquier persona autenticada lee el top y su
 * posición. Sin Cloud Functions. Nunca publica racha, sesiones, peso ni salud.
 */
import { currentUser } from '@/services/firebase/auth';
import { firebaseDb, isFirebaseConfigured } from '@/services/firebase/config';
import {
  collection,
  doc,
  getCountFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { displayNameOf, initialsOf } from './groups';

export const PUBLIC_RANKING = 'publicRanking';
export const PUBLIC_RANKING_LIMIT = 50;
const CACHE_PREFIX = 'althea:publicRanking:';

export interface PublicRankingRow {
  uid: string;
  name: string;
  initials: string;
  progressIndex: number;
}

export interface PublicRankingResult {
  rows: PublicRankingRow[];
  myPosition: number | null;
  total: number;
  updatedAt: string;
  offline: boolean;
}

function firestore() {
  if (!isFirebaseConfigured()) {
    throw new Error('El ranking necesita una cuenta de Althea con conexión.');
  }
  return firebaseDb();
}

function clampIp(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function parsePublicRow(data: Record<string, unknown>): PublicRankingRow | null {
  const ip =
    typeof data.progressIndex === 'number' && Number.isFinite(data.progressIndex)
      ? clampIp(data.progressIndex)
      : null;
  const uid = typeof data.uid === 'string' ? data.uid : '';
  if (ip === null || !uid) {
    return null;
  }
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  const initials = typeof data.initials === 'string' ? data.initials.trim() : '';
  return {
    uid,
    name: name ? name.slice(0, 80) : 'Atleta',
    initials: initials ? initials.slice(0, 3) : 'AL',
    progressIndex: ip,
  };
}

/** IP descendente; empate por nombre para que el orden sea estable. */
export function sortPublicRows(rows: PublicRankingRow[]): PublicRankingRow[] {
  return [...rows].sort(
    (a, b) => b.progressIndex - a.progressIndex || a.name.localeCompare(b.name)
  );
}

/** Puesto con empates compartidos: cuántos están estrictamente arriba + 1. */
export function positionFor(countAbove: number): number {
  return Math.max(0, Math.floor(countAbove)) + 1;
}

export async function publishPublicRanking(ip: number): Promise<void> {
  const user = currentUser();
  if (!user) {
    throw new Error('Iniciá sesión para publicar tu ranking.');
  }
  const name = displayNameOf(user);
  await setDoc(doc(firestore(), PUBLIC_RANKING, user.uid), {
    uid: user.uid,
    name,
    initials: initialsOf(name),
    progressIndex: clampIp(ip),
    updatedAt: new Date().toISOString(),
  });
}

interface RankingCache {
  rows: PublicRankingRow[];
  myPosition: number | null;
  total: number;
  updatedAt: string;
}

function cacheKey(uid: string): string {
  return `${CACHE_PREFIX}${uid}`;
}

export function savePublicRankingCache(
  uid: string,
  result: Pick<PublicRankingResult, 'rows' | 'myPosition' | 'total' | 'updatedAt'>
): void {
  try {
    localStorage.setItem(cacheKey(uid), JSON.stringify(result));
  } catch {
    /* sin almacenamiento: el ranking se muestra igual esta vez */
  }
}

export function readPublicRankingCache(uid: string): Omit<PublicRankingResult, 'offline'> | null {
  try {
    const raw = localStorage.getItem(cacheKey(uid));
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<RankingCache>;
    if (!Array.isArray(parsed.rows)) {
      return null;
    }
    const rows = parsed.rows
      .map(row => parsePublicRow(row as unknown as Record<string, unknown>))
      .filter((row): row is PublicRankingRow => row !== null);
    const myPosition =
      typeof parsed.myPosition === 'number' && Number.isFinite(parsed.myPosition)
        ? Math.max(1, Math.floor(parsed.myPosition))
        : null;
    const total =
      typeof parsed.total === 'number' && Number.isFinite(parsed.total)
        ? Math.max(0, Math.floor(parsed.total))
        : rows.length;
    return {
      rows: sortPublicRows(rows),
      myPosition,
      total,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  } catch {
    return null;
  }
}

export async function loadPublicRanking(myIp: number | null): Promise<PublicRankingResult> {
  const user = currentUser();
  if (!user) {
    throw new Error('El ranking necesita una cuenta de Althea.');
  }
  try {
    const snapshot = await getDocs(
      query(
        collection(firestore(), PUBLIC_RANKING),
        orderBy('progressIndex', 'desc'),
        limit(PUBLIC_RANKING_LIMIT)
      )
    );
    const rows = sortPublicRows(
      snapshot.docs
        .map(item => parsePublicRow(item.data() as Record<string, unknown>))
        .filter((row): row is PublicRankingRow => row !== null)
    );
    let myPosition: number | null = null;
    let total = rows.length;
    if (myIp !== null && Number.isFinite(myIp)) {
      const [above, all] = await Promise.all([
        getCountFromServer(
          query(collection(firestore(), PUBLIC_RANKING), where('progressIndex', '>', clampIp(myIp)))
        ),
        getCountFromServer(collection(firestore(), PUBLIC_RANKING)),
      ]);
      myPosition = positionFor(above.data().count);
      total = all.data().count;
    }
    const result: PublicRankingResult = {
      rows,
      myPosition,
      total,
      updatedAt: new Date().toISOString(),
      offline: false,
    };
    savePublicRankingCache(user.uid, result);
    return result;
  } catch (error) {
    const cached = readPublicRankingCache(user.uid);
    if (cached) {
      return { ...cached, offline: true };
    }
    throw error;
  }
}
