/**
 * Grupos informales de gym (amigos entrenando juntos), separados de CrossFit.
 * La fuente de verdad es Firestore; Dexie solo cachea el último ranking leído.
 */
import { currentUser } from '@/services/firebase/auth';
import { firebaseDb, isFirebaseConfigured } from '@/services/firebase/config';
import type { User } from 'firebase/auth';
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { withCache } from './cache';
import type { RankingResult, SocialEntry, SocialGroup } from './types';

const GROUPS = 'socialGroups';
const INVITES = 'socialInvites';
const ENTRIES = 'entries';
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

function firestore() {
  if (!isFirebaseConfigured()) {
    throw new Error('Los grupos necesitan una cuenta de Althea con conexión.');
  }
  return firebaseDb();
}

function requireUser(): User {
  const user = currentUser();
  if (!user) {
    throw new Error('Iniciá sesión para usar los grupos.');
  }
  return user;
}

export function socialGroupsAvailable(): boolean {
  return isFirebaseConfigured() && !!currentUser();
}

export function displayNameOf(user: User): string {
  const raw = user.displayName?.trim() || user.email?.split('@')[0]?.trim() || 'Atleta';
  return raw.slice(0, 80);
}

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) {
    return 'AL';
  }
  return (parts[0][0] + (parts[1]?.[0] ?? '')).toUpperCase();
}

function generateInviteCode(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join('');
}

/** Evita colisiones: el id de la invitación es el código y no se puede sobrescribir. */
async function unusedInviteCode(): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = generateInviteCode();
    const snap = await getDoc(doc(firestore(), INVITES, code));
    if (!snap.exists()) {
      return code;
    }
  }
  throw new Error('No se pudo generar un código de invitación. Probá de nuevo.');
}

function groupFromDoc(id: string, data: Record<string, unknown>): SocialGroup {
  const memberIds = Array.isArray(data.memberIds)
    ? data.memberIds.filter((value): value is string => typeof value === 'string')
    : [];
  const rawNames = data.memberNames;
  const memberNames =
    rawNames && typeof rawNames === 'object'
      ? Object.fromEntries(
          Object.entries(rawNames as Record<string, unknown>)
            .filter(([, value]) => typeof value === 'string')
            .map(([key, value]) => [key, value as string])
        )
      : {};
  return {
    id,
    name: typeof data.name === 'string' ? data.name : '',
    description: typeof data.description === 'string' ? data.description : '',
    ownerId: typeof data.ownerId === 'string' ? data.ownerId : '',
    ownerName: typeof data.ownerName === 'string' ? data.ownerName : '',
    memberIds,
    memberNames,
    inviteCode: typeof data.inviteCode === 'string' ? data.inviteCode : '',
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : '',
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
  };
}

function entryFromDoc(data: Record<string, unknown>): SocialEntry {
  const number = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return {
    uid: typeof data.uid === 'string' ? data.uid : '',
    name: typeof data.name === 'string' ? data.name : 'Atleta',
    initials: typeof data.initials === 'string' ? data.initials : 'AL',
    weekStart: typeof data.weekStart === 'string' ? data.weekStart : '',
    sessions: number(data.sessions),
    weekVolumeKg: number(data.weekVolumeKg),
    avgDensity: number(data.avgDensity),
    energyPoints: number(data.energyPoints),
    perfectDays: number(data.perfectDays),
    e1rmBest: number(data.e1rmBest),
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
  };
}

export async function listMyGroups(): Promise<SocialGroup[]> {
  const user = requireUser();
  const snap = await getDocs(
    query(collection(firestore(), GROUPS), where('memberIds', 'array-contains', user.uid))
  );
  return snap.docs
    .map(item => groupFromDoc(item.id, item.data() as Record<string, unknown>))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function getGroup(groupId: string): Promise<SocialGroup | null> {
  requireUser();
  const snap = await getDoc(doc(firestore(), GROUPS, groupId));
  return snap.exists() ? groupFromDoc(groupId, snap.data() as Record<string, unknown>) : null;
}

export async function createGroup(input: {
  name: string;
  description?: string;
}): Promise<SocialGroup> {
  const user = requireUser();
  const name = input.name.trim().slice(0, 40);
  const description = (input.description ?? '').trim().slice(0, 120);
  if (name.length < 2) {
    throw new Error('Poné un nombre de al menos 2 letras.');
  }
  const inviteCode = await unusedInviteCode();
  const now = new Date().toISOString();
  const id = doc(collection(firestore(), GROUPS)).id;
  const displayName = displayNameOf(user);
  const group: SocialGroup = {
    id,
    name,
    description,
    ownerId: user.uid,
    ownerName: displayName,
    memberIds: [user.uid],
    memberNames: { [user.uid]: displayName },
    inviteCode,
    createdAt: now,
    updatedAt: now,
  };
  await setDoc(doc(firestore(), GROUPS, id), group);
  await setDoc(doc(firestore(), INVITES, inviteCode), {
    groupId: id,
    createdBy: user.uid,
    createdAt: now,
  });
  return group;
}

export async function joinGroupByCode(rawCode: string): Promise<SocialGroup> {
  const user = requireUser();
  const code = rawCode.trim().toLowerCase();
  if (!/^[a-z0-9]{6,12}$/.test(code)) {
    throw new Error('El código no tiene el formato esperado.');
  }
  const inviteSnap = await getDoc(doc(firestore(), INVITES, code));
  if (!inviteSnap.exists()) {
    throw new Error('Ese código no existe o fue revocado.');
  }
  const groupId = String((inviteSnap.data() as { groupId?: unknown }).groupId ?? '');
  const group = groupId ? await getGroup(groupId) : null;
  if (!group) {
    throw new Error('El grupo ya no está disponible.');
  }
  if (group.memberIds.includes(user.uid)) {
    return group;
  }
  const name = displayNameOf(user);
  await updateDoc(doc(firestore(), GROUPS, groupId), {
    memberIds: arrayUnion(user.uid),
    [`memberNames.${user.uid}`]: name,
    lastUsedInviteCode: code,
    updatedAt: new Date().toISOString(),
  });
  return {
    ...group,
    memberIds: [...group.memberIds, user.uid],
    memberNames: { ...group.memberNames, [user.uid]: name },
  };
}

export async function leaveGroup(groupId: string): Promise<void> {
  const user = requireUser();
  const group = await getGroup(groupId);
  if (!group) {
    return;
  }
  if (group.ownerId === user.uid) {
    throw new Error('Quien creó el grupo no puede salir sin transferirlo.');
  }
  await updateDoc(doc(firestore(), GROUPS, groupId), {
    memberIds: arrayRemove(user.uid),
    [`memberNames.${user.uid}`]: deleteField(),
    updatedAt: new Date().toISOString(),
  });
  await deleteDoc(doc(firestore(), GROUPS, groupId, ENTRIES, user.uid)).catch(() => undefined);
}

export async function publishEntry(
  groupId: string,
  input: Omit<SocialEntry, 'uid' | 'name' | 'initials' | 'updatedAt'>
): Promise<SocialEntry> {
  const user = requireUser();
  const entry: SocialEntry = {
    ...input,
    uid: user.uid,
    name: displayNameOf(user),
    initials: initialsOf(displayNameOf(user)),
    updatedAt: new Date().toISOString(),
  };
  await setDoc(doc(firestore(), GROUPS, groupId, ENTRIES, user.uid), entry);
  return entry;
}

export async function loadGymRanking(groupId: string): Promise<RankingResult<SocialEntry>> {
  requireUser();
  return withCache<SocialEntry>(groupId, 'gym', async () => {
    const snap = await getDocs(collection(firestore(), GROUPS, groupId, ENTRIES));
    return snap.docs
      .map(item => entryFromDoc(item.data() as Record<string, unknown>))
      .sort(
        (a, b) =>
          b.weekVolumeKg - a.weekVolumeKg || b.sessions - a.sessions || a.name.localeCompare(b.name)
      );
  });
}
