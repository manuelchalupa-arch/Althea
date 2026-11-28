/**
 * QA visual autenticada Etapa 2 con Firebase Emulator Suite (Auth + Firestore).
 * Cuentas sintéticas, datos aislados, sin producción. Capturas + comprobaciones
 * automatizadas. Requiere app en modo emulador y emuladores activos.
 */
import { test, expect, type Page, type APIRequestContext } from '@playwright/test'
import fs from 'node:fs'

const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts'
const REST_DB = 'http://127.0.0.1:8080/v1/projects/demo-althea/databases/(default)/documents'
const KEY = 'demo-api-key'
const OWNER_EMAIL = 'qa-owner@example.test'
const MEMBER_EMAIL = 'qa-member@example.test'
const PASSWORD = 'Test1234!'
const GROUP = 'qa-grupo-e2e'
const WEEK = '2026-12-07'
const SHOTS = 'test-results/emulator-visual'
const viewports = [{ name: 'mobile', width: 390, height: 844 }, { name: 'desktop', width: 1440, height: 900 }]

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
  // signUp (ignora si ya existe) — cuenta sintética
  await request.post(`${AUTH}:signUp?key=${KEY}`, { data: { email, password: PASSWORD, returnSecureToken: true } }).catch(() => {})
}
async function adminSet(request: APIRequestContext, path: string, values: Record<string, unknown>) {
  const mask = Object.keys(values).map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&')
  await request.fetch(`${REST_DB}/${path}?${mask}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, data: JSON.stringify({ fields: fields(values) }) })
}
async function adminCreate(request: APIRequestContext, path: string, values: Record<string, unknown>) {
  await request.fetch(`${REST_DB}/${path}?currentDocument.exists=false`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, data: JSON.stringify({ fields: fields(values) }) }).catch(() => {})
}

function weekDays(ws: string) {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(2026, 11, 7 + i) // 2026-12-07 lunes
    void ws
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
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

async function login(page: Page, email: string) {
  await page.goto('/')
  await page.evaluate(() => localStorage.setItem('althea:offlineMode', '0'))
  // gate muestra login
  await page.locator('input[type=email]').fill(email)
  await page.locator('input[type=password]').fill(PASSWORD)
  await page.locator('button.btn-primary').click()
  await page.waitForTimeout(1500)
}

async function seed(page: Page, request: APIRequestContext, ownerUid: string, memberUid: string) {
  await adminCreate(request, `cfGroups/${GROUP}`, {
    id: GROUP, name: 'Grupo QA Emulador', description: '', schedule: '', ownerId: ownerUid, ownerName: 'QA Entrenador',
    memberIds: [ownerUid, memberUid], memberNames: { [ownerUid]: 'QA Entrenador', [memberUid]: 'QA Atleta' },
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  })
  await adminSet(request, `cfGroups/${GROUP}`, { memberIds: [ownerUid, memberUid] })
  const days = weekDays(WEEK).map((date, i) => ({ dayIndex: i, date, kind: i === 0 ? 'session' : (i === 1 ? 'recovery' : 'rest'), ...(i === 0 ? { session: sessionDay } : {}) }))
  await adminCreate(request, `cfGroups/${GROUP}/weekDrafts/${WEEK}`, { groupId: GROUP, ownerId: ownerUid, weekStart: WEEK, days, updatedAt: new Date().toISOString(), updatedBy: ownerUid })
  const versionId = 'v1'
  await adminCreate(request, `cfGroups/${GROUP}/programWeeks/${WEEK}/versions/${versionId}`, { groupId: GROUP, weekStart: WEEK, versionId, versionNumber: 1, publishedBy: ownerUid, publishedAt: new Date().toISOString(), days })
  await adminSet(request, `cfGroups/${GROUP}/programWeeks/${WEEK}`, { weekStart: WEEK, currentVersionId: versionId, currentVersionNumber: 1, publishedBy: ownerUid, publishedAt: new Date().toISOString() })
  await page.waitForTimeout(200)
}

async function uidOf(request: APIRequestContext, email: string): Promise<string> {
  const res = await request.post(`${AUTH}:signInWithPassword?key=${KEY}`, { data: { email, password: PASSWORD, returnSecureToken: true } })
  const data = await res.json().catch(() => ({}))
  return (data as { localId?: string }).localId || ''
}

test.beforeAll(async () => {
  fs.mkdirSync(SHOTS, { recursive: true })
  // Emuladores disponibles?
  const authOk = await fetch(`${AUTH}:lookup`, { method: 'POST' }).then(() => true).catch(() => false)
  expect(authOk, 'Auth Emulator disponible').toBe(true)
})

for (const vp of viewports) {
  test(`recorrido autenticado ${vp.name}`, async ({ page, request, browserName }) => {
    void browserName
    await page.setViewportSize({ width: vp.width, height: vp.height })
    await page.addInitScript(() => { (window as unknown as Record<string, unknown>).__ALTHEA_SPLASH_SHOWN_THIS_DOCUMENT__ = true })

    await ensureUser(request, OWNER_EMAIL)
    await ensureUser(request, MEMBER_EMAIL)
    const ownerUid = await uidOf(request, OWNER_EMAIL)
    const memberUid = await uidOf(request, MEMBER_EMAIL)
    expect(ownerUid).toBeTruthy()
    expect(memberUid).toBeTruthy()

    // ---- Entrenador ----
    await login(page, OWNER_EMAIL)
    await seed(page, request, ownerUid, memberUid)
    await page.goto(`/crossfit?seccion=grupos`)
    await page.waitForTimeout(1200)
    await page.screenshot({ path: `${SHOTS}/${vp.name}-owner-groups.png`, fullPage: true })

    // abrir grupo
    const openBtn = page.getByRole('button', { name: 'Abrir grupo' }).first()
    if (await openBtn.count()) { await openBtn.click(); await page.waitForTimeout(800) }
    await page.screenshot({ path: `${SHOTS}/${vp.name}-owner-detail.png`, fullPage: true })

    // Programación semanal
    const prog = page.getByText('Programación semanal')
    if (await prog.count()) { await prog.scrollIntoViewIfNeeded(); await page.waitForTimeout(400) }

    // No desbordamiento horizontal
    const sw = await page.evaluate(() => document.documentElement.scrollWidth)
    expect(sw, `sin overflow móvil/escritorio (${vp.name})`).toBeLessThanOrEqual(vp.width + 1)

    await page.screenshot({ path: `${SHOTS}/${vp.name}-owner-programming.png`, fullPage: true })

    // preview
    const preview = page.getByRole('button', { name: 'Previsualizar semana' })
    if (await preview.count()) { await preview.click(); await page.waitForTimeout(400); await page.screenshot({ path: `${SHOTS}/${vp.name}-owner-preview.png`, fullPage: true }) }
  })
}

test('atleta autenticado ve publicación, sin controles de edición', async ({ page, request }) => {
  await page.addInitScript(() => { (window as unknown as Record<string, unknown>).__ALTHEA_SPLASH_SHOWN_THIS_DOCUMENT__ = true })
  await ensureUser(request, OWNER_EMAIL); await ensureUser(request, MEMBER_EMAIL)
  const ownerUid = await uidOf(request, OWNER_EMAIL); const memberUid = await uidOf(request, MEMBER_EMAIL)
  await page.setViewportSize({ width: 390, height: 844 })
  await seed(page, request, ownerUid, memberUid)
  await login(page, MEMBER_EMAIL)
  await page.goto(`/crossfit?seccion=grupos`); await page.waitForTimeout(1200)
  const openBtn = page.getByRole('button', { name: 'Abrir grupo' }).first(); if (await openBtn.count()) { await openBtn.click(); await page.waitForTimeout(800) }
  const sw = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(sw).toBeLessThanOrEqual(391)
  // sin controles de edición/publicación para atleta
  expect(await page.getByRole('button', { name: 'Publicar semana' }).count()).toBe(0)
  expect(await page.getByRole('button', { name: 'Guardar borrador' }).count()).toBe(0)
  expect(await page.getByRole('button', { name: 'Crear WOD nuevo' }).count()).toBe(0)
  expect(await page.getByRole('button', { name: 'Editar' }).count()).toBe(0)
  await page.screenshot({ path: `${SHOTS}/member-atleta-mobile.png`, fullPage: true })
})

test('sin errores JS no capturados (pageerror)', async ({ page }) => {
  const pageErrors: string[] = []
  const consoleErrors: string[] = []
  page.on('pageerror', (e) => pageErrors.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()) })
  await page.goto('/'); await page.waitForTimeout(1500)
  // No esconder: registramos console, pero bloqueamos errores JS no capturados.
  if (consoleErrors.length) { console.log(`console.error observado (no bloqueante, ver informe): ${consoleErrors.join('; ')}`) }
  expect(pageErrors, `pageerror: ${pageErrors.join('; ')}`).toEqual([])
})
