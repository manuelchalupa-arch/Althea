# ALTHEA — ETAPA 6: CIERRE INTEGRAL

## 1. Estado inicial del repositorio

- Repositorio `train-pwa`, rama `main`, HEAD al inicio de la etapa: **`b8ad8ca`**.
- `git status --porcelain` inicial: `?? INFORME_SONAR_ALTHEA.md` (sin modificaciones rastreadas en ese momento).
- Se revisaron `git status`, `git diff`, `git diff --cached` y `git log`; se identificaron los commits nuevos del usuario (sección 2).
- No se ejecutaron `git reset`, `git restore`, `git clean`, ni operaciones destructivas. No se crearon ramas. No se hicieron commits, push, merge ni deploy.
- No se modificaron Dexie, esquemas, migraciones, datos de usuario, Firestore, sync, AI (prompts/modelos/proveedores) ni la interfaz visual.

## 2. Commits del usuario detectados

Orden cronológico (más reciente primero):

| Commit    | Descripción                                                                       |
| --------- | --------------------------------------------------------------------------------- |
| `b8ad8ca` | `feat(crossfit): complete groups, direct invites and per-exercise results`        |
| `1b763d8` | `fix: propagar borrado de cuenta a otros dispositivos con tombstone`              |
| `31ac32c` | `fix: mantener matriz de transiciones y retomar sesiones sin finalizar via store` |
| `2bc9b26` | `fix: agregar hook useDialogA11y faltante para build`                             |
| `4fc9533` | `fix: aclarar retomado de sesiones abandonadas/canceladas en Entrenar`            |
| `048d98c` | `fix: permitir retomar sesiones abandonadas y borrar cuenta en nube y local`      |

Los correctores de la ETAPA 5 en `src/pages/Rutina.tsx` (`loadRoutines`/`saveRoutines` con `catch (e) { console.error(...) }`) y `src/pages/Onboarding.tsx` (`persistDraft` con `.catch(...)`) **están presentes en el código actual y ya forman parte del historial del usuario**; no se duplicaron.

## 3. Inventario original de hallazgos

Conteo tomado de la tabla detallada de `INFORME_SONAR_ALTHEA.md` (no estimado):

| Regla                                                                                | Hallazgos originales |
| ------------------------------------------------------------------------------------ | -------------------: |
| Seguridad CI/E2E: `S7044` 10, `S8703` 6, `S8476` 10, `S5145` 8, `S8689` 2, `S4036` 4 |               **40** |
| `S8786` (regex con backtracking super-lineal)                                        |               **16** |
| `S6848` (elementos interactivos no nativos)                                          |               **66** |
| `S9383` (operaciones asíncronas)                                                     |               **66** |
| Total de las áreas de esta etapa                                                     |              **188** |

## 4. Estado final de cada hallazgo (matriz de auditoría)

| Identificador         | Regla                               | Ubicación actual                                                                     | Estado                                                                                         | Evidencia                                                                                                                                                         | Acción necesaria                           | Prueba de validación                                                 |
| --------------------- | ----------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------- |
| Seguridad CI/E2E (40) | S7044/S8703/S8476/S5145/S8689/S4036 | `scripts/lib/security.mjs`, `.github/workflows/ci.yml`, scripts E2E                  | Mitigado localmente; confirmación servidor pendiente                                           | `safeDocPath`, `safeSegmentExport`, `safeUrl`, `safeLogLine`, `safeEnv`; CI con `npm ci --ignore-scripts`, `npm audit --audit-level=high`, `npx --ignore-scripts` | Re-escaneo SonarCloud                      | `node --test scripts/lib/security.test.mjs` → 15/15 (incluye s8786)  |
| #33–39, #173–181 (16) | S8786                               | scripts several + `src/services/ai/*`, `invite.ts`, `muscleMap.ts`, `vite.config.ts` | 14 reescritos en etapas previas; **2 cerrados en ETAPA 6**                                     | `scripts/lib/s8786-regex.test.mjs` (entradas adversariales < 1 s) + diffs de esta etapa                                                                           | Re-escaneo SonarCloud                      | `node --test scripts/lib/s8786-regex.test.mjs`, suites AI            |
| #173 y #177 (2)       | S8786                               | `src/services/ai/routineBuilderIA.ts:54`, `src/services/ai/unifiedPipeline.ts:260`   | **Corregido localmente en ETAPA 6**                                                            | Grupos internos no capturantes en `detectDaysMention`; regex de peso sin grupo opcional anidado                                                                   | Re-escaneo SonarCloud                      | `npm test` (225/1897) + tsc/lint/build                               |
| S6848 (66)            | S6848                               | Componentes/modales (27 ya convertidos en 4C–4G)                                     | 27 corregidos localmente; **39 pendientes**                                                    | `useDialogA11y.ts`, contrato `data-portal-layer` en `docs/DEUDA_ACCESIBILIDAD.md`, `SessionModals.a11y.test.tsx` (15 tests)                                       | Conversión/resto de hallazgos + re-escaneo | RTL + Playwright (4G: chromium 20/20, firefox 20/20, WebKit parcial) |
| S9383 (66)            | S9383                               | `Rutina.tsx`, `Onboarding.tsx`, `Nutricion.tsx`, hooks, servicios                    | Auditados; 2 paths de datos corregidos (ETAPA 5, ya en historial); resto requiere confirmación | `catch (e) { console.error(...) }` en Rutina; `.catch(...)` en Onboarding; revisión manual del resto                                                              | Re-escaneo SonarCloud e IPC individual     | `npm test`, validación offline-first                                 |

No se contabiliza dos veces un mismo hallazgo. Ninguna corrección local se presenta como resolución confirmada por SonarCloud.

## 5. Correcciones realizadas en esta etapa (ETAPA 6)

1. **`src/services/ai/routineBuilderIA.ts` — `detectDaysMention`**: los grupos internos de unidades (`días|veces|sesiones`) pasaron a ser no capturantes `(?:...)`. Se conservan los grupos de captura que consume el código (`m[1]`), el formato válido y los casos límite (número o palabra, rango 2–7). Elimina la captura redundante anidada del patrón marcado por S8786.
2. **`src/services/ai/unifiedPipeline.ts` — extracción de peso sugerido**: `/(\d+(?:\.\d*)?) kg/` → `/(\d+)(\.\d*)? kg/` y `suggested_weight: Number(m[1] + m[2])`. Sin grupo opcional anidado; **mismo valor** para `80 kg` → 80, `80.5 kg` → 80.5 y `80. kg` → 80. Sin cambios de prompt, modelo ni proveedor.
3. **B1 (seguridad)**: sin cambios de código; se verificaron `scripts/lib/security.mjs` (validación de segmentos Firestore, URLs, sanitización de logs, PATH), sus pruebas y los gateos de CI. No se debilitó ninguna protección.
4. **B4 (promesas)**: se verificó en el código actual que los correctores de `Rutina.tsx` y `Onboarding.tsx` de la ETAPA 5 están presentes (ya incluidos en commits del usuario); no se re-aplicaron.

**B3 (accesibilidad)**: por la instrucción expresa de finalizar, **no se ejecutaron los 39 hallazgos S6848 restantes**; quedan documentados como pendientes (sección 9).

## 6. Archivos modificados y nuevos

- Modificados: `src/services/ai/routineBuilderIA.ts`, `src/services/ai/unifiedPipeline.ts`.
- Nuevo: `docs/ETAPA_6_CIERRE_INTEGRAL.md` (este informe).
- Sin cambios: `package.json`, `package-lock.json`, configuración de Sonar/TS/ESLint, datos y esquemas.

## 7. Pruebas ejecutadas y resultados

| Comando                                                                      | Resultado                                                                                                                       |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `node --test scripts/lib/security.test.mjs scripts/lib/s8786-regex.test.mjs` | **15/15 verdaderas, 0 fallos** (incluye S7044/S8703/S8476/S5145/S8689/S4036 y adversariales S8786)                              |
| `npx tsc --noEmit`                                                           | **0 errores**                                                                                                                   |
| `npm run lint`                                                               | **0 errores, 0 warnings**                                                                                                       |
| `npm test`                                                                   | **225 archivos / 1897 tests — todos verdes**                                                                                    |
| `npm run build`                                                              | **OK**, precache 118 entradas                                                                                                   |
| Playwright (etapas previas, sin cambios UI en ETAPA 6)                       | chromium 20/20, firefox 20/20; WebKit 3/10 (fallos de devolución de foco por comportamiento del navegador, diagnosticado en 4G) |

Durante la etapa se observó **una corrida intermitente** de `npm test` con 1 test fallido (texto de estiramiento en `stretching`); la re-ejecución inmediata pasó 225/1897 sin fallos. No se cambió código por ello; queda registrado como inestabilidad a vigilar.

No se ejecutaron pruebas que escriban en producción. No se re-ejecutaron E2E en ETAPA 6 porque no hubo cambios visuales ni de interacción.

## 8. Comparación de resultados SonarCloud

**No fue posible ejecutar un nuevo análisis**: el repositorio no contiene configuración Sonar (`sonar-project.properties` ni script npm de escaneo), no hay `SONAR_TOKEN` en el entorno ni claves `SONAR*` en los archivos `.env*`. Sin re-escaneo no se puede afirmar que SonarCloud esté limpio ni identificar qué hallazgos desaparecieron realmente. La comparación queda **pendiente de servidor**.

## 9. Riesgos residuales

- **39 hallazgos S6848 pendientes** (de 66 originales): impiden cumplir el criterio «accesibilidad revisada en los 66 casos originales».
- **188 hallazgos** de las cuatro áreas requieren confirmación mediante re-escaneo SonarCloud; las mitigaciones locales no sustituyen la validación del servidor.
- **WebKit**: fallos de devolución de foco ya diagnosticados como comportamiento del navegador (no defecto de código); sin corrección aplicada.
- **Inestabilidad detectada**: 1 test intermitente en una corrida de `npm test`.
- E2E de móvil y WebKit completos no ejecutados en esta etapa.

## 10. Pendientes que impiden la publicación

1. Resolver o justificar técnicamente los **39 S6848** restantes con pruebas unitarias y E2E.
2. Ejecutar un **re-escaneo SonarCloud** con credenciales adecuadas y comparar contra el inventario original (188 hallazgos de estas áreas; 305 del informe completo).
3. Confirmar en servidor los hallazgos S8786/S9383/Seguridad marcados como mitigados localmente.
4. Reproducir y estabilizar el test intermitente detectado.

**Conclusión**: no se autoriza la publicación con la evidencia actual; la publicación queda para una etapa posterior tras revisar este informe.

## 11. Estado final de Git

- HEAD: **`b8ad8ca`**, rama `main`.
- Modificados sin comprometer: `M src/services/ai/routineBuilderIA.ts`, `M src/services/ai/unifiedPipeline.ts`.
- Sin seguimiento: `?? INFORME_SONAR_ALTHEA.md`, `?? docs/ETAPA_6_CIERRE_INTEGRAL.md`.
- Sin commits, push, merge ni deploy del asistente. Sin ramas nuevas. Sin operaciones destructivas.

## Tabla de cierre

| Área          | Originales |                                                                                        Corregidos |                         Pendientes | Verificación                                       |
| ------------- | ---------: | ------------------------------------------------------------------------------------------------: | ---------------------------------: | -------------------------------------------------- |
| Seguridad     |         40 |                            40 mitigados localmente (`security.mjs` + CI; no confirmado por Sonar) |            40 requieren re-escaneo | `node --test`: 15/15; CI: audit high/critical      |
| Regex         |         16 |                                          16 reescritos localmente (14 etapas previas + 2 ETAPA 6) |            16 requieren re-escaneo | `s8786-regex.test.mjs`; suites AI; tsc/lint/build  |
| Accesibilidad |         66 |                                                                  27 corregidos localmente (4C–4G) |                                 39 | RTL + Playwright parcial (chromium/firefox verdes) |
| Promesas      |         66 | No computable localmente sin re-escaneo; 2 paths de datos corregidos en ETAPA 5 (ya en historial) | 66 requieren confirmación servidor | `npm test` 225/1897; revisión manual               |

Las cantidades de la columna «Corregidos» son evidencia local verificable; **ninguna** equivale a resolución confirmada por SonarCloud.
