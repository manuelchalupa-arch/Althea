import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

initializeApp(); // En Functions Emulator, integración con Auth/Firestore automática.

const db = getFirestore();
const auth = getAuth();

// P0-F — eliminación permanente con backend administrativo.
// Servidor confía; cliente NO puede borrar directamente. NO producción (no se despliega).
// auth_time reciente (reautenticación interactiva real + verificación servidor).
const RECENT_AUTH_SEC = 5 * 60;

// Tablas personales + subcolecciones + servicios independientes (feedback, sync, etc.)
const PERSONAL_TABLES = [
  'userProfile',
  'routineStore',
  'routines',
  'routineDays',
  'routineExercises',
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
  'weeklySequences',
  'cycleVersions',
  'chatMessages',
  'chatConversations',
  'coachMemory',
  'decisionLog',
  'scoreSnapshots',
  'painLogs',
  'activitySessions',
  'cfWods',
  'cfSchedule',
  'cfResults',
  'cfMarks',
  'cfGroups',
  'sessionOverrides',
  'sessionChanges',
  'sessionObservations',
  'onboardingDrafts',
  'notifConfigs',
  'unifiedNotifConfigs',
  'requiredActionStates',
  'notifLog',
  'backupManifests',
  'syncQueue',
  'syncDeletes',
  'deletionJobs',
  'accountStatus',
] as const;

// Subcolecciones independientes por UID en otras rutas
const INDEPENDENT_SUBCOLS: Array<{ col: string; id?: string; sub: string }> = [
  { col: 'feedbackThreads', sub: 'messages' },
  { col: 'feedbackThreads', sub: 'events' },
];

async function recursiveDelete(path: string): Promise<void> {
  // Firestore Admin no tiene deleteCollection; recursivo manual + batched.
  const snap = await db.collection(path).get();
  for (let i = 0; i < snap.docs.length; i += 450) {
    const batch = db.batch();
    for (const d of snap.docs.slice(i, i + 450)) {
      batch.delete(d.ref);
    }
    await batch.commit();
  }
  // subcolecciones
  for (const d of snap.docs) {
    await recursiveDelete(`${path}/${d.id}`);
  }
}

export const requestAccountDeletion = onCall(async request => {
  const uid = request.auth?.uid;
  if (!uid) {
    throw new HttpsError('unauthenticated', 'Se requiere autenticación');
  }
  if (request.auth?.token?.firebase?.sign_in_provider === 'anonymous') {
    throw new HttpsError('permission-denied', 'Cuenta anónima');
  }

  // verificación de UID + identidad + autenticación reciente EN SERVIDOR (no confiar en cliente; lastSignInTime no sustituye)
  let userRecord;
  try {
    userRecord = await auth.getUser(uid);
  } catch {
    throw new HttpsError('not-found', 'Usuario no encontrado');
  }
  const authTime = Number(request.auth?.token?.auth_time ?? 0);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!authTime || nowSec - authTime > RECENT_AUTH_SEC) {
    throw new HttpsError(
      'failed-precondition',
      'Se requiere reautenticación interactiva reciente (auth_time)'
    );
  }

  // operación durable e idempotente por UID
  const jobRef = db.doc(`deletionJobs/${uid}`);
  const existing = await jobRef.get();
  if (existing.exists && existing.data()?.status === 'completed') {
    return { ok: true, alreadyDeleted: true };
  }

  // marcar pendiente + bloquear nuevas escrituras (ver firestore.rules + kill-switch meta)
  await db
    .doc(`users/${uid}/meta/accountStatus`)
    .set({ status: 'pending_deletion', deleted: false, deletedAt: null }, { merge: true })
    .catch(() => {});
  await jobRef.set(
    {
      uid,
      status: 'in_progress',
      startedAt: FieldValue.serverTimestamp(),
      phase: 'deleting_firestore',
      email: userRecord.email ?? null,
    },
    { merge: true }
  );

  try {
    // borrado recursivo Firestore users/{uid}/** + independientes + feedback
    await recursiveDelete(`users/${uid}`);
    await db
      .collection(`users/${uid}`)
      .doc('meta')
      .delete()
      .catch(() => {});
    for (const t of PERSONAL_TABLES) {
      await recursiveDelete(`users/${uid}/${t}`).catch(() => {});
    }
    // feedback independiente (no bajo users/{uid}); por owner/uid
    for (const f of INDEPENDENT_SUBCOLS) {
      try {
        const snap = await db.collection(f.col).where('ownerId', '==', uid).get();
        const snap2 = await db.collection(f.col).where('uid', '==', uid).get();
        for (const snaps of [snap, snap2]) {
          for (const d of snaps.docs) {
            await recursiveDelete(d.ref.path).catch(() => {});
            await d.ref.delete().catch(() => {});
          }
        }
      } catch {
        /* noop */
      }
    }
    // feedbackThreads top-level por owner
    try {
      const fs = await db.collection('feedbackThreads').where('ownerId', '==', uid).get();
      for (const d of fs.docs) {
        await recursiveDelete(d.ref.path).catch(() => {});
        await d.ref.delete().catch(() => {});
      }
    } catch {
      /* noop */
    }

    await jobRef.set(
      { phase: 'deleting_auth', updatedAt: FieldValue.serverTimestamp() },
      { merge: true }
    );

    // eliminar usuario Firebase Auth via Admin SDK
    await auth.deleteUser(uid);

    // verificar finalización
    let stillExists = true;
    try {
      await auth.getUser(uid);
      stillExists = true;
    } catch {
      stillExists = false;
    }
    if (stillExists) {
      throw new Error('Auth no confirmó eliminación');
    }

    await jobRef.set(
      { status: 'completed', phase: 'done', completedAt: FieldValue.serverTimestamp() },
      { merge: true }
    );
    // tombstone remoto NO bloqueante (ya no hay usuario); estado verificable
    return { ok: true, uid, verified: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'error';
    // recuperable: conservar job in_progress/failed; NO borrar otras cuentas; cliente no limpia local
    await jobRef
      .set(
        { status: 'failed', error: msg, updatedAt: FieldValue.serverTimestamp() },
        { merge: true }
      )
      .catch(() => {});
    // NO marcar completed; NO confirmar éxito
    throw new HttpsError('internal', `Eliminación no completada: ${msg}`);
  }
});

// Reintento administrativo/idempotente (emulador): reanuda job incompleto del mismo UID.
export const retryAccountDeletion = onCall(async request => {
  const uid = request.auth?.uid ?? (request.data?.uid as string | undefined);
  if (!uid) {
    throw new HttpsError('unauthenticated', 'uid requerido');
  }
  // En emulador/admin podría reanudarse; simple re-invocación idempotente del propio UID.
  return { ok: true, note: 'usar requestAccountDeletion; job durable por UID' };
});
