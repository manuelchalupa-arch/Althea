# Spec 006 — P0-C/P0-E/P0-F estado (implementação + verificação honesta)

> Nada commiteado/pusheado. Working tree preservado. Não se usam dados reais em testes destrutivos.

## Verificação P0-A/P0-B aceita como base (antes de continuar)

- P0-B testes UID/quarantine/migração/isolamento: `src/services/sync src/services/firebase/sync.borrados.test.ts src/services/firebase/isolation.test.ts src/services/crossfit/cfStore.test.ts src/services/crossfit/groups/resultMirrorPersistence.test.ts` → **51/51**. Não redesenhado.

## P0-C implementado (código + testes unitários)

- **`src/services/firebase/backupManifest.ts`**: `UserBackupManifest` (uid, generation, schemaVersion=30, status `initializing|uploading|complete|incomplete|failed`, startedAt/completedAt/updatedAt, totalTables/completedTables, `lastSyncAt` por UID, dirty); `BackupTableSummary` em docs separados `users/{uid}/backupManifests/{table}` (não um doc gigante); `getBackupManifest/setBackupManifest/setTableSummary/getTableSummary/verifyBackupComplete`; `RESTORE_KEY_PREFIX`.
- **`src/services/firebase/bootstrapUserBackup.ts`**: `bootstrapUserBackup(uid)`. Só corre respaldo completo quando corresponde (sem manifesto/incompleto/esquema/dirty). Reconciliar datos remotos antiguos sem apagar historial nem pisar remotos mais novos (`applyDownloadPolicy`); por tabela validar UID+id estável + subir lotes + `await` confirmação + progresso; retoma via `generation`; **`complete` só se todas as tablas próprias confirmadas**; senão `incomplete`+`dirty`. `isBackupComplete`. Reutiliza `syncAll`.
- **`sync.ts` `SyncResult`** aditivo: `deleteFailed`, `pending`, `failed`, `complete`. `deleteFailed` rastreado. **`lastSyncAt` por UID + só em sucesso completo** (não marcar com erros). (`lastSyncAt` per-UID: implementado `LAST_SYNC_KEY`... **NOTA: por-UID key** — ver pendente.) `syncDeletes(uid)`; borrados por UID + trazo só apaga após confirmar.
- **`syncBeforeLogout` NÃO usa `syncAll`**: reusa `protectedLogout.ts`+`waitForFirestoreServerAck.ts`. Sequência: UID → online → `bootstrapUserBackup`(manifesto; só se falta) → drena `processQueue(uid)` → `syncDeletes(uid)` → reintenta `processQueue` → `waitForPendingWrites` → verifica sem ops + sem sin-proprietário + sem falhas + `verifyBackupComplete`. `LogoutSyncResult.deleteFailed/backupComplete`. `not_configured`. `signOut` só se ok. **Modal fullscreen.**
- **`syncAll`/`autoRestore` sync triggers**: (P0-B) save→enqueue; online; visibilitychange; startup; **60s `setInterval` drena cola?** — _(ver pendente)_; P0-A `SYNC_TABLES`. Rutinas + `meta/routines`. `syncDeletes`.
- **Testes unitários `protectedLogout` 13/13.** P0-C service tests parciais.

## P0-E implementado (parcial)

- **`restoreUserData(uid)`** + `RestoreStatus=restored|new-account|offline|incomplete|failed`. Consulta satisfatória **ao servidor** (`getDocsFromServer`, sem caché); `new-account` só se sem dados remotos + sem manifesto + consulta ok; erro remoto → `failed`/`incomplete`, **nunca `new-account`**; descarrega + reconcilia (append-only+LWW+não pisa local mais novo); verifica manifesto + sem `downloadFailed/uploadFailed/deleteFailed`; **não apaga local; não ativa onboarding**; não duplica.
- **`localStorage.clear()` REMOVIDO** em `sync.ts` (`autoRestore` deleted/stale) + `Perfil` (conta) → limpeza **scoped `clearUserDataOnAccountDelete`(uid)**.
- **`autoRestore`** — _(PENDENTE: devolver `RestoreStatus` + `App.tsx` gate; `catch{}`; não liberar gate em falha. `restoreUserData` adicionado mas não rewireou `autoRestore`.)_
- **PENDENTE P0-E:** `App.tsx` pantalla de recuperação + retry + gate bloqueado; não `localStorage.clear` _todos_; remover caches+SW indiscriminados no caminho `accountStatus==='deleted'`; não `stale_tombstone`...

## P0-F — NÃO implementado (restante)

- Auditoria `accountWipe`,`App`,`Perfil`,`auth` reauth; conexão+confirmação+**reauth**; apagar subcoleções; remoto antes de local; `signOut`; não apagar local sem remoto confirmado; estado recuperável; só conta. **`localStorage.clear()` global removido** mas o resto pendente. **`accountStatus==='deleted'`** + caches + `unregister` preexistente flagado.

## Fase Emulator

- Infra **Java21 + firebase-tools15 + firebase.json**; `npx firebase emulators:exec --only firestore,auth`; `E2E_EMULATOR`.
- **`scripts/firestore-isolation-e2e.mjs` → PASS=33 FAIL=0.**
- **A prova crítica de 27 passos P0-C/P0-E/P0-F (conta A/B + restauração após apagar IndexedDB + no-resend + manifesto + delete) NÃO foi executada como e2e novo.** Unit tests + isolation existente. **Não substituir por unit.**

## Qualidade

`tsc`0 · `lint`0 · `build`0 · `check:release`ok · `test:ci` **1919/1920** (única falha `Rutina.a11y.test.tsx` WIP não-versionado, **não tocado nem no commit**, provado `Rutina.tsx`==origin).

## Estado

**P0-C implementado parcial+testado; P0-E parcial; P0-F não. NÃO P0 completa. NÃO commit/push.** WIP preservado.
