# Spec: 011 — Auditoría global de controles visibles, legibles y accesibles

**Rama:** `feat/crossfit-weekly-programming-stage-2` (sin crear ramas nuevas).
**Creada:** 2026-11-30
**Estado:** borrador — **pendiente de aprobación del usuario antes de plan/implementar.**
**Input:** petición del usuario: "arreglar los botones y que los mismos se vean" + alcance global detallado (visión, contraste, posicionamiento, responsive, táctil, modales/formularios, áreas seguras, pruebas de regresión en múltiples dispositivos).
**Constitución aplicable:** III (Mobile-First 320–430px, 2–3 taps), Accesibilidad (WCAG AA, targets ≥44px), Calidad (TDD donde aporte valor).

## 1. Objetivo

Garantizar que **todo elemento interactivo de Althea** —botones habilitados y deshabilitados, casillas, chips/tabs, selectores, inputs, listas desplegables, menús, modales, calendarios, date/time pickers y botones flotantes (FAB)— sea:

1. **Visible**: nunca oculto, tapado, recortado ni superpuesto por barras del sistema (navegación Android, controles del navegador, teclado Gboard), elementos fijos/flotantes u otras capas.
2. **Legible**: textos, iconos, bordes y estados (habilitado, deshabilitado, seleccionado, activo, presionado) distinguibles con contraste WCAG AA en **tema claro y oscuro**.
3. **Usable táctilmente**: targets ≥44×44px con espaciado suficiente para evitar pulsaciones equivocadas, en cualquier tamaño/orientación de pantalla.
4. **Responsivo real**: los controles ajustan dimensiones, distribución y espaciado al espacio disponible; si no caben, la interfaz **se reorganiza o permite desplazamiento** —nunca sacrifica accesibilidad ni encoge controles hasta hacerlos difíciles de usar.

**Criterio obligatorio de aceptación (del usuario):** ningún elemento interactivo puede quedar inaccesible, tapado, recortado o ilegible en ningún dispositivo, tamaño, resolución u orientación.

## 2. User stories

### US1 — Ningún control queda tapado ni recortado (P1)

Como usuario de teléfono (Android/iOS), quiero que ningún botón o control quede debajo de la barra de navegación del sistema, los controles del navegador, el teclado de Gboard, barras fijas o el FAB del chat, para poder usar toda la app sin buscar trucos.

**Why this priority:** es el criterio obligatorio de aceptación; un control tapado es inutilizable sin importar su estilo.

**Independent Test:** abrir cada pantalla en un emulador/celular con navegación por gestos y con teclado Gboard abierto, y verificar que todo control enfocado/visible sea presionable y esté dentro del área segura.

**Acceptance Scenarios:**

1. **Given** cualquier pantalla con controles inferiores (barra de navegación inferior, inputs con acción), **When** el sistema muestra la barra de navegación Android o los controles del navegador, **Then** ningún control queda debajo: se usa `safe-area-inset` / `viewport-fit=cover` correctamente.
2. **Given** un formulario con input enfocado, **When** aparece el teclado Gboard, **Then** el input y su botón de acción siguen visibles (viewport dinámico `dvh` o equivalente) o el contenedor hace scroll hasta mostrarlos; nunca quedan tapados.
3. **Given** un FAB (chat) o barra fija presente, **When** se renderiza cualquier pantalla, **Then** el FAB no tapa controles accionables; hay padding/offset suficiente en el contenido o el FAB se desplaza.
4. **Given** la pantalla en orientación horizontal (landscape), **When** se abre una pantalla con mucho contenido, **Then** los controles no quedan fuera del área visible o recortados por las barras del sistema.

### US2 — Legibilidad y estados de control en claro y oscuro (P1)

Como usuario, quiero distinguir claramente cada botón y sus estados (habilitado, deshabilitado, seleccionado, activo, presionado) en modo claro y oscuro, para saber qué puedo tocar y qué está desactivado.

**Why this priority:** contraste es requisito WCAG AA de la constitución; los estados lavados (ej. botón "REGISTRAR" deshabilitado con opacidad 0.4) son el síntoma reportado.

**Independent Test:** medir contraste computado (ratio ≥4.5:1 texto, ≥3:1 componentes de UI) de cada variante de botón/control en ambos temas; inspeccionar visualmente los estados.

**Acceptance Scenarios:**

1. **Given** cualquier botón (primary/secondary/ghost/danger) en tema claro, **When** se mide su contraste texto/fondo, **Then** cumple WCAG AA (≥4.5:1), incluido el estado hover/active.
2. **Given** un control deshabilitado, **When** se observa en claro u oscuro, **Then** su texto e icono son legibles (no opacidad tan baja que desaparezca) y se entiende que está desactivado (no solo por opacidad: borde/estado diferenciado).
3. **Given** los estados seleccionado/activo de tabs, chips y nav (incluido el acento por `data-section`), **When** se ven en ambos temas, **Then** se distinguen del estado normal sin depender solo del color (borde/ peso de fuente / indicador).
4. **Given** controles con icono sin texto, **When** se miran en ambos temas, **Then** el icono cumple contraste ≥3:1 contra su fondo.

### US3 — Tamaño táctil, espaciado y adaptación responsive (P2)

Como usuario, quiero que todos los controles tengan un tamaño cómodo (≥44×44px) con separación suficiente, y que se adapten al espacio disponible sin cortarse ni superponerse, en celulares pequeños (320px) y grandes (430px+).

**Why this priority:** la constitución exige targets ≥44px y mobile-first 320–430px; sin esto, los controles "se ven" pero no se usan.

**Independent Test:** auditar el DOM en 320×568, 390×844, 412×915, 430×932 y landscape: todo control con caja ≥44×44px, sin overflow horizontal, sin solapamiento con hermanos.

**Acceptance Scenarios:**

1. **Given** cualquier pantalla a 320px de ancho, **When** se renderiza, **Then** ningún control se corta, sale de pantalla o se superpone; el layout reorganiza columnas/espaciado.
2. **Given** cualquier control interaccional, **When** se mide su caja táctil, **Then** es ≥44×44px (o tiene área de padding que lo alcance) y entre controles adyacentes hay separación suficiente para evitar mis-taps.
3. **Given** un grupo de botones en fila, **When** el espacio es reducido, **Then** se envuelven (wrap) o apilan; nunca quedan a ancho fijo que desborda.
4. **Given** textos largos en botones/chips, **When** el ancho es limitado, **Then** el texto se ajusta (wrap) sin romper el layout ni encoger el target.

### US4 — Modales, formularios, calendarios y desplegables utilizables (P2)

Como usuario, quiero que las ventanas emergentes, formularios, calendarios y listas desplegables sean utilizables aunque el contenido exceda el espacio: reorganizarse o hacer scroll interno **sin ocultar los botones de acción** (Guardar/Cancelar/Cerrar).

**Why this priority:** los modales con acciones tapadas o sin scroll son bloqueos directos de flujo (guardar, cerrar, confirmar).

**Independent Test:** abrir cada modal/picker con contenido largo en pantalla chica y con teclado abierto; verificar que las acciones siguen visibles y presionables, y que el contenido scrollea internamente.

**Acceptance Scenarios:**

1. **Given** un modal con contenido mayor al viewport, **When** se abre en pantalla chica, **Then** el contenido hace scroll interno y las acciones (footer) permanecen visibles o se alcanzan con scroll sin perderlas.
2. **Given** un date/time picker o dropdown en un formulario inferior, **When** se abre, **Then** la lista se posiciona dentro del viewport (no se sale por abajo) y sus opciones son presionables.
3. **Given** un modal con teclado abierto (input dentro), **When** el teclado aparece, **Then** el input y las acciones no quedan tapados.
4. **Given** un modal en landscape, **When** se abre, **Then** se reorganiza (alto máximo con scroll) sin recortar acciones.

### US5 — Inventario de excepciones por pantalla (P1, mantenedor)

Como mantenedor, quiero un inventario auditado de todos los controles que violen las reglas globales (pantalla, selector, tipo de incumplimiento), para corregir la causa raíz en estilos/componentes globales y dejar registradas las excepciones puntuales.

**Why this priority:** el fix global no cubre casos puntuales (estilos inline, `min-h` sueltos, z-index locales); sin inventario no hay forma de medir el "criterio obligatorio".

**Independent Test:** ejecutar la auditoría (script/Playwright) y comparar el listado de hallazgos contra el inventario versionado; todo hallazgo nuevo falla la prueba.

**Acceptance Scenarios:**

1. **Given** la auditoría automatizada, **When** se ejecuta, **Then** produce un listado por pantalla de controles que incumplen (contraste, tamaño, obstrucción, overflow).
2. **Given** un hallazgo corregido en estilo global, **When** se re-ejecuta, **Then** desaparece del inventario.
3. **Given** una excepción justificada (control decorativo, etc.), **When** se registra en el inventario con motivo, **Then** la auditoría la acepta explícitamente (whitelist documentada).

### US6 — Pruebas de regresión automatizadas multi-dispositivo (P2)

Como mantenedor, quiero pruebas automatizadas que verifiquen los criterios en distintas dimensiones de pantalla (celular pequeño y grande), orientaciones y escenarios con teclado/navegación del sistema, para que futuros cambios no rompan la visibilidad de los controles.

**Why this priority:** sin regresión automática el criterio se degrada con cada rediseño (ya pasó con el rediseño Komi).

**Independent Test:** correr la suite Playwright/Vitest en las vistasores configuradas; debe fallar si se reintroduce un control tapado, sin contraste o <44px.

**Acceptance Scenarios:**

1. **Given** la suite de regresión, **When** se ejecuta en local y CI, **Then** cubre al menos: 320×568, 390×844, 430×932, landscape 844×390, con y sin teclado simulado.
2. **Given** un cambio de estilo que rompe contraste/tamaño/obstrucción, **When** corre la suite, **Then** falla con mensaje claro (pantalla, control, criterio).
3. **Given** los tests existentes (1840), **When** se agrega esta suite, **Then** no se rompen pruebas previas y la suite completa queda en verde.

## 3. Edge cases

- Pantallas de 320px (iPhone SE / Android pequeño) y tablets grandes.
- Orientación landscape con altura reducida (teclado + landscape).
- Teclado virtual Gboard abierto sobre formularios y modales.
- Android con navegación por gestos vs. botones clásicos; iPhone con notch/island (`safe-area-inset`).
- Chrome/Safari mobile: controles de navegador que colapsan al hacer scroll.
- FAB del chat sobre botones inferiores; barra de nav inferior sobre contenido.
- Estados hover (desktop) vs. active/pressed (táctil); foco visible por teclado.
- Tema oscuro + acento por `data-section` (colores por apartado).
- Textos largos en español (botones/chips) y zoom de navegador al 200%.
- Pickers nativos (`input[type=date/time]`) vs. custom.

## 4. Success criteria (medibles)

- **0** controles inaccesibles/tapados/recortados en la matriz de pruebas (pantallas × orientaciones × teclado).
- Contraste: **≥4.5:1** texto y **≥3:1** UI en ambos temas, para todas las variantes de control.
- Targets táctiles: **≥44×44px** en el 100% de controles interactivos (o área efectiva alcanzable).
- Sin overflow horizontal ni solapamiento de controles en 320–430px.
- Modales/pickers: acciones siempre alcanzables (visibles o vía scroll interno) en todos los tamaños.
- Suite de regresión multi-viewport en verde local + CI.
- Suite completa previa (≈1840 tests) sigue en verde.

## 5. Fuera de alcance

- Rediseño visual/estético del estilo Komi o cambio de identidad de marca (solo visibilidad/legibilidad).
- Cambios de navegación, flujos o lógica de negocio/datos.
- Nuevas dependencias pesadas; reglas determinísticas de entrenamiento/nutrición.
- Publicación a producción sin autorización expresa (push/deploy requieren orden del usuario).

## 6. Dependencias

- `src/index.css` (tokens, `.btn-*`, media queries) y `src/styles/althea-*.css` — causa raíz de estilos.
- Componentes globales: `AltheaButton`, `AltheaCard`, inputs/modales (`SessionModals`, etc.), `SemanticIcon`.
- Acento por apartado: `src/components/navigation/sections.ts` + `data-section`.
- Playwright ya configurado (`playwright.emulator.config.ts`, tests `tests/*.spec.ts`) y Vitest (gate `npm run test:ci`).
- Convención SDD del repo: specs en `.specify/specs/`, rama única existente.
