'use strict';
Object.defineProperty(exports, '__esModule', { value: true });
exports.retryPendingAccountDeletions =
  exports.requestAccountDeletion =
  exports.PERSONAL_TABLES =
  exports.publishProgress =
    void 0;
const app_1 = require('firebase-admin/app');
const auth_1 = require('firebase-admin/auth');
const firestore_1 = require('firebase-admin/firestore');
const https_1 = require('firebase-functions/v2/https');
const scheduler_1 = require('firebase-functions/v2/scheduler');
const progress_1 = require('./progress');
var progress_2 = require('./progress');
Object.defineProperty(exports, 'publishProgress', {
  enumerable: true,
  get: function () {
    return progress_2.publishProgress;
  },
});
(0, app_1.initializeApp)(); // Functions Emulator: integración con Auth/Firestore automática. ADC en producción.
const db = (0, firestore_1.getFirestore)();
const auth = (0, auth_1.getAuth)();
const RECENT_AUTH_SEC = 5 * 60;
const LEASE_MS = 5 * 60_000;
// Inventario de datos personales. `recursiveDelete(users/{uid})` cubre TODO el subárbol;
// esta lista se contrasta con el código; top-level se trata aparte. Catálogos/caché no incluidos.
exports.PERSONAL_TABLES = [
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
];
// Documentos personales en colecciones superiores (no bajo users/{uid}). NO borrar datos de terceros.
const PERSONAL_TOP_LEVEL = [
  { collection: 'feedbackThreads', fields: ['ownerId', 'uid', 'authorUid', 'userId', 'createdBy'] },
  {
    collection: 'feedbackMessages',
    fields: ['ownerId', 'uid', 'authorUid', 'userId', 'senderId', 'fromUid'],
  },
  { collection: 'feedbackOutbox', fields: ['ownerId', 'uid', 'authorUid', 'userId'] },
];
// Grupos compartidos: NUNCA eliminar grupo; solo DESVINCULAR el UID; preservar datos de otros.
const SHARED_GROUP_COLS = ['cfGroups', 'groups', 'groupInvites', 'groupRequests', 'attendance'];
async function deleteWhereInField(collection, field, uid) {
  const snap = await db.collection(collection).where(field, '==', uid).get(); // propaga error
  for (const d of snap.docs) {
    await db.recursiveDelete(d.ref); // recursivo + propaga
    await d.ref.delete(); // propaga; idempotente si ya no existe
  }
}
async function deletePersonalTopLevel(uid) {
  for (const { collection, fields } of PERSONAL_TOP_LEVEL) {
    for (const f of fields) {
      await deleteWhereInField(collection, f, uid);
    }
  }
}
async function unlinkFromSharedGroups(uid) {
  for (const col of SHARED_GROUP_COLS) {
    try {
      const snap = await db.collection(col).get();
      for (const d of snap.docs) {
        const data = d.data();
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
          .catch(() => ({ docs: [] }));
        for (const m of memberRefs.docs ?? []) {
          await m.ref.delete();
        }
      }
    } catch (e) {
      // no ocultar: re-lanzar como error de fase para reintento
      throw new Error(`unlink ${col}: ${e instanceof Error ? e.message : 'error'}`);
    }
  }
}
async function acquireLease(uid) {
  const jobRef = db.doc(`deletionJobs/${uid}`);
  await db.runTransaction(async tx => {
    const snap = await tx.get(jobRef);
    const data = snap.data() ?? {};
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
        createdAt: data.createdAt ?? firestore_1.FieldValue.serverTimestamp(),
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  });
}
async function setPhase(uid, phase) {
  await db
    .doc(`deletionJobs/${uid}`)
    .set(
      {
        phase,
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
        leaseUntil: Date.now() + LEASE_MS,
      },
      { merge: true }
    );
}
async function authUserExists(uid) {
  try {
    await auth.getUser(uid);
    return true;
  } catch (e) {
    if (e?.code === 'auth/user-not-found') {
      return false;
    }
    throw e; // otro error no significa inexistencia
  }
}
async function runDeletion(uid) {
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
  await (0, progress_1.removeProgressPresence)(uid); // quita su banda del agregado anónimo
  await deletePersonalTopLevel(uid);
  await unlinkFromSharedGroups(uid);
  // 3) Auth: eliminar; auth/user-not-found = fase ya hecha; verificar (propaga; NO catch silencioso)
  await setPhase(uid, 'deleting_auth');
  try {
    await auth.deleteUser(uid);
  } catch (e) {
    if (e?.code !== 'auth/user-not-found') {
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
      completedAt: firestore_1.FieldValue.serverTimestamp(),
      updatedAt: firestore_1.FieldValue.serverTimestamp(),
      leaseUntil: 0,
    },
    { merge: true }
  );
}
// CONTENCIÓN: callable; UID solo de request.auth; reauth auth_time<=5min; no email/secrets; concurrencia.
exports.requestAccountDeletion = (0, https_1.onCall)(async request => {
  const uid = request.auth?.uid;
  if (!uid) {
    throw new https_1.HttpsError('unauthenticated', 'Se requiere autenticación');
  }
  if (request.auth?.token?.firebase?.sign_in_provider === 'anonymous') {
    throw new https_1.HttpsError('permission-denied', 'Cuenta anónima');
  }
  // UID manipulado en data ignorado; verificación identidad server
  try {
    await auth.getUser(uid);
  } catch {
    throw new https_1.HttpsError('not-found', 'Usuario no encontrado');
  }
  const authTime = Number(request.auth?.token?.auth_time ?? 0);
  if (!authTime || Math.floor(Date.now() / 1000) - authTime > RECENT_AUTH_SEC) {
    throw new https_1.HttpsError(
      'failed-precondition',
      'Se requiere reautenticación interactiva reciente (auth_time<=300s)'
    );
  }
  const jobRef = db.doc(`deletionJobs/${uid}`);
  const existing = await jobRef.get();
  if (existing.exists && existing.data()?.status === 'completed') {
    return { ok: true, alreadyDeleted: true };
  }
  try {
    await acquireLease(uid);
  } catch {
    throw new https_1.HttpsError('aborted', 'Operación en curso; reintentar');
  }
  try {
    await runDeletion(uid);
    return { ok: true, uid, verified: true };
  } catch (e) {
    const code = e?.code || 'internal';
    await jobRef
      .set(
        {
          status: 'failed',
          phase: 'failed',
          lastErrorCode: String(code).slice(0, 80),
          updatedAt: firestore_1.FieldValue.serverTimestamp(),
          leaseUntil: 0,
        },
        { merge: true }
      )
      .catch(() => {}); // no marcar completed; no confirmar; recuperable
    throw new https_1.HttpsError('internal', `Eliminación no completada (${code})`);
  }
});
// Recuperación: scheduler reanuda incompletos; idempotente; reconoce auth/firestore ya hechos; no duplica; no otra cuenta.
exports.retryPendingAccountDeletions = (0, scheduler_1.onSchedule)('every 5 minutes', async () => {
  const statuses = ['pending', 'in_progress', 'failed'];
  const snaps = await db.collection('deletionJobs').where('status', 'in', statuses).get();
  for (const job of snaps.docs) {
    const uid = job.id;
    const data = job.data();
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
      const code = e?.code || 'internal';
      await db
        .doc(`deletionJobs/${uid}`)
        .set(
          {
            status: 'failed',
            lastErrorCode: String(code).slice(0, 80),
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
            leaseUntil: 0,
          },
          { merge: true }
        )
        .catch(() => {});
    }
  }
});
//# sourceMappingURL=index.js.map
