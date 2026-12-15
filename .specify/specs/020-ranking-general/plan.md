# Plan técnico: Ranking general, podio y IP desde la primera sesión (020)

## Enfoque

Sin backend nuevo ni Cloud Functions. Cada persona publica su propia ficha pública en Firestore; cualquier persona autenticada lee el top 50 y calcula su puesto con dos conteos del servidor. El podio general y el podio de grupo reutilizan el mismo componente. Reemplaza el podio de grupos de 019.

## Datos

`publicRanking/{uid}` — un documento por persona, sobrescrito en cada publicación:

```
{
  uid: string,             // == id del documento
  name: string,            // 1..80, nombre visible
  initials: string,        // 1..3
  progressIndex: number,   // 0..100, entero
  updatedAt: string        // ISO
}
```

Sin historial, sin racha, sin sesiones, sin peso ni salud. El id es el `uid`: solo la propia persona escribe su documento.

## Reglas (firestore.rules)

```
match /publicRanking/{uid} {
  allow get, list: if signedIn();
  allow create, update: if signedIn()
    && request.auth.uid == uid
    && keys().hasOnly([uid, name, initials, progressIndex, updatedAt])
    && uid == uid, name 1..80, initials 1..3, progressIndex 0..100, updatedAt string;
  allow delete: if false;
}
```

Se retira el bloque `socialGroupStats` de 019. Los documentos que ya existan en esa colección quedan inertes: no se borran.

## Motor del IP

`progressIndex.ts`:

- `BASELINE_MAX_SESSIONS = 1`: la base es la primera sesión ordenada por fecha.
- `BASE_IP = 50`: con una sola sesión (o sin ventana actual) el IP es 50 aunque la constancia dé 100.
- Sin sesiones: `calibrated = false`, `ip = null`.
- Desde la segunda sesión: promedio ponderado de pilares activos, acotado 0..100, igual que antes.
- `BASELINE_MAX_DAYS` deja de usarse en la selección; la ventana actual sigue siendo de 28 días.
- `sessionsBase` = 1 cuando hay sesiones; `sessionsCurrent` = resto.

## Ranking general

`publicRanking.ts`:

- `publishPublicRanking(ip)`: `setDoc(publicRanking/{uid})` con nombre e iniciales de `groups.ts` (`displayNameOf`/`initialsOf`).
- `loadPublicRanking(myIp)`:
  - `getDocs(orderBy('progressIndex','desc'), limit(50))` para el top.
  - Si hay IP propia: `getCountFromServer(where('progressIndex','>',ip))` → puesto, y `getCountFromServer(colección)` → total.
  - Orden estable por IP desc y nombre; los empates comparten puesto.
  - Sin IP propia no se piden conteos: la persona no está en el ranking.
- Caché `localStorage['althea:publicRanking:{uid}']` con `{rows, myPosition, total, updatedAt}`. Si Firestore falla, se devuelve con `offline: true`. No toca Dexie.
- `parsePublicRow` descarta fichas sin uid o sin IP, acota el IP y usa "Atleta"/"AL" como fallback.

## Publicación

- `Racha.tsx` (Inicio): tras calcular el IP local, si no es null llama `publishPublicRanking`. Falla silenciosa: se reintenta en la próxima apertura.
- `Social.tsx` (Comunidad): al montar calcula IP, publica y luego carga el ranking; al abrir un grupo publica también.
- La publicación es idempotente (`setDoc` del propio documento) y no bloquea la UI.

## UI

- `src/components/social/Avatar.tsx`: iniciales en círculo.
- `src/components/social/Podium.tsx`: hasta 3 filas con medalla, avatar, nombre e IP; resalta "vos"; estado vacío.
- `src/components/social/PublicRanking.tsx`: tarjeta "Ranking general" con podio, top 50, puesto propio ("#12 de 87 · IP 63") y fila propia aparte si está fuera del top. Aviso offline con fecha.
- `Social.tsx`: el ranking general reemplaza al podio de grupos. Dentro de cada grupo, podio de integrantes arriba del ranking completo. Copys "Sin IP" en lugar de "Calibrando".
- `Racha.tsx`: el percentil dice "Se activa cuando tengas tu primer IP".

## Archivos

- Nuevo: `src/services/social/publicRanking.ts`, `src/services/social/publicRanking.test.ts`, `src/components/social/Avatar.tsx`, `src/components/social/Podium.tsx`, `src/components/social/PublicRanking.tsx`, `.specify/specs/020-ranking-general/{plan,tasks}.md`.
- Modificado: `src/services/social/progressIndex.ts` y su test, `src/services/social/progressData.test.ts`, `src/pages/Social.tsx`, `src/components/home/Racha.tsx`, `firestore.rules`, `docs/RACHA_RANKING_IP.md`, `.specify/specs/019-podio-entre-grupos/spec.md` (marcada reemplazada).
- Eliminado: `src/services/social/groupPodium.ts`, `groupPodium.test.ts`, `src/components/social/GroupPodium.tsx`.

## Verificación

- `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`, `npm run check:release`.
- Tests: IP 50 en la primera sesión, movimiento desde la segunda, sin sesiones null; parseo/orden/puesto/caché del ranking.
- Emulador: crear/leer ficha propia, denegar escritura ajena, denegar racha/sesiones en la ficha.
- Producción: desplegar reglas en `althea-stg` y `althea-4b1d0`; verificar bundle publicado con "Ranking general".

## Riesgos

- El ranking depende de que cada persona abra Inicio o Comunidad para publicar; quien no abre no aparece con datos nuevos.
- El cliente puede inflar su propio IP; misma confianza que el ranking de grupo, ya documentada.
- El top 50 usa un índice implícito de campo único; no requiere índice compuesto.
- La caché local es por uid: cambiar de cuenta no mezcla rankings.
- El percentil sigue esperando Blaze; no es requisito del ranking.
