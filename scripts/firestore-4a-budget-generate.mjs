/**
 * Genera una copia INSTRUMENTADA de firestore.rules solo para medir el
 * presupuesto 10/20 en el emulador. Nunca se despliega. Las reglas de producto
 * no se modifican; el padding se inyecta en la copia y se regenera en cada run.
 */
import { readFileSync, writeFileSync } from 'node:fs'

const source = 'firestore.rules'
const target = 'tests/fixtures/firestore.rules.4a-budget'
const PADS = 25

const src = readFileSync(source, 'utf8')
const anchor = 'match /databases/{database}/documents {'
if (!src.includes(anchor)) { throw new Error('No se encontró el match raíz en firestore.rules') }

const checks = Array.from({ length: PADS }, (_, i) => {
  const pad = String(i).padStart(2, '0')
  // Los pads con índice >= c se cortocircuitan; los primeros c executan get
  // y consumen accesos reales, aunque el resultado sea true.
  return `      && (c <= ${i} || get(/databases/$(database)/documents/_budget/pad_${pad}).data.ok == true)`
}).join('\n')

const instrumentation = `${anchor}
    // GENERADO SOLO PARA MEDICIÓN. NUNCA DESPLEGAR.
    function budgetPads() {
      let c = get(/databases/$(database)/documents/_budget/config).data.pads;
      return true
${checks};
    }

    match /_budget_probe/{id} {
      allow read, write: if true;
    }`

let out = src.replace(anchor, instrumentation)
out = out.replace(
  /(^[ \t]*allow\b[^:\n]*:\s*if\s*)([\s\S]*?;)/gm,
  (_match, head, body) => `${head}budgetPads() && (${body.trim().replace(/;$/, '')});`,
)

if (!out.includes('budgetPads() &&')) { throw new Error('No se pudo instrumentar ninguna regla') }
writeFileSync(target, out)
console.log(`Reglas instrumentadas: ${target} (${PADS} pads disjuntos)`)
