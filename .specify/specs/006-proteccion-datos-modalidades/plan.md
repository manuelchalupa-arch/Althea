# Plan técnico 006

## Estado verificado

Ver `spec.md`, `audit.md`. Base sólida existente; **P0-D era la laguna clara → se implementa**; resto = plan + tasks.

## Conflictos a resolver (decidir con el usuario / emendar constitución)

1. **P3 vs trabajo previo**: pedido más nuevo pide bloqueo durante descanso + edición solo de parámetros de la siguiente serie; trabajo commiteado esta sesión hace panel inline no modal + tabla editable. **No tocar `RestTimerOverlay`/`Entrenar` sin confirmar.**
2. **Constitución II (datos sensibles sin salir sin consentimiento) vs P0 (backup completo Firebase)**: la instrucción del usuario prevalece; **emendar constitución**; registrar.
3. **Constitución I (nunca re-envío total de DB) vs `syncAll` full re-upload**: mantener **cola (`syncQueue`+`syncDeletes`) como principal**; usar `syncAll` como verificación/recuperación/protected-logout; **emendar** redacción.
4. **No commit/push/deploy**: la instrucción de esta tarea **revoca** la previa de commit+push+CI. **Todo local.**
5. **P4 auth**: `authDomain`, dominios autorizados, proveedores, linking, Cloudflare proxy → **config externa NO verificable**; no reapuntar `authDomain` sin infra; documentar.

## Arquitectura objetivo (reutilizar; no duplicar)

- Dexie sigue fuente local. Sync por cola existente (`opQueue`+`engine`+`firestoreRemote`) + `syncAll`.
- Añadir trigger ligero post-modificación (debounce) que drene `processQueue`; añadir drenado en el `setInterval(60000)`; aislar `autoRestore` throttle del drenado de cola (drenar SIEMPRE que online; `syncAll` con throttle).
- `syncAll` aditivo: `downloadFailed`, `routinesSynced`, rutinas→`uploadFailed`.
- `protectedLogout` (nuevo pequeño módulo) reutiliza `processQueue`+`syncAll`+`pendingCount`.
- Modalidad por ejercicio + por serie (aditivo).
- Cronómetro de serie nuevo pequeño módulo + overlay (reutilizar patrón `restTimerState` con timestamps; Wake Lock reutilizable).
- P3 bloqueo accesible reutilizando lo existente.
- `birthDate` + `calcularAge`.
- PWA `navigator.storage.persist()`, `pagehide` best-effort, guardia historial en raíz.

## Prioridad 0 implementación en este paso (P0-D) + corrección `syncAll`

(ver `spec.md` / código). No nuevas dependencias. No toca P3 ni auth ni onboarding. `signOut` solo tras verificación. `firebaseReady=false`→conservar. Borrado de cuenta separado.

## Firestore: límites reales (honestidad)

- Firestore web SDK (caché persistente): `await setDoc/batch.commit` **no garantiza ack de servidor**; `getDocs` puede ser de caché. Requisito P0 "verificar que Firebase confirmó" → **no se puede probar 100% con transporte actual**. Mitigación implementada: `navigator.onLine` + sin `uploadFailed`/`downloadFailed` + sin ops + no `failed`.
- **Mejora recomendada (no en este paso):** verificación read-back `getDocFromServer`/`getDocsFromServer` en `syncBeforeLogout` y/o `waitForPendingWrites(firebaseDb())` (Firestore expone `waitForPendingWrites`). Investigar y añadir si la versión soporta. **No afirmar implementado.**
- **No inventar sync exitosa si Firebase no confirmó**; no ocultar errores. Offline→no completar. P0-D no cierra sin `ok`.

## Configuración externa necesaria (NO verificable aquí; NO afirmar configurada)

**Firebase Console:**

- `authDomain` + **Authorized domains** incl. `altheafit.pages.dev`; proveedores **Email/Password** + **Google** habilitados; **redirect URIs**; consent screen.
- Provider linking policy; **no auto-merge** cuentas mismo correo.
- **Firestore Rules** permitan `users/{uid}/{table}` lectura/escritura por dueño; **deny** tombstone malicioso; `accountStatus` control; **no** permitir leer `users/{otro}`. Revisar `firestore.rules`.
- Si se usa proxy Cloudflare para auth (P4): `authDomain` propio + **Cloudflare Pages/Workers rewrites** `/__/auth/*`→Firebase `authDomain`; third-party storage; verificar.
- Cuotas/índices.
  **Cloudflare Pages:** SPA fallback; rewrites proxy si aplica; no es hospedaje Firebase. **No se modifica infra aquí.**

## Orden sugerido (tasks.md) — no implementado salvo P0-D + `syncAll`

1. P0-A clasificación + cerrar gaps de tablas + `navigator.storage.persist`.
2. P0-B sync tras modificación + sin falso "completado" + triggers.
3. P0-C restauración verificada + estado recuperación + reintento + gate.
4. **P0-D protected logout. (HECHO este paso.)**
5. P0-E cuentas + wipe verificado (revisar/endurecer).
6. P1 modalidades + migración + Jumping Jacks + IA.
7. P2 cronómetro + destellos + reduced-motion + Wake Lock + no `setInterval++`.
8. P3 bloqueo accesible (tras confirmar conflicto).
9. P4 auth review + provider linking + no reload (verificar contra código actual).
10. P5 onboarding físicos + `birthDate` + edad + medición inicial + migración.
11. P6 PWA guardia historial + root safe.
12. Tests 1..23 + calidad + informe.

## Migraciones

Aditivas (data-model.md). No romper rest-timer commiteado. No tocar legacy `sessions/setLogs`. No destruir `syncQueue`/`syncDeletes`.

## Constitución

Emendar I y II (propuesta), no romper III/IV/V.
