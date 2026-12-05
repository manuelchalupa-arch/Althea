# Revisão Spec 006 — instrução detalhada de continuação ("implementação definitiva")

> Esta camada de requisitos **supersede e detalha** `spec.md`. Proprietário autorizou implementação completa; decisões já fechadas não se reabrem. **Nada commiteado/pusheado/deployado. Nada em produção. Nenhum dado apagado. Nenhum teste desativado.**

## Registro de estado (antes de tocar nada; verificado)

- **Rama:** `main`. **HEAD:** `7554718` (= `origin/main`, synced). Nada staged. Sem branch change/reset/rebase/checkout destrutivo.
- `git status --short`: modificados `src/pages/Perfil.tsx`, `src/pages/Entrenar.tsx`, `src/services/firebase/sync.ts`, `src/services/firebase/auth.ts`, `src/pages/Onboarding.tsx`, `src/components/search/GlobalSearchDialog.tsx`, `src/services/ai/routineBuilderIA.ts`, `src/services/ai/unifiedPipeline.ts`, `src/services/crossfit/groups/resultPayload.ts`, + **não-versionados** (`.specify/specs/006-...`, `protectedLogout.*`, `LogoutSyncBlockedModal.tsx`, `waitForFirestoreServerAck.*`, WIP do usuário: docs/Sonar/a11y…). **Diff vs `origin/main`.** **Preservado tudo; só aditivo.**
- **Spec 006 existe** (`spec/plan/tasks/data-model/audit`). **Real `protectedLogout.ts`**: ver `spec.md` + implementação; `syncBeforeLogout`. `LogoutSyncBlockedModal`. `Perfil.handleLogout`. `sync.ts` `syncAll` + `downloadFailed`. `auth.signOut`.
- _(Estado prévio da etapa anterior: P0-D parcial + `syncAll` aditivo; ver `spec.md`.)_

## Conflitos (nada oculto; instrução mais nova prevalece)

1. **P3 RESOLVIDO pelo proprietário** (antes informado como conflito): durante descanso **restringir** + só permitir editar parâmetros da próxima série / 1ª do próximo. **Minha implementação commiteada anterior (panel inline sem bloqueio, `role="region"`, tabela total editável, sem scroll-lock) NÃO satisfaz o novo P3.** Precisa reorientar `RestTimerOverlay`/`Entrenar`. **Não tocado neste passe** (P0 primeiro). Fase D tasks.
2. **P0-C `syncBeforeLogout` NÃO full-resend.** Novo pedido proíbe reenvio total; `syncAll` full-resend deve virar **`bootstrapUserBackup`** (respaldo inicial verificado + manifesto) e `syncBeforeLogout` = drenar cola + `syncDeletes` + `waitForPendingWrites` + read-back `getDocsFromServer` + `complete`. **Minha `syncBeforeLogout` atual chama `syncAll`.** Adicionado `waitForFirestoreServerAck`; **rediseño pendente.**
3. **P0-B UID queue.** `syncQueue`/`syncDeletes` **sem `uid`**; `opIdFor(table,key)`; `enqueueOp(table,key)`. Novo exige `uid` + `opIdFor(uid,table,key)` + `enqueueOp(uid,table,key)` + `processQueue(uid)` + re-check auth + `pendingOps(uid)` + **Dexie v30** `legacySyncQueue`/`legacySyncDeletes` + cuarentena + sem auto-atribuir. **Pendente; não quebrar suite.**
4. **`SyncResult`** novo exige `deleteFailed` + `complete` + não `lastSyncAt` em falha + não `catch{}` silencioso. Adicionado `downloadFailed`; **resto pendente.**
5. **`firebaseReady===false`.** Antes conservava; **agora bloqueio explícito** no `handleLogout`. `signOut` propaga errores + confirma `currentUser()===null`.
6. **P0-E vs commiteado.** `sync.ts` `accountStatus==='deleted'` usa `localStorage.clear()`, `caches` clear total, `unregister` SW; novo proíbe. **Flagado; não tocado sem verificação.**
7. **P0-E/P1 'typed restore'.** `autoRestore` `Promise<void>` + `catch{}` + gate liberado. `RestoreStatus` pendente.
8. **Privacidade/constituição.** No reenvio total; no subir novas sensíveis sem consentimento; **não alterar constituição sem apresentar**; P0 autoriza respaldo completo mas **consentimento/documentação**. `audit.md`.
9. **P1-P6 + íconos v2.** Novo detalhado; **não implementado neste passe** (P0 primeiro + limite de verificação). Ver fases.
10. **Íconos (Fase específica).** Novos íconos no `Downloads` renomeados `-v2` + `manifest.webmanifest` + `index.html` + `vite.config` + verificação SW + `id`/`scope`/`start_url` + `Review app update`. Trabalho anterior usou `/icons/icon-*`; **não duplico nem altero desenho; pendente.**

## Implementado neste passe (aditivo, testado, não quebra suite)

- `src/services/firebase/waitForFirestoreServerAck.ts` (+test): `waitForPendingWrites` + online + timeout + clearTimeout; não cancela escrituras.
- `protectedLogout`: `not_configured`; **`waitForFirestoreServerAck` após drenar**; resto P0-D.
- `Perfil.handleLogout`: **`!firebaseReady`→bloqueio explícito**; `signOut` não traga + **confirma `currentUser()===null`** antes de redirecionar.
- `auth.signOut`: **propaga errores** (`!isFirebaseConfigured` return; sem `catch{}`). Chamadores já protegem.
- (anterior) `syncAll.downloadFailed`, rutinas→`uploadFailed/downloadFailed`, protected logout, modal, testes.
  **NÃO implementado neste passe:** rediseño P0-C no-resend + `bootstrapUserBackup` + `RestoreStatus` + `deleteFailed/complete`, P0-A registry, P0-B UID + migração, P0-E account audit + remover `localStorage.clear`, P1-P6, íconos v2. (`tasks.md` atualizado.)

## Verificação real

`tsc`0; `eslint`0; `build`0; `check:release` ok; `test:ci` **1917/1918** (1 falha = `Rutina.a11y.test.tsx` WIP não commiteado); novos testes P0-D(11)+ack(5). **Não** E2E Playwright/emuladores/PWA Android/CI. **Não** teste destrutivo com dados reais.

## Firebase/Cloudflare externo (não tocado, não verificável)

authorized domains, `authDomain`, providers Google+Email, redirect URIs, consent, Firestore rules `users/{uid}`, `feedback*`, `accountStatus`, tombstone; P4 proxy Cloudflare `/__/auth/*`; Pages SPA fallback; `waitForPendingWrites` servidor; **nada configurado aqui.**
