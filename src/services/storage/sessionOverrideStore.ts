import type { Table } from 'dexie';
import { db } from './db';

export interface SessionOverrideData {
  date: string;
  overrideDay: number | null;
  changed: Record<string, any> | null;
  observation: Record<string, any> | null;
  /** Día planificado marcado como No realizado. Aditivo: no cambia el esquema. */
  notDone?: boolean | null;
}

function table(): Table<SessionOverrideData, string> {
  return db.sessionOverrides;
}

// ─── Read ───

export async function getOverrideDay(date: string): Promise<number | null> {
  const row = await table().get(date);
  return row?.overrideDay ?? null;
}

export async function getChangedData(date: string): Promise<Record<string, any> | null> {
  const row = await table().get(date);
  return row?.changed ?? null;
}

export async function getObservationData(date: string): Promise<Record<string, any> | null> {
  const row = await table().get(date);
  return row?.observation ?? null;
}

export async function hasOverride(date: string): Promise<boolean> {
  const row = await table().get(date);
  return row !== null && row !== undefined;
}

/** Día marcado como No realizado (sin sesión ficticia). */
export async function getDayNotDone(date: string): Promise<boolean> {
  const row = await table().get(date);
  return row?.notDone === true;
}

// ─── Write ───

export async function setOverride(
  date: string,
  dayN: number,
  changed: Record<string, any> | null,
  observation: Record<string, any> | null
): Promise<void> {
  // Cambiar de día cancela el "No realizado": la fecha vuelve a estar operativa.
  await table().put({ date, overrideDay: dayN, changed, observation, notDone: null });
}

export async function setDayNotDone(date: string, notDone: boolean): Promise<void> {
  const row = await table().get(date);
  await table().put({
    date,
    overrideDay: row?.overrideDay ?? null,
    changed: row?.changed ?? null,
    observation: row?.observation ?? null,
    notDone,
  });
}

export async function removeOverride(date: string): Promise<void> {
  await table().delete(date);
  try {
    const { recordDelete } = await import('@/services/firebase/sync');
    await recordDelete('sessionOverrides', date);
  } catch {
    /* noop */
  }
}

// ─── Migration from localStorage ───

export async function migrateSessionOverridesFromLocalStorage(): Promise<void> {
  const migrated = localStorage.getItem('althea:migration:sessionOverrides');
  if (migrated === 'done') {
    return;
  }

  const keys = Object.keys(localStorage).filter(
    k =>
      k.startsWith('session:override:') ||
      k.startsWith('session:changed:') ||
      k.startsWith('session:observation:')
  );

  const dates = new Set<string>();
  for (const k of keys) {
    const date = k.split(':').slice(2).join(':');
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      dates.add(date);
    }
  }

  if (dates.size === 0) {
    localStorage.setItem('althea:migration:sessionOverrides', 'done');
    return;
  }

  const existing = await table().toArray();
  const existingDates = new Set(existing.map(e => e.date));

  const toPut: SessionOverrideData[] = [];
  for (const date of dates) {
    if (existingDates.has(date)) {
      continue;
    }
    const raw = localStorage.getItem(`session:override:${date}`);
    const overrideDay = raw ? Number(raw) : null;
    if (overrideDay === null || overrideDay === undefined || Number.isNaN(overrideDay)) {
      continue;
    }

    const changedRaw = localStorage.getItem(`session:changed:${date}`);
    const observationRaw = localStorage.getItem(`session:observation:${date}`);

    toPut.push({
      date,
      overrideDay,
      changed: changedRaw ? JSON.parse(changedRaw) : null,
      observation: observationRaw ? JSON.parse(observationRaw) : null,
    });
  }

  if (toPut.length) {
    await table().bulkPut(toPut);
  }
  localStorage.setItem('althea:migration:sessionOverrides', 'done');
}
