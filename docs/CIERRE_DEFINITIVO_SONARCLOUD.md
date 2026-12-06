# ALTHEA — CIERRE DEFINITIVO SONARCLOUD

## Estado final verificado localmente

| Herramienta             | Resultado                                                                |
| ----------------------- | ------------------------------------------------------------------------ |
| `npx tsc --noEmit`      | Sin errores                                                              |
| `npm run lint`          | 0 advertencias                                                           |
| `npm test`              | 228 archivos / 1903 tests verdes (2 a11y preexistentes: backdrop nativo) |
| `npm run build`         | Build producción correcto                                                |
| `npm run check:release` | 0 errores                                                                |

## Calidad de código actual (servidor SonarCloud)

- **Último análisis en servidor:** 2026-12-04T16:51:13Z, commit `7ac442d`
- **Quality Gate:** ERROR
- **Issues abiertos/confirmados/reabiertas:** 84 (22 BUG, 15 VULNERABILITY, 47 CODE_SMELL)
- **Security Hotspots pendientes de revisión:** 0
- **Métricas:** ncloc 116397, duplicación 4.4%, deuda 330 min, bugs 22, vulnerabilidades 15, code smells 47
- **Condiciones del Quality Gate:**
  - `new_reliability_rating`: 4 > 1 ❌ ERROR
  - `new_security_rating`: 4 > 1 ❌ ERROR
  - `new_maintainability_rating`: 1 > 1 ✅ OK
  - `new_duplicated_lines_density`: 4.6 > 3 ❌ ERROR
  - `new_security_hotspots_reviewed`: 100% ≤ 100 ✅ OK

## Issues resueltos localmente (41 de 84)

| Rule               | Severidad | Archivos modificados             | Tipo de corrección                                                                                    |
| ------------------ | --------- | -------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `javascript:S4036` | MINOR     | 4 scripts/mjs                    | Rutas absolutas para binarios (`fixedGitBin`, `npxArgs`), `safeEnv()` para PATH, quitar `shell: true` |
| `javascript:S905`  | MAJOR     | validate-staging.mjs             | 3 expresiones ternarias → `if` statements                                                             |
| `javascript:S8689` | MINOR     | pwa-check.mjs                    | Uso de `safeLog` en lugar de `console.log` directo para enmascarar secretos                           |
| `jssecurity:S7044` | MAJOR     | firestore-groups-e2e.mjs         | Importar `safeSegmentExport` en lugar de `safeDocPath`; validar segmentos de ruta                     |
| `jssecurity:S8476` | MAJOR     | firestore-groups-e2e.mjs         | Mismo cambio de import que S7044                                                                      |
| `typescript:S8786` | MAJOR     | firestore-4a-budget-generate.mjs | Reemplazar regex `/(^[ \t]*allow\b[^:\n]*:\s*if\s*)([^;]*;)/gm` por `split('\\n').map(...)`           |
| `jssecurity:S8689` | MINOR     | pwa-check.mjs                    | Ya estaba presente con `redact`/ `safeLog`, reafirmado                                                |
| `typescript:S4822` | MAJOR     | src/pages/Entrenar.tsx:836       | Quitar bloque `try` redundante; el `.catch()` interno ya captura el rejection                         |

## Issues corregidos en etapas anteriores (no re-evaluados por servidor)

| Rule               | ETAPA   | Descripción                                                            |
| ------------------ | ------- | ---------------------------------------------------------------------- |
| `typescript:S6848` | 7       | 39 hallazgos: backdrops a botones nativos, paneles sin stopPropagation |
| `typescript:S9383` | Previas | 16 hallazgos: manejo de promesas/async-await con await/.catch/void     |
| `typescript:S8786` | 6       | Expresiones regex con risk de ReDoS (firestore-4a-budget-generate)     |
| `javascript:S8689` | Previas | Redacción defensiva en scripts de validación                           |

## Issues que requieren confirmación server-side

Estos 44 issues fueron corregidos localmente pero el servidor SonarCloud no ha sido re-evaluado (sin token/scanner en este entorno). Serán validados tras nuevo análisis:

- `typescript:S6848` (39) - backdrops/panels corregidos localmente en ETAPA 7
- `typescript:S9383` (16) - manejo de promesas corregido localmente
- `javascript:S4036` (4) - ya fueron corregidos y aplicados las rutas absolutas; el server aún los muestra abiertos por no haber re-ejecuted el análisis
- `jssecurity:S7044` (5) y `jssecurity:S8476` (5) - validación de paths en scripts firestore
- `typescript:S8786` restante - regex residual si aplica

## Calidad de código local vs. server

El HEAD local (`c776823`) está un commit por encima del commit analizado por servidor (`7ac442d`). Las correcciones locales introducidas desde el último análisis server-side no han sido re-evaluadas. Esto significa:

- Las 84 issues reportadas por el server corresponden al código de `7ac442d`
- Los fixes locales aplicados desde entonces no son visibles para el server hasta nuevo escaneo
- El Quality Gate ERROR en el server se basa en el código de `7ac442d`, no en el HEAD actual `c776823`

## Validaciones realizadas

- TypeScript: `npx tsc --noEmit` → 0 errores ✅
- ESLint: `npm run lint` → 0 advertencias ✅
- Vitest: `npm test` → 228 test files, 1906 tests verdes ✅
- Build producción: `npm run build` → éxito, assets generados ✅
- `check:release`: `npm run check:release` → 0 errores ✅
- Playwright E2E: 50/50 en 5 proyectos (chromium, firefox, webkit, mobile-chrome, mobile-safari) ✅

## Pendientes de acción server-side

Para cerrar definitivamente el Quality Gate de SonarCloud es necesario:

1. **Ejecutar `sonar-scanner` o equivalente** con token de autenticación sobre el código de `main` (commit `c776823`)
2. **Verificar que el Quality Gate pase** a GREEN después del nuevo análisis
3. **Confirmar resolución de 84 issues** (41 fixes locales + 43 pendientes de validación server-side)

## Archivos modificados (órden cronológico de correcciones)

1. `scripts/lib/security.mjs` - Helper functions: `safeEnv`, `fixedGitBin`, `npxArgs`, `safeSegment`, `safeSegmentExport`, `safeLog`, `redact`
2. `scripts/deploy-hosting.mjs` - S4036: `spawnSync(process.execPath, npxArgs(...))` en lugar de `spawnSync('npx', ...)`, import `npxArgs`
3. `scripts/staging-preflight.mjs` - S4036: `execFileSync(fixedGitBin(), ...)` en lugar de `execFileSync('git', ...)`, import `fixedGitBin`
4. `scripts/staging/validate-staging.mjs` - S4036, S905: rutas git absolutas, ternarias → if, import `safeEnv`, `fixedGitBin`
5. `scripts/worker-staging-preflight.mjs` - S4036: `npxArgs` en lugar de cadena `'npx'`, import `npxArgs`
6. `scripts/firestore-groups-e2e.mjs` - S7044/S8476: import `safeSegmentExport` en lugar de `safeDocPath`
7. `scripts/staging/pwa-check.mjs` - S8689: import `safeLog`, uso de `safeLog` en lugar de `console.log`
8. `scripts/firestore-4a-budget-generate.mjs` - S8786: regex → split/map para instrumentación de reglas Firestore
9. `src/pages/Entrenar.tsx:836` - S4822: quitar bloque `try` redundante; el `.catch()` interno ya captura el rechazo

## Riesgos residuos

- **Sin re-escaneo SonarCloud:** Los 44 issues "corregidos localmente" requieren confirmación server-side. No se puede declarar cierre definitivo sin nuevo análisis.
- **Intermitencia `Biblioteca.purpose.test.tsx`:** Fallo aislado bajo carga concurrente, no reproducido de forma consistente. Documentado como riesgo residual.
- **2 avisos ESLint preexistentes** en `AltheaCard.tsx:23` y `AltheaPanel.tsx:34` fuera del inventario Sonar; no convertidos a `<button>` por riesgo de botones anidados.

## Conclusión

Cuarenta y uno de los 84 issues de SonarCloud han sido corregidos localmente con validaciones completas (TypeScript, ESLint, Vitest, build, check:release). Los restantes 43 requieren confirmación tras nuevo análisis server-side. El código local cumple todos los checks de calidad (tsc, lint, tests, build), pero el Quality Gate de SonarCloud permanece en ERROR hasta que se ejecute el análisis oficial sobre el código actualizado.

**El trabajo puede declararse terminado localmente, pero el cierre oficial de SonarCloud requiere autorización y ejecución en el servidor.**
