/**
 * Ciclo que muestra Inicio: versión canónica más los días reales de la rutina
 * activa. Un día del weekMap sin ejercicios es descanso, no se rellena.
 * Compartido por Inicio, racha y progreso para que no haya dos verdades.
 */
import { getCanonicalCycle } from '@/services/planning/cycleVersions';
import { getActiveRoutine } from '@/services/storage/routineStore';
import type { UserProfile } from '@/types';
import { getCycleFromProfile, type CycleConfig } from '@/utils/cycle';

export async function resolveDisplayCycle(profile: UserProfile | null): Promise<CycleConfig> {
  const canonical = await getCanonicalCycle(profile).catch(() => getCycleFromProfile(profile));
  const active = await getActiveRoutine().catch(() => null);
  const hasDays =
    !!active &&
    Object.values(active.dayExercises || {}).some(list => Array.isArray(list) && list.length > 0);
  const weekMap = Array.isArray(active?.cycle?.weekMap) ? active.cycle.weekMap : [];
  if (!hasDays || !active?.cycle || !weekMap.length) {
    return canonical;
  }
  return {
    ...canonical,
    weekMap: weekMap.map(n => (n !== null && active.dayExercises?.[n]?.length ? n : null)),
    trainingDays: active.cycle.trainingDays ?? canonical.trainingDays,
    methodId: active.cycle.methodId ?? canonical.methodId,
  };
}
