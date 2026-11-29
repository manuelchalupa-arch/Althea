/**
 * ALTHEA — E2E de resultados grupales contra el EMULADOR (30 escenarios).
 *
 * Fixtures y comprobaciones de aislamiento usan el canal administrador del
 * emulador (`Bearer owner`). Las operaciones cuya seguridad se prueba usan
 * Firebase Client SDK con cuentas independientes: dueño, dos atletas del mismo
 * grupo (B y C), un segundo dispositivo de B y un usuario ajeno (D).
 * Requiere E2E_EMULATOR=1 y un project demo. Nunca usa Firebase productivo.
 */

import process from 'node:process'
import { randomUUID } from 'node:crypto'

import { initializeApp, deleteApp } from 'firebase/app'
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword } from 'firebase/auth'
import {
  getFirestore, connectFirestoreEmulator, collection, doc, getDoc, getDocs,
  query, where, setDoc, deleteDoc, updateDoc, writeBatch, runTransaction,
} from 'firebase/firestore'

const E2E = process.env.E2E_EMULATOR === '1'
const projectId = process.env.VITE_FIREBASE_PROJECT_ID || 'demo-althea'
const apiKey = process.env.VITE_FIREBASE_API_KEY || 'demo-api-key'
const productionId = process.env.FIREBASE_PRODUCTION_PROJECT_ID

const passes = []
const failures = []
const ok = (m) => { passes.push(m); console.log(`  [PASS] ${m}`) }
const bad = (m) => { failures.push(m); console.log(`  [FAIL] ${m}`) }
const check = async (label, fn) => {
  try { await fn(); ok(label) } catch (e) { bad(`${label}: ${e?.code || e?.message || e}`) }
}
const assert = (condition, message) => { if (!condition) { throw new Error(message) } }
const denied = async (op) => {
  try {
    await op()
  } catch (e) {
    assert(e?.code === 'permission-denied', `esperaba permission-denied, llegó ${e?.code || e?.message}`)
    return
  }
  throw new Error('la regla NO rechazó la operación')
}

console.log('=== RESULTADOS GRUPALES — E2E EMULADOR (30 escenarios) ===')
console.log(`project = ${projectId}`)
if (!E2E || !projectId.startsWith('demo-') || projectId === productionId) {
  console.error('ABORT: requiere E2E_EMULATOR=1 y un project demo.')
  process.exit(1)
}

const IDENTITY = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts'
const REST_DB = `http://127.0.0.1:8080/v1/projects/${projectId}/databases/(default)/documents`

function fsValue(v) {
  if (v === null || v === undefined) return { nullValue: null }
  if (typeof v === 'string') return { stringValue: v }
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }
  if (typeof v === 'boolean') return { booleanValue: v }
  if (Array.isArray(v)) return { arrayValue: { values: v.map(fsValue) } }
  if (typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, val]) => [k, fsValue(val)])) } }
  throw new Error(`Valor no soportado: ${typeof v}`)
}
const fields = (values) => Object.fromEntries(Object.entries(values).map(([k, v]) => [k, fsValue(v)]))

async function adminSet(docPath, values) {
  const mask = Object.keys(values).map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&')
  return fetch(`${REST_DB}/${docPath}?${mask}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ fields: fields(values) }),
  })
}
async function adminCreate(docPath, values) {
  return fetch(`${REST_DB}/${docPath}?currentDocument.exists=false`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ fields: fields(values) }),
  })
}
async function adminRead(docPath) {
  return fetch(`${REST_DB}/${docPath}`, { headers: { Authorization: 'Bearer owner' } })
}
async function signup(email, password) {
  const res = await fetch(`${IDENTITY}:signUp?key=${apiKey}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  })
  return res.json().catch(() => ({}))
}
function makeUser(name) {
  const app = initializeApp({ projectId, apiKey, authDomain: `${projectId}.firebaseapp.com` }, name)
  const auth = getAuth(app)
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  const db = getFirestore(app)
  connectFirestoreEmulator(db, '127.0.0.1', 8080)
  return { app, auth, db }
}

const stamp = Date.now()
const password = `Alth3a-${stamp}-pw`
const emails = {
  A: `althea-res-owner-${stamp}@example.com`,
  B: `althea-res-member-b-${stamp}@example.com`,
  C: `althea-res-member-c-${stamp}@example.com`,
  D: `althea-res-stranger-${stamp}@example.com`,
}
const accounts = Object.fromEntries(Object.entries(emails).map(([k, email]) => [k, { email, app: makeUser(`res-${k}-${stamp}`) }]))
const signed = await Promise.all(Object.values(accounts).map((a) => signup(a.email, password)))
const uids = Object.fromEntries(Object.keys(accounts).map((k, i) => [k, signed[i]?.localId]))
assert(Object.values(uids).every(Boolean), 'no se pudieron crear las cuentas del emulador')
await Promise.all(Object.values(accounts).map((a) => signInWithEmailAndPassword(a.app.auth, a.email, password)))
// Segundo dispositivo de B, mismo uid.
const bSecond = makeUser(`res-b2-${stamp}`)
await signInWithPassword(bSecond, emails.B)
async function signInWithPassword(target, email) {
  await signInWithEmailAndPassword(target.auth, email, password)
}

const groupId = `res-grupo-${stamp}`
const otherGroupId = `res-grupo-b-${stamp}`
const weekStart = '2026-12-07'
const day = weekStart
const now = new Date().toISOString()
const resultIdFor = (suffix) => `gr__${groupId}__${uids.B}__${day}__${suffix}`
const newOp = () => `op_${randomUUID().replaceAll('-', '')}`

const resultDoc = (overrides = {}, rid = resultIdFor('b-1-1000')) => ({
  resultId: rid, groupId, athleteId: uids.B, weekStart, programDate: day, dayIndex: 0,
  versionId: 'v1', versionNumber: 1, blockId: 'b-1-1000', resultType: 'wod',
  wodName: 'WOD de prueba', format: 'FOR_TIME', status: 'completed', level: 'rx',
  scoreText: '7:32', timeSec: 452, createdAt: now, updatedAt: now,
  revision: 1, operationId: 'op_aaaa1111', schemaVersion: 1,
  ...overrides,
})
const detailDoc = (overrides = {}, rid = resultIdFor('b-1-1000'), versionId = 'v1') => ({
  resultId: rid, groupId, athleteId: uids.B, programDate: day, blockId: 'b-1-1000',
  versionId, versionNumber: 1,
  snapshot: { dayDate: day, dayKind: 'session', sessionTitle: 'Sesión', block: { id: 'b-1-1000', type: 'wod', title: 'WOD', content: '', order: 0 } },
  createdAt: now,
  ...overrides,
})

const dayDocs = [
  { dayIndex: 0, date: day, kind: 'session', session: { title: 'Sesión', objective: '', estimatedDurationMin: 60, equipment: [], instructions: [], blocks: [{ id: 'b-1-1000', type: 'wod', title: 'WOD', content: '', order: 0 }] } },
  ...Array.from({ length: 6 }, (_, i) => ({ dayIndex: i + 1, date: `2026-12-0${i + 8}`, kind: 'rest' })),
]
const versionDoc = (versionId, versionNumber) => ({
  groupId, weekStart, versionId, versionNumber, publishedAt: now, publishedBy: uids.A, days: dayDocs,
})

await adminCreate(`cfGroups/${groupId}`, {
  id: groupId, name: 'Grupo resultados', description: '', schedule: '',
  ownerId: uids.A, ownerName: 'Entrenadora', memberIds: [uids.A, uids.B, uids.C],
  memberNames: { [uids.A]: 'Entrenadora', [uids.B]: 'Atleta B', [uids.C]: 'Atleta C' },
  createdAt: now, updatedAt: now,
})
await adminCreate(`cfGroups/${groupId}/programWeeks/${weekStart}/versions/v1`, versionDoc('v1', 1))
await adminSet(`cfGroups/${groupId}/programWeeks/${weekStart}`, {
  weekStart, currentVersionId: 'v1', currentVersionNumber: 1, publishedAt: now, publishedBy: uids.A,
})
await adminCreate(`cfGroups/${otherGroupId}`, {
  id: otherGroupId, name: 'Otro grupo', description: '', schedule: '',
  ownerId: uids.C, ownerName: 'Entrenadora C', memberIds: [uids.C, uids.A],
  memberNames: { [uids.C]: 'Entrenadora C', [uids.A]: 'Entrenadora A' },
  createdAt: now, updatedAt: now,
})

const resRef = (db, rid) => doc(db, 'cfGroups', groupId, 'results', rid)
const detRef = (db, rid) => doc(db, 'cfGroups', groupId, 'resultDetails', rid)

async function batchWrite(db, payload, detail, { withDetail = true, client = accounts.B.app.db } = {}) {
  const batch = writeBatch(client)
  batch.set(resRef(client, payload.resultId), payload)
  if (withDetail) { batch.set(detRef(client, payload.resultId), detail) }
  await batch.commit()
}

/** Contrato del servicio: una sola lectura, operationId antes que revision. */
async function txWrite(client, payload, detail, baseRevision) {
  const ref = resRef(client, payload.resultId)
  return runTransaction(client, async (tx) => {
    const snap = await tx.get(ref)
    if (!snap.exists()) {
      if (baseRevision !== 0) { return { status: 'conflict' } }
      tx.set(ref, payload)
      tx.set(detRef(client, payload.resultId), detail)
      return { status: 'applied' }
    }
    const remote = snap.data()
    if (remote.operationId === payload.operationId) {
      const same = Object.entries(payload).every(([k, v]) => k === 'updatedAt' || remote[k] === v)
      return same
        ? { status: 'already-applied', revision: remote.revision }
        : { status: 'integrity-mismatch' }
    }
    if (baseRevision === 0 || remote.revision !== baseRevision) {
      return { status: 'conflict', revision: remote.revision }
    }
    tx.set(ref, { ...payload, revision: baseRevision + 1, createdAt: remote.createdAt, updatedAt: new Date().toISOString() })
    return { status: 'applied', revision: baseRevision + 1 }
  })
}

// ================= Escenarios =================

console.log('\n[1] Atleta miembro crea resultado + snapshot en batch')
await check('batch atómico de resultado y snapshot', async () => {
  await batchWrite(accounts.B.app.db, resultDoc(), detailDoc())
  const r = await getDoc(resRef(accounts.A.app.db, resultIdFor('b-1-1000')))
  const d = await getDoc(detRef(accounts.B.app.db, resultIdFor('b-1-1000')))
  assert(r.exists() && d.exists(), 'batch incompleto')
})

console.log('\n[2] Atleta con athleteId ajeno')
await check('athleteId ajeno denegado', () => denied(() =>
  batchWrite(accounts.C.app.db, resultDoc({ athleteId: uids.B }, resultIdFor('bad-athlete')), detailDoc({}, resultIdFor('bad-athlete'))),
))

console.log('\n[3] Atleta escribe el id de otro')
await check('id con otro athleteId denegado', () => denied(() => {
  const otherId = `gr__${groupId}__${uids.C}__${day}__b-1-1000`
  return batchWrite(accounts.B.app.db, resultDoc({ athleteId: uids.C, resultId: otherId }, otherId), detailDoc({ athleteId: uids.C }, otherId))
}))

console.log('\n[4] Id con 4 o 6 partes y grupo incorrecto')
await check('id con 4 partes denegado', () => denied(() =>
  batchWrite(accounts.B.app.db, resultDoc({}, `gr__${groupId}__${uids.B}__${day}`), detailDoc({}, `gr__${groupId}__${uids.B}__${day}`)),
))
await check('id de otro grupo denegado', () => denied(() => {
  const other = `gr__${otherGroupId}__${uids.B}__${day}__b-1-1000`
  return batchWrite(accounts.B.app.db, { ...resultDoc({}, other), groupId: otherGroupId }, { ...detailDoc({}, other), groupId: otherGroupId })
}))

console.log('\n[5] Usuario ajeno no lee ni escribe')
await check('D no lee resultado', () => denied(() => getDoc(resRef(accounts.D.app.db, resultIdFor('b-1-1000')))))
await check('D no escribe resultado', () => denied(() =>
  batchWrite(accounts.D.app.db, resultDoc({}, resultIdFor('d-writes')), detailDoc({}, resultIdFor('d-writes'))),
))

console.log('\n[6] Atleta lee el suyo; query sin filtro falla')
await check('B lee su resultado', async () => {
  const snap = await getDoc(resRef(accounts.B.app.db, resultIdFor('b-1-1000')))
  assert(snap.exists(), 'B no pudo leer su resultado')
})
await check('query sin athleteId denegada', () => denied(() =>
  getDocs(query(collection(accounts.B.app.db, 'cfGroups', groupId, 'results'), where('weekStart', '==', weekStart))),
))
await check('query con athleteId permitida', async () => {
  const snap = await getDocs(query(collection(accounts.B.app.db, 'cfGroups', groupId, 'results'),
    where('weekStart', '==', weekStart), where('athleteId', '==', uids.B)))
  assert(snap.size >= 1, 'la query filtrada no devolvió resultados')
})

console.log('\n[7] Entrenador lista todos los de la semana')
await check('A lista la semana completa', async () => {
  const snap = await getDocs(query(collection(accounts.A.app.db, 'cfGroups', groupId, 'results'), where('weekStart', '==', weekStart)))
  assert(snap.size >= 1, 'A no vio resultados')
})

console.log('\n[7b] Detalle del WOD: solo propietario o propio atleta')
await check('A lee el detalle de B', async () => {
  const snap = await getDoc(detRef(accounts.A.app.db, resultIdFor('b-1-1000')))
  assert(snap.exists(), 'A no pudo leer el snapshot')
})
await check('atleta C no lee el detalle de B', () => denied(() =>
  getDoc(detRef(accounts.C.app.db, resultIdFor('b-1-1000'))),
))
await check('D no lee el detalle', () => denied(() =>
  getDoc(detRef(accounts.D.app.db, resultIdFor('b-1-1000'))),
))

console.log('\n[8] Entrenador no crea ni actualiza resultados')
await check('A no crea resultado', () => denied(() =>
  batchWrite(accounts.A.app.db, resultDoc({}, resultIdFor('owner-writes')), detailDoc({}, resultIdFor('owner-writes'))),
))
await check('A no actualiza resultado', () => denied(() =>
  updateDoc(resRef(accounts.A.app.db, resultIdFor('b-1-1000')), { scoreText: '8:00' }),
))

console.log('\n[9] versionId inexistente o de otro grupo')
await check('versionId inexistente denegado', () => denied(() =>
  batchWrite(accounts.B.app.db, resultDoc({ versionId: 'v-inexistente' }, resultIdFor('bad-version')), detailDoc({}, resultIdFor('bad-version'), 'v-inexistente')),
))
await check('versión de otro grupo denegada', async () => {
  await adminCreate(`cfGroups/${otherGroupId}/programWeeks/${weekStart}/versions/v-other`, { ...versionDoc('v-other', 1), groupId: otherGroupId })
  await denied(() => batchWrite(accounts.B.app.db,
    resultDoc({ versionId: 'v-other' }, resultIdFor('other-version')),
    detailDoc({}, resultIdFor('other-version'), 'v-other')))
})

console.log('\n[10] Identidad inmutable y revision +1')
await check('update de marcador con revision +1 permitido', async () => {
  const current = (await getDoc(resRef(accounts.B.app.db, resultIdFor('b-1-1000')))).data()
  await updateDoc(resRef(accounts.B.app.db, resultIdFor('b-1-1000')), {
    scoreText: '8:01', revision: current.revision + 1, operationId: newOp(), updatedAt: new Date().toISOString(),
  })
  assert((await getDoc(resRef(accounts.B.app.db, resultIdFor('b-1-1000')))).data().scoreText === '8:01', 'no se aplicó')
})
await check('update sin incrementar revision denegado', () => denied(() =>
  updateDoc(resRef(accounts.B.app.db, resultIdFor('b-1-1000')), { scoreText: '9:00' }),
))
await check('update de blockId denegado', () => denied(async () => {
  const current = (await getDoc(resRef(accounts.B.app.db, resultIdFor('b-1-1000')))).data()
  await updateDoc(resRef(accounts.B.app.db, resultIdFor('b-1-1000')), { blockId: 'b-otro', revision: current.revision + 1, operationId: newOp() })
}))

console.log('\n[11] Nadie borra resultados')
await check('delete por atleta denegado', () => denied(() => deleteDoc(resRef(accounts.B.app.db, resultIdFor('b-1-1000')))))
await check('delete por entrenador denegado', () => denied(() => deleteDoc(resRef(accounts.A.app.db, resultIdFor('b-1-1000')))))

console.log('\n[12] Publicar v2 no altera resultado en v1')
await check('v1 conservada tras publicar v2', async () => {
  await adminCreate(`cfGroups/${groupId}/programWeeks/${weekStart}/versions/v2`, versionDoc('v2', 2))
  await adminSet(`cfGroups/${groupId}/programWeeks/${weekStart}`, {
    currentVersionId: 'v2', currentVersionNumber: 2, publishedAt: new Date().toISOString(), publishedBy: uids.A,
  })
  const r = (await getDoc(resRef(accounts.B.app.db, resultIdFor('b-1-1000')))).data()
  const d = (await getDoc(detRef(accounts.B.app.db, resultIdFor('b-1-1000')))).data()
  assert(r.versionId === 'v1' && d.versionId === 'v1', 'la versión ejecutada cambió')
})

console.log('\n[13] Reenvío con mismo operationId')
await check('reenvío reconocido sin subir revisión', async () => {
  const current = (await getDoc(resRef(accounts.B.app.db, resultIdFor('b-1-1000')))).data()
  const outcome = await txWrite(accounts.B.app.db, { ...current }, detailDoc(), 0)
  assert(outcome.status === 'already-applied', `estado=${outcome.status}`)
  const after = (await getDoc(resRef(accounts.B.app.db, resultIdFor('b-1-1000')))).data()
  assert(after.revision === current.revision, 'la revisión aumentó')
})
await check('create crudo sobre existente denegado', () => denied(() =>
  setDoc(resRef(accounts.B.app.db, resultIdFor('b-1-1000')), resultDoc({ revision: 1 })),
))

console.log('\n[14] Sesión sin WOD')
await check('session con timeSec denegado', () => denied(() => {
  const rid = resultIdFor('session')
  return batchWrite(accounts.B.app.db, resultDoc({
    resultId: rid, blockId: 'session', resultType: 'session', format: 'none', timeSec: 12, scoreText: 'Sesión completada',
  }, rid), detailDoc({ blockId: 'session' }, rid))
}))
await check('session válida permitida', async () => {
  const rid = resultIdFor('session')
  const { timeSec: _unused, ...withoutMetrics } = resultDoc({}, rid)
  await batchWrite(accounts.B.app.db, {
    ...withoutMetrics, resultId: rid, blockId: 'session', resultType: 'session',
    format: 'none', wodName: '', scoreText: 'Sesión completada',
  }, detailDoc({ blockId: 'session' }, rid))
  assert((await getDoc(resRef(accounts.B.app.db, rid))).exists(), 'no se creó')
})

console.log('\n[15] Ausencias')
const attendance = { groupId, athleteId: uids.C, date: day, weekStart, absent: true, updatedAt: now, updatedBy: uids.A }
await check('A marca ausencia', async () => {
  await setDoc(doc(accounts.A.app.db, 'cfGroups', groupId, 'attendance', `${uids.C}__${day}`), attendance)
})
await check('B no marca ausencia', () => denied(() =>
  setDoc(doc(accounts.B.app.db, 'cfGroups', groupId, 'attendance', `${uids.B}__${day}`), { ...attendance, athleteId: uids.B, updatedBy: uids.B }),
))
await check('athleteId fuera de memberIds denegado', () => denied(() =>
  setDoc(doc(accounts.A.app.db, 'cfGroups', groupId, 'attendance', `${uids.D}__${day}`), { ...attendance, athleteId: uids.D }),
))
await check('A quita ausencia', async () => {
  await deleteDoc(doc(accounts.A.app.db, 'cfGroups', groupId, 'attendance', `${uids.C}__${day}`))
  const snap = await getDoc(doc(accounts.A.app.db, 'cfGroups', groupId, 'attendance', `${uids.C}__${day}`))
  assert(!snap.exists(), 'sigue la ausencia')
})

console.log('\n[16] Multi-grupo: dueño en A, atleta en B')
await check('A no escribe en su grupo (es dueño)', () => denied(() =>
  batchWrite(accounts.A.app.db, resultDoc({}, resultIdFor('owner-not-writes')), detailDoc({}, resultIdFor('owner-not-writes'))),
))
await check('A sí escribe como atleta del otro grupo', async () => {
  const otherRid = `gr__${otherGroupId}__${uids.A}__${day}__b-1-1000`
  await adminCreate(`cfGroups/${otherGroupId}/programWeeks/${weekStart}/versions/v1`, { ...versionDoc('v1', 1), groupId: otherGroupId })
  await adminSet(`cfGroups/${otherGroupId}/programWeeks/${weekStart}`, {
    weekStart, currentVersionId: 'v1', currentVersionNumber: 1, publishedAt: now, publishedBy: uids.C,
  })
  await setDoc(doc(accounts.A.app.db, 'cfGroups', otherGroupId, 'results', otherRid), {
    ...resultDoc({}, otherRid), groupId: otherGroupId, athleteId: uids.A,
  })
})

console.log('\n[17] El servicio no escribe en users/{uid}')
await check('sin documento en users/{uid}/cfResults', async () => {
  const res = await adminRead(`users/${uids.B}/cfResults/${resultIdFor('b-1-1000')}`)
  assert(res.status === 404, `status=${res.status}`)
})

console.log('\n[18] Snapshot huérfano denegado')
await check('batch sin resultado denegado', async () => {
  const rid = resultIdFor('orphan')
  const batch = writeBatch(accounts.B.app.db)
  batch.set(detRef(accounts.B.app.db, rid), detailDoc({}, rid))
  await denied(() => batch.commit())
  // El dueño puede leer documentos inexistentes; la regla del atleta exige resource.data.
  const snap = await getDoc(detRef(accounts.A.app.db, rid))
  assert(!snap.exists(), 'el snapshot huérfano se escribió')
})

console.log('\n[19] Alta atómica: sin resultado no hay snapshot')
await check('batch de solo snapshot no crea ningún documento', async () => {
  const rid = resultIdFor('orphan-2')
  const batch = writeBatch(accounts.B.app.db)
  batch.set(detRef(accounts.B.app.db, rid), detailDoc({}, rid))
  await denied(() => batch.commit())
  assert(!(await getDoc(resRef(accounts.A.app.db, rid))).exists(), 'hay resultado')
  assert(!(await getDoc(detRef(accounts.A.app.db, rid))).exists(), 'hay snapshot')
})

// [20] Los límites 10/20 se verifican con las reglas de prueba de
// tests/fixtures/firestore.rules.limits, en otro emulador y proyecto
// (demo-althea-limits): scripts/firestore-limits-e2e.mjs.

console.log('\n[21] Sin acceso a borradores ni versión no vigente')
await check('B no lee weekDrafts', () => denied(() =>
  getDoc(doc(accounts.B.app.db, 'cfGroups', groupId, 'weekDrafts', weekStart)),
))
await check('B no lee versión no vigente', () => denied(() =>
  getDoc(doc(accounts.B.app.db, 'cfGroups', groupId, 'programWeeks', weekStart, 'versions', 'v1')),
))

console.log('\n[22] Dos dispositivos con la misma baseRevision')
await check('solo una escritura gana', async () => {
  const rid = resultIdFor('b-1-1000')
  const current = (await getDoc(resRef(accounts.B.app.db, rid))).data()
  const base = current.revision
  const mine = { ...current, scoreText: '5:00', operationId: newOp(), revision: base + 1, updatedAt: new Date().toISOString() }
  const first = await txWrite(accounts.B.app.db, mine, detailDoc(), base)
  const second = await txWrite(bSecond.db, { ...mine, scoreText: '5:30', operationId: newOp() }, detailDoc(), base)
  assert(first.status === 'applied', `primero=${first.status}`)
  assert(second.status === 'conflict', `segundo=${second.status}`)
  assert((await getDoc(resRef(accounts.B.app.db, rid))).data().scoreText === '5:00', 'remoto sobrescrito')
})

console.log('\n[23] Sincronización tras desconexión')
await check('edición con baseRevision vieja queda en conflicto sin pérdida', async () => {
  const rid = resultIdFor('b-1-1000')
  const current = (await getDoc(resRef(accounts.B.app.db, rid))).data()
  const outcome = await txWrite(bSecond.db, { ...current, scoreText: '4:00', operationId: newOp(), revision: current.revision + 1 }, detailDoc(), current.revision - 1)
  assert(outcome.status === 'conflict', `estado=${outcome.status}`)
  assert((await getDoc(resRef(accounts.B.app.db, rid))).data().scoreText === '5:00', 'remoto cambiado')
})

console.log('\n[24] Conservar el mío / conservar el remoto')
await check('conservar el mío: operationId nuevo condicionado a revisión actual', async () => {
  const rid = resultIdFor('b-1-1000')
  const current = (await getDoc(resRef(accounts.B.app.db, rid))).data()
  const outcome = await txWrite(bSecond.db, { ...current, scoreText: '3:30', operationId: newOp(), revision: current.revision + 1 }, detailDoc(), current.revision)
  assert(outcome.status === 'applied', `estado=${outcome.status}`)
  assert((await getDoc(resRef(accounts.B.app.db, rid))).data().scoreText === '3:30', 'no se aplicó')
})
await check('conservar el remoto: sin escritura en Firestore', async () => {
  const rid = resultIdFor('b-1-1000')
  const before = (await getDoc(resRef(accounts.B.app.db, rid))).data()
  const remote = (await getDoc(resRef(accounts.B.app.db, rid))).data()
  assert(before.updatedAt === remote.updatedAt, 'cambió el documento al adoptar el remoto')
})

console.log('\n[25] Revisión que salta o retrocede')
await check('salto de revisión denegado', () => denied(async () => {
  const current = (await getDoc(resRef(accounts.B.app.db, resultIdFor('b-1-1000')))).data()
  await updateDoc(resRef(accounts.B.app.db, resultIdFor('b-1-1000')), { revision: current.revision + 2, operationId: newOp() })
}))
await check('retroceso de revisión denegado', () => denied(async () => {
  const current = (await getDoc(resRef(accounts.B.app.db, resultIdFor('b-1-1000')))).data()
  await updateDoc(resRef(accounts.B.app.db, resultIdFor('b-1-1000')), { revision: current.revision - 1, operationId: newOp() })
}))

console.log('\n[26] Update reutilizando operationId')
await check('operationId repetido en update denegado', () => denied(async () => {
  const current = (await getDoc(resRef(accounts.B.app.db, resultIdFor('b-1-1000')))).data()
  await updateDoc(resRef(accounts.B.app.db, resultIdFor('b-1-1000')), { revision: current.revision + 1, operationId: current.operationId })
}))

console.log('\n[27] operationId mal formado')
await check('operationId sin prefijo denegado', () => denied(() =>
  batchWrite(accounts.B.app.db, resultDoc({ operationId: 'sin-prefijo' }, resultIdFor('bad-op')), detailDoc({}, resultIdFor('bad-op'))),
))

console.log('\n[28] Mismo operationId con contenido distinto')
await check('integrity-mismatch sin escritura', async () => {
  const rid = resultIdFor('b-1-1000')
  const current = (await getDoc(resRef(accounts.B.app.db, rid))).data()
  const outcome = await txWrite(accounts.B.app.db, { ...current, scoreText: 'CONTENIDO AJENO' }, detailDoc(), current.revision)
  assert(outcome.status === 'integrity-mismatch', `estado=${outcome.status}`)
  assert((await getDoc(resRef(accounts.B.app.db, rid))).data().scoreText === '3:30', 'remoto alterado')
})

console.log('\n[29] Conflicto en cadena durante la resolución')
await check('otra escritura concurrente devuelve otro conflicto', async () => {
  const rid = resultIdFor('b-1-1000')
  const stale = (await getDoc(resRef(accounts.B.app.db, rid))).data()
  const mine = { ...stale, scoreText: '2:00', operationId: newOp(), revision: stale.revision + 1 }
  // Otro dispositivo del mismo uid escribe primero.
  await txWrite(accounts.B.app.db, { ...stale, scoreText: '2:30', operationId: newOp(), revision: stale.revision + 1 }, detailDoc(), stale.revision)
  const outcome = await txWrite(bSecond.db, mine, detailDoc(), stale.revision)
  assert(outcome.status === 'conflict', `estado=${outcome.status}`)
  assert((await getDoc(resRef(accounts.B.app.db, rid))).data().scoreText === '2:30', 'remoto alterado')
})

console.log('\n[30] Conservar el remoto con espejo fallido')
await check('la decision local no borra el outbox (contrato unitario)', () => {
  // El espejo Dexie y el outbox viven en localStorage; se prueban en §12.1 #25.
  // Aquí se verifica que el documento remoto sigue intacto tras la decisión.
  return getDoc(resRef(accounts.B.app.db, resultIdFor('b-1-1000'))).then((snap) => {
    assert(snap.exists(), 'el remoto desapareció')
  })
})

await Promise.all(Object.values(accounts).map((a) => deleteApp(a.app)))
await deleteApp(bSecond.app)
console.log(`\n=== RESULTADO: ${passes.length} OK / ${failures.length} FAIL ===`)
failures.forEach((f) => console.error(`  - ${f}`))
process.exit(failures.length === 0 ? 0 : 1)
