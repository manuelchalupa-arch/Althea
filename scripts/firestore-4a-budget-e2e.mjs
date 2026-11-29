/**
 * ALTHEA — medición empírica del presupuesto 10/20 de Firestore Rules en 4A.
 *
 * Usa una copia INSTRUMENTADA de firestore.rules generada por
 * scripts/firestore-4a-budget-generate.mjs. El padding son gets disjuntos en
 * `_budget/pad_XX`; se busca el máximo que aún pasa y se descuenta el acceso
 * fijo a `_budget/config`. Solo emulador, proyecto demo, sin deploy.
 */

import process from 'node:process'
import { initializeApp } from 'firebase/app'
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword } from 'firebase/auth'
import {
  collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocFromServer,
  getDocs, getFirestore, runTransaction,
} from 'firebase/firestore'

const E2E = process.env.E2E_EMULATOR === '1'
const projectId = process.env.VITE_FIREBASE_PROJECT_ID || 'demo-althea-4a-budget'
const apiKey = process.env.VITE_FIREBASE_API_KEY || 'demo-api-key'
const productionId = process.env.FIREBASE_PRODUCTION_PROJECT_ID

if (!E2E || !projectId.startsWith('demo-') || projectId === productionId) {
  console.error('ABORT: requiere E2E_EMULATOR=1 y un proyecto demo distinto de producción.')
  process.exit(1)
}

console.log('=== PRESUPUESTO 10/20 — REGLAS REALES 4A (EMULADOR) ===')
console.log(`project = ${projectId}`)

const IDENTITY = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts'
const REST = `http://127.0.0.1:8080/v1/projects/${projectId}/databases/(default)/documents`

function fsValue(v) {
  if (v === null || v === undefined) { return { nullValue: null } }
  if (typeof v === 'string') { return { stringValue: v } }
  if (typeof v === 'number') { return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v } }
  if (typeof v === 'boolean') { return { booleanValue: v } }
  if (Array.isArray(v)) { return { arrayValue: { values: v.map(fsValue) } } }
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, val]) => [k, fsValue(val)])) } }
}
const fields = (values) => Object.fromEntries(Object.entries(values).map(([k, v]) => [k, fsValue(v)]))
async function adminWrite(path, values) {
  const mask = Object.keys(values).map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&')
  const res = await fetch(`${REST}/${path}?${mask}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ fields: fields(values) }),
  })
  if (!res.ok) { throw new Error(`adminWrite ${path}: ${res.status}`) }
}
async function setPads(n) { await adminWrite('_budget/config', { pads: n }) }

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
  return { auth, db }
}

const results = []
const failures = []
const record = (label, limit, maxPads, real) => {
  const row = { label, limit, maxPads, overhead: 1, real }
  results.push(row)
  const verdict = real >= 0 && real <= limit ? 'OK' : 'FUERA DE PRESUPUESTO'
  if (verdict !== 'OK') { failures.push(label) }
  console.log(`  ${verdict} ${label}: límite=${limit}, maxPads=${maxPads}, overcarga=1, accesos=${real}`)
}

async function attempt(run, p) {
  try {
    await run(p)
    return true
  } catch (e) {
    if (e?.code === 'permission-denied') { return false }
    throw e
  }
}

async function probe(label, limit, setup, run) {
  await setPads(0)
  await setup(0)
  if (!await attempt(run, 0)) { throw new Error(`${label}: falla con pads=0 (escenario inválido)`) }
  let maxPads = 0
  for (let p = 1; p <= limit; p++) {
    await setPads(p)
    await setup(p)
    if (await attempt(run, p)) { maxPads = p } else { break }
  }
  record(label, limit, maxPads, limit - 1 - maxPads)
}

const stamp = Date.now()
const password = `Alth3a-${stamp}-pw`
const emails = {
  A: `althea-budget-owner-${stamp}@example.com`,
  B: `althea-budget-coach-${stamp}@example.com`,
  C: `althea-budget-athlete-${stamp}@example.com`,
}
const acc = Object.fromEntries(Object.entries(emails).map(([k, email]) => [k, { email, ...makeUser(`budget-${k}-${stamp}`) }]))
const signed = await Promise.all(Object.values(acc).map((a) => signup(a.email, password)))
const uids = Object.fromEntries(Object.keys(acc).map((k, i) => [k, signed[i]?.localId]))
if (!Object.values(uids).every(Boolean)) { console.error('No se pudieron crear las cuentas.'); process.exit(1) }
await Promise.all(Object.values(acc).map((a) => signInWithEmailAndPassword(a.auth, a.email, password)))
const dbA = acc.A.db, dbB = acc.B.db, dbC = acc.C.db

for (let i = 0; i < 25; i++) {
  await adminWrite(`_budget/pad_${String(i).padStart(2, '0')}`, { ok: true })
}
await setPads(0)

const g = `budget-g-${stamp}`
const w1 = '2026-12-07'
const v1 = 'v1'
const v0 = 'v0'
const now = new Date().toISOString()
const days = Array.from({ length: 7 }, (_, i) => ({ dayIndex: i, date: `2026-12-${String(7 + i).padStart(2, '0')}`, kind: 'rest' }))
const groupDoc = () => ({
  id: g, name: 'Budget', description: '', schedule: '',
  ownerId: uids.A, ownerName: 'A', memberIds: [uids.A, uids.B, uids.C],
  memberNames: { [uids.A]: 'A', [uids.B]: 'B', [uids.C]: 'C' },
  createdAt: now, updatedAt: now,
})
const draftDoc = (weekStart, ownerId = uids.A) => ({
  groupId: g, ownerId, weekStart, days, updatedAt: now, updatedBy: ownerId,
})
const versionDoc = (weekStart, versionId, versionNumber, publishedBy) => ({
  groupId: g, weekStart, versionId, versionNumber, publishedBy, publishedAt: now, days,
})
const pointerDoc = (weekStart, versionId, number, publishedBy) => ({
  weekStart, currentVersionId: versionId, currentVersionNumber: number, publishedBy, publishedAt: now,
})
const groupPath = `cfGroups/${g}`
const draftPath = (weekStart) => `cfGroups/${g}/weekDrafts/${weekStart}`
const coachPath = (uid) => `cfGroups/${g}/coaches/${uid}`
const versionPath = (weekStart, versionId) => `cfGroups/${g}/programWeeks/${weekStart}/versions/${versionId}`
const pointerPath = (weekStart) => `cfGroups/${g}/programWeeks/${weekStart}`

await adminWrite(groupPath, groupDoc())
await adminWrite(coachPath(uids.B), { uid: uids.B, groupId: g, addedBy: uids.A, addedAt: now, schemaVersion: 1 })
await adminWrite(draftPath(w1), draftDoc(w1))
await adminWrite(pointerPath(w1), pointerDoc(w1, v1, 1, uids.A))
await adminWrite(versionPath(w1, v1), versionDoc(w1, v1, 1, uids.A))
await adminWrite(versionPath(w1, v0), versionDoc(w1, v0, 0, uids.A))

const groupRefA = doc(dbA, 'cfGroups', g)
const draftRefA = doc(dbA, 'cfGroups', g, 'weekDrafts', w1)
const draftRefB = doc(dbB, 'cfGroups', g, 'weekDrafts', w1)
const versionRefB = doc(dbB, 'cfGroups', g, 'programWeeks', w1, 'versions', v0)

// Calibración: solo el padding, sin acceso real. Sirve para confirmar que el
// acceso a `_budget/config` se deduplica y cuesta 1 por evaluación.
await probe('calibración (solo padding)', 10, async () => {}, async () => {
  await getDoc(doc(dbA, '_budget_probe', 'single'))
})

await probe('isGroupMember — get cfGroups', 10, async () => {}, async () => {
  const snap = await getDoc(doc(dbC, 'cfGroups', g))
  if (!snap.exists()) { throw new Error('sin grupo') }
})

await probe('isGroupOwner — list coaches', 20, async () => {}, async () => {
  const snap = await getDocs(collection(dbA, 'cfGroups', g, 'coaches'))
  if (snap.size < 1) { throw new Error('sin coaches') }
})

await probe('isGroupStaff(owner) — get weekDraft', 10, async () => {}, async () => {
  const snap = await getDoc(draftRefA)
  if (!snap.exists()) { throw new Error('sin borrador') }
})

await probe('isGroupStaff(coach) — get weekDraft', 10, async () => {}, async () => {
  const snap = await getDoc(draftRefB)
  if (!snap.exists()) { throw new Error('sin borrador') }
})

await probe('isGroupStaff(coach) — list weekDrafts', 20, async () => {}, async () => {
  const snap = await getDocs(collection(dbB, 'cfGroups', g, 'weekDrafts'))
  if (snap.size < 1) { throw new Error('sin borradores') }
})

await probe('isGroupMember — get versión vigente', 10, async () => {}, async () => {
  const snap = await getDoc(doc(dbC, 'cfGroups', g, 'programWeeks', w1, 'versions', v1))
  if (!snap.exists()) { throw new Error('sin versión') }
})

await probe('isGroupStaff(coach) — get versión no vigente', 10, async () => {}, async () => {
  const snap = await getDoc(versionRefB)
  if (!snap.exists()) { throw new Error('sin versión') }
})

await probe('isGroupStaff(coach) — list versiones', 20, async () => {}, async () => {
  const snap = await getDocs(collection(dbB, 'cfGroups', g, 'programWeeks', w1, 'versions'))
  if (snap.size < 2) { throw new Error('sin versiones') }
})

async function publishSetup(actor, p) {
  const week = `b-${actor}-${p}`
  await adminWrite(draftPath(week), draftDoc(week))
  return week
}
async function publishRun(db, actor, week, p) {
  const versionId = `v-${p}`
  const draftRef = doc(db, 'cfGroups', g, 'weekDrafts', week)
  const pointerRef = doc(db, 'cfGroups', g, 'programWeeks', week)
  const versionRef = doc(db, 'cfGroups', g, 'programWeeks', week, 'versions', versionId)
  await runTransaction(db, async (tx) => {
    const draftSnap = await tx.get(draftRef)
    if (!draftSnap.exists()) { throw new Error('sin borrador') }
    tx.set(versionRef, versionDoc(week, versionId, 1, actor))
    tx.set(pointerRef, pointerDoc(week, versionId, 1, actor))
  })
}
let ownerWeek = ''
let ownerPublished = null
await probe('publicación transaccional — owner', 20, async (p) => { ownerWeek = await publishSetup(uids.A, p) }, async (p) => {
  await publishRun(dbA, uids.A, ownerWeek, p)
  ownerPublished = { db: dbA, actor: uids.A, week: ownerWeek, versionId: `v-${p}` }
})
let coachWeek = ''
let coachPublished = null
await probe('publicación transaccional — coach', 20, async (p) => { coachWeek = await publishSetup(uids.B, p) }, async (p) => {
  await publishRun(dbB, uids.B, coachWeek, p)
  coachPublished = { db: dbB, actor: uids.B, week: coachWeek, versionId: `v-${p}` }
})

await probe('revocar coach — delete owner', 10, async () => {
  await adminWrite(coachPath(uids.C), { uid: uids.C, groupId: g, addedBy: uids.A, addedAt: now, schemaVersion: 1 })
}, async () => {
  await deleteDoc(doc(dbA, 'cfGroups', g, 'coaches', uids.C))
})

await probe('baja atómica miembro+coach — transacción', 20, async () => {
  await adminWrite(groupPath, groupDoc())
  await adminWrite(coachPath(uids.C), { uid: uids.C, groupId: g, addedBy: uids.A, addedAt: now, schemaVersion: 1 })
  await adminWrite(`cfGroups/${g}/requests/${uids.C}`, {
    uid: uids.C, groupId: g, displayName: 'C', email: emails.C, message: '',
    status: 'pending', inviteToken: 'a'.repeat(64), createdAt: now, updatedAt: now,
  })
}, async () => {
  await runTransaction(dbA, async (tx) => {
    const [snap, coachSnap] = await Promise.all([
      tx.get(groupRefA), tx.get(doc(dbA, 'cfGroups', g, 'coaches', uids.C)),
    ])
    const group = snap.data()
    const memberNames = { ...group.memberNames }
    delete memberNames[uids.C]
    tx.update(groupRefA, { memberIds: group.memberIds.filter((uid) => uid !== uids.C), memberNames, updatedAt: now })
    if (coachSnap.exists()) { tx.delete(doc(dbA, 'cfGroups', g, 'coaches', uids.C)) }
    tx.update(doc(dbA, 'cfGroups', g, 'requests', uids.C), { status: 'rejected', reviewedBy: uids.A, reviewedAt: now, updatedAt: now })
  })
})

// Comprobaciones funcionales fuera de la medición (pads=0).
await setPads(0)
for (const item of [ownerPublished, coachPublished]) {
  if (!item) { failures.push('publicación no ejecutada'); continue }
  const snap = await getDocFromServer(doc(item.db, 'cfGroups', g, 'programWeeks', item.week, 'versions', item.versionId))
  if (snap.data()?.publishedBy !== item.actor) { failures.push('publishedBy incorrecto'); console.log('  FAIL publishedBy incorrecto') }
}
let beforeRevokeOk = false
try {
  await getDocFromServer(doc(dbB, 'cfGroups', g, 'weekDrafts', w1))
  beforeRevokeOk = true
} catch { /* se registró arriba */ }
await deleteDoc(doc(dbA, 'cfGroups', g, 'coaches', uids.B))
let deniedAfterRevoke = false
try {
  await getDocFromServer(doc(dbB, 'cfGroups', g, 'weekDrafts', w1))
} catch (e) {
  if (e?.code === 'permission-denied') { deniedAfterRevoke = true }
}
if (!beforeRevokeOk || !deniedAfterRevoke) { failures.push('denegación directa tras revocar'); console.log('  FAIL denegación directa tras revocar') }
else { console.log('  OK   denegación directa tras revocar (permission-denied)') }

console.log('\n' + '-'.repeat(70))
for (const row of results) {
  console.log(`${row.label.padEnd(46)} límite=${String(row.limit).padStart(2)} accesos=${String(row.real).padStart(2)} maxPads=${row.maxPads}`)
}
console.log(`MEDICIÓN 4A = ${failures.length ? 'FAIL' : 'PASS'} (${results.length} escenarios)`)
process.exit(failures.length ? 1 : 0)
