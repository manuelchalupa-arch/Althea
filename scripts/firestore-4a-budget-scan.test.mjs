import test from 'node:test'
import assert from 'node:assert/strict'
import { instrumentAllowClauses } from './firestore-4a-budget-scan.mjs'

test('cláusula simple se envuelve', () => {
  const out = instrumentAllowClauses('match /x {\n  allow delete: if false;\n}')
  assert(out.includes('allow delete: if budgetPads() && (false);'))
})

test('; dentro de comentario // en la cláusula no trunca', () => {
  const src = `match /x {
      allow update: if signedIn()
        // El dueño edita datos y puede quitar miembros; nunca se quita a sí
        // mismo ni agrega a nadie.
        && request.resource.data.ok == true;
    }`
  const out = instrumentAllowClauses(src)
  assert(out.includes('budgetPads() && (signedIn()'))
  assert(out.includes('puede quitar miembros; nunca se quita'))
  assert(out.includes('request.resource.data.ok == true);'))
  assert(!out.includes('miembros);'))
})

test("; dentro de string '...' no trunca", () => {
  const out = instrumentAllowClauses("match /x {\n  allow get: if a == 'x;y';\n}")
  assert(out.includes("budgetPads() && (a == 'x;y');"))
})

test('; dentro de comentario /* */ no trunca', () => {
  const out = instrumentAllowClauses('match /x {\n  allow get: if true /* a; b */ && ok;\n}')
  assert(out.includes('budgetPads() && (true /* a; b */ && ok);'))
})

test('comilla escapada dentro de string no rompe', () => {
  const out = instrumentAllowClauses("match /x {\n  allow get: if a == 'it\\'s;ok';\n}")
  assert(out.includes("budgetPads() && (a == 'it\\'s;ok');"))
})

test('contenido sin cláusulas allow queda intacto', () => {
  const src = 'match /x {\n  // comentario;\n  function f() { return true }\n}'
  assert.equal(instrumentAllowClauses(src), src)
})
