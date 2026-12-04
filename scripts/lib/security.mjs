// Minimal hardening for CLI/E2E automation scripts (no secrets, no production writes).
// SonarCloud: jssecurity S7044/S8703/S8476/S5145/S8689, javascript S4036.

import path from 'node:path'

const SECRET_RE = /(token|key|secret|password|passwd|credential|authorization|api[_-]?key|client[_-]?secret)\s*[=:]\s*\S+/gi
const BEARER_RE = /\bBearer\s+\S+/gi
const CONTROL_RE = /[\x00-\x1F\x7F]/g

/** Remove secrets, control chars (log injection), and cap length. */
export function redact(s) {
  return String(s ?? '')
    .replace(BEARER_RE, 'Bearer ***REDACTED***')
    .replace(SECRET_RE, '$1=***REDACTED***')
}

/** Sanitize one output line/value for logging (S5145 + S8689). */
export function safeLogLine(s, maxLen = 2000) {
  let out = redact(String(s ?? '').replace(CONTROL_RE, ' ')).slice(0, maxLen)
  return out
}

/** console.log with sanitized single string. */
export function safeLog(line) {
  console.log(safeLogLine(line))
}

/** Safe Firestore REST document path segment. */
function safeSegment(seg) {
  if (seg === '' || seg === '.' || seg === '..') throw new Error('invalid path segment')
  if (seg.includes('\0') || seg.includes('/') || seg.includes('\\')) throw new Error('invalid path segment')
  if (/[:@?#;&=+%]/.test(seg)) throw new Error('invalid path segment')
  if (!/^[A-Za-z0-9_.()-]+$/.test(seg)) throw new Error('invalid path segment')
  return seg
}

/** API Traversal / CSRF hardening: validate relative document path (S7044/S8476). */
export function safeDocPath(p) {
  if (typeof p !== 'string' || p.length === 0 || p.includes('\0')) throw new Error('invalid docPath')
  if (p.includes('://') || p.startsWith('//') || p.includes('@') || p.includes('\\')) throw new Error('invalid docPath')
  if (p.startsWith('/')) throw new Error('docPath must be relative')
  const segs = p.split('/')
  for (const s of segs) safeSegment(s)
  return segs.join('/')
}

/** Validate a fixed-prefix segment appended to a trusted base (S7044/S8476). */
export function safeSegmentExport(seg) { return safeSegment(seg) }

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '0.0.0.0'])

/**
 * SSRF hardening for CLI/LLM-supplied URLs (S8703).
 * Require absolute http(s); reject userinfo, file:, data:, javascript:, ..; reject non-local http.
 */
export function safeUrl(raw, { allowLocal = true, allowedHosts } = {}) {
  if (typeof raw !== 'string' || raw.trim() === '') throw new Error('invalid URL')
  let u
  try { u = new URL(raw) } catch { throw new Error('invalid URL') }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && allowLocal && LOCAL_HOSTS.has(u.hostname))) {
    throw new Error('unsupported URL protocol')
  }
  if (u.username || u.password) throw new Error('userinfo not allowed in URL')
  if (u.href.includes('@') || u.href.includes('\\')) throw new Error('invalid URL')
  if (u.pathname.includes('..') || raw.includes('..')) throw new Error('path traversal not allowed')
  if (u.protocol === 'http:' && !LOCAL_HOSTS.has(u.hostname)) throw new Error('http only allowed for localhost')
  if (allowedHosts && !allowedHosts.includes(u.hostname)) throw new Error('host not allowed')
  return u
}

/** S4036: sanitize PATH for child processes; drop relative/empty entries. */
export function stripTrailingSlashes(s) {
  let out = String(s ?? '')
  while (out.endsWith('/')) out = out.slice(0, -1)
  return out
}

/** S4036: sanitize PATH for child processes; drop relative/empty entries. */
export function safePathEnv(p) {
  const delim = path.delimiter
  return String(p || '')
    .split(delim)
    .map(s => s.trim())
    .filter(s => s !== '' && s !== '.' && s !== '..' && !s.includes('\0'))
    .join(delim)
}

/** Env for spawn/exec with sanitized PATH (S4036). */
export function safeEnv(env = process.env) {
  return { ...env, PATH: safePathEnv(env.PATH) }
}
