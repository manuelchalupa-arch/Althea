import { defineConfig, devices } from '@playwright/test';

const EMULATOR_ENV = {
  VITE_FIREBASE_EMULATOR: '1',
  VITE_FIREBASE_PROJECT_ID: 'demo-althea',
  VITE_FIREBASE_API_KEY: 'demo-api-key',
  VITE_FIREBASE_AUTH_DOMAIN: 'demo-althea.firebaseapp.com',
  VITE_FIREBASE_STORAGE_BUCKET: 'demo-althea.appspot.com',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '123456789',
  VITE_FIREBASE_APP_ID: '1:123456789:web:demo',
};

export default defineConfig({
  testDir: './tests',
  testMatch: [
    'e2e-recovery-infra.spec.ts',
    'grupos-programacion-emulator.spec.ts',
    'grupos-resultados-emulator.spec.ts',
    'etapa4a-coentrenadores-emulator.spec.ts',
  ],
  timeout: 120000,
  retries: 0,
  use: { baseURL: 'http://127.0.0.1:5174', screenshot: 'off', trace: 'off' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npx vite --host 127.0.0.1 --port 5174',
    port: 5174,
    timeout: 60000,
    reuseExistingServer: false,
    env: EMULATOR_ENV,
  },
});
