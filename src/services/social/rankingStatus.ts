/**
 * Estado de la tarjeta de ranking general en Inicio. Usa conteos agregados de
 * Firestore (nunca descarga todos los documentos ni expone la cantidad de
 * participantes) y guarda en caché solo el estado derivado (sin totales).
 * Solo interesa el puesto propio: no se lista ni se muestra a otras personas.
 */
import { currentUser } from '@/services/firebase/auth';
import { firebaseDb, isFirebaseConfigured } from '@/services/firebase/config';
import { collection, getCountFromServer, query, where } from 'firebase/firestore';
import { loadDaysActive } from './progressData';
import { PUBLIC_RANKING } from './publicRanking';
import { loadRankingEligibility, type RankingEligibility } from './rankingEligibility';
import {
  isTopReserved,
  positionForAbove,
  rankingScore,
  RESERVED_TOP_COUNT,
  type RankingEligibilityReason,
} from './rankingPolicy';

export interface RankingCardStatus {
  eligible: boolean;
  reasons: RankingEligibilityReason[];
  position: number | null;
  reserved: boolean;
  reservedCount: number;
  updatedAt: string;
  offline: boolean;
  hasCache: boolean;
}

interface CachedRankingCard {
  eligible: boolean;
  reasons: RankingEligibilityReason[];
  position: number | null;
  reserved: boolean;
  updatedAt: string;
}

const CARD_CACHE_PREFIX = 'althea:rankingCard:';
const VALID_REASONS = new Set<RankingEligibilityReason>([
  'no-routine',
  'misses',
  'weekly-sessions',
  'paused-all',
]);

function cacheKey(uid: string): string {
  return `${CARD_CACHE_PREFIX}${uid}`;
}

export function saveRankingCardCache(
  uid: string,
  status: Pick<RankingCardStatus, 'eligible' | 'reasons' | 'position' | 'reserved' | 'updatedAt'>
): void {
  try {
    const payload: CachedRankingCard = {
      eligible: status.eligible,
      reasons: status.reasons,
      position: status.position,
      reserved: status.reserved,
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
    return {
      eligible: parsed.eligible,
      reasons,
      position,
      reserved: parsed.reserved,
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

    let position: number | null = null;
    if (local.eligible && myIp !== null && Number.isFinite(myIp)) {
      // El puesto se mide contra el puntaje propio (IP + días de uso), que es
      // lo mismo que se publica en `progressIndex`.
      const days = await loadDaysActive().catch(() => null);
      const above = await getCountFromServer(
        query(
          collection(db, PUBLIC_RANKING),
          where('eligible', '==', true),
          where('progressIndex', '>', rankingScore(myIp, days))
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
