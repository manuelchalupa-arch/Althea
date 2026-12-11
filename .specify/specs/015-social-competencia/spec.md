# Spec: 015 — Social y competencia (3 módulos)

**Estado:** parámetros cerrados por el usuario (B1–B7).
**Constitución:** I offline-first, II local-first/privacidad, III mobile-first, IV reglas deterministas, V control del usuario.

## Objetivo

Añadir energía personal, rankings dentro de grupos cerrados y tarjetas de logros compartibles, sin feed, sin seguidores, sin rankings globales y sin romper la navegación de 5 destinos.

## Módulo 1 — Energía / Puntos de Impulso

1. Máximo 3 puntos. Se pierde 1 por día activo incumplido (entrenamiento planificado sin sesión COMPLETED/PARTIAL). El descanso planificado protege y no resta.
2. 1 congelamiento automático por semana ISO absorbe el primer fallo aislado; el segundo fallo de la semana resta 1.
3. Se recupera 1 punto cada 7 días perfectos consecutivos. Un fallo reinicia el contador.
4. Ventana de evaluación: 28 días (evita arrastrar historial previo a la función). El día de hoy queda pendiente: 24 h de gracia para cargas retroactivas.
5. Pilares diarios: entrenamiento (sesión o descanso planificado), descanso (check-in de recuperación), hidratación (objetivo configurado; sin objetivo no penaliza), pesaje semanal (una medición en la semana; la semana en curso no penaliza hasta cerrar).
6. Días sin plan ni sesión: neutrales, ni suman ni rompen.
7. Copy sobrio y empático; nunca culpa ni estética gamer.

## Módulo 2 — Competencia y métricas

1. Calibración: 14 días o primeras 6 sesiones. Antes no se muestra índice de crecimiento.
2. Métricas por sesión: volumen (series completadas × reps × kg), reps de peso corporal contadas aparte, densidad = volumen / minutos efectivos, e1RM (Epley) por serie con carga.
3. RPE opcional 1–10 por sesión; factor de intensidad `1 + (RPE-5)*0.05` limitado a 0,75–1,25; se usa para carga ajustada, nunca para inflar el volumen mostrado.
4. Crecimiento: variación porcentual de volumen medio y e1RM contra la base de calibración, tope ±50 %.
5. Grupos de gym: colección `socialGroups` (informal, amigos), invitación por código, cada miembro publica su propio resumen semanal en `entries/{uid}`; ranking por volumen semanal. Snapshot cacheado en Dexie `socialCache` con "última actualización".
6. CrossFit: se mantiene `cfGroups`; cada atleta publica su propio resumen en `rankEntries/{uid}` (asistencia efectiva = días programados sin ausencia propia, envío de WOD = resultados propios). Ranking por grupo y duelo 1v1 entre dos miembros del mismo box. No se relajan los resultados privados.
7. Identidad: nombre + iniciales + avatar generado con iniciales; sin fotos ni Storage.

## Módulo 3 — Tarjetas y navegación

1. Plantilla DOM controlada 360×640 (historia) y 360×360 (cuadrado); exportación PNG 1080×1920 / 1080×1080 con `html2canvas` en import dinámico.
2. Web Share API con archivos; fallback a descarga directa.
3. Sin assets Lottie: ilustraciones SVG propias y contenedor preparado.
4. Ruta `/social` lazy, enlazada desde Inicio (tarjeta de energía) y desde Más/Progreso; la barra de 5 destinos no cambia.

## Datos y reglas

- Dexie v31: tabla `socialCache` (`id, groupId, updatedAt`) solo como caché de rankings; nunca se exporta ni es fuente de verdad.
- Firestore: `socialGroups/{id}` + `entries/{uid}` + `socialInvites/{code}`; `cfGroups/{id}/rankEntries/{uid}`; lectura de `cfGroups/{id}/attendance` limitada al propio atleta.
- Sin feed, follows, leaderboard global ni subida de imágenes.

## Aceptación

- `npx tsc --noEmit`, lint y tests en verde.
- Build respeta el presupuesto de 152 KB de JS inicial: `html2canvas` solo en chunk diferido.
- Funciona offline con último snapshot etiquetado.
