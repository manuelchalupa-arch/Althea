/**
 * QA autenticado de Etapa 3 con Firebase Emulator Suite (Auth + Firestore).
 * Cuentas sintéticas, grupos de prueba, sin producción. Genera capturas y una
 * galería local. Requiere los emuladores activos en 9099/8080 y la app en 5174.
 */
import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type Locator,
  type Page,
} from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts';
const REST_DB = 'http://127.0.0.1:8080/v1/projects/demo-althea/databases/(default)/documents';
const KEY = 'demo-api-key';
const PASSWORD = 'Test1234!';
const SHOTS = 'qa-evidencias/etapa3';
const SW_MIME = "The script has an unsupported MIME type ('text/html')";
const viewports = [
  { name: 'mobile', label: '390×844', width: 390, height: 844 },
  { name: 'desktop', label: '1440×900', width: 1440, height: 900 },
];

type Shot = {
  role: string;
  screen: string;
  viewport: string;
  size: string;
  file: string;
  width: number;
  height: number;
};
const shots: Shot[] = [];

function pad2(n: number) {
  return String(n).padStart(2, '0');
}
function localWeekStart(date = new Date()): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function addDays(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const next = new Date(y!, m! - 1, d! + days);
  return `${next.getFullYear()}-${pad2(next.getMonth() + 1)}-${pad2(next.getDate())}`;
}
function weekDays(week: string) {
  return Array.from({ length: 7 }, (_, i) => addDays(week, i));
}
const WEEK = localWeekStart();
const DAYS = weekDays(WEEK);
const TODAY_INDEX = (new Date().getDay() + 6) % 7;
const TODAY = DAYS[TODAY_INDEX]!;
const todayBlockId = 'b1';
const resultIdFor = (groupId: string, uid: string, date = TODAY, blockId = todayBlockId) =>
  `gr__${groupId}__${uid}__${date}__${blockId}`;

function fsValue(v: unknown): Record<string, unknown> {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'number') return { integerValue: String(v) };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(fsValue) } };
  return {
    mapValue: {
      fields: Object.fromEntries(
        Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, fsValue(x)])
      ),
    },
  };
}
function fields(o: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, fsValue(v)]));
}

async function ensureUser(request: APIRequestContext, email: string) {
  await request
    .post(`${AUTH}:signUp?key=${KEY}`, {
      data: { email, password: PASSWORD, returnSecureToken: true },
    })
    .catch(() => {});
}
async function uidOf(request: APIRequestContext, email: string): Promise<string> {
  const res = await request.post(`${AUTH}:signInWithPassword?key=${KEY}`, {
    data: { email, password: PASSWORD, returnSecureToken: true },
  });
  return ((await res.json().catch(() => ({}))) as { localId?: string }).localId || '';
}
async function adminSet(
  request: APIRequestContext,
  docPath: string,
  values: Record<string, unknown>
) {
  const mask = Object.keys(values)
    .map(k => `updateMask.fieldPaths=${encodeURIComponent(k)}`)
    .join('&');
  const res = await request.fetch(`${REST_DB}/${docPath}?${mask}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    data: JSON.stringify({ fields: fields(values) }),
  });
  expect(res.ok(), `escritura admin de ${docPath}`).toBe(true);
}
async function adminCreate(
  request: APIRequestContext,
  docPath: string,
  values: Record<string, unknown>
) {
  await request
    .fetch(`${REST_DB}/${docPath}?currentDocument.exists=false`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      data: JSON.stringify({ fields: fields(values) }),
    })
    .catch(() => {});
}
async function docValue(
  request: APIRequestContext,
  docPath: string,
  field: string
): Promise<string | number> {
  const res = await request.get(`${REST_DB}/${docPath}`, {
    headers: { Authorization: 'Bearer owner' },
  });
  const json = (await res.json()) as { fields?: Record<string, Record<string, string>> };
  const value = json.fields?.[field] ?? {};
  return value.stringValue ?? Number(value.integerValue ?? 0);
}

const fullWod = {
  id: 'wod-full',
  name: 'Fran Etapa 3',
  format: 'FOR_TIME',
  objective: 'Umbral',
  modalities: ['G', 'W'],
  durationSec: 600,
  timeCapSec: 600,
  rounds: 3,
  restSec: 60,
  intervalWorkSec: 60,
  intervalRestSec: 30,
  movements: [
    {
      exerciseId: 'thruster',
      name: 'Thruster',
      modality: 'W',
      order: 0,
      reps: 21,
      rounds: 1,
      distanceM: 0,
      loadKg: 43,
      loadText: '43/30',
      notes: '',
      minute: 0,
    },
  ],
  equipment: [],
  instructions: [],
  level: 'intermedio',
  source: 'user',
  isTemplate: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};
function day(dayIndex: number, session: boolean) {
  return {
    dayIndex,
    date: DAYS[dayIndex],
    kind: session ? 'session' : 'rest',
    ...(session
      ? {
          session: {
            title: 'Sesión QA',
            objective: 'Registrar resultado',
            estimatedDurationMin: 60,
            equipment: [],
            instructions: [],
            blocks: [
              {
                id: todayBlockId,
                type: 'wod',
                title: 'WOD',
                content: '',
                order: 0,
                wodSnapshot: {
                  snapshotId: 'snap-e3',
                  snapshotAt: '2026-01-01T00:00:00.000Z',
                  wod: fullWod,
                },
              },
            ],
          },
        }
      : {}),
  };
}
async function seedGroup(
  request: APIRequestContext,
  groupId: string,
  ownerUid: string,
  memberUids: string[],
  sessionIndexes: number[]
) {
  const names = Object.fromEntries(
    [ownerUid, ...memberUids].map((uid, i) => [uid, i === 0 ? 'Entrenador QA' : `Atleta ${i}`])
  );
  await adminCreate(request, `cfGroups/${groupId}`, {
    id: groupId,
    name: `Grupo ${groupId}`,
    description: '',
    schedule: '',
    ownerId: ownerUid,
    ownerName: 'Entrenador QA',
    memberIds: [ownerUid, ...memberUids],
    memberNames: names,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  await adminSet(request, `cfGroups/${groupId}`, { memberIds: [ownerUid, ...memberUids] });
  const days = DAYS.map((_, i) => day(i, sessionIndexes.includes(i)));
  await adminCreate(request, `cfGroups/${groupId}/weekDrafts/${WEEK}`, {
    groupId,
    ownerId: ownerUid,
    weekStart: WEEK,
    days,
    updatedAt: new Date().toISOString(),
    updatedBy: ownerUid,
  });
  await adminCreate(request, `cfGroups/${groupId}/programWeeks/${WEEK}/versions/v1`, {
    groupId,
    weekStart: WEEK,
    versionId: 'v1',
    versionNumber: 1,
    publishedBy: ownerUid,
    publishedAt: new Date().toISOString(),
    days,
  });
  await adminSet(request, `cfGroups/${groupId}/programWeeks/${WEEK}`, {
    weekStart: WEEK,
    currentVersionId: 'v1',
    currentVersionNumber: 1,
    publishedBy: ownerUid,
    publishedAt: new Date().toISOString(),
  });
}
async function seedResult(
  request: APIRequestContext,
  groupId: string,
  uid: string,
  scoreText: string,
  revision: number,
  operationId: string,
  date = TODAY
) {
  const resultId = resultIdFor(groupId, uid, date);
  await adminSet(request, `cfGroups/${groupId}/results/${resultId}`, {
    resultId,
    groupId,
    athleteId: uid,
    weekStart: WEEK,
    programDate: date,
    dayIndex: DAYS.indexOf(date),
    versionId: 'v1',
    versionNumber: 1,
    blockId: todayBlockId,
    resultType: 'wod',
    wodName: fullWod.name,
    format: 'FOR_TIME',
    status: 'completed',
    level: 'rx',
    scoreText,
    revision,
    operationId,
    schemaVersion: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: new Date().toISOString(),
  });
  return resultId;
}
async function seedAbsence(
  request: APIRequestContext,
  groupId: string,
  uid: string,
  date: string,
  ownerUid: string
) {
  await adminSet(request, `cfGroups/${groupId}/attendance/${uid}__${date}`, {
    groupId,
    athleteId: uid,
    date,
    weekStart: WEEK,
    absent: true,
    updatedAt: new Date().toISOString(),
    updatedBy: ownerUid,
  });
}

async function login(page: Page, email: string) {
  await page.goto('/');
  const emailInput = page.locator('input[type=email]');
  await expect(emailInput, 'login visible').toBeVisible({ timeout: 20000 });
  await emailInput.fill(email);
  await page.locator('input[type=password]').fill(PASSWORD);
  await page.locator('button.btn-primary').click();
  await expect(emailInput, 'sesión iniciada').toHaveCount(0, { timeout: 20000 });
}
async function seedProfile(page: Page, email: string) {
  await page.waitForFunction(
    async () => {
      const dbs = await indexedDB.databases();
      return dbs.some(d => d.name === 'trainPWA');
    },
    undefined,
    { timeout: 20000 }
  );
  await page.evaluate(async mail => {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('trainPWA');
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('userProfile')) {
          db.close();
          reject(new Error('store userProfile ausente'));
          return;
        }
        const tx = db.transaction('userProfile', 'readwrite');
        tx.objectStore('userProfile').put({
          id: 'me',
          email: mail,
          onboardingDone: true,
          createdAt: new Date().toISOString(),
        });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      };
      req.onerror = () => reject(req.error);
    });
  }, email);
}
async function openGroup(page: Page, groupId: string) {
  await page.goto('/crossfit?seccion=grupos');
  const card = page
    .locator('li')
    .filter({ has: page.getByRole('heading', { name: `Grupo ${groupId}` }) });
  await expect(card).toBeVisible({ timeout: 20000 });
  await card.getByRole('button', { name: 'Abrir grupo' }).click();
  await expect(page.getByRole('heading', { name: 'Programación semanal' })).toBeVisible({
    timeout: 20000,
  });
}
function resultPanel(page: Page) {
  return page.getByRole('heading', { name: 'Resultados del grupo' }).locator('xpath=../..');
}
async function newAuthedContext(browser: Browser, vp: (typeof viewports)[number]) {
  const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
  await context.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__ALTHEA_SPLASH_SHOWN_THIS_DOCUMENT__ = true;
  });
  return context;
}
function observe(page: Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const failed: string[] = [];
  const hosts = new Set<string>();
  page.on('console', m => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });
  page.on('pageerror', e => pageErrors.push(String(e)));
  page.on('requestfailed', r => failed.push(r.url()));
  page.on('request', r => {
    try {
      hosts.add(new URL(r.url()).host);
    } catch {
      /* url no parseable */
    }
  });
  return { consoleErrors, pageErrors, failed, hosts };
}
async function expectEmulatorOnly(obs: ReturnType<typeof observe>) {
  expect(obs.pageErrors, `sin pageerror: ${obs.pageErrors.join(' | ')}`).toEqual([]);
  const appFailed = obs.failed.filter(
    u => u.startsWith('http://127.0.0.1:5174') && !u.endsWith('/sw.js')
  );
  expect(appFailed, `sin fallos de red de la app: ${appFailed.join(' | ')}`).toEqual([]);
  // net::ERR_FAILED aparece solo cuando el test corta Firestore a propósito.
  const unexpected = obs.consoleErrors.filter(
    t => !t.includes(SW_MIME) && !t.includes('net::ERR_FAILED')
  );
  expect(unexpected, `sin console.error inesperados: ${unexpected.join(' | ')}`).toEqual([]);
  expect(obs.hosts.has('127.0.0.1:9099'), 'Auth Emulator usado').toBe(true);
  expect(obs.hosts.has('127.0.0.1:8080'), 'Firestore Emulator usado').toBe(true);
  const prod = [...obs.hosts].filter(h =>
    /^(firestore|identitytoolkit|securetoken)\.googleapis\.com$|firebaseio\.com$/.test(h)
  );
  expect(prod, 'sin endpoints productivos').toEqual([]);
}
function pngSize(file: string) {
  const b = fs.readFileSync(file);
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}
async function pageShot(page: Page, role: string, screen: string, vp: (typeof viewports)[number]) {
  const file = `${role}-${vp.name}-${screen}.png`;
  const full = path.join(SHOTS, file);
  await page.screenshot({ path: full });
  shots.push({ role, screen, viewport: vp.name, size: vp.label, file, ...pngSize(full) });
}
async function expectNoOverflow(page: Page, vp: (typeof viewports)[number]) {
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(sw, `sin desbordamiento horizontal (${vp.name})`).toBeLessThanOrEqual(vp.width + 1);
}
/**
 * El SDK de Firestore usa XHR de larga duración (`Listen/channel`), no
 * `runQuery`: Playwright no expone esos cuerpos como responses completas.
 * Se mide el texto recibido por el propio canal en el navegador.
 */
async function instrumentFirestoreReads(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__cfFirestoreText = '';
    const fetchOriginal = window.fetch.bind(window);
    window.fetch = async (...args: Parameters<typeof window.fetch>) => {
      const response = await fetchOriginal(...args);
      const url = typeof args[0] === 'string' ? args[0] : (args[0] as Request).url;
      if (url.includes('127.0.0.1:8080') && response.body) {
        const clone = response.clone();
        void (async () => {
          const reader = clone.body!.getReader();
          const decoder = new TextDecoder();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) {
              break;
            }
            w.__cfFirestoreText =
              String(w.__cfFirestoreText) + decoder.decode(value, { stream: true });
          }
        })().catch(() => {});
      }
      return response;
    };
  });
}
function firestoreReads(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      ((window as unknown as Record<string, string>).__cfFirestoreText.match(/resultId/g) ?? [])
        .length
  );
}
async function expectButtons44(scope: Locator, label: string) {
  const small = await scope.evaluate(root =>
    [...root.querySelectorAll('button')]
      .filter(b => b.offsetParent !== null)
      .map(b => ({
        text: (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 24),
        h: b.getBoundingClientRect().height,
      }))
      .filter(b => b.h > 0 && b.h < 44)
  );
  expect(small, `botones ≥ 44 px en ${label}: ${JSON.stringify(small)}`).toEqual([]);
}
async function mirrorScore(page: Page, resultId: string): Promise<string> {
  return page.evaluate(
    key =>
      new Promise<string>((resolve, reject) => {
        const req = indexedDB.open('trainPWA');
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('cfResults')) {
            db.close();
            resolve('');
            return;
          }
          const tx = db.transaction('cfResults', 'readonly');
          const get = tx.objectStore('cfResults').get(key);
          get.onsuccess = () => {
            db.close();
            resolve(String((get.result as { scoreText?: string } | undefined)?.scoreText ?? ''));
          };
          get.onerror = () => {
            db.close();
            reject(get.error);
          };
        };
        req.onerror = () => reject(req.error);
      }),
    resultId
  );
}

test.beforeAll(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const authOk = await fetch(`${AUTH}:lookup`, { method: 'POST' })
    .then(() => true)
    .catch(() => false);
  expect(authOk, 'Auth Emulator disponible').toBe(true);
  const dbStatus = await fetch(`${REST_DB}/cfGroups/__health`, {
    headers: { Authorization: 'Bearer owner' },
  })
    .then(r => r.status)
    .catch(() => 0);
  expect([200, 404], 'Firestore Emulator disponible').toContain(dbStatus);
});

test.afterAll(() => {
  const parts: string[] = [];
  for (const role of [...new Set(shots.map(s => s.role))]) {
    parts.push(`<section><h2>${role === 'owner' ? 'Entrenador' : 'Atleta'}</h2>`);
    for (const screen of [...new Set(shots.filter(s => s.role === role).map(s => s.screen))]) {
      parts.push(`<h3>${screen}</h3><div class="grid">`);
      for (const s of shots.filter(x => x.role === role && x.screen === screen)) {
        parts.push(
          `<figure><a href="./${s.file}"><img src="./${s.file}" alt="${s.role} ${s.screen} ${s.viewport}" loading="lazy"></a><figcaption>${s.file}<br><span>${s.viewport} · ${s.size} · ${s.width}×${s.height} px</span></figcaption></figure>`
        );
      }
      parts.push('</div>');
    }
    parts.push('</section>');
  }
  fs.writeFileSync(
    path.join(SHOTS, 'galeria.html'),
    `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Evidencias QA Etapa 3 — Firebase Emulator</title>
<style>body{font-family:system-ui,sans-serif;margin:24px;background:#f6f4ec;color:#171512}h1{font-size:22px}h2{margin:32px 0 8px;border-bottom:2px solid #b08d57;padding-bottom:4px}h3{margin:20px 0 8px;font-size:15px}p.meta{font-size:13px;color:#5a5348}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:16px}figure{margin:0;background:#fff;border:1px solid #d8d2c4;border-radius:8px;padding:8px}figure img{width:100%;height:auto;display:block}figcaption{font-size:12px;margin-top:6px;word-break:break-all}</style>
</head><body><h1>Evidencias QA Etapa 3 — resultados grupales</h1>
<p class="meta">Auth + Firestore Emulator · cuentas sintéticas · sin producción ni datos reales · ${shots.length} capturas.</p>
${parts.join('\n')}</body></html>`
  );
});

for (const vp of viewports) {
  test(`atleta y entrenador · ${vp.label}`, async ({ page, request, browser }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    // El splash móvil se descarta por documento: evita abortos del video al recargar.
    await page.addInitScript(() => {
      (window as unknown as Record<string, unknown>).__ALTHEA_SPLASH_SHOWN_THIS_DOCUMENT__ = true;
    });
    const obs = observe(page);
    const suffix = vp.name;
    const group = `qa-results-${suffix}`;
    const ownerEmail = `qa3-owner-${suffix}@example.test`;
    const athleteEmail = `qa3-athlete-${suffix}@example.test`;
    await ensureUser(request, ownerEmail);
    await ensureUser(request, athleteEmail);
    const ownerUid = await uidOf(request, ownerEmail);
    const athleteUid = await uidOf(request, athleteEmail);
    expect(ownerUid && athleteUid).toBeTruthy();
    const otherIndex = TODAY_INDEX === 0 ? 1 : TODAY_INDEX - 1;
    await seedGroup(request, group, ownerUid, [athleteUid], [TODAY_INDEX, otherIndex]);

    await login(page, athleteEmail);
    await seedProfile(page, athleteEmail);
    await openGroup(page, group);
    await expectNoOverflow(page, vp);
    await pageShot(page, 'athlete', '01-programacion', vp);

    await page.getByRole('button', { name: 'Entrenar' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Ejecución grupal · v1')).toBeVisible();
    await pageShot(page, 'athlete', '02-ejecucion', vp);
    await dialog.getByRole('button', { name: 'Empezar entrenamiento' }).click();
    await expect(dialog.getByRole('timer')).toBeVisible();
    await dialog.getByRole('button', { name: 'Finalizar' }).click();
    const resultId = resultIdFor(group, athleteUid);
    const key = `althea:cfGroupOutbox:v1:${athleteUid}:${resultId}`;
    const outbox = () => page.evaluate(k => localStorage.getItem(k), key);
    const context = page.context();
    // El guardado ocurre sin conexión: la entrada queda en la cola con
    // baseRevision 0 y otra escritura remota avanza la revisión antes del envío.
    const blockFirestore = (route: {
      request: () => { url: () => string };
      abort: () => Promise<void>;
      continue: () => Promise<void>;
    }) => (route.request().url().includes('127.0.0.1:8080') ? route.abort() : route.continue());
    await context.route('**/*', blockFirestore);
    await dialog.getByLabel('Tiempo (7:42 o segundos)').fill('7:32');
    await dialog.getByRole('button', { name: 'Guardar resultado' }).click();
    await expect.poll(outbox, 'resultado encolado sin conexión').toBeTruthy();
    await pageShot(page, 'athlete', '03-guardado', vp);
    await dialog.getByRole('button', { name: 'Cerrar' }).click();

    expect(await docValue(request, `cfGroups/${group}/results/${resultId}`, 'scoreText')).toBe(0);
    expect(await mirrorScore(page, resultId)).toBe('07:32');
    const queued = JSON.parse((await outbox()) ?? '{}') as {
      payload: Record<string, unknown>;
      snapshot: Record<string, unknown>;
    };
    await adminSet(request, `cfGroups/${group}/results/${resultId}`, {
      ...queued.payload,
      revision: 2,
      scoreText: '8:10',
      operationId: 'op_remote_e3_a',
      updatedAt: new Date().toISOString(),
    });
    await adminSet(request, `cfGroups/${group}/resultDetails/${resultId}`, {
      resultId,
      groupId: group,
      athleteId: athleteUid,
      programDate: TODAY,
      blockId: todayBlockId,
      versionId: 'v1',
      versionNumber: 1,
      snapshot: queued.snapshot,
      createdAt: new Date().toISOString(),
    });
    await context.unroute('**/*', blockFirestore);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible();
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await openGroup(page, group);
    await page.getByRole('button', { name: 'Resolver conflicto' }).click();
    const conflict = page.getByRole('dialog');
    await expect(
      conflict.getByRole('alert').getByText('Hay otra versión de este resultado')
    ).toBeVisible();
    await expect(conflict.getByText('07:32 · rev 1')).toBeVisible();
    await expect(conflict.getByText('8:10 · rev 2')).toBeVisible();
    await expect(conflict.getByLabel('Tiempo (7:42 o segundos)')).toHaveCount(0);
    await pageShot(page, 'athlete', '05-conflicto', vp);
    await conflict.getByRole('button', { name: 'Conservar el mío' }).click();
    await expect
      .poll(async () => docValue(request, `cfGroups/${group}/results/${resultId}`, 'revision'))
      .toBe(3);
    expect(await docValue(request, `cfGroups/${group}/results/${resultId}`, 'scoreText')).toBe(
      '07:32'
    );
    expect(await docValue(request, `cfGroups/${group}/results/${resultId}`, 'versionId')).toBe(
      'v1'
    );
    expect(await docValue(request, `cfGroups/${group}/results/${resultId}`, 'programDate')).toBe(
      TODAY
    );
    await expect(
      conflict.getByRole('alert').getByText('Hay otra versión de este resultado')
    ).toHaveCount(0);

    await page.reload();
    await openGroup(page, group);
    await page.getByRole('button', { name: 'Ver mi resultado' }).click();
    await expect(page.getByText('07:32 · rx')).toBeVisible();
    await pageShot(page, 'athlete', '04-mi-resultado', vp);

    await adminSet(request, `cfGroups/${group}/results/${resultId}`, {
      revision: 4,
      scoreText: '10:00',
      timeSec: 600,
      operationId: 'op_remote_e3_b',
      updatedAt: new Date().toISOString(),
    });
    await page.reload();
    await openGroup(page, group);
    await page.getByRole('button', { name: 'Ver mi resultado' }).click();
    await expect(page.getByText('10:00 · rx')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Corregir marcador' })).toBeVisible();
    await page.getByRole('button', { name: 'Corregir marcador' }).click();
    await page.getByLabel('Tiempo (7:42 o segundos)').fill('11:00');
    // El servidor avanza mientras el formulario está abierto: la corrección
    // usa la revisión leída (4) y debe conservar la versión del servidor.
    const vigente = JSON.parse(
      (await docValue(request, `cfGroups/${group}/results/${resultId}`, 'revision')).toString()
    ) as number;
    expect(vigente).toBe(4);
    await adminSet(request, `cfGroups/${group}/results/${resultId}`, {
      revision: 5,
      scoreText: '12:00',
      timeSec: 720,
      operationId: 'op_remote_e3_b',
      updatedAt: new Date().toISOString(),
    });
    await page.getByRole('button', { name: 'Guardar resultado' }).click();
    await expect(page.getByText('Otra versión ganó: elegí qué conservar.')).toBeVisible();
    await expect(
      page.getByRole('alert').getByText('Hay otra versión de este resultado')
    ).toBeVisible();
    await page.getByRole('button', { name: 'Conservar el remoto' }).click();
    await expect(page.getByText('12:00 · rx')).toBeVisible();
    await expect.poll(() => mirrorScore(page, resultId)).toBe('12:00');
    await expect(
      page.getByRole('alert').getByText('Hay otra versión de este resultado')
    ).toHaveCount(0);
    await pageShot(page, 'athlete', '06-remoto-conservado', vp);
    await expectButtons44(dialog, 'ejecución');
    await expectNoOverflow(page, vp);

    // Regresión B-1: corregir solo el tiempo recalcula el marcador guardado.
    await page.getByRole('button', { name: 'Corregir marcador' }).click();
    await expect(page.getByLabel('Tiempo (7:42 o segundos)')).toHaveValue('12:00');
    await page.getByLabel('Tiempo (7:42 o segundos)').fill('13:00');
    await page.getByRole('button', { name: 'Guardar resultado' }).click();
    await expect
      .poll(async () => docValue(request, `cfGroups/${group}/results/${resultId}`, 'scoreText'))
      .toBe('13:00');

    // ================= ENTRENADOR =================
    const ownerContext = await newAuthedContext(browser, vp);
    const ownerPage = await ownerContext.newPage();
    const ownerObs = observe(ownerPage);
    await login(ownerPage, ownerEmail);
    await seedProfile(ownerPage, ownerEmail);
    await openGroup(ownerPage, group);
    const panel = resultPanel(ownerPage);
    await expect(panel.getByRole('button', { name: 'Actualizar' })).toBeVisible();
    await expect(panel.getByText(/Actualizado a las/)).toBeVisible();
    await expect(panel.getByLabel('Día')).toBeVisible();
    // Elegir el día explícitamente evita depender de cuál sea el primero de la semana.
    await panel.getByLabel('Día').selectOption(TODAY);
    await expect(panel.getByText('Registró')).toBeVisible();
    await expect(panel.getByText('13:00')).toBeVisible();
    await panel.getByRole('button', { name: /Ver detalle de/ }).click();
    const detail = panel.getByRole('dialog');
    await expect(detail).toBeVisible();
    await expect(detail.getByText(/Marcador:/)).toBeVisible();
    await expect(detail.getByText(/Versión:/)).toBeVisible();
    await detail.getByRole('button', { name: 'Cerrar' }).click();
    await pageShot(ownerPage, 'owner', '07-panel', vp);
    // La ausencia se prueba en el otro día con sesión, donde no hay resultado.
    await panel.getByLabel('Día').selectOption(DAYS[otherIndex]!);
    await expect(panel.getByText('Sin registro').first()).toBeVisible();
    await panel.getByRole('button', { name: 'Marcar ausencia' }).first().click();
    await expect(panel.getByText('No asistió')).toBeVisible();
    await panel.getByRole('button', { name: 'Quitar ausencia' }).first().click();
    await expect(panel.getByText('No asistió')).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Actualizar' })).toBeVisible();
    await expectButtons44(panel, 'panel del entrenador');
    await expectNoOverflow(ownerPage, vp);
    await pageShot(ownerPage, 'owner', '08-ausencias', vp);

    await expectEmulatorOnly(obs);
    await expectEmulatorOnly(ownerObs);
    await ownerContext.close();
  });
}

test('offline: pendiente sobrevive a recarga y se envía una sola vez', async ({
  page,
  request,
  browser,
}) => {
  const vp = viewports[0]!;
  await page.setViewportSize({ width: vp.width, height: vp.height });
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__ALTHEA_SPLASH_SHOWN_THIS_DOCUMENT__ = true;
  });
  const group = 'qa-results-offline';
  const email = 'qa3-offline@example.test';
  await ensureUser(request, 'qa3-owner-offline@example.test');
  await ensureUser(request, email);
  const ownerUid = await uidOf(request, 'qa3-owner-offline@example.test');
  const uid = await uidOf(request, email);
  await seedGroup(request, group, ownerUid, [uid], [TODAY_INDEX]);
  const obs = observe(page);
  await login(page, email);
  await seedProfile(page, email);
  await openGroup(page, group);
  await page.getByRole('button', { name: 'Entrenar' }).click();
  const dialog = page.getByRole('dialog');

  const resultId = resultIdFor(group, uid);
  const key = `althea:cfGroupOutbox:v1:${uid}:${resultId}`;
  const outbox = () => page.evaluate(k => localStorage.getItem(k), key);
  const context = page.context();
  // `runTransaction` espera red indefinidamente con `setOffline`: cortar solo
  // Firestore reproduce la pérdida de conexión sin bloquear el dev server.
  const blockFirestore = (route: {
    request: () => { url: () => string };
    abort: () => Promise<void>;
    continue: () => Promise<void>;
  }) => (route.request().url().includes('127.0.0.1:8080') ? route.abort() : route.continue());
  await context.route('**/*', blockFirestore);
  await dialog.getByRole('button', { name: 'Empezar entrenamiento' }).click();
  await dialog.getByRole('button', { name: 'Finalizar' }).click();
  await dialog.getByLabel('Tiempo (7:42 o segundos)').fill('6:15');
  await dialog.getByRole('button', { name: 'Guardar resultado' }).click();
  await expect.poll(outbox, 'entrada creada antes del envío').toBeTruthy();

  // Sin conexión el navegador no puede recargar el dev server: se mantiene
  // Firestore cortado, se recarga y se comprueba que la cola sigue intacta.
  await page.reload();
  await page.goto('/crossfit?seccion=grupos');
  await expect(page.getByText('1 resultado sin enviar')).toBeVisible();
  expect(await outbox(), 'pendiente tras recargar').toBeTruthy();
  await pageShot(page, 'athlete', '10-offline-recargado', vp);

  await context.unroute('**/*', blockFirestore);
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect
    .poll(async () => docValue(request, `cfGroups/${group}/results/${resultId}`, 'scoreText'))
    .toBe('06:15');
  await expect
    .poll(async () => docValue(request, `cfGroups/${group}/results/${resultId}`, 'revision'))
    .toBe(1);
  await expect.poll(outbox).toBeNull();
  // Los abortos deliberados de Firestore generan errores de red esperados.
});

test('volumen: 60 integrantes × 5 días dentro del presupuesto de lecturas', async ({
  page,
  request,
  browser,
}) => {
  const vp = viewports[1]!;
  await page.setViewportSize({ width: vp.width, height: vp.height });
  const group = 'qa-results-volumen';
  const ownerEmail = 'qa3-owner-volumen@example.test';
  await ensureUser(request, ownerEmail);
  const ownerUid = await uidOf(request, ownerEmail);
  const members = Array.from(
    { length: 60 },
    (_, i) => `volmember${String(i + 1).padStart(3, '0')}`
  );
  await seedGroup(request, group, ownerUid, members, [0, 1, 2, 3, 4]);

  for (const uid of members) {
    for (const date of DAYS.slice(0, 5)) {
      const resultId = resultIdFor(group, uid, date);
      await adminSet(request, `cfGroups/${group}/results/${resultId}`, {
        resultId,
        groupId: group,
        athleteId: uid,
        weekStart: WEEK,
        programDate: date,
        dayIndex: DAYS.indexOf(date),
        versionId: 'v1',
        versionNumber: 1,
        blockId: todayBlockId,
        resultType: 'wod',
        wodName: fullWod.name,
        format: 'FOR_TIME',
        status: 'completed',
        level: 'rx',
        scoreText: '7:00',
        revision: 1,
        operationId: `op_vol_${uid}_${date.replaceAll('-', '')}`.slice(0, 64),
        schemaVersion: 1,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: new Date().toISOString(),
      });
    }
  }

  await instrumentFirestoreReads(page);
  const obs = observe(page);
  await login(page, ownerEmail);
  await seedProfile(page, ownerEmail);
  await openGroup(page, group);
  const panel = resultPanel(page);
  await expect(panel.locator('tbody tr')).toHaveCount(60);

  // La carga inicial ya leyó 300 resultados: se mide solo la actualización.
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__cfFirestoreText = '';
  });
  await panel.getByRole('button', { name: 'Actualizar' }).click();
  await expect
    .poll(() => firestoreReads(page), '300 resultados leídos')
    .toBeGreaterThanOrEqual(300);
  const reads = await firestoreReads(page);
  expect(reads, 'sin lecturas por atleta').toBeLessThanOrEqual(310);
  // Sin actualizaciones en tiempo real: no aparecen lecturas nuevas al esperar.
  await page.waitForTimeout(3000);
  expect(await firestoreReads(page), 'sin listeners en tiempo real').toBe(reads);
  await pageShot(page, 'owner', '11-volumen-panel', vp);
  await expectButtons44(panel, 'panel del entrenador');
  await expectNoOverflow(page, vp);
  await expectEmulatorOnly(obs);
});
