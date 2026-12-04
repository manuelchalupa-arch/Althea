import { test } from 'node:test'
import assert from 'node:assert/strict'
import { safeDocPath, safeUrl, safeLogLine, safePathEnv, safeSegmentExport, redact } from './security.mjs'

test('safeDocPath accepts normal Firestore relative paths', () => {
  assert.equal(safeDocPath('cfGroups/g1/requests/u1'), 'cfGroups/g1/requests/u1')
  assert.equal(safeDocPath('cfInvites/' + 'a'.repeat(64)), 'cfInvites/' + 'a'.repeat(64))
})

test('safeDocPath rejects API traversal / CSRF / invalid', () => {
  for (const bad of ['..', '../x', 'a/../b', 'a/..', '/x', 'a//b', 'a/;b', 'a?b', 'a#b', 'a@b', 'a\\b', 'a:b', 'http://x/y', 'a%2f..', '', '.', 'a\0b']) {
    assert.throws(() => safeDocPath(bad), undefined, `should reject ${JSON.stringify(bad)}`)
  }
})

test('safeSegmentExport rejects traversal and separators', () => {
  assert.throws(() => safeSegmentExport('..'))
  assert.throws(() => safeSegmentExport('a/b'))
  assert.throws(() => safeSegmentExport('a\\b'))
  assert.equal(safeSegmentExport('cfGroups'), 'cfGroups')
})

test('safeUrl requires https or localhost http, no userinfo/traversal', () => {
  assert.ok(safeUrl('https://example.com/x'))
  assert.ok(safeUrl('http://127.0.0.1:8080/x'))
  assert.ok(safeUrl('http://localhost:4173/'))
  for (const bad of ['file:///etc/passwd', 'data:text/html,x', 'javascript:alert(1)', 'ftp://x', 'http://evil.example/x', 'https://user:pass@example.com/', 'https://example.com/../x', 'https://example.com/..', 'notaurl', '']) {
    assert.throws(() => safeUrl(bad), undefined, `should reject ${JSON.stringify(bad)}`)
  }
})

test('safeLogLine strips control chars (log injection) and redacts secrets', () => {
  const line = safeLogLine('ok\n[FAIL] injected\r\n\ttab\x00 http://x token=abc123 Bearer SECRETKEY')
  assert.ok(!line.includes('\n') && !line.includes('\r') && !line.includes('\t'))
  assert.ok(!line.includes('abc123'))
  assert.ok(!line.includes('SECRETKEY'))
  assert.ok(!/\x00/.test(line))
})

test('redact masks token/key/credential patterns', () => {
  assert.ok(!redact('api_key=secret').includes('secret'))
  assert.ok(!redact('Authorization: Bearer abc.def').includes('abc.def'))
  assert.ok(!redact('password=hunter2').includes('hunter2'))
})

test('safePathEnv drops relative/empty PATH entries', () => {
  const out = safePathEnv('.:..::/usr/bin:/bin' + (process.platform === 'win32' ? ';' : ':') + '')
  assert.ok(!out.split(process.platform === 'win32' ? ';' : ':').includes('.'))
  assert.ok(!out.split(process.platform === 'win32' ? ';' : ':').includes('..'))
  assert.ok(!out.split(process.platform === 'win32' ? ';' : ':').includes(''))
})
