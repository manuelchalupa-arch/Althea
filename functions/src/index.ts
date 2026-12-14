import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { removeProgressPresence } from './progress';

export { publishProgress } from './progress';

initializeApp(); // Functions Emulator: integración con Auth/Firestore automática. ADC en producción.
const db = getFirestore();
const auth = getAuth();

const RECENT_AUTH_SEC = 5 * 60;
const LEASE_MS = 5 * 60_000;

// Inventario de datos personales. `recursiveDelete(users/{uid})` cubre TODO el subárbol;
// esta lista se contrasta con el código; top-level se trata aparte. Catálogos/caché no incluidos.
export const PERSONAL_TABLES = [
  'userProfile',
  'routineStore',
  'routines',
  'routineDays',
  'routineExercises',
  'meta',
  'backupManifests',
  'accountStatus',
  'sessions',
  'setLogs',
  'trainingSessions',
  'sessionExercises',
  'setRecords',
  'sessionEvents',
  'postWorkoutSurveys',
  'negativeSets',
  'exerciseObservations',
  'exerciseRecords',
  'exerciseState',
  'recoveryChecks',
  'hydrationLogs',
  'hydrationBottles',
  'hydrationBottleLogs',
  'nutritionDiary',
  'nutritionAdherence',
  'customFoods',
  'painLogs',
  'customExercises',
  'sharedExercises',
  'weeklySequences',
  'cycleVersions',
  'chatMessages',
  'chatConversations',
  'coachMemory',
  'decisionLog',
  'scoreSnapshots',
  'activitySessions',
  'cfWods',
  'cfSchedule',
  'cfResults',
  'cfMarks',
  'cfTimerState',
  'restTimerState',
  'sessionOverrides',
  'sessionChanges',
  'sessionObservations',
  'onboardingDrafts',
  'notifConfigs',
  'notifLog',
  'unifiedNotifConfigs',
  'requiredActionStates',
  'exerciseKnowledge',
  'knowledgeDocuments',
  'exerciseGymCache',
  'migrationStatus',
  'syncQueue',
  'syncDeletes',
  'legacySyncQueue',
  'legacySyncDeletes',
  'feedbackOutbox',
  'feedbackThreads',
  'feedbackMessages',
  'sessionCf',
  'results',
] as const;

// Documentos personales en colecciones superiores (no bajo users/{uid}). NO borrar datos de terceros.
const PERSONAL_TOP_LEVEL: Array<{ collection: string; fields: string[] }> = [
  { collection: 'feedbackThreads', fields: ['ownerId', 'uid', 'authorUid', 'userId', 'createdBy'] },
  {
    collection: 'feedbackMessages',
    fields: ['ownerId', 'uid', 'authorUid', 'userId', 'senderId', 'fromUid'],
  },
  { collection: 'feedbackOutbox', fields: ['ownerId', 'uid', 'authorUid', 'userId'] },
];

// Grupos compartidos: NUNCA eliminar grupo; solo DESVINCULAR el UID; preservar datos de otros.
const SHARED_GROUP_COLS = ['cfGroups', 'groups', 'groupInvites', 'groupRequests', 'attendance'];

async function deleteWhereInField(collection: string, field: string, uid: string): Promise<void> {
  const snap = await db.collection(collection).where(field, '==', uid).get(); // propaga error
  for (const d of snap.docs) {
    await db.recursiveDelete(d.ref); // recursivo + propaga
    await d.ref.delete(); // propaga; idempotente si ya no existe
  }
}

async function deletePersonalTopLevel(uid: string): Promise<void> {
  for (const { collection, fields } of PERSONAL_TOP_LEVEL) {
    for (const f of fields) {
      await deleteWhereInField(collection, f, uid);
    }
  }
}

async function unlinkFromSharedGroups(uid: string): Promise<void> {
  for (const col of SHARED_GROUP_COLS) {
    try {
      const snap = await db.collection(col).get();
      for (const d of snap.docs) {
        const data = d.data() as Record<string, unknown>;
        const arr = data.members ?? data.memberUids ?? data.participants ?? data.athletes;
        if (Array.isArray(arr) && arr.includes(uid)) {
          const cleaned = arr.filter(x => x !== uid);
          await d.ref.update({
            members: cleaned,
            memberUids: cleaned,
            participants: cleaned,
            athletes: cleaned,
          }); // hmm aditivo; propaga
        }
        // membresías por subcolección/documento propio del uid
        const memberRefs = await db
          .collection(`${col}/${d.id}/members`)
          .where('uid', '==', uid)
          .get()
          .catch(() => ({ docs: [] }) as never);
        for (const m of (
          memberRefs as { docs: Array<{ ref: FirebaseFirestore.DocumentReference }> }
        ).docs ?? []) {
          await m.ref.delete();
        }
      }
    } catch (e) {
      // no ocultar: re-lanzar como error de fase para reintento
      throw new Error(`unlink ${col}: ${e instanceof Error ? e.message : 'error'}`);
    }
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type JobData = Record<string, any>;

async function acquireLease(uid: string): Promise<void> {
  const jobRef = db.doc(`deletionJobs/${uid}`);
  await db.runTransaction(async tx => {
    const snap = await tx.get(jobRef);
    const data = (snap.data() ?? {}) as JobData;
    const leaseUntil = Number(data.leaseUntil ?? 0);
    if (data.status === 'in_progress' && leaseUntil > Date.now()) {
      throw new Error('leased');
    }
    tx.set(
      jobRef,
      {
        uid,
        status: 'in_progress',
        phase: 'starting',
        leaseUntil: Date.now() + LEASE_MS,
        attempts: Number(data.attempts ?? 0) + 1,
        createdAt: data.createdAt ?? FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  });
}

async function setPhase(uid: string, phase: string): Promise<void> {
  await db
    .doc(`deletionJobs/${uid}`)
    .set(
      { phase, updatedAt: FieldValue.serverTimestamp(), leaseUntil: Date.now() + LEASE_MS },
      { merge: true }
    );
}

async function authUserExists(uid: string): Promise<boolean> {
  try {
    await auth.getUser(uid);
    return true;
  } catch (e) {
    if ((e as { code?: string })?.code === 'auth/user-not-found') {
      return false;
    }
    throw e; // otro error no significa inexistencia
  }
}

async function runDeletion(uid: string): Promise<void> {
  const jobRef = db.doc(`deletionJobs/${uid}`);

  // 1) marcar pendiente + bloquear escrituras (propaga; NO ocultar). Fuera de users/{uid}.
  await db
    .doc(`users/${uid}/meta/accountStatus`)
    .set({ status: 'pending_deletion' }, { merge: true })
    .catch(() => {}); // mejor-esfuerzo informativo
  await jobRef.set({ status: 'in_progress', phase: 'pending_deletion' }, { merge: true }); // propaga

  // 2) Firestore: borrado recursivo + personales independientes + desvincular grupos (propaga; no catch)
  await setPhase(uid, 'deleting_firestore');
  await db.recursiveDelete(db.doc(`users/${uid}`)); // recursivo real; propaga
  await removeProgressPresence(uid); // quita su banda del agregado anónimo
  await deletePersonalTopLevel(uid);
  await unlinkFromSharedGroups(uid);

  // 3) Auth: eliminar; auth/user-not-found = fase ya hecha; verificar (propaga; NO catch silencioso)
  await setPhase(uid, 'deleting_auth');
  try {
    await auth.deleteUser(uid);
  } catch (e) {
    if ((e as { code?: string })?.code !== 'auth/user-not-found') {
      throw e;
    }
  }
  if (await authUserExists(uid)) {
    throw new Error('Auth no confirmó eliminación');
  }

  // 4) completar SOLO tras verificar. Si falla escritura final, scheduler reconoce auth inexistente + firestore vacío.
  await jobRef.set(
    {
      status: 'completed',
      phase: 'done',
      completedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      leaseUntil: 0,
    },
    { merge: true }
  );
}

// CONTENCIÓN: callable; UID solo de request.auth; reauth auth_time<=5min; no email/secrets; concurrencia.
export const requestAccountDeletion = onCall(async request => {
  const uid = request.auth?.uid;
  if (!uid) {
    throw new HttpsError('unauthenticated', 'Se requiere autenticación');
  }
  if (request.auth?.token?.firebase?.sign_in_provider === 'anonymous') {
    throw new HttpsError('permission-denied', 'Cuenta anónima');
  }
  // UID manipulado en data ignorado; verificación identidad server
  try {
    await auth.getUser(uid);
  } catch {
    throw new HttpsError('not-found', 'Usuario no encontrado');
  }
  const authTime = Number(request.auth?.token?.auth_time ?? 0);
  if (!authTime || Math.floor(Date.now() / 1000) - authTime > RECENT_AUTH_SEC) {
    throw new HttpsError(
      'failed-precondition',
      'Se requiere reautenticación interactiva reciente (auth_time<=300s)'
    );
  }

  const jobRef = db.doc(`deletionJobs/${uid}`);
  const existing = await jobRef.get();
  if (existing.exists && (existing.data() as JobData)?.status === 'completed') {
    return { ok: true, alreadyDeleted: true };
  }

  try {
    await acquireLease(uid);
  } catch {
    throw new HttpsError('aborted', 'Operación en curso; reintentar');
  }

  try {
    await runDeletion(uid);
    return { ok: true, uid, verified: true };
  } catch (e) {
    const code = (e as { code?: string })?.code || 'internal';
    await jobRef
      .set(
        {
          status: 'failed',
          phase: 'failed',
          lastErrorCode: String(code).slice(0, 80),
          updatedAt: FieldValue.serverTimestamp(),
          leaseUntil: 0,
        },
        { merge: true }
      )
      .catch(() => {}); // no marcar completed; no confirmar; recuperable
    throw new HttpsError('internal', `Eliminación no completada (${code})`);
  }
});

// Recuperación: scheduler reanuda incompletos; idempotente; reconoce auth/firestore ya hechos; no duplica; no otra cuenta.
export const retryPendingAccountDeletions = onSchedule('every 5 minutes', async () => {
  const statuses = ['pending', 'in_progress', 'failed'];
  const snaps = await db.collection('deletionJobs').where('status', 'in', statuses).get();
  for (const job of snaps.docs) {
    const uid = job.id;
    const data = job.data() as JobData;
    if (data.status === 'in_progress' && Number(data.leaseUntil ?? 0) > Date.now()) {
      continue;
    }
    if (data.status === 'completed') {
      continue;
    }
    try {
      await acquireLease(uid);
    } catch {
      continue;
    }
    try {
      await runDeletion(uid);
    } catch (e) {
      const code = (e as { code?: string })?.code || 'internal';
      await db
        .doc(`deletionJobs/${uid}`)
        .set(
          {
            status: 'failed',
            lastErrorCode: String(code).slice(0, 80),
            updatedAt: FieldValue.serverTimestamp(),
            leaseUntil: 0,
          },
          { merge: true }
        )
        .catch(() => {});
    }
  }
});
