/**
 * Ranking CrossFit dentro del box, sin exponer resultados privados: cada atleta
 * publica su propio resumen semanal en `cfGroups/{id}/rankEntries/{uid}`.
 * Asistencia efectiva = días programados sin ausencia propia; los resultados
 * enviados se cuentan aparte.
 */
import { getPublishedWeek } from '@/services/crossfit/groups/programmingService';
import { listMyAbsences, listWeekResults } from '@/services/crossfit/groups/resultsService';
import type { CfGroup } from '@/services/crossfit/groups/types';
import { currentUser } from '@/services/firebase/auth';
import { firebaseDb, isFirebaseConfigured } from '@/services/firebase/config';
import { todayKey, weekStartKey } from '@/utils/dates';
import { collection, doc, getDocs, setDoc } from 'firebase/firestore';
import { withCache } from './cache';
import { displayNameOf, initialsOf } from './groups';
import type { CfRankEntry, RankingResult } from './types';

function firestore() {
  if (!isFirebaseConfigured()) {
    throw new Error('Los grupos necesitan una cuenta de Althea con conexión.');
  }
  return firebaseDb();
}

function entryFromDoc(data: Record<string, unknown>): CfRankEntry {
  const number = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return {
    uid: typeof data.uid === 'string' ? data.uid : '',
    name: typeof data.name === 'string' ? data.name : 'Atleta',
    initials: typeof data.initials === 'string' ? data.initials : 'AL',
    weekStart: typeof data.weekStart === 'string' ? data.weekStart : '',
    shift: typeof data.shift === 'string' ? data.shift : '',
    programmedDays: number(data.programmedDays),
    attendanceDays: number(data.attendanceDays),
    wodResults: number(data.wodResults),
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
  };
}

/** Publica el resumen propio y devuelve el ranking del box para esta semana. */
export async function publishAndLoadCfRanking(
  group: CfGroup,
  shift = ''
): Promise<RankingResult<CfRankEntry>> {
  const user = currentUser();
  if (!user) {
    throw new Error('Iniciá sesión para ver el ranking del box.');
  }
  const week = weekStartKey(todayKey());
  const cleanShift = shift.trim().slice(0, 20);
  let entry: CfRankEntry | null = null;

  try {
    const [version, results, absences] = await Promise.all([
      getPublishedWeek(group.id, week),
      listWeekResults(group.id, week),
      listMyAbsences(group.id, week),
    ]);
    const programmedDates = new Set(
      (version?.days ?? []).filter(day => day.kind === 'session').map(day => day.date)
    );
    const resultDates = new Set(results.map(result => result.programDate));
    const absenceDates = new Set(
      absences
        .map(item => item.date)
        .filter(date => programmedDates.has(date) && !resultDates.has(date))
    );
    const name = group.memberNames[user.uid] || displayNameOf(user);
    entry = {
      uid: user.uid,
      name,
      initials: initialsOf(name),
      weekStart: week,
      shift: cleanShift,
      programmedDays: programmedDates.size,
      attendanceDays: Math.max(0, programmedDates.size - absenceDates.size),
      wodResults: resultDates.size,
      updatedAt: new Date().toISOString(),
    };
    await setDoc(doc(firestore(), 'cfGroups', group.id, 'rankEntries', user.uid), entry);
  } catch {
    // Sin red o sin programación publicada: se intenta leer el ranking/caché.
  }

  return withCache<CfRankEntry>(group.id, 'crossfit', async () => {
    const snap = await getDocs(collection(firestore(), 'cfGroups', group.id, 'rankEntries'));
    const rows = snap.docs.map(item => entryFromDoc(item.data() as Record<string, unknown>));
    if (entry && !rows.some(row => row.uid === entry?.uid)) {
      rows.push(entry);
    }
    return rows.sort(
      (a, b) =>
        b.attendanceDays - a.attendanceDays ||
        b.wodResults - a.wodResults ||
        a.name.localeCompare(b.name)
    );
  });
}
