/**
 * Carga local del Índice de Progreso. Lee sesiones, series, peso y agua de
 * Dexie; no toca la red y nunca escribe. Nutrición queda fuera por diseño.
 */
import { resolveDisplayCycle } from '@/services/planning/displayCycle';
import { calcHydrationGoalMl } from '@/services/recovery/hydrationBottles';
import { db } from '@/services/storage/db';
import { isTrainedStatus, loadTrainedDates } from '@/services/training/programDays';
import type { UserProfile } from '@/types';
import { getTrainingDayForDate } from '@/utils/cycle';
import { dayKeyOffset, daysBetween, todayKey } from '@/utils/dates';
import {
  computeProgressIndex,
  emptyProgressIndex,
  PROGRESS_WINDOW_DAYS,
  selectProgressSessions,
  type HydrationDay,
  type ProgressIndexResult,
  type ProgressSessionInput,
  type ProgressSetInput,
  type WeightMeasurement,
} from './progressIndex';

export async function loadProgressIndex(): Promise<ProgressIndexResult> {
  const today = todayKey();
  const profile = (await db.userProfile.get('me').catch(() => null)) as UserProfile | null;
  if (!profile) {
    return emptyProgressIndex();
  }

  const windowStart = dayKeyOffset(today, -(PROGRESS_WINDOW_DAYS - 1));
  const [sessionsRaw, measurementsRaw, trainedDates, cycle] = await Promise.all([
    db.trainingSessions.toArray().catch(() => []),
    db.bodyMeasurements.toArray().catch(() => []),
    loadTrainedDates(windowStart),
    resolveDisplayCycle(profile),
  ]);

  const refs = sessionsRaw
    .filter(
      session =>
        isTrainedStatus(String(session.sessionStatus)) &&
        typeof session.calendarDate === 'string' &&
        session.calendarDate <= today
    )
    .map(session => ({
      sessionId: String(session.sessionId),
      date: String(session.calendarDate),
    }));
  const selection = selectProgressSessions(refs, today);
  const selectedIds = [...selection.baseline, ...selection.current].map(ref => ref.sessionId);
  const setRecords = selectedIds.length
    ? await db.setRecords
        .where('sessionId')
        .anyOf(selectedIds)
        .toArray()
        .catch(() => [])
    : [];

  const setsBySession = new Map<string, ProgressSetInput[]>();
  for (const record of setRecords) {
    const sessionId = String(record.sessionId || '');
    if (!sessionId) {
      continue;
    }
    const list = setsBySession.get(sessionId) ?? [];
    list.push({
      exerciseId: String(record.exerciseId || ''),
      mode: record.measurementMode,
      reps: Number(record.actualReps) || 0,
      weightKg: typeof record.actualWeight === 'number' ? record.actualWeight : null,
      durationSec: Number(record.actualDurationSec) || 0,
      status: String(record.status || ''),
    });
    setsBySession.set(sessionId, list);
  }

  const sessions: ProgressSessionInput[] = [...selection.baseline, ...selection.current].map(
    ref => ({
      sessionId: ref.sessionId,
      date: ref.date,
      sets: setsBySession.get(ref.sessionId) ?? [],
    })
  );

  const measurements: WeightMeasurement[] = measurementsRaw
    .filter(item => Number(item.weightKg) > 0 && typeof item.localDate === 'string')
    .map(item => ({ date: String(item.localDate), weightKg: Number(item.weightKg) }));

  const [hydrationLogs, bottleLogs] = await Promise.all([
    db.hydrationLogs
      .where('localDate')
      .aboveOrEqual(windowStart)
      .toArray()
      .catch(() => []),
    db.hydrationBottleLogs
      .where('localDate')
      .aboveOrEqual(windowStart)
      .toArray()
      .catch(() => []),
  ]);
  const waterByDate = new Map<string, number>();
  for (const log of [...hydrationLogs, ...bottleLogs]) {
    const date = String(log.localDate);
    waterByDate.set(date, (waterByDate.get(date) ?? 0) + Number(log.amountMl || 0));
  }

  const hydrationDays: HydrationDay[] = [];
  const hasPlan = cycle.weekMap.some(day => day !== null);
  const plannedDates: string[] = [];
  for (let offset = 0; offset < PROGRESS_WINDOW_DAYS; offset += 1) {
    const date = dayKeyOffset(windowStart, offset);
    const trained = trainedDates.has(date);
    if (hasPlan && date >= cycle.startDate) {
      const plan = getTrainingDayForDate(date, cycle);
      if (plan && !plan.isRest) {
        plannedDates.push(date);
      }
    }
    const weight = Number(profile.weightKg);
    if (Number.isFinite(weight) && weight > 0) {
      hydrationDays.push({
        date,
        waterMl: waterByDate.get(date) ?? 0,
        goalMl: calcHydrationGoalMl({
          weightKg: weight,
          activityLevel: profile.activityLevel,
          hasTrainingToday: trained,
        }),
      });
    }
  }

  return computeProgressIndex({
    today,
    sessions,
    measurements,
    plannedDates,
    trainedDates: [...trainedDates],
    hydrationDays,
  });
}

/**
 * Días de uso: de la primera sesión entrenada hasta hoy (inclusive). Es la
 * antigüedad que pondera el puntaje del ranking; nulo mientras no haya sesiones.
 */
export async function loadDaysActive(): Promise<number | null> {
  const today = todayKey();
  const sessions = await db.trainingSessions.toArray().catch(() => []);
  const dates = sessions
    .filter(
      session =>
        isTrainedStatus(String(session.sessionStatus)) &&
        typeof session.calendarDate === 'string' &&
        session.calendarDate <= today
    )
    .map(session => String(session.calendarDate))
    .sort();
  if (!dates.length) {
    return null;
  }
  return daysBetween(dates[0], today) + 1;
}
