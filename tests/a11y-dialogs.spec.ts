import { expect, test } from '@playwright/test';
import { seedBase } from './helpers/seed';

test.use({ viewport: { width: 390, height: 844 } });

async function seedMeasurement(page: import('@playwright/test').Page) {
  await page.evaluate(async () => {
    const open = () =>
      new Promise<IDBDatabase>((res, rej) => {
        const r = indexedDB.open('trainPWA');
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
    const idb = await open();
    await new Promise<void>((res, rej) => {
      const tx = idb.transaction(['bodyMeasurements'], 'readwrite');
      const d = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const today = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      tx.objectStore('bodyMeasurements').put({
        id: 'qa-body-1',
        localDate: today,
        weightKg: 80,
        createdAt: new Date().toISOString(),
      });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
    idb.close();
  });
}

test('pilot: TimePicker touch, teclado, foco y cierre', async ({ page }) => {
  await seedBase(page);
  await page.goto('/perfil');
  await page.waitForLoadState('load');
  await page
    .getByRole('button', { name: /Entrenamiento/ })
    .first()
    .click();

  const trigger = page.getByRole('button', { name: 'Horario habitual de entrenamiento' });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Horario habitual de entrenamiento' });
  await expect(dialog).toBeVisible();
  await expect(page.getByRole('button', { name: 'Aumentar hora' })).toBeFocused();
  await page.screenshot({ path: 'ux-shots/pilot/time-picker-open.png', fullPage: true });

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(dialog).toBeHidden();
});

test('pilot: ModifyModal foco inicial, Escape y devolución del foco', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await seedBase(page, { session: true });
  await page.goto('/entrenar');
  await page.waitForLoadState('load');
  await page.getByRole('button', { name: 'Más opciones de la sesión' }).click();

  const modify = page.getByRole('button', { name: 'Modificar' });
  await modify.click();
  const dialog = page.getByRole('dialog', { name: 'Modificar ejercicio' });
  await expect(dialog).toBeVisible();
  await expect(page.getByRole('spinbutton', { name: /Peso/i })).toBeFocused();
  await page.screenshot({ path: 'ux-shots/pilot/modify-modal-open.png', fullPage: true });

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(modify).toBeFocused();
});

test('pilot: tarjeta siguiente con Enter navega', async ({ page }) => {
  await seedBase(page, { session: true });
  await page.goto('/entrenar');
  await page.waitForLoadState('load');
  await page.getByRole('button', { name: 'Más opciones de la sesión' }).click();

  const card = page.getByRole('button', { name: /SIGUIENTE · EJERCICIO 2/ });
  await expect(card).toBeVisible();
  await card.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: /Remo con barra/ })).toBeVisible();
});

test('pilot: chip de hora con Enter quita solo esa hora', async ({ page }) => {
  await seedBase(page);
  await page.goto('/perfil');
  await page.waitForLoadState('load');
  await page.getByRole('button', { name: /Notificaciones/ }).click();

  const remove = page.getByRole('button', { name: 'Quitar 10:00' });
  await expect(remove).toBeVisible();
  await remove.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Quitar 10:00' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Quitar 12:00' })).toBeVisible();
});

test('part B: overlay + DatePicker anidado, Escape por capas y foco', async ({ page }) => {
  await seedBase(page);
  await seedMeasurement(page);
  await page.goto('/progreso');
  await page.waitForLoadState('load');

  const openReport = page.getByRole('button', { name: /Generar informe descargable/ }).first();
  await openReport.click();
  const overlay = page.getByRole('dialog', { name: 'Generar informe' });
  await expect(overlay).toBeVisible();
  await page.screenshot({ path: 'ux-shots/pilot/report-overlay-open.png', fullPage: true });

  await page.getByTestId('report-period-custom').click();
  const dateTrigger = page.getByRole('button', { name: 'Desde' });
  await dateTrigger.click();
  const dateDialog = page.getByRole('dialog', { name: 'Desde' });
  await expect(dateDialog).toBeVisible();
  await page.screenshot({ path: 'ux-shots/pilot/report-datepicker-open.png', fullPage: true });

  await page.keyboard.press('Escape');
  await expect(dateDialog).toBeHidden();
  await expect(overlay).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(overlay).toBeHidden();
  await expect(openReport).toBeFocused();
});

test('part B: Biblioteca detalle, Tab/Shift+Tab y foco', async ({ page }) => {
  await seedBase(page);
  await page.route('**/api/**', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        count: 1,
        exercises: [
          {
            id: 'pectorals/barbell-bench-press',
            name: 'Press de banca con barra',
            muscle: 'pectorals',
            bodyPart: 'chest',
            equipment: 'barbell',
            category: 'strength',
            secondaryMuscles: [],
            instructions: ['Bajá la barra al pecho'],
            file: '',
            gifUrl: 'https://example.com/bench.gif',
          },
        ],
      }),
    });
  });
  await page.goto('/biblioteca');
  await page.waitForLoadState('load');

  const card = page.getByRole('button', { name: /Ver detalle de Press de banca con barra/ });
  await expect(card).toBeVisible();
  await card.click();
  const dialog = page.getByRole('dialog', { name: 'Press de banca con barra' });
  await expect(dialog).toBeVisible();
  await page.screenshot({ path: 'ux-shots/etapa4e/biblioteca-detail-open.png', fullPage: true });

  const inside = async (el: import('@playwright/test').Locator) =>
    el.evaluate((node: Element) => node.contains(document.activeElement));
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press(i % 2 === 0 ? 'Tab' : 'Shift+Tab');
    if (!(await inside(dialog))) {
      throw new Error('foco fuera del dialogo');
    }
  }

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(card).toBeFocused();
});

test('part B: BibliotecaCustomForm, Tab/Shift+Tab, foco y captura', async ({ page }) => {
  await seedBase(page);
  await page.route('**/api/**', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ count: 0, exercises: [] }),
    });
  });
  await page.goto('/biblioteca');
  await page.waitForLoadState('load');

  const openBtn = page.getByRole('button', { name: 'Agregar ejercicio' });
  await expect(openBtn).toBeVisible();
  await openBtn.click();
  const dialog = page.getByRole('dialog', { name: 'Agregar ejercicio' });
  await expect(dialog).toBeVisible();
  await page.screenshot({ path: 'ux-shots/etapa4e/biblioteca-form-open.png', fullPage: true });

  const inside = async (el: import('@playwright/test').Locator) =>
    el.evaluate((node: Element) => node.contains(document.activeElement));
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press(i % 2 === 0 ? 'Tab' : 'Shift+Tab');
    if (!(await inside(dialog))) {
      throw new Error('foco fuera del dialogo');
    }
  }

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('part B: InstallAppButton help dialog foco y cierre', async ({ page }) => {
  await seedBase(page);
  await page.goto('/mas');
  await page.waitForLoadState('load');

  const installBtn = page.getByRole('button', { name: 'Instalar aplicación' });
  await expect(installBtn).toBeVisible();
  await installBtn.click();
  const dialog = page.getByRole('dialog', { name: 'Cómo instalar la aplicación' });
  await expect(dialog).toBeVisible();
  await page.screenshot({ path: 'ux-shots/etapa4e/install-help-open.png', fullPage: true });

  const inside = async (el: import('@playwright/test').Locator) =>
    el.evaluate((node: Element) => node.contains(document.activeElement));
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press(i % 2 === 0 ? 'Tab' : 'Shift+Tab');
    if (!(await inside(dialog))) {
      throw new Error('foco fuera del dialogo');
    }
  }

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(installBtn).toBeFocused();
});

test('part B: Calendario detalle, Tab/Shift+Tab y foco', async ({ page }) => {
  await seedBase(page);
  await page.goto('/calendario');
  await page.waitForLoadState('load');

  const d = new Date();
  const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dayBtn = page.getByRole('button', { name: key });
  await expect(dayBtn).toBeVisible();
  await dayBtn.click();
  const dialog = page.getByRole('dialog', { name: key });
  await expect(dialog).toBeVisible();
  await page.screenshot({ path: 'ux-shots/etapa4e/calendario-detail-open.png', fullPage: true });

  const inside = async (el: import('@playwright/test').Locator) =>
    el.evaluate((node: Element) => node.contains(document.activeElement));
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press(i % 2 === 0 ? 'Tab' : 'Shift+Tab');
    if (!(await inside(dialog))) {
      throw new Error('foco fuera del dialogo');
    }
  }

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('part B: Inicio popover semana, Tab/Shift+Tab y foco', async ({ page }) => {
  await seedBase(page);
  await page.goto('/');
  await page.waitForLoadState('load');

  const weekBtn = page.getByRole('button', { name: 'Ver la semana' });
  await expect(weekBtn).toBeVisible();
  await weekBtn.click();
  const dialog = page.getByRole('dialog', { name: 'Vista semanal' });
  await expect(dialog).toBeVisible();
  await page.screenshot({
    path: 'ux-shots/etapa4e/inicio-popover-semana-open.png',
    fullPage: true,
  });

  const inside = async (el: import('@playwright/test').Locator) =>
    el.evaluate((node: Element) => node.contains(document.activeElement));
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press(i % 2 === 0 ? 'Tab' : 'Shift+Tab');
    if (!(await inside(dialog))) {
      throw new Error('foco fuera del dialogo');
    }
  }

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(weekBtn).toBeFocused();
});
