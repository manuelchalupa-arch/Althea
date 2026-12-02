/**
 * ALTHEA — Etapa 4A: co-entrenadores y ACL por grupo, contra Firebase Emulator.
 *
 * Exige E2E_EMULATOR=1 y un proyecto demo. Preparación con `Bearer owner`
 * (solo emulador); todas las operaciones verificadas usan Firebase Client SDK
 * con cuentas sintéticas independientes o un cliente anónimo. No publica reglas.
 */

import process from 'node:process'
import { initializeApp } from 'firebase/app'
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword } from 'firebase/auth'
import {
  collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getFirestore,
  getDocs, query, runTransaction, setDoc, Timestamp, updateDoc, where, writeBatch,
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
  try { await fn(); ok(label) } catch (e) { bad(`${label}: ${e?.code || ''} ${e?.message || e}`) }
}
const denied = async (label, fn) => {
  try {
    await fn()
    bad(`${label}: la regla NO lo rechazó`)
  } catch (e) {
    if (e?.code === 'permission-denied') { ok(`${label} (permission-denied)`) }
    else { bad(`${label}: ${e?.code || e?.message || e}`) }
  }
}

console.log('=== CO-ENTRENADORES 4A — E2E EMULADOR ===')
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
  if (v instanceof Timestamp) return { timestampValue: v.toDate().toISOString() }
  if (typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, val]) => [k, fsValue(val)])) } }
  throw new Error(`Valor no soportado: ${typeof v}`)
}
const fields = (values) => Object.fromEntries(Object.entries(values).map(([k, v]) => [k, fsValue(v)]))
async function adminCreate(path, values) {
  const res = await fetch(`${REST_DB}/${path}?currentDocument.exists=false`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ fields: fields(values) }),
  })
  if (!res.ok) { throw new Error(`adminCreate ${path}: ${res.status}`) }
}
async function signup(email, password) {
  const res = await fetch(`${IDENTITY}:signUp?key=${apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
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
  A: `althea-coach-owner-${stamp}@example.com`,
  B: `althea-coach-coach-${stamp}@example.com`,
  C: `althea-coach-athlete-${stamp}@example.com`,
  D: `althea-coach-stranger-${stamp}@example.com`,
}
const acc = Object.fromEntries(Object.entries(emails).map(([k, email]) => [k, { email, ...makeUser(`coach-${k}-${stamp}`) }]))
const signed = await Promise.all(Object.values(acc).map((a) => signup(a.email, password)))
const uids = Object.fromEntries(Object.keys(acc).map((k, i) => [k, signed[i]?.localId]))
if (!Object.values(uids).every(Boolean)) {
  console.error('No se pudieron crear las cuentas del emulador.')
  process.exit(1)
}
await Promise.all(Object.values(acc).map((a) => signInWithEmailAndPassword(a.auth, a.email, password)))
const anon = makeUser(`coach-anon-${stamp}`)
const dbA = acc.A.db, dbB = acc.B.db, dbC = acc.C.db, dbD = acc.D.db
console.log(`  A=${uids.A.slice(0, 6)}… B=${uids.B.slice(0, 6)}… C=${uids.C.slice(0, 6)}… D=${uids.D.slice(0, 6)}…`)

// ---------- Fixtures ----------
const g1 = `coach-g1-${stamp}`
const g2 = `coach-g2-${stamp}`
const week = '2026-12-07'
const week2 = '2026-12-14'
const day = week
const now = new Date().toISOString()
const days = (title = 'Sesión') => Array.from({ length: 7 }, (_, i) => ({
  dayIndex: i,
  date: `2026-12-${String(7 + i).padStart(2, '0')}`,
  kind: i === 0 ? 'session' : 'rest',
  ...(i === 0 ? { session: { title, objective: '', estimatedDurationMin: 60, equipment: [], instructions: [], blocks: [] } } : {}),
}))
const group1 = {
  id: g1, name: 'Grupo 4A', description: '', schedule: '',
  ownerId: uids.A, ownerName: 'Entrenadora A', memberIds: [uids.A, uids.B, uids.C],
  memberNames: { [uids.A]: 'Entrenadora A', [uids.B]: 'Coach B', [uids.C]: 'Atleta C' },
  createdAt: now, updatedAt: now,
}
const group2 = {
  id: g2, name: 'Grupo de B', description: '', schedule: '',
  ownerId: uids.B, ownerName: 'Coach B', memberIds: [uids.B, uids.C],
  memberNames: { [uids.B]: 'Coach B', [uids.C]: 'Atleta C' },
  createdAt: now, updatedAt: now,
}
await adminCreate(`cfGroups/${g1}`, group1)
await adminCreate(`cfGroups/${g2}`, group2)
await adminCreate(`cfGroups/${g1}/weekDrafts/${week}`, {
  groupId: g1, ownerId: uids.A, weekStart: week, days: days(), updatedAt: now, updatedBy: uids.A,
})
await adminCreate(`cfGroups/${g2}/weekDrafts/${week}`, {
  groupId: g2, ownerId: uids.B, weekStart: week, days: days(), updatedAt: now, updatedBy: uids.B,
})
// Versión vigente sembrada para que los atletas tengan programación publicada.
await adminCreate(`cfGroups/${g1}/programWeeks/${week}/versions/seed`, {
  groupId: g1, weekStart: week, versionId: 'seed', versionNumber: 1,
  publishedBy: uids.A, publishedAt: now, days: days(),
})
await adminSet(`cfGroups/${g1}/programWeeks/${week}`, {
  weekStart: week, currentVersionId: 'seed', currentVersionNumber: 1, publishedBy: uids.A, publishedAt: now,
})
async function adminSet(path, values) {
  const mask = Object.keys(values).map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&')
  const res = await fetch(`${REST_DB}/${path}?${mask}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ fields: fields(values) }),
  })
  if (!res.ok) { throw new Error(`adminSet ${path}: ${res.status}`) }
}

const groupRef1 = doc(dbA, 'cfGroups', g1)
const groupRef2 = doc(dbB, 'cfGroups', g2)
const draftRef1 = doc(dbA, 'cfGroups', g1, 'weekDrafts', week)
const coachRefB = doc(dbA, 'cfGroups', g1, 'coaches', uids.B)
const coachRefD = doc(dbA, 'cfGroups', g1, 'coaches', uids.D)
const pointerRef1 = doc(dbA, 'cfGroups', g1, 'programWeeks', week)

const coachDoc = (uid, addedBy) => ({
  uid, groupId: g1, addedBy, addedAt: new Date().toISOString(), schemaVersion: 1,
})

async function publishAs(db, actorUid, groupId, weekStart) {
  const draftRef = doc(db, 'cfGroups', groupId, 'weekDrafts', weekStart)
  const pointerRef = doc(db, 'cfGroups', groupId, 'programWeeks', weekStart)
  const versions = collection(db, 'cfGroups', groupId, 'programWeeks', weekStart, 'versions')
  let versionId = ''
  await runTransaction(db, async (tx) => {
    const [draftSnap, pointerSnap] = await Promise.all([tx.get(draftRef), tx.get(pointerRef)])
    if (!draftSnap.exists()) { throw new Error('sin borrador') }
    const draft = draftSnap.data()
    if (draft.ownerId !== (groupId === g2 ? uids.B : uids.A)) { throw new Error('ownerId del borrador incorrecto') }
    const next = pointerSnap.exists() ? pointerSnap.data().currentVersionNumber + 1 : 1
    const ref = doc(versions)
    versionId = ref.id
    const at = new Date().toISOString()
    tx.set(ref, {
      groupId, weekStart, versionId: ref.id, versionNumber: next,
      publishedBy: actorUid, publishedAt: at, days: draft.days,
    })
    tx.set(pointerRef, {
      weekStart, currentVersionId: ref.id, currentVersionNumber: next,
      publishedBy: actorUid, publishedAt: at,
    }, { merge: true })
  })
  return versionId
}

// ================= [1] Nombramiento =================
console.log('\n[1] El propietario nombra coaches; nadie más puede')
await check('A nombra a B con addedBy = uid de A', async () => {
  await setDoc(coachRefB, coachDoc(uids.B, uids.A))
  const snap = await getDoc(coachRefB)
  const data = snap.data()
  if (data.addedBy !== uids.A || data.groupId !== g1 || data.schemaVersion !== 1) { throw new Error('payload incorrecto') }
  if (Object.keys(data).sort((a, b) => a.localeCompare(b)).join(',') !== 'addedAt,addedBy,groupId,schemaVersion,uid') { throw new Error('campos extra') }
})
await denied('C (atleta) no nombra a D', () => setDoc(doc(dbC, 'cfGroups', g1, 'coaches', uids.D), coachDoc(uids.D, uids.C)))
await denied('B (coach) no nombra a C', () => setDoc(doc(dbB, 'cfGroups', g1, 'coaches', uids.C), coachDoc(uids.C, uids.B)))
await denied('B (coach) no se revoca a sí mismo', () => deleteDoc(doc(dbB, 'cfGroups', g1, 'coaches', uids.B)))
await denied('A no nombra a un uid ajeno al grupo', () => setDoc(doc(dbA, 'cfGroups', g1, 'coaches', uids.D), coachDoc(uids.D, uids.A)))
await denied('update del documento de coach está prohibido', () => updateDoc(coachRefB, { addedBy: uids.C }))
await check('A lista coaches; B no puede', async () => {
  const mine = await getDocs(collection(dbA, 'cfGroups', g1, 'coaches'))
  if (mine.size !== 1 || mine.docs[0].id !== uids.B) { throw new Error(`lista=${mine.size}`) }
  await denied('B no lista coaches', () => getDocs(collection(dbB, 'cfGroups', g1, 'coaches')))
})
await check('A nombra temporalmente a C como coach', async () => {
  await setDoc(doc(dbA, 'cfGroups', g1, 'coaches', uids.C), coachDoc(uids.C, uids.A))
  if (!(await getDoc(doc(dbA, 'cfGroups', g1, 'coaches', uids.C))).exists()) { throw new Error('no se nombró a C') }
})
await denied('B (coach) no revoca a otro coach (C)', async () => {
  await deleteDoc(doc(dbB, 'cfGroups', g1, 'coaches', uids.C))
  if (!(await getDoc(doc(dbA, 'cfGroups', g1, 'coaches', uids.C))).exists()) { throw new Error('C fue revocado') }
})
await check('A limpia el nombramiento temporal de C', async () => {
  await deleteDoc(doc(dbA, 'cfGroups', g1, 'coaches', uids.C))
  if ((await getDoc(doc(dbA, 'cfGroups', g1, 'coaches', uids.C))).exists()) { throw new Error('quedó coach temporal') }
})

// ================= [2] Borradores y publicación =================
console.log('\n[2] Borradores, publicación y publishedBy real')
await check('B (coach vigente) lee borrador', async () => {
  const snap = await getDoc(doc(dbB, 'cfGroups', g1, 'weekDrafts', week))
  if (!snap.exists() || snap.data().days.length !== 7) { throw new Error('sin borrador') }
})
await denied('C (atleta) no lee borrador', () => getDoc(doc(dbC, 'cfGroups', g1, 'weekDrafts', week)))
await denied('D (ajeno) no lee borrador', () => getDoc(doc(dbD, 'cfGroups', g1, 'weekDrafts', week)))
await denied('anónimo no lee borrador', () => getDoc(doc(anon.db, 'cfGroups', g1, 'weekDrafts', week)))
await check('B edita borrador y ownerId sigue siendo A', async () => {
  const ref = doc(dbB, 'cfGroups', g1, 'weekDrafts', week)
  const snap = await getDoc(ref)
  await updateDoc(ref, { days: days('Editado por coach'), updatedAt: now, updatedBy: uids.B })
  const after = await getDoc(ref)
  if (after.data().ownerId !== uids.A || after.data().updatedBy !== uids.B) { throw new Error('ownerId/updatedBy incorrectos') }
  if (snap.data().days[0].session.title === after.data().days[0].session.title) { throw new Error('no se guardó el cambio') }
})
await check('A crea borrador con updatedBy = A', async () => {
  const ref = doc(dbA, 'cfGroups', g1, 'weekDrafts', '2026-12-28')
  await setDoc(ref, {
    groupId: g1, ownerId: uids.A, weekStart: '2026-12-28',
    days: days(), updatedAt: now, updatedBy: uids.A,
  })
  const data = (await getDoc(ref)).data()
  if (data?.updatedBy !== uids.A || data?.ownerId !== uids.A) { throw new Error('creación legítima alterada') }
})
await check('B crea borrador con updatedBy = B', async () => {
  const ref = doc(dbB, 'cfGroups', g1, 'weekDrafts', '2027-01-04')
  await setDoc(ref, {
    groupId: g1, ownerId: uids.A, weekStart: '2027-01-04',
    days: days(), updatedAt: now, updatedBy: uids.B,
  })
  const data = (await getDoc(ref)).data()
  if (data?.updatedBy !== uids.B || data?.ownerId !== uids.A) { throw new Error('creación de coach alterada') }
})
await denied('B no falsifica updatedBy del borrador', async () => {
  const ref = doc(dbB, 'cfGroups', g1, 'weekDrafts', week)
  await updateDoc(ref, { updatedBy: uids.A, updatedAt: now })
  const after = (await getDoc(ref)).data()
  if (after?.updatedBy !== uids.B) { throw new Error('updatedBy falsificado') }
})
await denied('B no crea borrador con updatedBy ajeno', async () => {
  await setDoc(doc(dbB, 'cfGroups', g1, 'weekDrafts', '2027-01-11'), {
    groupId: g1, ownerId: uids.A, weekStart: '2027-01-11',
    days: days(), updatedAt: now, updatedBy: uids.A,
  })
})
await denied('B no crea borrador sin updatedBy', async () => {
  await setDoc(doc(dbB, 'cfGroups', g1, 'weekDrafts', '2027-01-18'), {
    groupId: g1, ownerId: uids.A, weekStart: '2027-01-18',
    days: days(), updatedAt: now,
  })
})
await check('B publica v2 con publishedBy = B', async () => {
  const versionId = await publishAs(dbB, uids.B, g1, week)
  const pointer = (await getDoc(pointerRef1)).data()
  const version = (await getDoc(doc(dbB, 'cfGroups', g1, 'programWeeks', week, 'versions', versionId))).data()
  if (pointer.publishedBy !== uids.B || version.publishedBy !== uids.B) { throw new Error('publishedBy no es el coach') }
  if (pointer.currentVersionNumber !== 2 || version.versionNumber !== 2) { throw new Error('numeración incorrecta') }
})
await check('B lee versión no vigente; C no', async () => {
  await getDoc(doc(dbB, 'cfGroups', g1, 'programWeeks', week, 'versions', 'seed'))
  await denied('C no lee versión no vigente', () => getDoc(doc(dbC, 'cfGroups', g1, 'programWeeks', week, 'versions', 'seed')))
})
await check('A publica en otra semana con publishedBy = A y conserva la propiedad', async () => {
  await adminCreate(`cfGroups/${g1}/weekDrafts/${week2}`, {
    groupId: g1, ownerId: uids.A, weekStart: week2, days: days('Owner'), updatedAt: now, updatedBy: uids.A,
  })
  await publishAs(dbA, uids.A, g1, week2)
  const pointer = (await getDoc(doc(dbA, 'cfGroups', g1, 'programWeeks', week2))).data()
  if (pointer.publishedBy !== uids.A) { throw new Error('publishedBy no es A') }
  const group = (await getDoc(groupRef1)).data()
  if (group.ownerId !== uids.A) { throw new Error('la propiedad cambió') }
})
await denied('C (atleta) publica', () => publishAs(dbC, uids.C, g1, week2))
await denied('B no crea borrador con ownerId = B', async () => {
  await setDoc(doc(dbB, 'cfGroups', g1, 'weekDrafts', '2026-12-21'), {
    groupId: g1, ownerId: uids.B, weekStart: '2026-12-21', days: days(), updatedAt: now, updatedBy: uids.B,
  })
})

// ================= [3] Operaciones owner-only =================
console.log('\n[3] Propiedad, miembros, invitaciones y solicitudes siguen siendo owner-only')
await check('A edita el grupo', async () => {
  await updateDoc(groupRef1, { name: 'Grupo 4A editado', updatedAt: now })
  if ((await getDoc(groupRef1)).data().name !== 'Grupo 4A editado') { throw new Error('no se editó') }
})
for (const [who, db, label] of [['B', dbB, 'B (coach)'], ['C', dbC, 'C (atleta)'], ['D', dbD, 'D (ajeno)']]) {
  await denied(`${label} no edita el grupo`, () => updateDoc(doc(db, 'cfGroups', g1), { name: `Hackeado por ${who}`, updatedAt: now }))
}
await denied('B no cambia memberIds', () => updateDoc(doc(dbB, 'cfGroups', g1), {
  memberIds: [uids.A, uids.B, uids.C, uids.D], memberNames: {}, updatedAt: now,
}))
await denied('B no transfiere propiedad', () => updateDoc(doc(dbB, 'cfGroups', g1), { ownerId: uids.B, updatedAt: now }))
await denied('B no crea invitación', () => setDoc(doc(dbB, 'cfInvites', 'a'.repeat(64)), {
  groupId: g1, groupName: 'Grupo 4A', createdBy: uids.B, createdAt: now,
  expiresAt: Timestamp.fromDate(new Date(Date.now() + 86400000)), revoked: false,
}))
await denied('B no lista solicitudes', () => getDocs(collection(dbB, 'cfGroups', g1, 'requests')))

// ================= [4] Resultados, snapshots y ausencias =================
console.log('\n[4] Resultados Etapa 3 y ausencias')
const ridC = `gr__${g1}__${uids.C}__${day}__b1`
const ridB = `gr__${g1}__${uids.B}__${day}__b1`
const result = (uid, rid) => ({
  resultId: rid, groupId: g1, athleteId: uid, weekStart: week, programDate: day, dayIndex: 0,
  versionId: 'seed', versionNumber: 1, blockId: 'b1', resultType: 'wod', wodName: 'WOD',
  format: 'FOR_TIME', status: 'completed', level: 'rx', scoreText: '7:32', timeSec: 452,
  createdAt: now, updatedAt: now, revision: 1, operationId: 'op_coach4a01', schemaVersion: 1,
})
const detail = (uid, rid) => ({
  resultId: rid, groupId: g1, athleteId: uid, programDate: day, blockId: 'b1',
  versionId: 'seed', versionNumber: 1,
  snapshot: { dayDate: day, dayKind: 'session', sessionTitle: 'Sesión', block: { id: 'b1', type: 'wod', title: 'WOD', content: '', order: 0 } },
  createdAt: now,
})
await adminCreate(`cfGroups/${g1}/results/${ridC}`, result(uids.C, ridC))
await adminCreate(`cfGroups/${g1}/resultDetails/${ridC}`, detail(uids.C, ridC))
await adminCreate(`cfGroups/${g1}/results/${ridB}`, result(uids.B, ridB))
await adminCreate(`cfGroups/${g1}/resultDetails/${ridB}`, detail(uids.B, ridB))
await check('C lee su resultado y snapshot', async () => {
  const snap = await getDoc(doc(dbC, 'cfGroups', g1, 'results', ridC))
  const det = await getDoc(doc(dbC, 'cfGroups', g1, 'resultDetails', ridC))
  if (snap.data().athleteId !== uids.C || !det.data().snapshot) { throw new Error('resultado propio no legible') }
  if ('notes' in snap.data() || 'rpe' in snap.data()) { throw new Error('notas/RPE en Firestore') }
})
await check('C lista solo con filtro athleteId', async () => {
  const mine = await getDocs(query(collection(dbC, 'cfGroups', g1, 'results'), where('weekStart', '==', week), where('athleteId', '==', uids.C)))
  if (mine.size !== 1) { throw new Error(`size=${mine.size}`) }
  await denied('C lista sin filtro', () => getDocs(query(collection(dbC, 'cfGroups', g1, 'results'), where('weekStart', '==', week))))
})
await check('B (coach) lee resultados y snapshots ajenos', async () => {
  await getDoc(doc(dbB, 'cfGroups', g1, 'results', ridC))
  const det = await getDoc(doc(dbB, 'cfGroups', g1, 'resultDetails', ridC))
  if (!det.data().snapshot) { throw new Error('sin snapshot') }
  const all = await getDocs(query(collection(dbB, 'cfGroups', g1, 'results'), where('weekStart', '==', week)))
  if (all.size < 2) { throw new Error(`lista=${all.size}`) }
})
await denied('C no lee resultado ajeno', () => getDoc(doc(dbC, 'cfGroups', g1, 'results', ridB)))
await denied('C no lee snapshot ajeno', () => getDoc(doc(dbC, 'cfGroups', g1, 'resultDetails', ridB)))
await denied('D no lee resultados', () => getDoc(doc(dbD, 'cfGroups', g1, 'results', ridC)))
await denied('anónimo no lee resultados', () => getDoc(doc(anon.db, 'cfGroups', g1, 'results', ridC)))
await denied('B (coach) no crea resultados', async () => {
  const rid = `gr__${g1}__${uids.B}__${day}__b2`
  await setDoc(doc(dbB, 'cfGroups', g1, 'results', rid), result(uids.B, rid))
})
await denied('B (coach) no corrige resultado de C', () => updateDoc(doc(dbB, 'cfGroups', g1, 'results', ridC), { scoreText: 'hackeado', revision: 2, operationId: 'op_coachhack1' }))
await check('C crea y corrige su propio resultado sin romper el contrato', async () => {
  const rid = `gr__${g1}__${uids.C}__${day}__b2`
  const base = { ...result(uids.C, rid), blockId: 'b2', operationId: 'op_coach4a02' }
  const batch = writeBatch(dbC)
  batch.set(doc(dbC, 'cfGroups', g1, 'results', rid), base)
  batch.set(doc(dbC, 'cfGroups', g1, 'resultDetails', rid), { ...detail(uids.C, rid), blockId: 'b2' })
  await batch.commit()
  await updateDoc(doc(dbC, 'cfGroups', g1, 'results', rid), { scoreText: '7:00', revision: 2, operationId: 'op_coach4a03' })
  const after = await getDoc(doc(dbC, 'cfGroups', g1, 'results', rid))
  if (after.data().revision !== 2 || after.data().operationId !== 'op_coach4a03') { throw new Error('contrato alterado') }
})
const absence = {
  groupId: g1, athleteId: uids.C, date: day, weekStart: week, absent: true,
  updatedAt: now, updatedBy: uids.B,
}
const absenceId = `${uids.C}__${day}`
await check('B marca y quita ausencia', async () => {
  const ref = doc(dbB, 'cfGroups', g1, 'attendance', absenceId)
  await setDoc(ref, absence)
  const list = await getDocs(query(collection(dbB, 'cfGroups', g1, 'attendance'), where('weekStart', '==', week), where('absent', '==', true)))
  if (!list.docs.some((d) => d.id === absenceId)) { throw new Error('ausencia no listada') }
  await deleteDoc(ref)
})
await denied('C no marca ausencia', () => setDoc(doc(dbC, 'cfGroups', g1, 'attendance', `${uids.A}__${day}`), { ...absence, athleteId: uids.A }))
await denied('D no lista ausencias', () => getDocs(collection(dbD, 'cfGroups', g1, 'attendance')))

// ================= [5] Roles independientes por grupo =================
console.log('\n[5] Un mismo usuario con roles distintos en dos grupos')
await check('B es dueño en g2: edita, crea borrador y publica', async () => {
  await updateDoc(doc(dbB, 'cfGroups', g2), { name: 'Grupo de B editado', updatedAt: now })
  await publishAs(dbB, uids.B, g2, week)
  const pointer = (await getDoc(doc(dbB, 'cfGroups', g2, 'programWeeks', week))).data()
  if (pointer.publishedBy !== uids.B) { throw new Error('publicación g2 incorrecta') }
  if ((await getDoc(groupRef2)).data().ownerId !== uids.B) { throw new Error('propiedad g2 alterada') }
})
await denied('A no lee borrador de g2', () => getDoc(doc(dbA, 'cfGroups', g2, 'weekDrafts', week)))
await check('C lee programación publicada de g2, no su borrador', async () => {
  await getDoc(doc(dbC, 'cfGroups', g2, 'programWeeks', week))
  await denied('C no lee borrador de g2', () => getDoc(doc(dbC, 'cfGroups', g2, 'weekDrafts', week)))
})

// ================= [6] Documento huérfano =================
console.log('\n[6] Documento huérfano no concede permisos')
await adminCreate(`cfGroups/${g1}/coaches/${uids.D}`, coachDoc(uids.D, uids.A))
await denied('D con coach huérfano no lee grupo', () => getDoc(doc(dbD, 'cfGroups', g1)))
await denied('D con coach huérfano no lee borrador', () => getDoc(doc(dbD, 'cfGroups', g1, 'weekDrafts', week)))
await denied('D con coach huérfano no publica', () => publishAs(dbD, uids.D, g1, week2))
await check('A limpia el documento huérfano', async () => { await deleteDoc(coachRefD) })

// ================= [7] Revocación inmediata =================
console.log('\n[7] Revocar elimina permisos en el siguiente acceso directo')
await check('A revoca a B', async () => { await deleteDoc(coachRefB) })
await denied('B revocado no lee borrador', () => getDoc(doc(dbB, 'cfGroups', g1, 'weekDrafts', week)))
await denied('B revocado no edita borrador', () => updateDoc(doc(dbB, 'cfGroups', g1, 'weekDrafts', week), { updatedAt: now }))
await denied('B revocado no publica', () => publishAs(dbB, uids.B, g1, week2))
await denied('B revocado no lista resultados del grupo', () => getDocs(query(collection(dbB, 'cfGroups', g1, 'results'), where('weekStart', '==', week))))
await denied('B revocado no administra coaches', () => deleteDoc(doc(dbB, 'cfGroups', g1, 'coaches', uids.C)))
await check('B revocado conserva su propiedad en g2', async () => {
  await updateDoc(doc(dbB, 'cfGroups', g2), { schedule: 'Sigue siendo owner', updatedAt: now })
  if ((await getDoc(groupRef2)).data().ownerId !== uids.B) { throw new Error('propiedad g2 perdida') }
})

// ================= [8] Baja atómica y reingreso =================
console.log('\n[8] Baja atómica de miembro+coach y reingreso sin rol automático')
await check('A vuelve a nombrar a B y lo da de baja en una transacción', async () => {
  await setDoc(coachRefB, coachDoc(uids.B, uids.A))
  await runTransaction(dbA, async (tx) => {
    const [snap, coachSnap] = await Promise.all([tx.get(groupRef1), tx.get(coachRefB)])
    const group = snap.data()
    const memberNames = { ...group.memberNames }
    delete memberNames[uids.B]
    tx.update(groupRef1, {
      memberIds: group.memberIds.filter((uid) => uid !== uids.B),
      memberNames, updatedAt: new Date().toISOString(),
    })
    if (coachSnap.exists()) { tx.delete(coachRefB) }
  })
  const group = (await getDoc(groupRef1)).data()
  if (group.memberIds.includes(uids.B)) { throw new Error('sigue siendo miembro') }
  if ((await getDoc(coachRefB)).exists()) { throw new Error('quedó coach huérfano') }
})
await denied('B dado de baja no lee g1', () => getDoc(doc(dbB, 'cfGroups', g1)))
await denied('B dado de baja no lee borrador', () => getDoc(doc(dbB, 'cfGroups', g1, 'weekDrafts', week)))

const inviteToken = 'f'.repeat(64)
const requestRefA = doc(dbA, 'cfGroups', g1, 'requests', uids.B)
await check('B reingresa por invitación aprobada', async () => {
  await setDoc(doc(dbA, 'cfInvites', inviteToken), {
    groupId: g1, groupName: 'Grupo 4A', createdBy: uids.A, createdAt: now,
    expiresAt: Timestamp.fromDate(new Date(Date.now() + 86400000)), revoked: false,
  })
  // La solicitud la crea quien quiere entrar; el dueño solo la aprueba.
  await setDoc(doc(dbB, 'cfGroups', g1, 'requests', uids.B), {
    uid: uids.B, groupId: g1, displayName: 'Coach B', email: emails.B, message: '',
    status: 'pending', inviteToken, createdAt: now, updatedAt: now,
  })
  await runTransaction(dbA, async (tx) => {
    const [snap, reqSnap] = await Promise.all([tx.get(groupRef1), tx.get(requestRefA)])
    const group = snap.data()
    tx.update(groupRef1, {
      memberIds: [...group.memberIds, uids.B],
      memberNames: { ...group.memberNames, [uids.B]: 'Coach B' },
      updatedAt: new Date().toISOString(),
    })
    tx.update(requestRefA, { status: 'approved', reviewedBy: uids.A, reviewedAt: now, updatedAt: now })
  })
  if (!(await getDoc(doc(dbB, 'cfGroups', g1))).exists()) { throw new Error('no reingresó') }
})
await denied('B reingresado NO recupera permisos de coach automáticamente', () => getDoc(doc(dbB, 'cfGroups', g1, 'weekDrafts', week)))
await check('B reingresado lee su resultado propio, no los del grupo', async () => {
  await getDoc(doc(dbB, 'cfGroups', g1, 'results', ridB))
  await denied('sin filtro de athleteId', () => getDocs(query(collection(dbB, 'cfGroups', g1, 'results'), where('weekStart', '==', week))))
})

// ================= [9] Doble baja fail-closed =================
console.log('\n[9] Baja múltiple: la operación completa se deniega')
const coachRefC = doc(dbA, 'cfGroups', g1, 'coaches', uids.C)
await check('A nombra temporalmente a B y C como coaches', async () => {
  await setDoc(coachRefB, coachDoc(uids.B, uids.A))
  await setDoc(coachRefC, coachDoc(uids.C, uids.A))
})
await denied('A no quita dos miembros en una sola actualización', async () => {
  const group = (await getDoc(groupRef1)).data()
  const memberIds = group.memberIds.filter((uid) => uid !== uids.B && uid !== uids.C)
  const memberNames = { ...group.memberNames }
  delete memberNames[uids.B]
  delete memberNames[uids.C]
  await updateDoc(groupRef1, { memberIds, memberNames, updatedAt: new Date().toISOString() })
})
await check('la doble baja no deja cambios parciales', async () => {
  const group = (await getDoc(groupRef1)).data()
  if (!group.memberIds.includes(uids.B) || !group.memberIds.includes(uids.C)) { throw new Error('memberIds alterado') }
  if (!group.memberNames[uids.B] || !group.memberNames[uids.C]) { throw new Error('memberNames alterado') }
  if (!(await getDoc(coachRefB)).exists()) { throw new Error('coach B eliminado') }
  if (!(await getDoc(coachRefC)).exists()) { throw new Error('coach C eliminado') }
})
await check('A limpia los nombramientos temporales de B y C', async () => {
  await deleteDoc(coachRefB)
  await deleteDoc(coachRefC)
  if ((await getDoc(coachRefB)).exists()) { throw new Error('quedó coach B') }
  if ((await getDoc(coachRefC)).exists()) { throw new Error('quedó coach C') }
})

// ================= [10] Anónimo y contrato intacto =================
console.log('\n[10] Anónimo y preservación del contrato')
await denied('anónimo no lee grupo', () => getDoc(doc(anon.db, 'cfGroups', g1)))
await denied('anónimo no lista resultados', () => getDocs(collection(anon.db, 'cfGroups', g1, 'results')))
await denied('anónimo no lee versión publicada', () => getDoc(doc(anon.db, 'cfGroups', g1, 'programWeeks', week)))
await check('resultados, snapshots e historial permanecen intactos', async () => {
  const summary = (await getDoc(doc(dbA, 'cfGroups', g1, 'results', ridC))).data()
  const det = (await getDoc(doc(dbA, 'cfGroups', g1, 'resultDetails', ridC))).data()
  if (summary.resultId !== ridC || summary.operationId !== 'op_coach4a01' || summary.revision !== 1) { throw new Error('resumen alterado') }
  if (!det.snapshot || 'notes' in det || 'rpe' in det) { throw new Error('snapshot alterado') }
  const group = (await getDoc(groupRef1)).data()
  if (group.ownerId !== uids.A) { throw new Error('propiedad alterada') }
})

console.log('\n--------------------------------------------------------------')
console.log(`PASS=${passes.length}  FAIL=${failures.length}`)
if (failures.length) {
  console.log('CO-ENTRENADORES E2E = FAIL')
  process.exit(1)
}
console.log('CO-ENTRENADORES E2E = PASS')
process.exit(0)
