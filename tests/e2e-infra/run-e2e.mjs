import { execSync } from 'node:child_process'

// ENTREGA 1/3 — infraestrutura E2E reproduzível. SEM dados reais, SEM produção.
// Emulators Auth(9099)+Firestore(8080); app vite; VITE_FIREBASE_EMULATOR=1; demo-althea.
//
// Uso:
//   node tests/e2e-infra/run-e2e.mjs          # emulators:exec + playwright
//
// 1) iniciar emuladores  2) app a emuladores  3) playwright  4) inventário remoto  5) limpar teste

const PROJECT = 'demo-althea'

function sh(cmd) { console.log('$', cmd); execSync(cmd, { stdio: 'inherit', shell: true }) }

const env = [
  'E2E_EMULATOR=1',
  `VITE_FIREBASE_PROJECT_ID=${PROJECT}`,
  'VITE_FIREBASE_API_KEY=demo-api-key',
  `VITE_FIREBASE_AUTH_DOMAIN=${PROJECT}.firebaseapp.com`,
  'VITE_FIREBASE_STORAGE_BUCKET=demo-althea.appspot.com',
  'VITE_FIREBASE_MESSAGING_SENDER_ID=123456789',
  'VITE_FIREBASE_APP_ID=1:123456789:web:demo',
  'VITE_FIREBASE_EMULATOR=1',
  `FIREBASE_STAGING_PROJECT_ID=${PROJECT}`,
  `FIREBASE_PRODUCTION_PROJECT_ID=${PROJECT}-production`,
].join(' ')

// emulators:exec limpia o ambiente de teste; NÃO toca produção.
const playwright = `npx playwright test --config playwright.emulator.config.ts tests/e2e-infra/e2e-recovery-infra.spec.ts`
sh(`npx firebase emulators:exec --project ${PROJECT} --only firestore,auth "${env} ${playwright}"`)
