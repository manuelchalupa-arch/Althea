/**
 * Estado de la tarjeta de ranking general en Inicio. Usa conteos agregados de
 * Firestore (nunca descarga todos los documentos ni expone la cantidad de
 * participantes) y guarda en caché solo el estado derivado (sin totales).
 */
import { currentUser } from '@/services/firebase/auth';
import { firebaseDb, isFirebaseConfigured } from '@/services/firebase/config';
import {
  collection,
  getCountFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  parsePublicRow,
  PUBLIC_RANKING,
  sortPublicRows,
  type PublicRankingRow,
} from './publicRanking';
import { loadRankingEligibility, type RankingEligibility } from './rankingEligibility';
import {
  isTopReserved,
  positionForAbove,
  RESERVED_TOP_COUNT,
  type RankingEligibilityReason,
} from './rankingPolicy';

export type RankingPodiumState = 'reserved' | 'building' | 'ready';

export interface RankingCardStatus {
  eligible: boolean;
  reasons: RankingEligibilityReason[];
  position: number | null;
  reserved: boolean;
  reservedCount: number;
  podium: RankingPodiumState;
  podiumEntries: PublicRankingRow[];
  updatedAt: string;
  offline: boolean;
  hasCache: boolean;
}

interface CachedRankingCard {
  eligible: boolean;
  reasons: RankingEligibilityReason[];
  position: number | null;
  reserved: boolean;
  podium: RankingPodiumState;
  podiumEntries: PublicRankingRow[];
  updatedAt: string;
}

const CARD_CACHE_PREFIX = 'althea:rankingCard:';
const VALID_REASONS = new Set<RankingEligibilityReason>([
  'no-routine',
  'misses',
  'weekly-sessions',
  'paused-all',
]);
const VALID_PODIUMS = new Set<RankingPodiumState>(['reserved', 'building', 'ready']);

function cacheKey(uid: string): string {
  return `${CARD_CACHE_PREFIX}${uid}`;
}

function clampIp(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function saveRankingCardCache(
  uid: string,
  status: Pick<
    RankingCardStatus,
    'eligible' | 'reasons' | 'position' | 'reserved' | 'podium' | 'podiumEntries' | 'updatedAt'
  >
): void {
  try {
    const payload: CachedRankingCard = {
      eligible: status.eligible,
      reasons: status.reasons,
      position: status.position,
      reserved: status.reserved,
      podium: status.podium,
      podiumEntries: status.podiumEntries,
      updatedAt: status.updatedAt,
    };
    localStorage.setItem(cacheKey(uid), JSON.stringify(payload));
  } catch {
    /* sin almacenamiento: el estado se muestra igual esta vez */
  }
}

export function readRankingCardCache(uid: string): CachedRankingCard | null {
  try {
    const raw = localStorage.getItem(cacheKey(uid));
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<CachedRankingCard>;
    if (
      typeof parsed.eligible !== 'boolean' ||
      typeof parsed.reserved !== 'boolean' ||
      !VALID_PODIUMS.has(parsed.podium as RankingPodiumState) ||
      typeof parsed.updatedAt !== 'string'
    ) {
      return null;
    }
    const position =
      typeof parsed.position === 'number' &&
      Number.isFinite(parsed.position) &&
      parsed.position >= 1
        ? Math.floor(parsed.position)
        : null;
    const reasons = Array.isArray(parsed.reasons)
      ? parsed.reasons.filter(
          (reason): reason is RankingEligibilityReason =>
            typeof reason === 'string' && VALID_REASONS.has(reason as RankingEligibilityReason)
        )
      : [];
    const podiumEntries = Array.isArray(parsed.podiumEntries)
      ? parsed.podiumEntries
          .map(item => parsePublicRow(item as unknown as Record<string, unknown>))
          .filter((row): row is PublicRankingRow => row !== null && row.eligible)
      : [];
    return {
      eligible: parsed.eligible,
      reasons,
      position,
      reserved: parsed.reserved,
      podium: parsed.podium as RankingPodiumState,
      podiumEntries,
      updatedAt: parsed.updatedAt,
    };
  } catch {
    return null;
  }
}

function offlineStatus(
  local: RankingEligibility,
  cached: CachedRankingCard | null
): RankingCardStatus {
  if (cached) {
    return {
      eligible: local.eligible,
      reasons: local.reasons,
      position: local.eligible ? cached.position : null,
      reserved: cached.reserved,
      reservedCount: cached.reserved ? RESERVED_TOP_COUNT : 0,
      podium: cached.podium,
      podiumEntries: local.eligible && cached.podium === 'ready' ? cached.podiumEntries : [],
      updatedAt: cached.updatedAt,
      offline: true,
      hasCache: true,
    };
  }
  // Sin caché: la reserva queda activa por defecto para no desbloquear por error.
  return {
    eligible: local.eligible,
    reasons: local.reasons,
    position: null,
    reserved: true,
    reservedCount: RESERVED_TOP_COUNT,
    podium: 'reserved',
    podiumEntries: [],
    updatedAt: '',
    offline: true,
    hasCache: false,
  };
}

export async function loadRankingCardStatus(myIp: number | null): Promise<RankingCardStatus> {
  const uid = currentUser()?.uid ?? null;
  const local = await loadRankingEligibility().catch((): RankingEligibility => ({
    eligible: false,
    reasons: ['no-routine'],
    streakDays: 0,
    hasActiveRoutine: false,
  }));
  const cached = uid ? readRankingCardCache(uid) : null;

  if (!uid || !isFirebaseConfigured()) {
    return offlineStatus(local, cached);
  }

  try {
    const db = firebaseDb();
    const participants = await getCountFromServer(collection(db, PUBLIC_RANKING));
    const reserved = isTopReserved(participants.data().count);

    let podium: RankingPodiumState = 'reserved';
    let podiumEntries: PublicRankingRow[] = [];
    if (!reserved) {
      // Un usuario no elegible no recibe podio ni ve cifras de otros: solo se
      // consultan las 3 primeras fichas elegibles cuando corresponde mostrarlas.
      if (local.eligible) {
        const top = await getDocs(
          query(
            collection(db, PUBLIC_RANKING),
            where('eligible', '==', true),
            orderBy('progressIndex', 'desc'),
            limit(3)
          )
        );
        const rows = sortPublicRows(
          top.docs
            .map(item => parsePublicRow(item.data() as Record<string, unknown>))
            .filter((row): row is PublicRankingRow => row !== null && row.eligible)
        ).slice(0, 3);
        if (rows.length >= 3) {
          podium = 'ready';
          podiumEntries = rows;
        } else {
          podium = 'building';
        }
      } else {
        podium = 'building';
      }
    }

    let position: number | null = null;
    if (local.eligible && myIp !== null && Number.isFinite(myIp)) {
      const above = await getCountFromServer(
        query(
          collection(db, PUBLIC_RANKING),
          where('eligible', '==', true),
          where('progressIndex', '>', clampIp(myIp))
        )
      );
      position = positionForAbove(above.data().count, reserved);
    }

    const status: RankingCardStatus = {
      eligible: local.eligible,
      reasons: local.reasons,
      position,
      reserved,
      reservedCount: reserved ? RESERVED_TOP_COUNT : 0,
      podium,
      podiumEntries,
      updatedAt: new Date().toISOString(),
      offline: false,
      hasCache: false,
    };
    saveRankingCardCache(uid, status);
    return status;
  } catch {
    return offlineStatus(local, cached);
  }
}
