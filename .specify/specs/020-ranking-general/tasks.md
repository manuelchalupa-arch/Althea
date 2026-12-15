# Tasks: Ranking general, podio y IP desde la primera sesión (020)

- [x] T001 `src/services/social/progressIndex.ts`: base = primera sesión, `BASE_IP = 50`, IP null solo sin sesiones, movimiento desde la segunda.
- [x] T002 `progressIndex.test.ts` + `progressData.test.ts`: primera sesión 50, segunda mueve el IP, sin sesiones null, pilares aislados.
- [x] T003 `src/services/social/publicRanking.ts`: ficha pública, top 50, puesto propio con dos conteos, caché por uid y fallback offline.
- [x] T004 `publicRanking.test.ts`: parseo, descarte sin IP/uid, orden y empate, puesto, caché aislada por cuenta.
- [x] T005 `firestore.rules`: bloque `publicRanking/{uid}` (lectura autenticada, escritura solo propia, campos acotados) y retiro de `socialGroupStats`.
- [x] T006 `src/components/social/Avatar.tsx` y `Podium.tsx`: podio reutilizable de hasta 3 con medalla, iniciales e IP.
- [x] T007 `src/components/social/PublicRanking.tsx`: tarjeta del ranking general con podio, top 50, puesto propio y aviso offline.
- [x] T008 `src/pages/Social.tsx`: publicar ficha y cargar ranking al montar; podio de integrantes dentro de cada grupo; copys "Sin IP".
- [x] T009 `src/components/home/Racha.tsx`: publicar ficha en Inicio cuando hay IP, aunque el percentil siga opt-in.
- [x] T010 Eliminar `groupPodium.ts`, `groupPodium.test.ts` y `GroupPodium.tsx`; el podio de grupos de 019 queda obsoleto.
- [x] T011 `docs/RACHA_RANKING_IP.md`: IP desde la primera sesión, ranking general, podios y privacidad.
- [x] T012 Marcar la spec 019 como reemplazada por 020.
- [x] T013 Verificación: `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`, `npm run check:release`.
- [x] T014 Desplegar reglas en `althea-stg` y `althea-4b1d0`; verificar el bundle publicado con "Ranking general".
- [ ] T015 Bloqueado: desplegar la Function del percentil cuando Blaze esté activo (hoy `althea-4b1d0` sigue en Spark).
