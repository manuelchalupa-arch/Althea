#!/usr/bin/env node
/**
 * Verifica que el sitio publicado sirva exactamente el bundle construido.
 *
 * Detecta las dos fallas que rompen la app en producción:
 *  1. Un asset referenciado por el bundle que no existe (o que devuelve el
 *     index.html del fallback SPA en vez de JS) -> "Failed to fetch dynamically
 *     imported module".
 *  2. Un despliegue que todavía no propagó: el index.html en vivo no coincide
 *     con dist/index.html.
 *
 * Reintenta un par de veces (el borde de Cloudflare puede tardar unos segundos
 * en refrescar) y sale con código 1 si algo sigue fallando: en la CI eso deja
 * el run en rojo y GitHub avisa por correo. Uso manual: npm run verify:deploy
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { safeUrl } from './lib/security.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const distIndex = join(root, 'dist', 'index.html')
// S8703: validate CLI/LLM-supplied base URL; https or localhost http; no userinfo/traversal.
const base = safeUrl((process.argv[2] || 'https://altheafit.pages.dev/'), { allowLocal: true }).href.replace(/\/?$/, '/')
const TAG = '[verify:deploy]'
const MAX_FILES = 400
const ATTEMPTS = 6
const WAIT_MS = 10_000

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function enqueueRefs(body, seen, queue) {
  const refs = body.match(/assets\/[A-Za-z0-9_.@-]+-[A-Za-z0-9_-]{8}\.(?:js|css)/g) || []
  for (const ref of refs) {
    const url = base + ref
    if (!seen.has(url)) {
      seen.add(url)
      queue.push(url)
    }
  }
}

async function checkAsset(url, seen, queue, problems) {
  let res
  try {
    res = await fetch(url, { headers: { 'User-Agent': 'althea-verify-deploy' } })
  } catch (err) {
    problems.push(`${url} -> sin respuesta (${err?.message || err})`)
    return
  }
  const ct = res.headers.get('content-type') || ''
  const body = await res.text()
  if (res.status !== 200) {
    problems.push(`${url} -> HTTP ${res.status}`)
    return
  }
  const isJs = url.endsWith('.js')
  const isCss = url.endsWith('.css')
  if (body.trimStart().toLowerCase().startsWith('<!doctype')) {
    problems.push(`${url} -> devolvió HTML (fallback SPA) en vez del archivo`)
    return
  }
  if (isJs && !ct.includes('javascript')) problems.push(`${url} -> content-type "${ct}" (se esperaba JavaScript)`)
  if (isCss && !ct.includes('css')) problems.push(`${url} -> content-type "${ct}" (se esperaba CSS)`)
  if (isJs || isCss) enqueueRefs(body, seen, queue)
}

async function runOnce(compareDist) {
  const problems = []
  const seen = new Set()
  const queue = []

  // index.html en vivo, con cache-busting para no mirar una copia vieja.
  const indexUrl = `${base}?v=${Date.now()}`
  let live
  try {
    live = await fetch(indexUrl, { headers: { 'User-Agent': 'althea-verify-deploy', 'Cache-Control': 'no-cache' } })
  } catch (err) {
    return [`${base} no responde (${err?.message || err})`]
  }
  const liveHtml = await live.text()
  if (live.status !== 200) return [`${base} respondió HTTP ${live.status}`]
  if (!liveHtml.includes('id="root"')) return [`${base} no contiene id="root": no es la app`]

  // Debe ser el mismo build que acabamos de publicar. Solo aplica cuando el
  // dist local es el build que se publicó (CI); en local con --compare.
  if (compareDist && existsSync(distIndex)) {
    const local = readFileSync(distIndex, 'utf8')
    if (local !== liveHtml) {
      problems.push('index.html en vivo DISTINTO de dist/index.html (el despliegue no propagó o hay otro deploy más nuevo)')
    }
  }

  enqueueRefs(liveHtml, seen, queue)
  let guard = 0
  while (queue.length && guard < MAX_FILES) {
    guard++
    await checkAsset(queue.shift(), seen, queue, problems)
  }
  if (queue.length) problems.push(`demasiados assets para revisar (tope ${MAX_FILES}); quedaron ${queue.length}`)

  return problems
}

async function main() {
  const compareDist =
    process.argv.includes('--compare') || (process.env.CI === 'true' && existsSync(distIndex))
  if (!compareDist) {
    console.log(`${TAG} aviso: no se compara con dist/index.html (chequeo solo de assets). En la CI se compara; local: --compare.`)
  }

  let problems = []
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    problems = await runOnce(compareDist)
    if (problems.length === 0) break
    if (attempt < ATTEMPTS) {
      console.warn(`${TAG} intento ${attempt}/${ATTEMPTS}: ${problems.length} problema(s); se reintenta en ${WAIT_MS / 1000}s…`)
      await sleep(WAIT_MS)
    }
  }

  if (problems.length > 0) {
    console.error(`${TAG} FALLO: ${problems.length} problema(s) en el sitio publicado:`)
    for (const p of problems) console.error(`  - ${p}`)
    process.exit(1)
  }

  console.log(`${TAG} OK: ${base} sirve el build actual y todos sus assets responden correctamente.`)
}

main().catch((err) => { console.error(err); process.exit(1); })
