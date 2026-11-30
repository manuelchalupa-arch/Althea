import { collection, deleteDoc, doc, getDoc, getDocs, setDoc } from 'firebase/firestore'
import type { User } from 'firebase/auth'
import { currentUser } from '@/services/firebase/auth'
import { firebaseDb, isFirebaseConfigured } from '@/services/firebase/config'
import { isGroupStaff } from './groupAccess'
import type { CfGroupCoach } from './types'

/**
 * Co-entrenadores: documento por grupo y cuenta, con el propietario como
 * única autoridad. La revocación es un delete: nunca se reescribe el rol.
 * La autoridad final siguen siendo las reglas de Firestore.
 */

const GROUPS = 'cfGroups'
const COACHES = 'coaches'

function firestore() {
  if (!isFirebaseConfigured()) {
    throw new Error('Los co-entrenadores necesitan una cuenta de Althea con conexión.')
  }
  return firebaseDb()
}

function requireUser(): User {
  const user = currentUser()
  if (!user) { throw new Error('Iniciá sesión para gestionar entrenadores.') }
  return user
}

/** Ruta relativa reutilizable por la baja atómica de miembros. */
export function coachDocPath(groupId: string, uid: string): string {
  return `${GROUPS}/${groupId}/${COACHES}/${uid}`
}

export function buildCoachDoc(groupId: string, uid: string, actorUid: string, addedAt: string): CfGroupCoach {
  return { uid, groupId, addedBy: actorUid, addedAt, schemaVersion: 1 }
}

/** Chequeo de cliente; las reglas repiten todas estas condiciones. */
export function validateCoachTarget(
  group: Pick<{ ownerId: string; memberIds: string[] }, 'ownerId' | 'memberIds'>,
  actorUid: string,
  targetUid: string,
): string | null {
  if (group.ownerId !== actorUid) { return 'Solo el propietario puede nombrar entrenadores.' }
  if (!targetUid.trim()) { return 'Elegí un integrante del grupo.' }
  if (targetUid === actorUid) { return 'El propietario ya es entrenador del grupo.' }
  if (!group.memberIds.includes(targetUid)) { return 'Solo podés nombrar a un integrante vigente.' }
  return null
}

function coachFromDoc(data: Record<string, unknown>): CfGroupCoach | null {
  if (data.schemaVersion !== 1) { return null }
  if (typeof data.uid !== 'string' || typeof data.groupId !== 'string') { return null }
  return {
    uid: data.uid,
    groupId: data.groupId,
    addedBy: typeof data.addedBy === 'string' ? data.addedBy : '',
    addedAt: typeof data.addedAt === 'string' ? data.addedAt : '',
    schemaVersion: 1,
  }
}

export interface CoachStaffContext {
  id: string
  ownerId: string
  memberIds: string[]
  coach: CfGroupCoach | null
  isOwner: boolean
  isStaff: boolean
}

/** Contexto de rol del usuario actual; una lectura del grupo y, si hace falta, del coach. */
export async function getStaffContext(groupId: string): Promise<CoachStaffContext | null> {
  const user = requireUser()
  const snap = await getDoc(doc(firestore(), GROUPS, groupId))
  if (!snap.exists()) { return null }
  const data = snap.data() as Record<string, unknown>
  const ownerId = typeof data.ownerId === 'string' ? data.ownerId : ''
  const memberIds = Array.isArray(data.memberIds)
    ? data.memberIds.filter((uid): uid is string => typeof uid === 'string')
    : []
  const group = { id: groupId, ownerId, memberIds }
  const isOwner = ownerId === user.uid

  let coach: CfGroupCoach | null = null
  if (!isOwner && memberIds.includes(user.uid)) {
    const coachSnap = await getDoc(doc(firestore(), GROUPS, groupId, COACHES, user.uid))
    if (coachSnap.exists()) { coach = coachFromDoc(coachSnap.data() as Record<string, unknown>) }
  }
  return { ...group, coach, isOwner, isStaff: isGroupStaff(group, user.uid, coach) }
}

export async function listGroupCoaches(groupId: string): Promise<CfGroupCoach[]> {
  const ctx = await getStaffContext(groupId)
  if (!ctx?.isOwner) { throw new Error('Solo el propietario puede ver los entrenadores.') }
  const snap = await getDocs(collection(firestore(), GROUPS, groupId, COACHES))
  return snap.docs
    .map((item) => coachFromDoc(item.data() as Record<string, unknown>))
    .filter((item): item is CfGroupCoach => item !== null)
    .sort((a, b) => a.addedAt.localeCompare(b.addedAt))
}

export async function addGroupCoach(groupId: string, targetUid: string): Promise<CfGroupCoach> {
  const user = requireUser()
  const ctx = await getStaffContext(groupId)
  if (!ctx) { throw new Error('El grupo ya no existe.') }
  const invalid = validateCoachTarget(ctx, user.uid, targetUid)
  if (invalid) { throw new Error(invalid) }

  const ref = doc(firestore(), GROUPS, groupId, COACHES, targetUid)
  const existing = await getDoc(ref)
  if (existing.exists()) { throw new Error('Ese integrante ya es co-entrenador.') }
  const coach = buildCoachDoc(groupId, targetUid, user.uid, new Date().toISOString())
  // setDoc sin merge: si el documento apareciera entre la lectura y la
  // escritura, la regla lo trata como update y lo deniega.
  await setDoc(ref, coach)
  return coach
}

export async function revokeCoach(groupId: string, targetUid: string): Promise<void> {
  const ctx = await getStaffContext(groupId)
  if (!ctx?.isOwner) { throw new Error('Solo el propietario puede revocar entrenadores.') }
  await deleteDoc(doc(firestore(), GROUPS, groupId, COACHES, targetUid))
}
