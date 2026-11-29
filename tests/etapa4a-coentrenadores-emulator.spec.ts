/**
 * Etapa 4A — co-entrenadores en Firebase Emulator (Auth + Firestore).
 * Cuentas sintéticas, dos grupos con roles distintos, capturas en móvil y
 * escritorio. Sin producción, sin listeners de Firestore en la app.
 */
import { test, expect, type Page, type APIRequestContext, type Locator, type Browser } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts'
const REST_DB = 'http://127.0.0.1:8080/v1/projects/demo-althea/databases/(default)/documents'
const KEY = 'demo-api-key'
const PASSWORD = 'Althea4A-2026!'
const EMAILS = {
  owner: 'qa4a-owner@example.test',
  coach: 'qa4a-coach@example.test',
  athlete: 'qa4a-athlete@example.test',
}
const SHOTS = 'qa-evidencias/etapa4a'
const SW_MIME = "The script has an unsupported MIME type ('text/html')"
const viewports = [
  { name: 'mobile', label: '390×844', width: 390, height: 844 },
  { name: 'desktop', label: '1440×900', width: 1440, height: 900 },
]
type Viewport = typeof viewports[number]
type Shot = { role: string; screen: string; viewport: string; size: string; file: string; width: number; height: number }
const shots: Shot[] = []

function pad2(n: number) { return String(n).padStart(2, '0') }
function localWeekStart(): string {
  const d = new Date()
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}
const WEEK = localWeekStart()

function fsValue(v: unknown): Record<string, unknown> {
  if (v === null || v === undefined) { return { nullValue: null } }
  if (typeof v === 'string') { return { stringValue: v } }
  if (typeof v === 'number') { return { integerValue: String(v) } }
  if (typeof v === 'boolean') { return { booleanValue: v } }
  if (Array.isArray(v)) { return { arrayValue: { values: v.map(fsValue) } } }
  return { mapValue: { fields: Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, fsValue(x)])) } }
}
function fields(o: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, fsValue(v)]))
}
async function ensureUser(request: APIRequestContext, email: string) {
  await request.post(`${AUTH}:signUp?key=${KEY}`, {
    data: { email, password: PASSWORD, returnSecureToken: true },
  }).catch(() => {})
}
async function adminSet(request: APIRequestContext, docPath: string, values: Record<string, unknown>) {
  const mask = Object.keys(values).map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&')
  const res = await request.fetch(`${REST_DB}/${docPath}?${mask}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    data: JSON.stringify({ fields: fields(values) }),
  })
  expect(res.ok(), `siembra admin de ${docPath}`).toBe(true)
}
async function adminDelete(request: APIRequestContext, docPath: string) {
  await request.fetch(`${REST_DB}/${docPath}`, {
    method: 'DELETE',
    headers: { Authorization: 'Bearer owner' },
  }).catch(() => {})
}
async function uidOf(request: APIRequestContext, email: string): Promise<string> {
  const res = await request.post(`${AUTH}:signInWithPassword?key=${KEY}`, {
    data: { email, password: PASSWORD, returnSecureToken: true },
  })
  return ((await res.json().catch(() => ({}))) as { localId?: string }).localId || ''
}
async function tokenOf(request: APIRequestContext, email: string): Promise<string> {
  const res = await request.post(`${AUTH}:signInWithPassword?key=${KEY}`, {
    data: { email, password: PASSWORD, returnSecureToken: true },
  })
  return ((await res.json().catch(() => ({}))) as { idToken?: string }).idToken || ''
}
async function fieldOf(request: APIRequestContext, docPath: string, field: string): Promise<string> {
  const res = await request.get(`${REST_DB}/${docPath}`, { headers: { Authorization: 'Bearer owner' } })
  const data = await res.json().catch(() => ({}))
  return ((data as { fields?: Record<string, { stringValue?: string }> }).fields?.[field]?.stringValue) ?? ''
}

function weekDays(): string[] {
  const [year, month, day] = WEEK.split('-').map(Number)
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(year!, month! - 1, day! + i)
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
  })
}
function groupDoc(id: string, name: string, ownerUid: string, memberUids: string[]) {
  const now = new Date().toISOString()
  return {
    id, name, description: '', schedule: '', ownerId: ownerUid, ownerName: 'QA Entrenador',
    memberIds: memberUids,
    memberNames: Object.fromEntries(memberUids.map((uid, i) => [uid, `Integrante ${i + 1}`])),
    createdAt: now, updatedAt: now,
  }
}
function draftDoc(groupId: string, ownerUid: string, updatedBy = ownerUid) {
  return {
    groupId, ownerId: ownerUid, weekStart: WEEK,
    days: weekDays().map((date, i) => ({ dayIndex: i, date, kind: 'rest' })),
    updatedAt: new Date().toISOString(), updatedBy,
  }
}
function pointerDoc(publishedBy: string) {
  return {
    weekStart: WEEK, currentVersionId: 'v1', currentVersionNumber: 1,
    publishedBy, publishedAt: new Date().toISOString(),
  }
}
function versionDoc(groupId: string, publishedBy: string) {
  return {
    groupId, weekStart: WEEK, versionId: 'v1', versionNumber: 1,
    publishedBy, publishedAt: new Date().toISOString(),
    days: draftDoc(groupId, publishedBy).days,
  }
}

async function seed(
  request: APIRequestContext,
  ids: { a: string; b: string },
  uids: { owner: string; coach: string; athlete: string },
  names: { a: string; b: string },
) {
  await adminSet(request, `cfGroups/${ids.a}`, groupDoc(ids.a, names.a, uids.owner, [uids.owner, uids.coach, uids.athlete]))
  await adminSet(request, `cfGroups/${ids.b}`, groupDoc(ids.b, names.b, uids.owner, [uids.owner, uids.athlete]))
  // A arranca sin co-entrenadores: el propietario nombra al coach desde la UI.
  await adminDelete(request, `cfGroups/${ids.a}/coaches/${uids.coach}`)
  // En B el atleta de A ya es coach: roles distintos por grupo.
  await adminSet(request, `cfGroups/${ids.b}/coaches/${uids.athlete}`, {
    uid: uids.athlete, groupId: ids.b, addedBy: uids.owner,
    addedAt: new Date().toISOString(), schemaVersion: 1,
  })
  await adminSet(request, `cfGroups/${ids.a}/weekDrafts/${WEEK}`, draftDoc(ids.a, uids.owner))
  await adminSet(request, `cfGroups/${ids.a}/programWeeks/${WEEK}`, pointerDoc(uids.owner))
  await adminSet(request, `cfGroups/${ids.a}/programWeeks/${WEEK}/versions/v1`, versionDoc(ids.a, uids.owner))
}

async function login(page: Page, email: string) {
  await page.goto('/')
  const emailInput = page.locator('input[type=email]')
  await expect(emailInput, 'formulario de login visible').toBeVisible({ timeout: 20000 })
  await emailInput.fill(email)
  await page.locator('input[type=password]').fill(PASSWORD)
  await page.locator('button.btn-primary').click()
  await expect(emailInput, 'sesión iniciada').toHaveCount(0, { timeout: 20000 })
}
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
        tx.objectStore('userProfile').put({
          id: 'me', email: mail, onboardingDone: true, createdAt: new Date().toISOString(),
        })
        tx.oncomplete = () => { db.close(); resolve() }
        tx.onerror = () => { db.close(); reject(tx.error) }
      }
      req.onerror = () => reject(req.error)
    })
  }, email)
}
async function openGroup(page: Page, name: string) {
  await page.goto('/crossfit?seccion=grupos')
  const item = page.locator('li').filter({ hasText: name })
  await expect(item, `grupo ${name} en la lista`).toBeVisible({ timeout: 20000 })
  await item.getByRole('button', { name: 'Abrir grupo' }).click()
  await expect(page.getByRole('heading', { name })).toBeVisible({ timeout: 20000 })
}
function programmingCard(page: Page): Locator {
  return page.locator('div.althea-level-2').filter({ has: page.getByRole('heading', { name: 'Programación semanal' }) }).first()
}
function observe(page: Page) {
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  page.on('console', (m) => { if (m.type() === 'error') { consoleErrors.push(m.text()) } })
  page.on('pageerror', (e) => { pageErrors.push(String(e)) })
  return { consoleErrors, pageErrors }
}
function expectClean(obs: ReturnType<typeof observe>) {
  expect(obs.pageErrors, `sin pageerror: ${obs.pageErrors.join(' | ')}`).toEqual([])
  const unexpected = obs.consoleErrors.filter((t) => !t.includes(SW_MIME))
  expect(unexpected, `sin console.error: ${unexpected.join(' | ')}`).toEqual([])
}
async function expectNoOverflow(page: Page, vp: Viewport) {
  const sw = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(sw, `sin desbordamiento horizontal (${vp.name})`).toBeLessThanOrEqual(vp.width + 1)
}
async function expectUsable(locator: Locator, label: string) {
  const box = await locator.boundingBox()
  expect(box, `${label} con caja`).not.toBeNull()
  expect(box!.height, `${label} botón ≥44 px`).toBeGreaterThanOrEqual(44)
}
function pngSize(file: string) {
  const b = fs.readFileSync(file)
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
}
async function shot(page: Page, role: string, screen: string, vp: Viewport) {
  const file = `${role}-${vp.name}-${screen}.png`
  const full = path.join(SHOTS, file)
  await page.screenshot({ path: full })
  shots.push({ role, screen, viewport: vp.name, size: vp.label, file, ...pngSize(full) })
}
async function newContext(browser: Browser, vp: Viewport) {
  const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } })
  await context.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__ALTHEA_SPLASH_SHOWN_THIS_DOCUMENT__ = true
  })
  return context
}

test.beforeAll(() => {
  fs.mkdirSync(SHOTS, { recursive: true })
})
test.afterAll(() => {
  const roles = [...new Set(shots.map((s) => s.role))]
  const parts = roles.map((role) => {
    const screens = [...new Set(shots.filter((s) => s.role === role).map((s) => s.screen))]
    const blocks = screens.map((screen) => (
      `<h3>${screen}</h3><div class="grid">${shots
        .filter((s) => s.role === role && s.screen === screen)
        .map((s) => `<figure><a href="./${s.file}"><img src="./${s.file}" alt="${s.role} ${s.screen} ${s.viewport}" loading="lazy"></a><figcaption>${s.file}<br><span>${s.viewport} · ${s.size} · ${s.width}×${s.height} px</span></figcaption></figure>`)
        .join('')}</div>`
    ))
    return `<section><h2>${role}</h2>${blocks.join('')}</section>`
  })
  const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Evidencias QA Etapa 4A — co-entrenadores</title>
<style>
body{font-family:system-ui,sans-serif;margin:24px;background:#f6f4ec;color:#171512}
h1{margin:0 0 4px;font-size:22px}h2{margin:32px 0 8px;border-bottom:2px solid #b08d57;padding-bottom:4px}h3{margin:20px 0 8px;font-size:15px;color:#5a5348}
p.meta{font-size:13px;color:#5a5348;margin:0 0 16px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:16px}
figure{margin:0;background:#fff;border:1px solid #d8d2c4;border-radius:8px;padding:8px}
figure img{width:100%;height:auto;display:block;border-radius:4px;background:#eee}
figcaption{font-size:12px;margin-top:6px;word-break:break-all}figcaption span{color:#6b6458}
</style></head><body>
<h1>Evidencias QA Etapa 4A — co-entrenadores</h1>
<p class="meta">Firebase Auth + Firestore Emulator · cuentas sintéticas · dos grupos con roles distintos · ${shots.length} capturas · sin producción.</p>
${parts.join('\n')}
</body></html>`
  fs.writeFileSync(path.join(SHOTS, 'galeria.html'), html)
})

for (const vp of viewports) {
  test(`roles por grupo, revocación y publicación · ${vp.label}`, async ({ page, request, browser }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height })
    await page.addInitScript(() => {
      (window as unknown as Record<string, unknown>).__ALTHEA_SPLASH_SHOWN_THIS_DOCUMENT__ = true
    })

    await Promise.all(Object.values(EMAILS).map((email) => ensureUser(request, email)))
    const uids = {
      owner: await uidOf(request, EMAILS.owner),
      coach: await uidOf(request, EMAILS.coach),
      athlete: await uidOf(request, EMAILS.athlete),
    }
    expect(Object.values(uids).every(Boolean), 'uids sintéticos resueltos').toBe(true)
    const groups = { a: `qa4a-a-${vp.name}`, b: `qa4a-b-${vp.name}` }
    const names = { a: `Grupo 4A A · ${vp.label}`, b: `Grupo 4A B · ${vp.label}` }
    await seed(request, groups, uids, names)

    // ---------- Propietario: nombra al coach en A ----------
    const ownerObs = observe(page)
    await login(page, EMAILS.owner)
    await seedProfile(page, EMAILS.owner)
    await openGroup(page, names.a)
    const coachesCard = page.locator('div.althea-level-2').filter({ has: page.getByRole('heading', { name: 'Entrenadores' }) }).first()
    await expect(coachesCard).toBeVisible()
    await expect(coachesCard.getByText('Todavía no nombraste co-entrenadores.')).toBeVisible()
    await coachesCard.getByLabel('Integrante').selectOption(uids.coach)
    await expectUsable(coachesCard.getByRole('button', { name: 'Nombrar' }), 'Nombrar')
    await coachesCard.getByRole('button', { name: 'Nombrar' }).click()
    await expect(coachesCard.getByText('Co-entrenador').first()).toBeVisible({ timeout: 20000 })
    await expect(page.getByText('Co-entrenador').first()).toBeVisible()
    await expectNoOverflow(page, vp)
    await shot(page, 'owner', '01-nombrar-coach', vp)

    // ---------- Coach: edita y publica con su uid ----------
    const coachContext = await newContext(browser, vp)
    const coachPage = await coachContext.newPage()
    const coachObs = observe(coachPage)
    try {
      await coachPage.setViewportSize({ width: vp.width, height: vp.height })
      await login(coachPage, EMAILS.coach)
      await seedProfile(coachPage, EMAILS.coach)
      await coachPage.goto('/crossfit?seccion=grupos')
      await expect(coachPage.locator('li').filter({ hasText: names.a }).getByText('Co-entrenador')).toBeVisible()
      await openGroup(coachPage, names.a)
      await expect(coachPage.getByText('Co-entrenador').first()).toBeVisible()
      const card = programmingCard(coachPage)
      await expect(card.getByText('Editar').first()).toBeVisible()
      await expect(card.getByRole('button', { name: 'Guardar borrador' })).toBeVisible()
      await expect(card.getByRole('button', { name: 'Publicar semana' })).toBeVisible()
      await expectUsable(card.getByRole('button', { name: 'Publicar semana' }), 'Publicar semana')
      await expect(coachPage.getByRole('heading', { name: 'Resultados del grupo' })).toBeVisible()
      await expectNoOverflow(coachPage, vp)
      await shot(coachPage, 'coach', '02-vista-staff', vp)

      coachPage.once('dialog', (d) => { void d.accept() })
      await card.getByRole('button', { name: 'Publicar semana' }).click()
      await expect(coachPage.getByText(/Publicada versión \d+\./)).toBeVisible({ timeout: 20000 })
      const currentId = await fieldOf(request, `cfGroups/${groups.a}/programWeeks/${WEEK}`, 'currentVersionId')
      expect(currentId, 'versión publicada por el coach').toBeTruthy()
      expect(await fieldOf(request, `cfGroups/${groups.a}/programWeeks/${WEEK}`, 'publishedBy')).toBe(uids.coach)
      expect(await fieldOf(request, `cfGroups/${groups.a}/programWeeks/${WEEK}/versions/${currentId}`, 'publishedBy')).toBe(uids.coach)
      expectClean(coachObs)
    } finally {
      await coachContext.close()
    }

    // ---------- Atleta: sin controles de staff en A, coach vigente en B ----------
    const athleteContext = await newContext(browser, vp)
    const athletePage = await athleteContext.newPage()
    const athleteObs = observe(athletePage)
    try {
      await login(athletePage, EMAILS.athlete)
      await seedProfile(athletePage, EMAILS.athlete)
      await openGroup(athletePage, names.a)
      const aCard = programmingCard(athletePage)
      await expect(aCard.getByText('Solo lectura').first()).toBeVisible()
      for (const name of ['Publicar semana', 'Guardar borrador', 'Copiar semana anterior', 'Previsualizar semana']) {
        await expect(aCard.getByRole('button', { name, exact: true }), `atleta sin "${name}"`).toHaveCount(0)
      }
      await expect(athletePage.getByRole('heading', { name: 'Resultados del grupo' })).toHaveCount(0)
      await expect(athletePage.getByRole('heading', { name: 'Entrenadores' })).toHaveCount(0)
      await expectNoOverflow(athletePage, vp)
      await shot(athletePage, 'athlete', '03-atleta-en-a', vp)

      await openGroup(athletePage, names.b)
      await expect(athletePage.getByText('Co-entrenador').first()).toBeVisible()
      await expect(programmingCard(athletePage).getByRole('button', { name: 'Publicar semana' })).toBeVisible()
      await shot(athletePage, 'coach-b', '04-coach-en-b', vp)
      expectClean(athleteObs)
    } finally {
      await athleteContext.close()
    }

    // ---------- Revocar en B: no afecta A ni al coach de A ----------
    await openGroup(page, names.b)
    const coachesB = page.locator('div.althea-level-2').filter({ has: page.getByRole('heading', { name: 'Entrenadores' }) }).first()
    const revokeB = coachesB.getByRole('button', { name: 'Revocar' }).first()
    await expectUsable(revokeB, 'Revocar en B')
    page.once('dialog', (d) => { void d.accept() })
    await revokeB.click()
    await expect(coachesB.getByText('Todavía no nombraste co-entrenadores.')).toBeVisible({ timeout: 20000 })
    await shot(page, 'owner', '05-revocar-en-b', vp)

    const revokedContext = await newContext(browser, vp)
    const revokedPage = await revokedContext.newPage()
    try {
      await login(revokedPage, EMAILS.athlete)
      await seedProfile(revokedPage, EMAILS.athlete)
      await openGroup(revokedPage, names.b)
      await expect(programmingCard(revokedPage).getByText('Solo lectura').first()).toBeVisible()
      await shot(revokedPage, 'athlete', '06-revocado-en-b', vp)
    } finally {
      await revokedContext.close()
    }
    const athleteToken = await tokenOf(request, EMAILS.athlete)
    const direct = await request.get(`${REST_DB}/cfGroups/${groups.b}/weekDrafts/${WEEK}`, {
      headers: { Authorization: `Bearer ${athleteToken}` },
    })
    expect(direct.status(), 'revocación inmediata en acceso directo').toBe(403)
    expect(await fieldOf(request, `cfGroups/${groups.a}/coaches/${uids.coach}`, 'uid')).toBe(uids.coach)
    expectClean(ownerObs)
  })
}
