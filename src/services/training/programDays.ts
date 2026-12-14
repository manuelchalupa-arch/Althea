/**
 * Días con entrenamiento real, compartidos por Energía, racha y métricas.
 * Cuenta igual que `energyData` desde siempre: sesión COMPLETED/PARTIAL,
 * cualquier resultado CrossFit o cualquier actividad libre.
 */
import { db } from '@/services/storage/db';

const TRAINED_STATUSES = new Set(['COMPLETED', 'PARTIAL']);

export function isTrainedStatus(status: string): boolean {
  return TRAINED_STATUSES.has(status);
}

/** Claves locales (YYYY-MM-DD) con al menos un entrenamiento desde `from`. */
export async function loadTrainedDates(from: string): Promise<Set<string>> {
  const [trainingSessions, cfResults, activitySessions] = await Promise.all([
    db.trainingSessions
      .where('calendarDate')
      .aboveOrEqual(from)
      .toArray()
      .catch(() => []),
    db.cfResults
      .where('date')
      .aboveOrEqual(from)
      .toArray()
      .catch(() => []),
    db.activitySessions
      .where('calendarDate')
      .aboveOrEqual(from)
      .toArray()
      .catch(() => []),
  ]);

  const dates = new Set<string>();
  for (const session of trainingSessions) {
    if (isTrainedStatus(String(session.sessionStatus))) {
      dates.add(String(session.calendarDate));
    }
  }
  for (const result of cfResults) {
    dates.add(String(result.date));
  }
  for (const session of activitySessions) {
    dates.add(String(session.calendarDate));
  }
  return dates;
}
