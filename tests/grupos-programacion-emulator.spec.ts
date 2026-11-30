/**
 * QA visual autenticada Etapa 2 con Firebase Emulator Suite (Auth + Firestore).
 * Cuentas sintéticas, datos aislados, sin producción. Genera capturas y una
 * galería HTML local. Requiere la app en modo emulador y los emuladores activos.
 */
import { test, expect, type Page, type APIRequestContext, type Locator, type Browser } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts'
const REST_DB = 'http://127.0.0.1:8080/v1/projects/demo-althea/databases/(default)/documents'
const BASE = 'http://127.0.0.1:5174'
const KEY = 'demo-api-key'
const OWNER_EMAIL = 'qa-owner@example.test'
const MEMBER_EMAIL = 'qa-member@example.test'
const PASSWORD = 'Test1234!'
const GROUP = 'qa-grupo-e2e'
function pad2(n: number) { return String(n).padStart(2, '0') }
function localWeekStart(date = new Date()): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)) // lunes local
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}
const WEEK = localWeekStart()
const SHOTS = 'qa-evidencias/etapa2'
const SW_MIME = "The script has an unsupported MIME type ('text/html')"
const viewports = [
  { name: 'mobile', label: '390×844', width: 390, height: 844 },
  { name: 'desktop', label: '1440×900', width: 1440, height: 900 },
]

type Shot = { role: string; screen: string; viewport: string; size: string; file: string; width: number; height: number }
const shots: Shot[] = []

function fsValue(v: unknown): Record<string, unknown> {
  if (v === null || v === undefined) return { nullValue: null }
  if (typeof v === 'string') return { stringValue: v }
  if (typeof v === 'number') return { integerValue: String(v) }
  if (typeof v === 'boolean') return { booleanValue: v }
  if (Array.isArray(v)) return { arrayValue: { values: v.map(fsValue) } }
  return { mapValue: { fields: Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, fsValue(x)])) } }
}
function fields(o: Record<string, unknown>) { return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, fsValue(v)])) }

async function ensureUser(request: APIRequestContext, email: string) {
  // signUp (ignora si ya existe) — cuenta sintética del emulador
  await request.post(`${AUTH}:signUp?key=${KEY}`, { data: { email, password: PASSWORD, returnSecureToken: true } }).catch(() => {})
}
async function adminSet(request: APIRequestContext, docPath: string, values: Record<string, unknown>) {
  const mask = Object.keys(values).map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&')
  await request.fetch(`${REST_DB}/${docPath}?${mask}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, data: JSON.stringify({ fields: fields(values) }) })
}
async function adminCreate(request: APIRequestContext, docPath: string, values: Record<string, unknown>) {
  await request.fetch(`${REST_DB}/${docPath}?currentDocument.exists=false`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, data: JSON.stringify({ fields: fields(values) }) }).catch(() => {})
}
async function uidOf(request: APIRequestContext, email: string): Promise<string> {
  const res = await request.post(`${AUTH}:signInWithPassword?key=${KEY}`, { data: { email, password: PASSWORD, returnSecureToken: true } })
  return ((await res.json().catch(() => ({}))) as { localId?: string }).localId || ''
}
async function idTokenOf(request: APIRequestContext, email: string): Promise<string> {
  const res = await request.post(`${AUTH}:signInWithPassword?key=${KEY}`, { data: { email, password: PASSWORD, returnSecureToken: true } })
  return ((await res.json().catch(() => ({}))) as { idToken?: string }).idToken || ''
}

function weekDays() {
  const [year, month, day] = WEEK.split('-').map(Number)
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(year!, month! - 1, day! + i)
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
  })
}

const fullWod = {
  id: 'wod-full', name: 'Fran Completo', format: 'FOR_TIME', objective: 'potencia total', modalities: ['G', 'W'],
  durationSec: 600, timeCapSec: 600, rounds: 3, restSec: 60, intervalWorkSec: 60, intervalRestSec: 30,
  movements: [
    { exerciseId: 'thruster', name: 'Thruster', modality: 'W', order: 0, reps: 21, rounds: 1, distanceM: 0, loadKg: 43, loadText: '43/30', notes: 'profundidad', minute: 0 },
    { exerciseId: 'pullups', name: 'Dominadas', modality: 'G', order: 1, reps: 21, distanceM: 5, loadKg: 0, notes: 'kipping', minute: 1 },
    { exerciseId: 'run', name: 'Correr', modality: 'M', order: 2, reps: 0, distanceM: 100, notes: 'sprint', minute: 2 },
  ],
  equipment: ['barra', 'plataforma'], instructions: ['Calentar 10min', 'Escalar si hace falta'],
  level: 'intermedio', source: 'user', isTemplate: false, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
}

const sessionDay = {
  title: 'Fuerza + WOD', objective: 'Umbral aeróbico', estimatedDurationMin: 60, equipment: ['barra'],
  instructions: ['Calentar', 'Enfriar'],
  blocks: [
    { id: 'b1', type: 'warmup', title: 'Calentamiento', content: '3 rondas', order: 0 },
    { id: 'b2', type: 'strength', title: 'Back squat', content: '5x5', order: 1 },
    { id: 'b3', type: 'wod', title: 'WOD principal', content: '', order: 2, wodSnapshot: { snapshotId: 'snap1', snapshotAt: '2026-01-01T00:00:00.000Z', wod: fullWod } },
    { id: 'b4', type: 'cooldown', title: 'Vuelta a la calma', content: 'Estiramiento', order: 3 },
  ],
}

async function seed(request: APIRequestContext, ownerUid: string, memberUid: string) {
  await adminCreate(request, `cfGroups/${GROUP}`, {
    id: GROUP, name: 'Grupo QA Emulador', description: '', schedule: '', ownerId: ownerUid, ownerName: 'QA Entrenador',
    memberIds: [ownerUid, memberUid], memberNames: { [ownerUid]: 'QA Entrenador', [memberUid]: 'QA Atleta' },
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  })
  await adminSet(request, `cfGroups/${GROUP}`, { memberIds: [ownerUid, memberUid] })
  const days = weekDays().map((date, i) => ({ dayIndex: i, date, kind: i === 0 ? 'session' : (i === 1 ? 'recovery' : 'rest'), ...(i === 0 ? { session: sessionDay } : {}) }))
  await adminCreate(request, `cfGroups/${GROUP}/weekDrafts/${WEEK}`, { groupId: GROUP, ownerId: ownerUid, weekStart: WEEK, days, updatedAt: new Date().toISOString(), updatedBy: ownerUid })
  await adminCreate(request, `cfGroups/${GROUP}/programWeeks/${WEEK}/versions/v1`, { groupId: GROUP, weekStart: WEEK, versionId: 'v1', versionNumber: 1, publishedBy: ownerUid, publishedAt: new Date().toISOString(), days })
  await adminSet(request, `cfGroups/${GROUP}/programWeeks/${WEEK}`, { weekStart: WEEK, currentVersionId: 'v1', currentVersionNumber: 1, publishedBy: ownerUid, publishedAt: new Date().toISOString() })
}

async function login(page: Page, email: string) {
  await page.goto('/')
  const emailInput = page.locator('input[type=email]')
  await expect(emailInput, 'formulario de login visible').toBeVisible({ timeout: 20000 })
  await emailInput.fill(email)
  await page.locator('input[type=password]').fill(PASSWORD)
  await page.locator('button.btn-primary').click()
  await expect(emailInput, 'sesión iniciada en el emulador').toHaveCount(0, { timeout: 20000 })
}

/** Perfil local mínimo para superar el gate de onboarding (Dexie ya abierto por la app). */
async function seedProfile(page: Page, email: string) {
  await page.waitForFunction(async () => {
    const dbs = await indexedDB.databases()
    return dbs.some((d) => d.name === 'trainPWA')
  }, undefined, { timeout: 20000 })
  await page.evaluate(async (mail) => {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('trainPWA')
      req.onsuccess = () => {
        const db = req.result
        if (!db.objectStoreNames.contains('userProfile')) { db.close(); reject(new Error('store userProfile ausente')); return }
        const tx = db.transaction('userProfile', 'readwrite')
        tx.objectStore('userProfile').put({ id: 'me', email: mail, onboardingDone: true, createdAt: new Date().toISOString() })
        tx.oncomplete = () => { db.close(); resolve() }
        tx.onerror = () => { db.close(); reject(tx.error) }
      }
      req.onerror = () => reject(req.error)
    })
  }, email)
}

async function openGroup(page: Page, role: 'owner' | 'athlete') {
  await page.goto('/crossfit?seccion=grupos')
  await expect(page.getByText('Grupo QA Emulador')).toBeVisible({ timeout: 20000 })
  await page.getByRole('button', { name: 'Abrir grupo' }).first().click()
  const card = programmingCard(page)
  await expect(card.getByRole('heading', { name: 'Programación semanal' })).toBeVisible({ timeout: 20000 })
  await expect(card.getByText(WEEK, { exact: true }).first(), 'semana local actual visible').toBeVisible()
  if (role === 'owner') {
    await expect(card.getByLabel('Título').first()).toHaveValue('Fuerza + WOD', { timeout: 20000 })
  } else {
    await expect(card.getByText('Fuerza + WOD').first()).toBeVisible({ timeout: 20000 })
  }
  return card
}

function programmingCard(page: Page): Locator {
  return page.locator('div.althea-level-2').filter({ has: page.getByRole('heading', { name: 'Programación semanal' }) }).first()
}
function daysList(card: Locator): Locator {
  return card.locator('ul').first()
}
function wodDetail(page: Page): Locator {
  return page.getByText('Formato: FOR_TIME').locator('..')
}

function observe(page: Page) {
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  const failed: string[] = []
  const hosts = new Set<string>()
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()) })
  page.on('pageerror', (e) => pageErrors.push(String(e)))
  page.on('requestfailed', (r) => failed.push(r.url()))
  page.on('request', (r) => { try { hosts.add(new URL(r.url()).host) } catch { /* url no parseable */ } })
  return { consoleErrors, pageErrors, failed, hosts }
}

function pngSize(file: string) {
  const b = fs.readFileSync(file)
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
}
async function pageShot(page: Page, role: string, screen: string, vp: typeof viewports[number]) {
  const file = `${role}-${vp.name}-${screen}.png`
  const full = path.join(SHOTS, file)
  await page.screenshot({ path: full })
  shots.push({ role, screen, viewport: vp.name, size: vp.label, file, ...pngSize(full) })
}
async function elementShot(locator: Locator, role: string, screen: string, vp: typeof viewports[number]) {
  const file = `${role}-${vp.name}-${screen}.png`
  const full = path.join(SHOTS, file)
  // Ocultar solo el chrome fijo (nav/chat) durante capturas de elementos altos:
  // si no, Playwright lo pinta dentro de la captura como falso solapamiento.
  const page = locator.page()
  const style = await page.addStyleTag({ content: '.fixed{visibility:hidden !important}' })
  try {
    await locator.screenshot({ path: full })
  } finally {
    await style.evaluate((el) => el.remove())
  }
  shots.push({ role, screen, viewport: vp.name, size: vp.label, file, ...pngSize(full) })
}

async function expectFullWod(root: Locator) {
  await expect(root, 'detalle del WOD visible').toBeVisible()
  const text = await root.innerText()
  for (const expected of [
    'Fran Completo', 'Formato: FOR_TIME', 'Nivel: intermedio', 'Objetivo: potencia total',
    'Modalidades: G, W', 'Duración: 10min', 'Time cap: 10min', 'Rondas: 3', 'Descanso: 1min',
    'Intervalos: trabajo 1min / descanso 30s',
    'Thruster', '21 reps', '43 kg', '43/30', 'profundidad',
    'Dominadas', '5 m', 'kipping', 'Correr', '100 m', 'sprint',
    'Equipamiento: barra, plataforma', 'Instrucciones:', 'Calentar 10min', 'Escalar si hace falta',
  ]) {
    expect(text, `WOD debe mostrar "${expected}"`).toContain(expected)
  }
}

async function expectNoOverflow(page: Page, vp: typeof viewports[number]) {
  const sw = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(sw, `sin desbordamiento horizontal (${vp.name})`).toBeLessThanOrEqual(vp.width + 1)
}

async function expectUsable(locator: Locator, label: string) {
  await expect(locator, `${label} visible`).toBeVisible()
  const box = await locator.boundingBox()
  expect(box, `${label} con caja`).not.toBeNull()
  expect(box!.width, `${label} con ancho`).toBeGreaterThan(8)
  expect(box!.height, `${label} con alto`).toBeGreaterThan(8)
  const vw = await locator.page().evaluate(() => window.innerWidth)
  expect(box!.x, `${label} dentro del viewport (izq)`).toBeGreaterThanOrEqual(-1)
  expect(box!.x + box!.width, `${label} dentro del viewport (der)`).toBeLessThanOrEqual(vw + 1)
}

async function expectNoOverlap(locator: Locator, label: string) {
  const boxes = await locator.evaluateAll((els) => els.map((el) => {
    const r = el.getBoundingClientRect()
    return { text: (el.textContent || '').trim().slice(0, 30), x: r.x, y: r.y, right: r.right, bottom: r.bottom }
  }))
  const overlaps: string[] = []
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i]!; const b = boxes[j]!
      const w = Math.min(a.right, b.right) - Math.max(a.x, b.x)
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y)
      if (w > 1 && h > 1) overlaps.push(`${a.text} ↔ ${b.text}`)
    }
  }
  expect(overlaps, `sin superposiciones en ${label}`).toEqual([])
}

async function expectNotClipped(locator: Locator, label: string) {
  const clipped = await locator.evaluateAll((els) => els
    .filter((el) => el.scrollWidth > el.clientWidth + 1)
    .map((el) => (el.textContent || '').trim().slice(0, 40)))
  expect(clipped, `sin texto cortado en ${label}`).toEqual([])
}

async function expectEmulatorOnly(obs: ReturnType<typeof observe>) {
  // No se oculta: el artefacto de dev /sw.js y los fallos externos quedan visibles.
  if (obs.consoleErrors.length) { console.log(`console.error observado: ${obs.consoleErrors.join(' | ')}`) }
  if (obs.failed.length) { console.log(`requestfailed observado: ${obs.failed.join(' | ')}`) }
  expect(obs.pageErrors, `sin errores JS no capturados: ${obs.pageErrors.join(' | ')}`).toEqual([])
  // El único fallo permitido en el origen de la app es el artefacto de dev /sw.js
  // (documentado en el informe); no se oculta: se registra en consola.
  const appFailed = obs.failed.filter((u) => u.startsWith(BASE) && !u.endsWith('/sw.js'))
  expect(appFailed, `sin fallos de red de la app: ${appFailed.join(' | ')}`).toEqual([])
  const unexpectedConsole = obs.consoleErrors.filter((t) => !t.includes(SW_MIME))
  expect(unexpectedConsole, `sin console.error inesperados: ${unexpectedConsole.join(' | ')}`).toEqual([])
  expect(obs.hosts.has('127.0.0.1:9099'), 'Auth Emulator usado').toBe(true)
  expect(obs.hosts.has('127.0.0.1:8080'), 'Firestore Emulator usado').toBe(true)
  const prodHosts = [...obs.hosts].filter((h) => /^(firestore|identitytoolkit|securetoken)\.googleapis\.com$|firebaseio\.com$/.test(h))
  expect(prodHosts, 'sin endpoints productivos de Firebase').toEqual([])
}

async function newAuthedContext(browser: Browser, vp: typeof viewports[number]) {
  const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } })
  await context.addInitScript(() => { (window as unknown as Record<string, unknown>).__ALTHEA_SPLASH_SHOWN_THIS_DOCUMENT__ = true })
  return context
}

test.beforeAll(async () => {
  fs.mkdirSync(SHOTS, { recursive: true })
  const authOk = await fetch(`${AUTH}:lookup`, { method: 'POST' }).then(() => true).catch(() => false)
  expect(authOk, 'Auth Emulator disponible').toBe(true)
  const dbStatus = await fetch(`${REST_DB}/cfGroups/__health`, { headers: { Authorization: 'Bearer owner' } }).then((r) => r.status).catch(() => 0)
  expect([200, 404], 'Firestore Emulator disponible').toContain(dbStatus)
})

test.afterAll(() => {
  const roles = [...new Set(shots.map((s) => s.role))]
  const roleTitle: Record<string, string> = { owner: 'Entrenador', athlete: 'Atleta' }
  const parts: string[] = []
  for (const role of roles) {
    const roleShots = shots.filter((s) => s.role === role)
    const screens = [...new Set(roleShots.map((s) => s.screen))]
    parts.push(`<section><h2>${roleTitle[role] || role}</h2>`)
    for (const screen of screens) {
      parts.push(`<h3>${screen}</h3><div class="grid">`)
      for (const s of roleShots.filter((x) => x.screen === screen)) {
        parts.push(`<figure><a href="./${s.file}"><img src="./${s.file}" alt="${s.role} ${s.screen} ${s.viewport}" loading="lazy"></a><figcaption>${s.file}<br><span>${s.viewport} · ${s.size} · ${s.width}×${s.height} px</span></figcaption></figure>`)
      }
      parts.push('</div>')
    }
    parts.push('</section>')
  }
  const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Evidencias QA Etapa 2 — Firebase Emulator</title>
<style>
body{font-family:system-ui,sans-serif;margin:24px;background:#f6f4ec;color:#171512}
h1{margin:0 0 4px;font-size:22px}h2{margin:32px 0 8px;border-bottom:2px solid #b08d57;padding-bottom:4px}h3{margin:20px 0 8px;font-size:15px;color:#5a5348}
p.meta{font-size:13px;color:#5a5348;margin:0 0 16px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:16px}
figure{margin:0;background:#fff;border:1px solid #d8d2c4;border-radius:8px;padding:8px}
figure img{width:100%;height:auto;display:block;border-radius:4px;background:#eee}
figcaption{font-size:12px;margin-top:6px;word-break:break-all}figcaption span{color:#6b6458}
</style></head><body>
<h1>Evidencias QA Etapa 2 — programación semanal grupal</h1>
<p class="meta">Firebase Authentication Emulator + Firestore Emulator · cuentas sintéticas (qa-owner / qa-member) · sin producción ni datos reales · ${shots.length} capturas.</p>
${parts.join('\n')}
</body></html>`
  fs.writeFileSync(path.join(SHOTS, 'galeria.html'), html)
})

for (const vp of viewports) {
  test(`entrenador y atleta · ${vp.label}`, async ({ page, request, browser }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height })
    await page.addInitScript(() => { (window as unknown as Record<string, unknown>).__ALTHEA_SPLASH_SHOWN_THIS_DOCUMENT__ = true })

    await ensureUser(request, OWNER_EMAIL)
    await ensureUser(request, MEMBER_EMAIL)
    const ownerUid = await uidOf(request, OWNER_EMAIL)
    const memberUid = await uidOf(request, MEMBER_EMAIL)
    expect(ownerUid).toBeTruthy()
    expect(memberUid).toBeTruthy()
    await seed(request, ownerUid, memberUid)
    const seeded = await request.get(`${REST_DB}/cfGroups/${GROUP}`, { headers: { Authorization: 'Bearer owner' } })
    expect(seeded.ok(), 'grupo sembrado en el emulador').toBe(true)

    // ================= ENTRENADOR =================
    const ownerObs = observe(page)
    await login(page, OWNER_EMAIL)
    await seedProfile(page, OWNER_EMAIL)

    await page.goto('/crossfit?seccion=grupos')
    await expect(page.getByText('Grupo QA Emulador')).toBeVisible({ timeout: 20000 })
    await expect(page.getByText('Entrenador').first()).toBeVisible()
    await pageShot(page, 'owner', '01-lista-grupos', vp)

    const card = await openGroup(page, 'owner')
    await expect(card.getByText('Editar').first()).toBeVisible()
    await pageShot(page, 'owner', '02-detalle-grupo', vp)

    // Siete días
    const days = daysList(card)
    await expect(days.locator(':scope > li')).toHaveCount(7)
    for (const [i, name] of ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].entries()) {
      await expect(days.locator(':scope > li').nth(i).getByText(new RegExp(`^${name} `))).toBeVisible()
    }
    await expectNoOverflow(page, vp)
    await elementShot(card, 'owner', '03-siete-dias', vp)

    // Editor de sesión (día 0)
    const day0 = days.locator(':scope > li').first()
    await expect(day0.getByLabel('Título').first()).toHaveValue('Fuerza + WOD')
    await expect(day0.getByLabel('Objetivo')).toHaveValue('Umbral aeróbico')
    await expect(day0.getByLabel('Duración (min)')).toHaveValue('60')
    await expect(day0.getByLabel('Tipo de bloque')).toHaveCount(4)
    await expect(day0.getByText('WOD incorporado: Fran Completo (snapshot independiente)')).toBeVisible()
    await elementShot(day0, 'owner', '04-editor-sesion', vp)

    // Acciones usables (visibilidad, caja, dentro del viewport, sin superposición)
    const actions = card.getByRole('button', { name: /^(Copiar semana anterior|Previsualizar semana|Guardar borrador|Publicar semana)$/ })
    await expect(actions).toHaveCount(4)
    for (const name of ['Copiar semana anterior', 'Previsualizar semana', 'Guardar borrador', 'Publicar semana']) {
      await expectUsable(card.getByRole('button', { name, exact: true }), name)
    }
    await expectNoOverlap(actions, 'acciones del entrenador')

    // Previsualización semanal
    await card.getByRole('button', { name: 'Previsualizar semana' }).click()
    await expect(page.getByRole('heading', { name: 'Previsualización (atleta)' })).toBeVisible()
    await expect(page.getByText('Sesiones: 1 · Descanso: 5 · Recuperación: 1 · Bloques: 4')).toBeVisible()
    await expectNoOverflow(page, vp)
    const previewCard = page.locator('div.althea-level-2').filter({ has: page.getByRole('heading', { name: 'Previsualización (atleta)' }) }).first()
    await elementShot(previewCard, 'owner', '05-previsualizacion', vp)

    // Detalle completo del WOD en la previsualización
    const previewWod = wodDetail(page)
    await expectFullWod(previewWod)
    await expectNotClipped(previewWod, 'detalle WOD (previsualización)')
    await elementShot(previewWod, 'owner', '06-detalle-wod', vp)

    // Volver al editor sin perder cambios
    await page.getByRole('button', { name: 'Volver a editar' }).click()
    await expect(page.getByRole('heading', { name: 'Programación semanal' })).toBeVisible()
    await expect(days.locator(':scope > li').first().getByLabel('Título').first()).toHaveValue('Fuerza + WOD')

    // Publicación explícita (acepta el confirm de la app)
    page.once('dialog', (d) => { void d.accept() })
    await card.getByRole('button', { name: 'Publicar semana' }).click()
    await expect(page.getByText(/Publicada versión \d+\./)).toBeVisible({ timeout: 20000 })
    await expect(card.getByRole('button', { name: 'Publicar semana' })).toBeVisible()
    await elementShot(card, 'owner', '07-publicada', vp)
    await expectEmulatorOnly(ownerObs)

    // ================= ATLETA (sesión nueva) =================
    const athleteContext = await newAuthedContext(browser, vp)
    const athletePage = await athleteContext.newPage()
    const athleteObs = observe(athletePage)
    try {
      await login(athletePage, MEMBER_EMAIL)
      await seedProfile(athletePage, MEMBER_EMAIL)
      await athletePage.goto('/crossfit?seccion=grupos')
      await expect(athletePage.getByText('Grupo QA Emulador')).toBeVisible({ timeout: 20000 })
      await expect(athletePage.getByText('Atleta').first()).toBeVisible()
      await pageShot(athletePage, 'athlete', '01-lista-grupos', vp)

      const aCard = await openGroup(athletePage, 'athlete')
      await expect(aCard.getByText('Solo lectura').first()).toBeVisible()
      const aDays = daysList(aCard)
      await expect(aDays.locator(':scope > li')).toHaveCount(7)
      await expect(aDays.locator(':scope > li').first().getByText('Fuerza + WOD')).toBeVisible()
      await expectNoOverflow(athletePage, vp)
      await elementShot(aCard, 'athlete', '02-programacion-publicada', vp)

      // Detalle completo del WOD (desde la versión publicada, sin Dexie)
      const athleteWod = wodDetail(athletePage)
      await expectFullWod(athleteWod)
      await expectNotClipped(athleteWod, 'detalle WOD (atleta)')
      await elementShot(athleteWod, 'athlete', '03-detalle-wod', vp)

      // Sin controles de edición/publicación ni campos editables
      for (const name of ['Publicar semana', 'Guardar borrador', 'Crear WOD nuevo', 'Copiar semana anterior', 'Previsualizar semana', 'Duplicar a otro grupo']) {
        await expect(aCard.getByRole('button', { name, exact: true }), `atleta sin "${name}"`).toHaveCount(0)
      }
      await expect(aCard.locator('input, textarea, select')).toHaveCount(0)
      await expect(aCard.getByText('Tipo de bloque')).toHaveCount(0)
      await aCard.evaluate((el) => el.scrollIntoView({ block: 'start' }))
      await athletePage.evaluate(() => window.scrollBy(0, -100))
      await athletePage.waitForTimeout(300)
      await pageShot(athletePage, 'athlete', '04-sin-controles-edicion', vp)

      // Borradores privados: dueño lee, miembro recibe 403
      const ownerToken = await idTokenOf(request, OWNER_EMAIL)
      const memberToken = await idTokenOf(request, MEMBER_EMAIL)
      const ownerDraft = await request.get(`${REST_DB}/cfGroups/${GROUP}/weekDrafts/${WEEK}`, { headers: { Authorization: `Bearer ${ownerToken}` } })
      const memberDraft = await request.get(`${REST_DB}/cfGroups/${GROUP}/weekDrafts/${WEEK}`, { headers: { Authorization: `Bearer ${memberToken}` } })
      expect(ownerDraft.status(), 'dueño lee su borrador').toBe(200)
      expect(memberDraft.status(), 'atleta NO accede al borrador privado').toBe(403)

      await expectEmulatorOnly(athleteObs)
    } finally {
      await athleteContext.close()
    }
  })
}
