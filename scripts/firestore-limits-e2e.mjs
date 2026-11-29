/**
 * ALTHEA — verificación empírica del presupuesto de accesos a documentos.
 *
 * Se ejecuta SOLO contra el emulador, con las reglas de prueba de
 * tests/fixtures/firestore.rules.limits y el proyecto demo-althea-limits.
 * Nunca se despliega: mide el comportamiento de la plataforma (10 accesos por
 * request de un documento, 20 por operación múltiple), no las reglas del
 * producto.
 */
import process from 'node:process'

import { initializeApp, deleteApp } from 'firebase/app'
import { getFirestore, connectFirestoreEmulator, doc, getDoc, setDoc, writeBatch } from 'firebase/firestore'

if (process.env.E2E_EMULATOR !== '1') {
  console.error('ABORT: requiere E2E_EMULATOR=1; nunca contra Firebase real.')
  process.exit(1)
}

const projectId = 'demo-althea-limits'
const apiKey = 'demo-api-key'
const REST = `http://127.0.0.1:8080/v1/projects/${projectId}/databases/(default)/documents`
const failures = []
const ok = (m) => console.log(`  [PASS] ${m}`)
const bad = (m) => { failures.push(m); console.log(`  [FAIL] ${m}`) }
const check = async (label, fn) => {
  try { await fn(); ok(label) } catch (e) { bad(`${label}: ${e?.code || e?.message || e}`) }
}

console.log('=== PRESUPUESTO 10/20 — FIXTURE EMULADOR (5 verificaciones) ===')
console.log(`project = ${projectId}`)

for (let i = 0; i <= 21; i++) {
  const res = await fetch(`${REST}/limits/${i}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ fields: { ok: { booleanValue: true } } }),
  })
  if (!res.ok) {
    console.error(`No se pudo preparar limits/${i}: ${res.status}`)
    process.exit(1)
  }
}

const app = initializeApp({ projectId, apiKey }, 'limits-e2e')
const db = getFirestore(app)
connectFirestoreEmulator(db, '127.0.0.1', 8080)

await check('10 accesos permiten un request de un documento', async () => {
  const ref = doc(db, 'probe10', 'single')
  if (!(await getDoc(ref)).exists()) { await setDoc(ref, { ok: true }) }
})

await check('11 accesos deniegan el request de un documento', async () => {
  try {
    await getDoc(doc(db, 'probe11', 'single'))
  } catch (e) {
    if (e?.code === 'permission-denied') { return }
    throw e
  }
  throw new Error('la regla NO rechazó la operación')
})

await check('20 accesos permiten un batch de 2 escrituras', async () => {
  const batch = writeBatch(db)
  batch.set(doc(db, 'probe10', 'a'), { ok: true })
  batch.set(doc(db, 'probe10b', 'b'), { ok: true })
  await batch.commit()
})

let denialError
await check('21 accesos deniegan el batch (10 + 11)', async () => {
  const batch = writeBatch(db)
  batch.set(doc(db, 'probe10', 'c'), { ok: true })
  batch.set(doc(db, 'probe11b', 'd'), { ok: true })
  try {
    await batch.commit()
  } catch (e) {
    denialError = e
    return
  }
  throw new Error('la regla NO rechazó la operación')
})

await check('la denegación es permission-denied, no un error genérico', () => {
  if (denialError?.code !== 'permission-denied') {
    throw new Error(`code=${denialError?.code || denialError?.message || denialError}`)
  }
})

await deleteApp(app)
console.log(`\n=== RESULTADO: ${5 - failures.length} OK / ${failures.length} FAIL ===`)
if (failures.length) {
  failures.forEach((f) => console.error(`  - ${f}`))
  process.exit(1)
}
