# Plan técnico: Podio entre grupos (019)

## Enfoque

Sin backend nuevo. El resumen lo publica el cliente que ya publica su entrada de grupo, y el podio se lee de una colección agregada de solo lectura para usuarios autenticados. No requiere Cloud Functions ni plan Blaze.

## Datos

`socialGroupStats/{groupId}` — un documento por grupo, sobrescrito cada semana:

```
{
  groupId: string,
  name: string,          // nombre vigente del grupo al publicar
  weekStart: string,     // YYYY-MM-DD del lunes ISO
  avgIp: number,         // promedio de IP de integrantes calibrados, 1 decimal
  ipCount: number,       // integrantes con IP
  memberCount: number,   // integrantes totales
  updatedAt: string      // ISO
}
```

El id es el `groupId`: no hay historial, el podio es siempre de la semana actual. Los documentos de semanas viejas quedan inertes porque el podio filtra por `weekStart`.

## Reglas (firestore.rules)

```
match /socialGroupStats/{groupId} {
  allow get, list: if signedIn();
  allow create, update: if isSocialMember(groupId)
    && request.resource.data.keys().hasOnly([...])
    && request.resource.data.groupId == groupId
    && avgIp 0..100, ipCount/memberCount enteros >= 0, name 2..40, weekStart string;
  allow delete: if false;
}
```

Cualquier autenticado lee; solo un integrante escribe el resumen de su grupo. Sin identidades en el documento.

## Cálculo

`summarizeGroup(group, entries)`:

- Toma las entradas con `progressIndex` numérico (no null).
- `avgIp = round(sum / ipCount, 1)`, acotado 0..100.
- Elegible: `memberCount >= 2 && ipCount >= 2`.

`loadGroupPodium()`:

- `where('weekStart', '==', weekStartKey(todayKey()))`.
- Ordena en el cliente por `avgIp` desc y desempata por nombre.
- Filtra elegibles y corta en 3.
- Sin índice compuesto: con pocos grupos, traer y ordenar en el cliente es más barato que mantener un índice. `shortcut: >200 grupos, agregar índice (weekStart, avgIp) y limit(10)`.

## Caché

`localStorage['althea:groupPodium']` con `{rows, updatedAt}`. Si Firestore falla, se devuelve el último snapshot con `offline: true`. No toca Dexie ni el esquema `socialCache`.

## UI

`src/components/social/GroupPodium.tsx`: sección en Social, arriba de la lista de grupos. Tres filas con puesto, nombre, IP promedio y "N con IP". Resalta el grupo del usuario. Estado vacío con copy claro. Etiqueta de "última actualización" si viene de caché.

## Publicación

En `Social.tsx → openGymGroup`, después de `loadGymRanking`, llamar `publishGroupSummary(group, ranking.rows)`. Si falla (sin red), se ignora: el resumen se publica la próxima vez.

## Archivos

- Nuevo: `src/services/social/groupPodium.ts`, `src/components/social/GroupPodium.tsx`, `src/services/social/groupPodium.test.ts`.
- Modificado: `src/pages/Social.tsx`, `firestore.rules`, `docs/RACHA_RANKING_IP.md`.
- Sin cambios: ranking interno, `gymRanking.ts`, `cache.ts`, Dexie.

## Verificación

- `npx tsc --noEmit`, `npm run lint`, `npm test`.
- Tests nuevos: promedio con IP null, redondeo, elegibilidad, orden y empate, caché offline.
- Prueba manual con dos grupos reales cuando haya datos.

## Riesgos

- El cliente puede inflar su propio `avgIp`; misma confianza que el ranking actual, documentada.
- Leer todos los resúmenes de la semana escala lineal con la cantidad de grupos activos. Aceptable con decenas; revisar a los 200.
- Un grupo sin nadie que abra la app no aparece en el podio (comportamiento esperado).
