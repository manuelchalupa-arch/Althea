/**
 * Elegibilidad local para el ranking general. Se calcula en el dispositivo
 * (autodeclarada) a partir de rutina, sesiones, pausas y marcas de descanso.
 */
import { computeStreakV2 } from '@/services/streak/streak';
import { loadStreakEligibilitySnapshot } from '@/services/streak/streakData';
import {
  clampStreakDays,
  computeRankingEligibility,
  type RankingEligibilityReason,
} from './rankingPolicy';

export interface RankingEligibility {
  eligible: boolean;
  reasons: RankingEligibilityReason[];
  streakDays: number;
  hasActiveRoutine: boolean;
}

export async function loadRankingEligibility(): Promise<RankingEligibility> {
  const snapshot = await loadStreakEligibilitySnapshot();
  if (snapshot.kind !== 'ok') {
    return {
      eligible: false,
      reasons: ['no-routine'],
      streakDays: 0,
      hasActiveRoutine: false,
    };
  }
  const result = computeRankingEligibility({
    hasActiveRoutine: true,
    today: snapshot.today,
    days: snapshot.days,
    weekRestQuota: snapshot.weekRestQuota,
  });
  const state = computeStreakV2(snapshot.days, snapshot.today, {
    weekRestQuota: snapshot.weekRestQuota,
  });
  return {
    ...result,
    streakDays: clampStreakDays(state.days),
    hasActiveRoutine: true,
  };
}
