/**
 * Ranking general de la app. Cada persona publica su propia ficha pública
 * (nombre, iniciales y puntaje = IP + días de uso); cualquier persona
 * autenticada lee su posición. Sin Cloud Functions. Nunca publica racha,
 * sesiones, peso ni salud ni la cantidad de participantes.
 */
import { currentUser } from '@/services/firebase/auth';
import { firebaseDb, isFirebaseConfigured } from '@/services/firebase/config';
import { collection, doc, getCountFromServer, query, setDoc, where } from 'firebase/firestore';
import { displayNameOf, initialsOf } from './groups';
import { loadDaysActive } from './progressData';
import { loadRankingEligibility } from './rankingEligibility';
import { clampStreakDays, isTopReserved, positionForAbove, rankingScore } from './rankingPolicy';

export const PUBLIC_RANKING = 'publicRanking';
const CACHE_PREFIX = 'althea:publicRanking:';

export interface PublicRankingRow {
  uid: string;
  name: string;
  initials: string;
  /** Puntaje del ranking (IP + días de uso, hasta 200); no es el IP crudo. */
  progressIndex: number;
  /** Los documentos viejos sin el campo cuentan como no elegibles. */
  eligible: boolean;
  streakDays?: number;
}

export interface PublicRankingPublishStats {
  eligible: boolean;
  streakDays: number;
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
  const streakDays =
    typeof data.streakDays === 'number' && Number.isFinite(data.streakDays)
      ? clampStreakDays(data.streakDays)
      : undefined;
  return {
    uid,
    name: name ? name.slice(0, 80) : 'Atleta',
    initials: initials ? initials.slice(0, 3) : 'AL',
    progressIndex: ip,
    eligible: data.eligible === true,
    ...(streakDays !== undefined ? { streakDays } : {}),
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

export async function publishPublicRanking(
  ip: number,
  stats?: PublicRankingPublishStats
): Promise<void> {
  const user = currentUser();
  if (!user) {
    throw new Error('Iniciá sesión para publicar tu ranking.');
  }
  const name = displayNameOf(user);
  const resolved =
    stats ??
    (await loadRankingEligibility()
      .then(result => ({ eligible: result.eligible, streakDays: result.streakDays }))
      .catch(() => undefined));
  const extra = resolved
    ? { eligible: resolved.eligible === true, streakDays: clampStreakDays(resolved.streakDays) }
    : {};
  // El campo guarda el puntaje (IP + días de uso con tope), no el IP crudo.
  const days = await loadDaysActive().catch(() => null);
  await setDoc(doc(firestore(), PUBLIC_RANKING, user.uid), {
    uid: user.uid,
    name,
    initials: initialsOf(name),
    progressIndex: rankingScore(ip, days),
    updatedAt: new Date().toISOString(),
    ...extra,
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
    // Sin lista: la tarjeta solo muestra el puesto propio. El puesto sale del
    // conteo de elegibles con puntaje mayor al mío (mismo campo e índice de
    // siempre); los documentos viejos sin días puntúan con su IP cruda.
    let myPosition: number | null = null;
    let total = 0;
    if (myIp !== null && Number.isFinite(myIp)) {
      const local = await loadRankingEligibility().catch(() => null);
      const canRank = local?.eligible === true;
      const days = await loadDaysActive().catch(() => null);
      const myScore = rankingScore(myIp, days);
      const [above, all] = await Promise.all([
        canRank
          ? getCountFromServer(
              query(
                collection(firestore(), PUBLIC_RANKING),
                where('eligible', '==', true),
                where('progressIndex', '>', myScore)
              )
            )
          : Promise.resolve(null),
        getCountFromServer(collection(firestore(), PUBLIC_RANKING)),
      ]);
      // Un usuario no elegible no tiene puesto en el ranking.
      myPosition =
        above !== null
          ? positionForAbove(above.data().count, isTopReserved(all.data().count))
          : null;
      total = all.data().count;
    }
    const result: PublicRankingResult = {
      rows: [],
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
