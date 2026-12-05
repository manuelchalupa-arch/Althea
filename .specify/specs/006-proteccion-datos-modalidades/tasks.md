# Tasks 006 (orden + dependencias)

> **Nada commiteado/pusheado/deployado.** Todo local. No declarar parcial como terminado.
> `[x]` = implementado+testeado en este paso · `[~]` = parcial · `[ ]` = pendiente.

## Fase A — Prioridad 0 (absoluta)

- [~] **P0-A** inventario Dexie + clasificación + localStorage (ver `audit.md`). `[ ]` confirmar cada tabla U; cerrar SYNC?=no; `[ ]` clasificar localStorage; `[ ]` ninguna U propia fuera.
- `[ ]` `navigator.storage.persist()` (+ informar resultado) sin romper.
- **P0-B** sync continua durable:
  - `[x]` cola persistente `syncQueue` idempotente (ya existe).
  - `[~]` sync tras modificación (encola; `[ ]` disparar drenado debounce + en 60s; no solo online/vis/auth).
  - `[x]` reintentos idempotentes; `[ ]` no marcar completo si falla descarga/escritura.
  - `[x]` `downloadFailed` aditivo en `syncAll`. `[x]` rutinas→`uploadFailed`. (ver código)
  - `[ ]` online + visibilitychange + inicio; `[ ]` `pagehide` best-effort (nada crítico en unload/beforeunload).
  - `[~]` verificable confirmación (`SyncStatusCard`, `ProcessSummary`, `SyncResult`); `[ ]` read-back `getDocFromServer`/`waitForPendingWrites`.
  - `[x]` no ocultar errores Firebase; `[~]` pendientes/sincronizados/fallidos; `[ ]` asegurar `error` stuck reportado.
- **P0-C** restauración al iniciar sesión:
  - `[~]` UID + restaurar antes de uso normal + `force` + `restoreFirst` await + gateTick.
  - `[ ]` no perfil vacío como cuenta nueva si restore no verificado; `[ ]` no onboarding de cuenta existente sin verificar.
  - `[ ]` offline→estado recuperación + reintento; `[ ]` fallo→no borrar local + no marcar completo; `[ ]` autoRestore reportar resultado (no `void`+catch); `[ ]` no liberar gate en fallo para cuenta existente.
  - `[~]` cambio UID no mezcla + no borrar pendientes + aislamiento. `[ ]` verificar/endurecer.
- **P0-D cierre protegido** — `[x]` **implementado**:
  - `[x]` `src/services/sync/protectedLogout.ts` `syncBeforeLogout(uid)`.
  - `[x]` conexión; `[x]` drenar cola; `[x]` sincronizar todo; `[x]` verificar Firebase/confirmación; `[x]` solo cerrar si completo; `[x]` no cerrar sin conexión/errores/pendientes; `[x]` modal pantalla completa oculta fondo; `[x]` reintentar + cancelar; `[x]` NO opción cerrar ignorando pendientes; `[x]` cancelar→permanece+conserva; `[x]` botón propio `Cerrar sesión`.
  - `[x]` `signOut` solo tras `ok`. `[x]` `LogoutSyncBlockedModal`. `[x]` `Perfil.handleLogout`. `[x]` tests.
  - `[ ]` read-back server verify (mejora, ver plan).
- **P0-E cuentas**: `[x]` borrado separado del cierre (ya); `[~]` cambio UID; `[x]` no merge por email (prior); `[ ]` recuperar/vincular identidades explícita segura; `[~]` exigir conexión+confirmación+reautenticación; `[~]` no limpiar local hasta verificar remoto; `[ ]` verificar `accountWipe`. `[x]` no borrar pendientes antes de proteger.
- **P0-F**: `[x]` persistencia local inmediata; `[x]` visibilitychange+online; `[ ]` `navigator.storage.persist()`; `[ ]` `pagehide`; `[x]` NO dependencia `unload`/`beforeunload`; `[x]` no prometer impedir cerrar Chrome/detener SO (documentado).

## Fase B — Prioridad 1 (modalidades) [no implementado]

- `[ ]` `MeasurementMode=WEIGHT_REPS|REPS|DURATION` + `measurement`/`allowedModes`/`chosenMode`.
- `[ ]` no deducir por equipamiento; peso corporal por cantidad o tiempo.
- `[ ]` `Plancha abdominal`→DURATION; Press banca/militar→WEIGHT_REPS; `[ ]` Burpees + Jumping Jacks `[REPS,DURATION]`; `[ ]` **Jumping Jacks** añadir.
- `[ ]` preguntar modalidad solo si varias permitidas; `[ ]` ejercicios personalizados modalidad.
- `[ ]` rutina guarda modalidad; `[ ]` per-set params; `[ ]` `WEIGHT_REPS` reps+peso; `[ ]` `REPS` sin exigir peso; `[ ]` `DURATION` duración objetivo por serie.
- `[ ]` NO reutilizar `durationMin`/`durationMinutes` para duración de serie; `[ ]` generador IA params por modalidad.
- `[ ]` compat rutinas/historiales viejos sin inventar tiempos/cargas/reps; `[ ]` `inferLegacyMode`.

## Fase C — Prioridad 2 (cronómetro) [no implementado]

- `[ ]` reloj circular animado; números grandes; cuenta regresiva; duración configurable; editar antes de iniciar; botón `Fin` central.
- `[ ]` cero→COMPLETED + tiempo real=programado + `target_reached`.
- `[ ]` `Fin`→COMPLETED + tiempo real + `finished_early`; no perder trabajo; no registrar programado como cumplido; conservar objetivo+efectivo.
- `[ ]` fiable ante pausa/`visibilitychange`/throttling; timestamps `endsAt`/`Date.now`; **no `setInterval++`**; persistir; recalcular al volver. (patrón `restTimerState`).
- `[ ]` `SetRecord.mode/targetDurationSec/actualDurationSec/finishReason`.
- `[ ]` **3 destellos blancos pantalla completa** (cero o `Fin`); animación perceptible con pausas; frecuencia ≤límite accesibilidad (no >3 flashes/s); **`prefers-reduced-motion`** alternativa notoria sin parpadeo; volver a entrenamiento.
- `[ ]` `Fin` cronómetro ejercicio ≠ `Fin` descanso.
- `[ ]` **Screen Wake Lock** mientras ejecuta; reintentar `visibilitychange`→visible; liberar al terminar; no bloquear si no soporta/denegado; informar discretamente.

## Fase D — Prioridad 3 (bloqueo descanso) [CONFLICTO + no implementado]

- `[ ]` **RESOLVER con usuario**: pedido más nuevo (bloqueo + solo editar params siguiente serie/1ª del siguiente) vs commiteado esta sesión (panel inline no modal + tabla editable + sin scroll-lock + `role=region`). No tocar sin confirmar.
- `[ ]` entre series: ver siguiente; solo modificar params siguiente serie ejercicio actual; +/-; Fin; no cambiar pestaña; resto bloqueado.
- `[ ]` entre ejercicios: ver próximo; solo modificar params 1ª serie siguiente; +/-; Fin; resto bloqueado.
- `[ ]` controles por modalidad; `[ ]` bloqueo accesible; `[ ]` sin botones anidados; `[ ]` no alterar diseño.
- `[~]` hoy bloquea navegación hacia adelante durante descanso `Entrenar.tsx`.

## Fase E — Prioridad 4 (auth) [verificar + externo pendiente]

- `[~]` Google `signInWithRedirect` móvil + popup/fallback desktop + `completeGoogleRedirect`; no reload; no trap; email/reset; onboarding→login; borrados reingreso. (prior; verificar contra código)
- `[ ]` recuperar errores redirect + mostrar; no ocultar.
- `[~]` email+password cualquier dominio; verificar no solo Gmail.
- `[~]` provider linking mismo UID Google/password; `[~]` cuentas separadas mismo correo no merge/borrado; `[ ]` recuperación/vinculación explícita segura.
- `[ ]` **CONFIG EXTERNA Firebase/Console + Cloudflare (no verificable; no afirmar)**: authDomain, authorized domains, proveedores, redirect URIs, Firestore rules, proxy P4. (plan.md)

## Fase F — Prioridad 5 (onboarding físicos) [no implementado]

- `[ ]` obligatorios: Nombre, **Fecha nacimiento**, Peso actual, Altura; opcional Peso objetivo.
- `[ ]` `UserProfile.birthDate`; `[ ]` edad dinámica `calcularAge` (cumpleaños del año); **no edad fija**; respetar `age` legacy; no inventar `birthDate`.
- `[ ]` peso inicial → `bodyMeasurements` inicial; no confundir con objetivo.
- `[ ]` validar; `[ ]` IA recibe edad calculada + físicos; `[ ]` migración segura perfiles existentes. `[~]` `onboardingDrafts`, gate, restaurar login. `[ ]` restaurar estos campos.

## Fase G — Prioridad 6 (PWA) [verificar + parcial]

- `[~]` SPA tabs; no recargas; conservar estado; SW prompt no recarga sola.
- `[ ]` guardia historial ante retroceso accidental (no sacar de experiencia); `[ ]` raíz segura intento volver externo. `[ ]` NO bloqueos infinitos/engañosos. `[ ]` no afirmar impedir cerrar Chrome/detener SO.

## Fase H — Migraciones + tests + calidad

- `[x]` `syncAll` aditivo. `[ ]` Dexie v+1 aditivo `setTimerState`; `[ ]` `MeasurementMode`/duration/birthDate aditivos; `[ ]` `inferLegacyMode`; `[ ]` registros viejos consultables; `[ ]` no inventar; `[ ]` no borrar; `[ ]` no tocar syncQueue/syncDeletes; `[ ]` cubrir snapshot `PlannedSetSnapshot`, `SetRecord`, `SessionExercise`, `Routine*`, perfil/mediciones, Dexie, Firebase sync/restauración.
- `[x]` protectedLogout tests.
- `[ ]` **Pruebas obligatorias 1..23** (lista usuario):
  1 fuerza reps+peso · 2 peso corporal reps · 3 plancha tiempo · 4 burpees+jumping jacks elección · 5 editar siguiente serie en descanso · 6 bloqueo pestañas/controles no autorizados · 7 cronómetro normal · 8 `Fin` anticipado · 9 tiempo efectivo + motivo · 10 3 destellos + reduced-motion · 11 pérdida/recuperación visibilidad · 12 cola persistente local · 13 sync completa + fallida · 14 logout bloqueado sin conexión · 15 logout permitido tras verificar · 16 restaurar tras borrar IndexedDB + relogin · 17 restauración incompleta sin borrado · 18 cambio UID sin contaminación/pérdida · 19 vincular Google+password · 20 Google PWA móvil · 21 onboarding oblig/opcional · 22 edad cumpleaños/cambio año · 23 compat rutinas/historiales previos.
- `[ ]` unit + integración + E2E donde corresponda.
- `[ ]` `tsc`, `eslint`, suite completa, `build`, E2E Playwright. (correr tras implementar; NO commit.)
