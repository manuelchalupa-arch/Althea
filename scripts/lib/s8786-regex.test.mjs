import { test } from 'node:test'
import assert from 'node:assert/strict'

// Regression: S8786 regexes that were simplified. Verify valid/invalid + no excessive backtracking.
function adversarial(fn, n = 5_000) {
  const pad = ' '.repeat(n) + 'x' + ' '.repeat(n)
  const t0 = Date.now()
  try { fn(pad) } catch {}
  return Date.now() - t0
}

test('trailing-slash strip replaced by string loop (no regex backtracking)', () => {
  const strip = (s) => { let o = s; while (o.endsWith('/')) { o = o.slice(0, -1) } return o }
  assert.equal(strip('a/b/'), 'a/b')
  assert.equal(strip('a/b///'), 'a/b')
  assert.equal(strip('a/b'), 'a/b')
  assert.equal(strip('/'), '')
  assert.equal(strip('a/b' + '/'.repeat(100_000)), 'a/b')
})

test('kvOf id regex accepts id, rejects missing/invalid, no huge backtracking', () => {
  const re = /^[ \t]*id[ \t]*=[ \t]*"([^"\n]*)"/m
  assert.equal(('id = "abc"').match(re)?.[1], 'abc')
  assert.equal(('  id=""').match(re)?.[1], '')
  assert.equal('id = abc'.match(re), null)
  assert.equal('xid="a"'.match(re), null)
  assert.ok(adversarial((s) => s.match(re)) < 1000)
})

test('allow...if instrumentation [^;]*; keeps body, no cross-line backtracking', () => {
  const re = /(^[ \t]*allow\b[^:\n]*:\s*if\s*)([^;]*;)/gm
  const out = 'match /x { allow read, write: if true; }'.replace(re, (_m, h, b) => h + b.trim().replace(/;$/, '') + ';')
  assert.ok(out.includes('if true;'))
  assert.ok(!('x'.repeat(100_000) + 'allow a: if ' + ' '.repeat(100_000)).match(re))
})

test('fenced JSON extraction via string search (worker-live-check + routineBuilderIA)', () => {
  function extractFenced(s, lang = 'json') {
    const open = s.indexOf('```')
    if (open < 0) { return null }
    let rest = s.slice(open + 3)
    if (rest.toLowerCase().startsWith(lang)) { rest = rest.slice(lang.length) }
    rest = rest.replace(/^\s+/, '')
    const close = rest.indexOf('```')
    if (close < 0) { return null }
    return rest.slice(0, close).trim()
  }
  assert.equal(extractFenced('```json\n{"a":1}\n```'), '{"a":1}')
  assert.equal(extractFenced('```\n{"a":1}\n```'), '{"a":1}')
  assert.equal(extractFenced('```JSON\nx```'), 'x')
  assert.equal(extractFenced('no fence'), null)
  assert.equal(extractFenced('```json no close'), null)
  assert.ok(adversarial((s) => extractFenced(s + '```json' + s)) < 1000)
})

test('n{3,} -> \\n\\n\\n+ preserves collapse; [ \\t]+\\n', () => {
  const a = '\n'.repeat(50).replace(/\n\n\n+/g, '\n\n')
  assert.equal(a, '\n\n')
  assert.equal('a   \n  \n'.replace(/[ \t]+\n/g, '\n'), 'a\n\n')
})

test('(\\d+(?:\\.\\d*)?) kg preserves original \\d+\\.?\\d*, no excessive backtracking', () => {
  const re = /(\d+(?:\.\d*)?) kg/
  assert.equal('peso 80 kg'.match(re)?.[1], '80')
  assert.equal('peso 80.5 kg'.match(re)?.[1], '80.5')
  assert.equal('peso 80. kg'.match(re)?.[1], '80.') // preserves original \d+\.?\d* behavior
  assert.ok(adversarial((s) => s.match(re)) < 1000)
})

test('muscle split (?:y|e|ni) preserves separators', () => {
  const re = /\s+(?:y|e|ni)\s+/
  assert.deepEqual('pecho y espalda'.split(re), ['pecho', 'espalda'])
  assert.deepEqual('pecho e espalda'.split(re), ['pecho', 'espalda'])
  assert.deepEqual('pecho ni espalda'.split(re), ['pecho', 'espalda'])
  assert.ok(adversarial((s) => s.split(re)) < 1000)
})

test('.*\\.wasm$ -> \\.wasm$ matches end, no excessive backtracking', () => {
  const re = /\.wasm$/i
  assert.ok(re.test('x.wasm'))
  assert.ok(re.test('x.WASM'))
  assert.ok(!re.test('x.wasmx'))
  assert.ok(adversarial((s) => re.test(s)) < 1000)
})
