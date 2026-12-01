import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { seedBase } from './helpers/seed'

/**
 * AUDITORÍA DE CONTROLES — Spec 011 (`011-auditoria-controles-visibles`).
 *
 * Para cada ruta × viewport × tema mide, sobre el DOM real renderizado:
 *  1. size     — target táctil ≥44px (exentos los enlaces en línea de texto).
 *  2. clipped  — control recortado fuera del ancho del viewport.
 *  3. covered  — control inalcanzable: hit-test en 3 puntos con offsets de
 *                scroll (±140/±280px) para distinguir "tapado en esta
 *                posición" de "tapado en TODA posición" (hero sticky, nav fija).
 *  4. contraste— ratio WCAG AA (4.5:1 / 3:1 grande) con opacidad compuesta.
 *
 * Medición determinista:
 *  - Se desactivan transiciones/anims inyectando CSS (sin esto, las
 *    transiciones de color de 160 ms se leen a mitad de camino y generan
 *    cientos de falsos positivos con colores "basura").
 *  - El tema se aplica con localStorage + recarga: React y CSS quedan en
 *    sincronía (alternar solo la clase `.dark` deja colores resueltos en JS
 *    desfasados respecto al CSS).
 *
 * Excepciones justificadas: `tests/fixtures/controls-whitelist.json`.
 * Informe completo: `qa-evidencias/controls-audit-report.json`.
 *
 * Límite conocido: el teclado Gboard real no es reproducible en CI; el
 * escenario "teclado" simula la reducción de viewport y verifica
 * scroll/hit-test (documentado en spec §6).
 */

type Check = 'size' | 'clipped' | 'covered' | 'contrast'
type Issue = { check: Check; route: string; label: string; detail: string }
type WhiteEntry = { route: string; check: Check; label: string; reason: string }

const ROUTES = [
  { path: '/', name: 'inicio' },
  { path: '/entrenar', name: 'entrenar' },
  { path: '/nutricion', name: 'nutricion' },
  { path: '/crossfit', name: 'crossfit' },
  { path: '/rutina', name: 'rutina' },
  { path: '/biblioteca', name: 'biblioteca' },
  { path: '/perfil', name: 'perfil' },
  { path: '/mas', name: 'mas' },
  { path: '/calendario', name: 'calendario' },
  { path: '/progreso', name: 'progreso' },
  { path: '/recuperacion', name: 'recuperacion' },
  { path: '/coach', name: 'coach' },
  { path: '/actividad', name: 'actividad' },
]

const VIEWPORTS = [
  { name: 'small-320', width: 320, height: 568 },
  { name: 'large-430', width: 430, height: 932 },
  { name: 'landscape-844', width: 844, height: 390 },
]
const THEMES = ['light', 'dark'] as const

// ESM: sin __dirname; Playwright corre con cwd = raíz del repo.
const WHITELIST_PATH = path.join(process.cwd(), 'tests', 'fixtures', 'controls-whitelist.json')
const REPORT_PATH = path.join(process.cwd(), 'qa-evidencias', 'controls-audit-report.json')

function loadWhitelist(): WhiteEntry[] {
  try { return JSON.parse(fs.readFileSync(WHITELIST_PATH, 'utf8')).entries ?? [] } catch { return [] }
}

function isWhitelisted(wl: WhiteEntry[], issue: Issue): boolean {
  const label = issue.label.toLowerCase()
  return wl.some((e) =>
    e.route === issue.route && e.check === issue.check && label.includes(e.label.toLowerCase()),
  )
}

/** Carga la ruta con un tema concreto ya aplicado (localStorage + recarga). */
async function gotoTheme(page: Page, url: string, theme: string): Promise<void> {
  await page.evaluate((t) => localStorage.setItem('althea:theme', t), theme)
  await page.goto(url)
  await page.waitForLoadState('load')
  await page.waitForTimeout(700) // render + hidratación + splash móvil
  const resolved = await page.evaluate(() => document.documentElement.dataset.themeResolved)
  expect(resolved, `tema resuelto debe ser ${theme}`).toBe(theme)
}

/** Cambia de tema en la ruta actual (recarga para sincronizar React + CSS). */
async function switchTheme(page: Page, theme: string): Promise<void> {
  await page.evaluate((t) => localStorage.setItem('althea:theme', t), theme)
  await page.reload({ waitUntil: 'load' })
  await page.waitForTimeout(700)
  const resolved = await page.evaluate(() => document.documentElement.dataset.themeResolved)
  expect(resolved, `tema resuelto debe ser ${theme}`).toBe(theme)
}

/**
 * Medición en página. Autocontenida (se serializa al navegador).
 * El tema ya viene aplicado por recarga; aquí solo se mide.
 */
function auditInPage(): Array<{ check: Check; label: string; detail: string }> {
  // 0) Determinismo: sin transiciones ni scroll suave.
  if (!document.getElementById('audit-no-anim')) {
    const s = document.createElement('style')
    s.id = 'audit-no-anim'
    s.textContent =
      '*,*::before,*::after{transition:none!important;animation-duration:0s!important;' +
      'animation-delay:0s!important;scroll-behavior:auto!important}'
    document.head.appendChild(s)
  }

  const vw = window.innerWidth
  const vh = window.innerHeight
  const out: Array<{ check: Check; label: string; detail: string }> = []

  const norm = (s: string | null) => (s || '').trim().replace(/\s+/g, ' ').slice(0, 70)
  // Solo rgb()/rgba()/color(srgb …) — Chrome serializa color-mix() como
  // color(srgb 0-1). Otras funciones (oklab, oklch…) se ignoran para no
  // inventar falsos positivos con números que no son 0-255.
  const parse = (c: string) => {
    const srgb = /^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)/i.exec(c)
    if (srgb) {
      return { r: +srgb[1] * 255, g: +srgb[2] * 255, b: +srgb[3] * 255, a: srgb[4] !== undefined ? +srgb[4] : 1 }
    }
    if (!/^rgba?\(/i.test(c)) { return null }
    const m = c.match(/[\d.]+/g)
    if (!m || m.length < 3) { return null }
    return { r: +m[0], g: +m[1], b: +m[2], a: m.length > 3 ? +m[3] : 1 }
  }
  const lum = (c: number[]) => {
    const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2])
  }
  const ratio = (a: number[], b: number[]) => {
    const l1 = lum(a), l2 = lum(b)
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
  }
  const blend = (fg: number[], a: number, bg: number[]) =>
    [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a))

  // Primer fondo opaco (o imagen → 'IMG') desde los ancestros, sin el propio elemento.
  const bgBehind = (el: Element): number[] | 'IMG' => {
    let e: Element | null = el.parentElement
    while (e) {
      const cs = getComputedStyle(e)
      if (cs.backgroundImage && cs.backgroundImage !== 'none') { return 'IMG' }
      const p = parse(cs.backgroundColor)
      if (p && p.a > 0.95) { return [p.r, p.g, p.b] }
      e = e.parentElement
    }
    return [255, 255, 255]
  }

  // Hit-test en 3 puntos del elemento. `el` o un descendiente/antepasado
  // directo debe ser el elemento alcanzado.
  const hitsAt = (el: Element, r: DOMRect): boolean => {
    const pts: Array<[number, number]> = [
      [r.left + r.width / 2, r.top + r.height / 2],
      [r.left + r.width * 0.3, r.top + r.height * 0.3],
      [r.right - r.width * 0.3, r.bottom - r.height * 0.3],
    ]
    for (const [x, y] of pts) {
      if (x < 1 || y < 1 || x >= vw - 1 || y >= vh - 1) { continue }
      const hit = document.elementFromPoint(x, y)
      if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) { continue }
      return true
    }
    return false
  }

  // Scrollers del elemento: documento + ancestros con scroll propio.
  const scrollersOf = (el: Element): Element[] => {
    const list: Element[] = [document.scrollingElement as Element]
    let e: Element | null = el.parentElement
    while (e && e !== document.body) {
      const cs = getComputedStyle(e)
      if (/(auto|scroll)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 4) { list.push(e) }
      e = e.parentElement
    }
    return list
  }

  // ¿Es alcanzable en ALGUNA posición de scroll? Prueba la posición actual
  // (scrollIntoView center) y luego offsets ±140/±280 en cada scroller.
  const reachable = (el: Element): boolean => {
    try { el.scrollIntoView({ block: 'center' }) } catch { /* noop */ }
    let r = el.getBoundingClientRect()
    if (hitsAt(el, r)) { return true }
    const scrollers = scrollersOf(el)
    for (const delta of [-140, 140, -280, 280]) {
      for (const sc of scrollers) {
        const prev = sc.scrollTop
        sc.scrollTop = prev + delta
        r = el.getBoundingClientRect()
        if (hitsAt(el, r)) { return true }
        sc.scrollTop = prev // restaurar antes del siguiente intento
      }
    }
    return false
  }

  const SEL = 'button, a[href], input:not([type=hidden]), select, textarea, ' +
    '[role=button], [role=tab], [role=checkbox], [role=switch], [role=radio], ' +
    '[role=menuitem], [role=option], summary'

  for (const el of Array.from(document.querySelectorAll(SEL))) {
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) { continue }
    if (el.closest('[aria-hidden="true"]')) { continue }
    try { el.scrollIntoView({ block: 'center' }) } catch { /* noop */ }
    const r = el.getBoundingClientRect()
    if (r.width < 1 || r.height < 1) { continue }
    const inVp = r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw
    if (!inVp) { continue }
    const label = norm(
      el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || el.id || el.tagName,
    )

    // 1) Tamaño táctil (los enlaces en línea de texto quedan exentos: WCAG 2.5.8).
    if (cs.display !== 'inline' && Math.min(r.width, r.height) < 44) {
      out.push({
        check: 'size', label,
        detail: `${Math.round(r.width)}x${Math.round(r.height)}px <${el.tagName.toLowerCase()}> ${norm(el.className).slice(0, 60)}`,
      })
    }

    // 2) Recorte horizontal.
    if (r.left < -1 || r.right > vw + 1) {
      out.push({ check: 'clipped', label, detail: `left=${Math.round(r.left)} right=${Math.round(r.right)} vw=${vw}` })
    }

    // 3) Obstrucción: inalcanzable en TODA posición de scroll.
    if (cs.pointerEvents !== 'none' && !reachable(el)) {
      out.push({ check: 'covered', label, detail: 'inalcanzable en cualquier offset de scroll' })
    }

    // 4) Contraste con opacidad compuesta. En icon-only el color visible es
    //    el del <svg> (p.ej. ThemeToggle pinta el icono, no el botón).
    const text = (el.textContent || '').trim()
    const colorEl = (!text && el.querySelector('svg')) ? el.querySelector('svg') : el
    const colorCs = colorEl ? getComputedStyle(colorEl) : cs
    const role = el.getAttribute('role') || ''
    const isTexty =
      ['BUTTON', 'A', 'LABEL'].includes(el.tagName) ||
      ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) ||
      ['tab', 'button', 'checkbox', 'switch', 'menuitem', 'option', 'radio'].includes(role)
    if (isTexty) {
      const opacity = Number(cs.opacity)
      const behind = bgBehind(el)
      if (behind !== 'IMG') {
        let ownP = (cs.backgroundColor && cs.backgroundColor !== 'transparent')
          ? parse(cs.backgroundColor) : null
        if (cs.backgroundImage && cs.backgroundImage !== 'none') {
          // Gradiente propio (p. ej. bg-gradient-to-r): usar el primer
          // color de parada; si no es legible, saltar (no inventamos fondo).
          const gm = /rgba?\([^)]*\)/.exec(cs.backgroundImage)
          if (!gm) { continue }
          ownP = parse(gm[0])
          if (!ownP) { continue }
        }
        const own = ownP && ownP.a > 0 ? [ownP.r, ownP.g, ownP.b] : null
        const ownA = ownP ? ownP.a : 0
        const base = own ? blend(own, ownA, behind) : behind
        const fgP = parse(colorCs.color)
        const checkText = (fgRaw: number[], fgA: number, need: number, what: string) => {
          const inner = blend(fgRaw, fgA, base)
          const visFg = blend(inner, opacity, behind)
          const visBg = blend(base, opacity, behind)
          const rr = ratio(visFg, visBg)
          if (rr < need) {
            out.push({
              check: 'contrast',
              label,
              detail: `${what} ${rr.toFixed(2)}:1 < ${need}:1 (op=${opacity}, fg=${visFg.map(Math.round).join(',')}, bg=${visBg.map(Math.round).join(',')}) <${el.tagName.toLowerCase()}.${norm(el.className).slice(0, 40)}>`,
            })
          }
        }
        if (fgP && fgP.a > 0.05) {
          const size = parseFloat(cs.fontSize)
          const weight = parseInt(cs.fontWeight) || 400
          const large = size >= 24 || (weight >= 700 && size >= 18.66)
          checkText([fgP.r, fgP.g, fgP.b], fgP.a, large ? 3 : 4.5, 'texto')
        }
        if (['INPUT', 'TEXTAREA'].includes(el.tagName)) {
          try {
            const ph = parse(getComputedStyle(el, '::placeholder').color)
            if (ph && ph.a > 0.05) {
              const size = parseFloat(cs.fontSize)
              checkText([ph.r, ph.g, ph.b], ph.a, size >= 24 ? 3 : 4.5, 'placeholder')
            }
          } catch { /* noop */ }
        }
      }
    }
  }
  return out
}

async function auditRoute(page: Page, route: string): Promise<Issue[]> {
  const found = await page.evaluate(auditInPage)
  return found.map((f) => ({ ...f, route }))
}

test.describe('Spec 011 — controles visibles, legibles y accesibles', () => {
  test.setTimeout(180_000)
  const wl = loadWhitelist()

  for (const route of ROUTES) {
    test(`auditoría de controles — ${route.name} (${route.path})`, async ({ page }) => {
      await seedBase(page)
      await gotoTheme(page, route.path, 'light')

      const issues: Issue[] = []
      for (const theme of THEMES) {
        if (theme !== 'light') { await switchTheme(page, theme) }
        for (const vp of VIEWPORTS) {
          await page.setViewportSize({ width: vp.width, height: vp.height })
          await page.waitForTimeout(150) // reflow tras resize
          issues.push(...(await auditRoute(page, route.path)).map((i) => ({
            ...i,
            detail: `[${vp.name}/${theme}] ${i.detail}`,
          })))
        }
      }

      const unexpected = issues.filter((i) => !isWhitelisted(wl, i))
      // Evidencia completa (con whitelist aplicado) para el informe de cierre T10.
      try {
        fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true })
        const prev = fs.existsSync(REPORT_PATH) ? JSON.parse(fs.readFileSync(REPORT_PATH, 'utf8')) : {}
        prev[route.path] = { total: issues.length, whitelisted: issues.length - unexpected.length, unexpected }
        fs.writeFileSync(REPORT_PATH, JSON.stringify(prev, null, 2))
      } catch { /* la evidencia es best-effort */ }

      expect(unexpected, `Hallazgos sin whitelist en ${route.path}`).toEqual([])
    })
  }

  test('escenario teclado: input enfocado y su acción siguen accesibles', async ({ page }) => {
    await seedBase(page)
    await gotoTheme(page, '/', 'light')
    await page.setViewportSize({ width: 390, height: 844 })

    // El splash móvil monta un <video> fijo: esperar a que termine.
    await page.waitForSelector('video', { state: 'hidden', timeout: 15_000 }).catch(() => { /* sin splash */ })

    const input = page.locator('input[inputmode="numeric"], input[type="number"]').first()
    await expect(input).toBeVisible()
    await input.focus()

    // Simula el teclado: el viewport útil se reduce ~50%.
    await page.setViewportSize({ width: 390, height: 420 })
    await page.waitForTimeout(200)
    await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null
      el?.scrollIntoView({ block: 'center' })
    })

    const result = await page.evaluate(() => {
      const vw = window.innerWidth, vh = window.innerHeight
      const active = document.activeElement as HTMLElement
      const ar = active.getBoundingClientRect()
      const inputOk = ar.top >= 0 && ar.bottom <= vh && ar.left >= 0 && ar.right <= vw
      const btn = Array.from(document.querySelectorAll('button')).find((b) =>
        /registrar mililitros/i.test(b.getAttribute('aria-label') || b.textContent || ''),
      )
      let btnOk = false
      let btnDetail = 'botón de acción no encontrado'
      if (btn) {
        // Alcanzable en alguna posición de scroll (como en la auditoría).
        const hits = () => {
          const br = btn.getBoundingClientRect()
          const inVp = br.top >= 0 && br.bottom <= vh && br.left >= 0 && br.right <= vw
          if (!inVp) { return false }
          const cx = br.left + br.width / 2, cy = br.top + br.height / 2
          const hit = document.elementFromPoint(cx, cy)
          return !!hit && (hit === btn || btn.contains(hit) || hit.contains(btn))
        }
        btn.scrollIntoView({ block: 'center' })
        btnOk = hits()
        if (!btnOk) {
          // Scroll en el scroller real del elemento (no solo window: la app
          // puede scrollear en un contenedor).
          const scrollers: Element[] = [document.scrollingElement as Element]
          let p: Element | null = btn.parentElement
          while (p && p !== document.body) {
            const s = getComputedStyle(p)
            if (/(auto|scroll)/.test(s.overflowY) && p.scrollHeight > p.clientHeight + 4) { scrollers.push(p) }
            p = p.parentElement
          }
          outer: for (const d of [-140, 140, -280, 280]) {
            for (const sc of scrollers) {
              const prev = sc.scrollTop
              sc.scrollTop = prev + d
              if (hits()) { btnOk = true; break outer }
              sc.scrollTop = prev
            }
          }
        }
        const br = btn.getBoundingClientRect()
        btnDetail = `top=${Math.round(br.top)} bottom=${Math.round(br.bottom)} vh=${vh}`
      }
      return { inputOk, btnOk, btnDetail, vh }
    })

    expect(result.inputOk, 'input enfocado visible con viewport de teclado').toBe(true)
    expect(result.btnOk, `acción junto al input accesible (${result.btnDetail})`).toBe(true)
  })

  test('modal en pantalla chica: acciones alcanzables y contenido con scroll', async ({ page }) => {
    await seedBase(page)
    await gotoTheme(page, '/mas', 'light')
    await page.setViewportSize({ width: 320, height: 568 })
    await page.waitForSelector('video', { state: 'hidden', timeout: 15_000 }).catch(() => { /* sin splash */ })

    await page.getByRole('button', { name: /notificaciones y recordatorios/i }).click()
    const dialog = page.locator('[aria-modal="true"]').first()
    await expect(dialog).toBeVisible()

    const result = await dialog.evaluate((d) => {
      const vw = window.innerWidth, vh = window.innerHeight
      const r = d.getBoundingClientRect()
      const fits = r.top >= 0 && r.bottom <= vh + 1 && r.left >= 0 && r.right <= vw + 1
      const cs = getComputedStyle(d)
      const scrollable = d.scrollHeight <= d.clientHeight + 2 ||
        ['auto', 'scroll'].includes(cs.overflowY)

      // Cada control debe ser alcanzable en ALGUNA posición de scroll; los
      // scrollers se buscan hacia ARRIBA desde el propio control (el cuerpo
      // del modal es descendiente del diálogo: empezar en el diálogo los
      // perdía).
      const controls = Array.from(d.querySelectorAll<HTMLElement>(
        'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=switch], [role=checkbox]',
      )).filter((el) => {
        const s = getComputedStyle(el)
        return s.display !== 'none' && s.visibility !== 'hidden' && !el.closest('[aria-hidden="true"]')
      })
      const unreachable: string[] = []
      for (const el of controls) {
        const scrollers: Element[] = []
        let e: Element | null = el.parentElement
        while (e) {
          const s = getComputedStyle(e)
          if (/(auto|scroll)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 4) { scrollers.push(e) }
          e = e.parentElement
        }
        const blocker = (): string => {
          const b = el.getBoundingClientRect()
          const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)
          return hit ? `${hit.tagName}.${(hit.className || '').toString().slice(0, 40)}` : 'fuera de pantalla'
        }
        const hits = () => {
          const b = el.getBoundingClientRect()
          if (b.width < 1 || b.height < 1) { return true }
          const inVp = b.top >= 0 && b.bottom <= vh && b.left >= 0 && b.right <= vw
          if (!inVp) { return false }
          const cx = b.left + b.width / 2, cy = b.top + b.height / 2
          const hit = document.elementFromPoint(cx, cy)
          return !!hit && (hit === el || el.contains(hit) || hit.contains(el))
        }
        let ok = false
        try { el.scrollIntoView({ block: 'center' }); ok = hits() } catch { /* noop */ }
        if (!ok) {
          outer: for (const sc of scrollers) {
            for (const delta of [-120, 120, -240, 240]) {
              const prev = sc.scrollTop
              sc.scrollTop = prev + delta
              if (hits()) { ok = true; break outer }
              sc.scrollTop = prev
            }
          }
        }
        if (!ok) {
          unreachable.push(
            `${(el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 40)} ← ${blocker()}`,
          )
        }
      }
      return { fits, scrollable, total: controls.length, unreachable }
    })

    expect(result.fits, 'el modal cabe en el viewport 320x568').toBe(true)
    expect(result.scrollable, 'el contenido del modal puede hacer scroll si desborda').toBe(true)
    expect(result.unreachable, 'controles del modal fuera de alcance').toEqual([])
  })
})
