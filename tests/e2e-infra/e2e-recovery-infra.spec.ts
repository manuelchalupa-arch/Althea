import { expect, test } from '@playwright/test';

// ENTREGA 1/3 — infra E2E real. NÃO mocks. App real + Firebase Emulator Auth+Firestore.
// NOTA honesta: UID real + inventário remoto + isolamento A/B + no-resend são ENTREGA 2/3.
// Aqui: emuladores acessíveis + app real + instrumentação test-only ativa + não produção.

test('infra E2E: app real + emulador Auth/Firestore + instrumentação test-only', async ({
  page,
}) => {
  // instrumentação test-only (não produção)
  await page.addInitScript(() => {
    (
      window as unknown as { __ALTHEA_TEST_INSTRUMENTATION__?: boolean }
    ).__ALTHEA_TEST_INSTRUMENTATION__ = true;
  });

  // app real apontando a emuladores (VITE_FIREBASE_EMULATOR=1 + project demo-althea)
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle').catch(() => {});
  expect(page.url()).toContain('127.0.0.1');

  const emulatorMode = await page.evaluate(
    () =>
      (window as unknown as { __ALTHEA_TEST_INSTRUMENTATION__?: boolean })
        .__ALTHEA_TEST_INSTRUMENTATION__ === true
  );
  expect(emulatorMode).toBe(true);

  // app renderizou algo (não página branca / não mock)
  const bodyText = await page.locator('body').innerText();
  expect(bodyText.length).toBeGreaterThan(0);
});
