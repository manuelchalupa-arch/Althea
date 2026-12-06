# PowerShell — staging seletivo Spec-006. NÃO `git add -A`. NÃO toca owner-WIP. NÃO Rutina.a11y.
cd C:\Users\manue\OneDrive\Escritorio\Nico\train-pwa
$files = @(
  'package.json','package-lock.json','playwright.emulator.config.ts',
  'src/App.tsx','src/components/AppRecoveryScreen.tsx','src/components/sync/LogoutSyncBlockedModal.tsx',
  'src/pages/Perfil.tsx',
  'src/services/sync/opQueue.ts','src/services/sync/engine.ts','src/services/sync/syncTables.ts',
  'src/services/sync/protectedLogout.ts','src/services/sync/protectedLogout.test.ts',
  'src/services/sync/sync.test.ts',
  'src/services/firebase/sync.ts','src/services/firebase/auth.ts','src/services/firebase/backupManifest.ts',
  'src/services/firebase/bootstrapUserBackup.ts','src/services/firebase/waitForFirestoreServerAck.ts',
  'src/services/firebase/waitForFirestoreServerAck.test.ts','src/services/firebase/firestoreOps.ts',
  'src/services/firebase/isolation.test.ts','src/services/firebase/sync.borrados.test.ts',
  'src/services/storage/db.ts','src/services/storage/diaryStore.ts',
  'src/services/recovery/recoveryService.ts','src/services/training/sessionStore.ts',
  'src/services/activity/activityService.ts',
  'src/services/crossfit/cfStore.ts','src/services/crossfit/cfStore.test.ts','src/services/crossfit/groups/resultMirrorPersistence.test.ts',
  'tests/e2e-infra/run-e2e.mjs','tests/e2e-infra/remoteInventory.ts','tests/e2e-infra/e2e-recovery-infra.spec.ts',
  '.specify/specs/006-proteccion-datos-modalidades/'
)
$files | ForEach-Object { if (Test-Path $_) { git add -- $_ } }
Write-Output "=== staged ==="; git diff --cached --name-only | Select-Object -First 60
