/**
 * Podio semanal entre grupos. La medida es el IP: promedio de los integrantes
 * calibrados de cada grupo. Lo publica cualquier integrante al abrir su grupo
 * y lo puede leer cualquier persona autenticada. Sin Cloud Functions.
 */
import { firebaseDb, isFirebaseConfigured } from '@/services/firebase/config';
import { todayKey, weekStartKey } from '@/utils/dates';
import { collection, doc, getDocs, query, setDoc, where } from 'firebase/firestore';
import type { SocialEntry, SocialGroup } from './types';

export const GROUP_STATS = 'socialGroupStats';
export const PODIUM_CACHE_KEY = 'althea:groupPodium';
export const PODIUM_SIZE = 3;
export const PODIUM_MIN_MEMBERS = 2;
export const PODIUM_MIN_IP = 2;

export interface GroupPodiumRow {
  groupId: string;
  name: string;
  avgIp: number;
  ipCount: number;
  memberCount: number;
}

export interface GroupPodiumResult {
  rows: GroupPodiumRow[];
  updatedAt: string;
  offline: boolean;
}

export type GroupSummary = GroupPodiumRow & { weekStart: string };

function firestore() {
  if (!isFirebaseConfigured()) {
    throw new Error('El podio necesita una cuenta de Althea con conexión.');
  }
  return firebaseDb();
}

/** Promedio de IP de quienes ya tienen IP; los que calibran no cuentan. */
export function summarizeGroup(
  group: Pick<SocialGroup, 'id' | 'name' | 'memberIds'>,
  entries: SocialEntry[]
): GroupSummary {
  const ips = entries
    .map(entry => entry.progressIndex)
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
    .map(value => Math.max(0, Math.min(100, value)));
  const avgIp = ips.length
    ? Math.round((ips.reduce((sum, value) => sum + value, 0) / ips.length) * 10) / 10
    : 0;
  return {
    groupId: group.id,
    name: group.name,
    weekStart: weekStartKey(todayKey()),
    avgIp,
    ipCount: ips.length,
    memberCount: group.memberIds.length,
  };
}

/** Un grupo de una sola persona, o sin dos IP, no compite en el podio. */
export function isPodiumEligible(row: GroupPodiumRow): boolean {
  return row.memberCount >= PODIUM_MIN_MEMBERS && row.ipCount >= PODIUM_MIN_IP;
}

/** IP descendente; empate por nombre para que el orden sea estable. */
export function sortPodium(rows: GroupPodiumRow[]): GroupPodiumRow[] {
  return [...rows].sort((a, b) => b.avgIp - a.avgIp || a.name.localeCompare(b.name));
}

export function topPodium(rows: GroupPodiumRow[]): GroupPodiumRow[] {
  return sortPodium(rows.filter(isPodiumEligible)).slice(0, PODIUM_SIZE);
}

function parseRow(data: Record<string, unknown>): GroupPodiumRow {
  const number = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return {
    groupId: typeof data.groupId === 'string' ? data.groupId : '',
    name: typeof data.name === 'string' ? data.name : 'Grupo',
    avgIp: Math.max(0, Math.min(100, number(data.avgIp))),
    ipCount: Math.max(0, Math.floor(number(data.ipCount))),
    memberCount: Math.max(0, Math.floor(number(data.memberCount))),
  };
}

interface PodiumCache {
  weekStart: string;
  rows: GroupPodiumRow[];
  updatedAt: string;
}

function saveCache(weekStart: string, result: GroupPodiumResult): void {
  try {
    localStorage.setItem(
      PODIUM_CACHE_KEY,
      JSON.stringify({ weekStart, rows: result.rows, updatedAt: result.updatedAt })
    );
  } catch {
    /* sin almacenamiento: el podio se muestra igual esta vez */
  }
}

function readCache(weekStart: string): Omit<GroupPodiumResult, 'offline'> | null {
  try {
    const raw = localStorage.getItem(PODIUM_CACHE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<PodiumCache>;
    if (parsed.weekStart !== weekStart || !Array.isArray(parsed.rows)) {
      return null;
    }
    return {
      rows: parsed.rows.map(row => parseRow(row as unknown as Record<string, unknown>)),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  } catch {
    return null;
  }
}

export async function publishGroupSummary(
  group: Pick<SocialGroup, 'id' | 'name' | 'memberIds'>,
  entries: SocialEntry[]
): Promise<void> {
  const summary = summarizeGroup(group, entries);
  await setDoc(doc(firestore(), GROUP_STATS, group.id), {
    ...summary,
    updatedAt: new Date().toISOString(),
  });
}

export async function loadGroupPodium(): Promise<GroupPodiumResult> {
  const weekStart = weekStartKey(todayKey());
  try {
    const snap = await getDocs(
      query(collection(firestore(), GROUP_STATS), where('weekStart', '==', weekStart))
    );
    const rows = topPodium(
      snap.docs
        .map(item => parseRow(item.data() as Record<string, unknown>))
        .filter(row => row.groupId !== '')
    );
    const result: GroupPodiumResult = {
      rows,
      updatedAt: new Date().toISOString(),
      offline: false,
    };
    saveCache(weekStart, result);
    return result;
  } catch (error) {
    const cached = readCache(weekStart);
    if (cached) {
      return { ...cached, offline: true };
    }
    throw error;
  }
}
