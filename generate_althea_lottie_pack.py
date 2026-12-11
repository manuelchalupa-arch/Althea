#!/usr/bin/env python3
"""Build an Althea exercise research + Lottie prompt pack from the pinned catalogs.

Run from the Althea repository root:
    python generate_althea_lottie_pack.py

The script reads src/data/traditionalCatalog.ts from the local checkout and downloads
only the pinned external catalog JSON (v1.1.0). It does not modify the repository.
It writes the generated package to ./althea-lottie-work/ and a ZIP beside it.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.request
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

APP_REPO = "https://github.com/manuelchalupa-arch/Althea"
APP_BRANCH = "main"
APP_SEEDS_RAW = "https://raw.githubusercontent.com/manuelchalupa-arch/Althea/main/src/data/traditionalCatalog.ts"
EXTERNAL_REPO = "https://github.com/JahelCuadrado/ExerciseGymGifsDB"
EXTERNAL_VERSION = "v1.1.0"
EXTERNAL_API = f"https://raw.githubusercontent.com/JahelCuadrado/ExerciseGymGifsDB/{EXTERNAL_VERSION}/api/es/exercises.json"
EXPECTED_EXTERNAL_COUNT = 1323
EXPECTED_CURATED_COUNT = 56
EXPECTED_MATCHED_CURATED = 35
EXPECTED_UNMATCHED_CURATED = 21

GLOBAL_RESEARCH_RULES = [
    "Research the exact named exercise and exact equipment/variant. Do not substitute a similar movement without recording the mismatch.",
    "Prioritize exercise-science textbooks/manuals, peer-reviewed studies and systematic reviews, professional associations, universities, and reputable exercise-therapy references. Use manufacturer documentation only for machine setup/details.",
    "Use the supplied GIF URL only as a reference for the legacy source movement when useful; it is not an output format and must not be embedded in the new animation.",
    "Distinguish catalog facts, sourced facts, biomechanical inference, and unknowns. Attach a URL and a short evidence note to every material technical claim.",
    "Do not invent muscle involvement, equipment details, machine models, joint angles, contraindications, or muscle percentages. Unknown values must be null/empty and marked needs_review.",
    "Do not assign arbitrary percentages to primary/secondary muscles. Report a numeric activation result only when an exercise-specific study gives a compatible measurement and protocol; preserve population, load, variation, normalization method, and study conditions. EMG amplitude is not a direct percentage of force contribution.",
    "When secondary muscles are missing in the catalog, investigate them; do not interpret an empty list as proof that no secondary muscles act.",
    "The catalog's generic instructions may be insufficient. Rewrite a specific, mechanically accurate procedure after independent verification; never merely paraphrase generic catalog steps.",
    "Keep the source exercise ID unchanged. Deduplicate linked curated entries by external gymId; do not create duplicate animations for a single movement.",
    "Generate one standalone, valid Lottie JSON (.json) file per unique exercise. Do not output GIF, MP4, WebM, APNG, spritesheets, or static SVG as substitutes.",
]

LOTTIE_SPEC = {
    "format": "Lottie JSON (plain .json), not dotLottie .lottie unless explicitly requested later",
    "canvas": "512x512 logical composition; keep the full athlete and equipment inside safe margins",
    "frame_rate": 30,
    "duration": "Choose a natural 3-6 second loop for one representative cycle; static holds may be 3-5 seconds with subtle breathing only",
    "background": "transparent",
    "art_direction": "consistent clean 2D vector instructional illustration; consistent anatomy, line weight, palette, camera conventions and scale across the whole library",
    "layers": "separate vector layers for athlete, limbs/joints where needed, equipment and optional restrained motion path; avoid a flattened raster image",
    "motion": "correct start pose, movement path, end pose and return-to-start loop; preserve joint continuity and correct contact with equipment",
    "no_text": "no captions, labels, numbers, watermarks, logos, UI or embedded timing text",
    "no_external_assets": "no external raster assets, remote URLs, fonts, sound or runtime dependencies",
    "compatibility": "use common Lottie vector shape and transform properties; avoid unsupported effects, expressions, complex masks or plugin-only features",
}

MEASUREMENT_POLICY = {
    "isometric_holds": "DURATION: record seconds per set",
    "static_stretches": "DURATION: record seconds per set",
    "dynamic_bodyweight_exercises": "REPS: repetitions and sets; do not convert to minutes",
    "resistance_band_exercises": "REPS: repetitions and sets; do not record band resistance as kilograms",
    "externally_loaded_traditional_exercises": "WEIGHT_REPS: external load, repetitions and sets",
    "continuous_cardio": "DURATION: record time",
    "repetitive_dynamic_cardio": "REPS: repetitions and sets",
    "ambiguous_cases": "needs_review: do not guess the measurement mode",
}

SOURCE_BIBLIOGRAPHY = [
    {"title": "ExerciseGymGifsDB v1.1.0 — Spanish all-exercises endpoint", "url": EXTERNAL_API, "use": "Source inventory, names, exercise IDs, equipment categories, muscle group labels, secondary muscles, baseline instructions and legacy GIF reference URL."},
    {"title": "Althea — traditionalCatalog.ts", "url": APP_REPO + "/blob/main/src/data/traditionalCatalog.ts", "use": "Curated exercises, group, local focus, equipment and explicit gymId cross-reference."},
    {"title": "ACSM 2026 Position Stand: Resistance Training Prescription for Muscle Function, Hypertrophy, and Physical Performance in Healthy Adults", "url": "https://doi.org/10.1249/MSS.0000000000003897", "use": "Evidence-based training context and general resistance-training principles; not a substitute for exercise-specific technique evidence."},
    {"title": "ACSM Position Stands", "url": "https://acsm.org/education-resources/pronouncements-scientific-communications/position-stands/", "use": "Professional consensus and current official position statements."},
    {"title": "CEDE Consensus: Amplitude Normalization Matrix for Electromyography", "url": "https://pubmed.ncbi.nlm.nih.gov/32569878/", "use": "Interpretation/reporting of EMG amplitude; requires normalization and protocol context."},
    {"title": "Core Muscle Activity During Physical Fitness Exercises: A Systematic Review", "url": "https://pubmed.ncbi.nlm.nih.gov/32560185/", "use": "Exercise-specific core-muscle evidence and the limitations/heterogeneity of EMG results."},
    {"title": "Activation of the three deltoid muscle portions during common strengthening exercises: A systematic review", "url": "https://pubmed.ncbi.nlm.nih.gov/39593452/", "use": "Deltoid exercise-specific activation evidence; do not extrapolate beyond studied variations."},
    {"title": "Lottie JSON — format documentation", "url": "https://docs.lottiefiles.com/en/format/lottie-json", "use": "Plain JSON Lottie format and capabilities."},
    {"title": "Lottie Animation Community — format specification", "url": "https://lottie.github.io/lottie-spec/dev/single-page/", "use": "Formal JSON animation structure and supported format conventions."},
    {"title": "LottieFiles Export — Lottie JSON and dotLottie", "url": "https://docs.lottiefiles.com/en/lottie-ai/export", "use": "Export target requirements and distinction between .json and .lottie."},
]


def fetch_text(url: str, timeout: int = 60) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "Althea-Lottie-Library-Builder/1.0", "Accept": "application/json,text/plain,*/*"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8")


def parse_ts_object_array(ts: str) -> list[dict[str, Any]]:
    marker = "export const TRADITIONAL_SEEDS: TraditionalSeed[] = ["
    start = ts.find(marker)
    if start < 0:
        raise ValueError("No se encontró TRADITIONAL_SEEDS en traditionalCatalog.ts")
    array_marker = ts.find("= [", start)
    if array_marker < 0:
        raise ValueError("No se encontró el inicio de la lista TRADITIONAL_SEEDS")
    start = array_marker + 3
    end = ts.find("\n];", start)
    if end < 0:
        raise ValueError("No se encontró el cierre de TRADITIONAL_SEEDS")
    body = ts[start:end]
    objects: list[str] = []
    depth = 0
    quote: str | None = None
    escaped = False
    obj_start = -1
    line_comment = False
    block_comment = False
    i = 0
    while i < len(body):
        ch = body[i]
        nxt = body[i + 1] if i + 1 < len(body) else ""
        if line_comment:
            if ch == "\n": line_comment = False
            i += 1; continue
        if block_comment:
            if ch == "*" and nxt == "/": block_comment = False; i += 2; continue
            i += 1; continue
        if quote:
            if escaped: escaped = False
            elif ch == "\\": escaped = True
            elif ch == quote: quote = None
            i += 1; continue
        if ch == "/" and nxt == "/": line_comment = True; i += 2; continue
        if ch == "/" and nxt == "*": block_comment = True; i += 2; continue
        if ch in ("'", '"', "`"):
            quote = ch; i += 1; continue
        if ch == "{":
            if depth == 0: obj_start = i
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0 and obj_start >= 0:
                objects.append(body[obj_start:i + 1]); obj_start = -1
        i += 1

    seeds: list[dict[str, Any]] = []
    def get_str(block: str, key: str) -> str | None:
        m = re.search(rf"\b{re.escape(key)}\s*:\s*'((?:\\.|[^'])*)'", block)
        return m.group(1).replace("\\'", "'") if m else None
    def get_str_array(block: str, key: str) -> list[str] | None:
        m = re.search(rf"\b{re.escape(key)}\s*:\s*\[([^\]]*)\]", block, re.S)
        if not m: return None
        return re.findall(r"'((?:\\.|[^'])*)'", m.group(1))
    for block in objects:
        seed = {k: get_str(block, k) for k in ("id", "group", "name", "focus", "equipment", "muscle", "gymId", "purpose", "defaultMeasurementMode")}
        seed["measurementModes"] = get_str_array(block, "measurementModes")
        if seed.get("id", "").startswith("trad/"):
            seeds.append(seed)
    return seeds


def slugify(value: str) -> str:
    value = value.lower().strip()
    value = re.sub(r"[^a-z0-9]+", "-", value)
    return value.strip("-") or "exercise"


def build_exercises(external: dict[str, Any], seeds: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    source_exercises = external.get("exercises", [])
    by_id = {e["id"]: dict(e) for e in source_exercises if isinstance(e, dict) and e.get("id")}
    if len(source_exercises) != EXPECTED_EXTERNAL_COUNT or len(by_id) != EXPECTED_EXTERNAL_COUNT:
        raise ValueError(f"Catálogo externo inesperado: count={len(source_exercises)} unique={len(by_id)}; se esperaba {EXPECTED_EXTERNAL_COUNT} para {EXTERNAL_VERSION}.")
    if len(seeds) != EXPECTED_CURATED_COUNT:
        raise ValueError(f"Se detectaron {len(seeds)} semillas curadas; se esperaban {EXPECTED_CURATED_COUNT}. Revisar parser/fuente.")

    curated_by_gym: dict[str, list[dict[str, Any]]] = defaultdict(list)
    unmatched: list[dict[str, Any]] = []
    for seed in seeds:
        gid = seed.get("gymId")
        if gid and gid in by_id:
            curated_by_gym[gid].append(seed)
        else:
            unmatched.append(seed)

    if sum(len(v) for v in curated_by_gym.values()) != EXPECTED_MATCHED_CURATED:
        raise ValueError("El número de seeds curados enlazados no coincide con el esperado (35).")
    if len(unmatched) != EXPECTED_UNMATCHED_CURATED:
        raise ValueError(f"Seeds propios sin match: {len(unmatched)}; se esperaban 21.")

    records: list[dict[str, Any]] = []
    for eid, raw in by_id.items():
        e = dict(raw)
        e["exerciseId"] = eid
        e["slug"] = e.get("slug") or eid.split("/", 1)[-1]
        e["origin"] = "external"
        e["curatedEntries"] = curated_by_gym.get(eid, [])
        e["researchStatus"] = "pending_deep_research"
        e["secondaryMusclesStatus"] = "provided_by_catalog" if e.get("secondaryMuscles") else "missing_research_required"
        e["activationPercentages"] = None
        e["activationPercentagesStatus"] = "not_provided_research_only_if_exercise_specific_evidence_exists"
        instr = e.get("instructions") or []
        e["catalogInstructionsQuality"] = "to_be_verified" if len(instr) > 0 else "missing"
        e["lottieFile"] = f"lottie/{slugify(eid)}.json"
        records.append(e)

    for seed in unmatched:
        eid = seed["id"]
        records.append({
            "id": eid,
            "exerciseId": eid,
            "slug": slugify(eid),
            "name": seed.get("name"),
            "muscle": seed.get("muscle"),
            "bodyPart": None,
            "equipment": seed.get("equipment"),
            "category": "stretching" if seed.get("purpose") == "stretch" else seed.get("purpose") or "strength",
            "secondaryMuscles": [],
            "instructions": [],
            "file": None,
            "gifUrl": None,
            "origin": "althea_curated_only",
            "curatedEntries": [seed],
            "curatedFocus": seed.get("focus"),
            "researchStatus": "pending_deep_research",
            "secondaryMusclesStatus": "missing_research_required",
            "activationPercentages": None,
            "activationPercentagesStatus": "not_provided_research_only_if_exercise_specific_evidence_exists",
            "catalogInstructionsQuality": "missing_research_required",
            "lottieFile": f"lottie/{slugify(eid)}.json",
        })

    ids = [e["exerciseId"] for e in records]
    if len(ids) != len(set(ids)):
        raise ValueError("Se encontraron IDs duplicados después de la deduplicación.")
    records.sort(key=lambda x: (str(x.get("muscle") or ""), str(x.get("name") or ""), x["exerciseId"]))

    category_counts = Counter(str(e.get("category") or "unknown") for e in records)
    equip_counts = Counter(str(e.get("equipment") or "unknown") for e in records)
    secondary_missing = sum(not e.get("secondaryMuscles") for e in records)
    instr_signatures = Counter(json.dumps(e.get("instructions", []), ensure_ascii=False, sort_keys=True) for e in records if e.get("instructions"))
    shared_instruction_records = sum(n for n in instr_signatures.values() if n > 1)
    summary = {
        "externalVersion": EXTERNAL_VERSION,
        "externalCount": len(by_id),
        "curatedEntryCount": len(seeds),
        "curatedEntriesMatchedToExternal": sum(len(v) for v in curated_by_gym.values()),
        "curatedEntriesWithoutExternalMatch": len(unmatched),
        "uniqueExerciseCount": len(records),
        "expectedUniqueExerciseCount": len(by_id) + len(unmatched),
        "uniqueIds": len(set(ids)),
        "categoryCounts": dict(sorted(category_counts.items())),
        "equipmentCounts": dict(sorted(equip_counts.items())),
        "recordsWithEmptySecondaryMuscles": secondary_missing,
        "recordsWithCatalogInstructions": sum(bool(e.get("instructions")) for e in records),
        "instructionSetCount": len(instr_signatures),
        "recordsUsingRepeatedInstructionSet": shared_instruction_records,
        "note": "Counts are static source-catalog counts only; user-created/shared exercises vary by account and are not included.",
    }
    return records, summary


def lottie_prompt(record: dict[str, Any]) -> str:
    raw = {
        "exerciseId": record.get("exerciseId"),
        "name": record.get("name"),
        "muscle": record.get("muscle"),
        "bodyPart": record.get("bodyPart"),
        "equipment": record.get("equipment"),
        "category": record.get("category"),
        "secondaryMuscles": record.get("secondaryMuscles"),
        "catalogInstructions": record.get("instructions"),
        "legacyVisualReference": record.get("gifUrl"),
        "curatedEntries": record.get("curatedEntries", []),
    }
    return f"""# Investigación y animación Lottie — {record.get('name')}

**exerciseId:** `{record.get('exerciseId')}`  
**Archivo de salida requerido:** `{record.get('lottieFile')}`  
**Estado inicial:** `pending_deep_research`

## Datos de partida (no asumir que son suficientes)

```json
{json.dumps(raw, ensure_ascii=False, indent=2)}
```

## Trabajo obligatorio antes de animar

1. Identifica el ejercicio exacto y su variante; confirma que el equipamiento, agarre, orientación, postura y movimiento coinciden con el nombre y los datos de partida.
2. Investiga este ejercicio individualmente. Busca al menos una fuente técnica fiable que describa la ejecución. Añade otra fuente independiente cuando esté disponible. Para datos musculares cuantitativos, busca evidencia específica del ejercicio, no de una familia genérica.
3. Redacta una ficha con: propósito, patrón de movimiento, posición inicial, pasos técnicos, fases concéntrica/excéntrica/isométrica, articulaciones y trayectoria, rango de movimiento relevante, respiración, equipo exacto, tipo funcional de máquina y ajustes, músculos principales/secundarios/estabilizadores, errores y correcciones, nivel, variantes y precauciones.
4. Para cada afirmación relevante, registra URL, autor/entidad, título, fecha si existe y qué dato apoya. Distingue dato de fuente, inferencia biomecánica y desconocido.
5. No inventes porcentajes musculares. Solo aporta valores si el estudio es específico para este ejercicio/variante y explica EMG, normalización, población, carga y protocolo. Si no hay evidencia comparable, deja `activationPercentages: null`.
6. Si la fuente de partida no identifica exactamente una máquina, describe únicamente el tipo funcional comprobable. No inventes marca o modelo.
7. Si hay contradicción entre fuentes, registra la discrepancia y usa `needs_review`; no elijas arbitrariamente.

## Prompt visual de esta animación

Crea una animación didáctica individual de **{record.get('name')}**. Debe representar el movimiento técnicamente investigado, no una aproximación genérica basada únicamente en el nombre. Usa el equipamiento confirmado y conserva la anatomía, apoyos, agarre, alineación y trayectoria correctos. Elige la vista que mejor explique el gesto. Anima un ciclo representativo con inicio y final coherentes y bucle fluido. Mantén el equipo fijo donde corresponda, evita penetraciones, deslizamientos, deformaciones anatómicas y cambios de agarre no documentados. Para isométricos/estiramientos, conserva la posición objetivo y usa solo movimiento sutil de respiración cuando no altere la técnica. En ejercicios unilaterales, muestra claramente el lado activo y documenta si debe espejarse para el otro lado.

## Especificación obligatoria del archivo

- Produce **Lottie JSON estándar `.json`**, no `.lottie`, GIF ni video.
- Composición 512×512, 30 fps, fondo transparente.
- Ciclo natural de 3–6 segundos (o 3–5 segundos para un hold estático).
- Dibujo vectorial 2D, capas separadas para figura, segmentos necesarios y equipamiento.
- Estilo coherente con una biblioteca de ejercicios: limpio, neutral, legible, mismos colores, proporciones y grosor de línea que los demás ejercicios.
- Sin texto, números, rótulos, logos, marcas de agua, sonido ni recursos externos.
- Utiliza propiedades vectoriales Lottie ampliamente soportadas; evita expresiones o efectos exclusivos del editor.
- No embebas el GIF de referencia. El GIF, cuando exista, solo puede orientar el gesto; la salida debe ser un dibujo vectorial nuevo.

## Entrega y validación

Entrega el archivo Lottie y la ficha técnica con fuentes. Valida que el JSON parsea, que el reproductor Lottie lo renderiza, que el bucle es continuo y que las poses coinciden con la investigación. Registra `researched`, `prompt_ready`, `lottie_generated`, `qa_passed` o `needs_review`. No marques `qa_passed` sin revisión visual real.
"""


def write_pack(records: list[dict[str, Any]], summary: dict[str, Any], out_dir: Path, chunk_size: int) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "prompts" / "individual").mkdir(parents=True, exist_ok=True)
    (out_dir / "prompts" / "batches").mkdir(parents=True, exist_ok=True)
    (out_dir / "research").mkdir(parents=True, exist_ok=True)

    meta = {
        "project": "Althea Exercise Library — Deep Research + Lottie",
        "generatedFrom": {"externalRepository": EXTERNAL_REPO, "externalVersion": EXTERNAL_VERSION, "externalApi": EXTERNAL_API, "appRepository": APP_REPO, "appBranch": APP_BRANCH},
        "summary": summary,
        "lottieSpec": LOTTIE_SPEC,
        "measurementPolicy": MEASUREMENT_POLICY,
        "sources": SOURCE_BIBLIOGRAPHY,
        "researchRules": GLOBAL_RESEARCH_RULES,
    }
    (out_dir / "manifest.json").write_text(json.dumps({"metadata": meta, "exercises": records}, ensure_ascii=False, indent=2), encoding="utf-8")
    (out_dir / "inventory.csv").write_text(
        "exerciseId,name,origin,muscle,bodyPart,equipment,category,hasSecondaryMuscles,hasInstructions,lottieFile,researchStatus\n" +
        "".join(
            ",".join('"' + str(v if v is not None else "").replace('"','""') + '"' for v in [
                e.get("exerciseId"),e.get("name"),e.get("origin"),e.get("muscle"),e.get("bodyPart"),e.get("equipment"),e.get("category"),bool(e.get("secondaryMuscles")),bool(e.get("instructions")),e.get("lottieFile"),e.get("researchStatus")
            ]) + "\n" for e in records
        ), encoding="utf-8")
    (out_dir / "research" / "sources.json").write_text(json.dumps(SOURCE_BIBLIOGRAPHY, ensure_ascii=False, indent=2), encoding="utf-8")
    (out_dir / "research" / "global_research_rules.json").write_text(json.dumps(GLOBAL_RESEARCH_RULES, ensure_ascii=False, indent=2), encoding="utf-8")
    (out_dir / "qa_template.json").write_text(json.dumps({"exerciseId": "", "researchStatus": "pending_deep_research", "sourceCount": 0, "sources": [], "lottieFile": "", "jsonValid": False, "renderedInPlayer": False, "visualTechniqueReview": False, "loopSeamless": False, "externalDependencies": [], "status": "pending_research", "notes": []}, ensure_ascii=False, indent=2), encoding="utf-8")

    for idx, e in enumerate(records, 1):
        name = slugify(e["exerciseId"])
        (out_dir / "prompts" / "individual" / f"{name}.md").write_text(lottie_prompt(e), encoding="utf-8")

    for start in range(0, len(records), chunk_size):
        batch = records[start:start + chunk_size]
        bnum = start // chunk_size + 1
        content = [
            f"# Lote {bnum:03d} — {len(batch)} ejercicios",
            "\nSigue el prompt maestro. Investiga y produce cada ficha y Lottie por separado; no reutilices una animación de otro ID. Mantén los IDs estables.",
        ]
        for e in batch:
            content.append(lottie_prompt(e))
            content.append("\n---\n")
        (out_dir / "prompts" / "batches" / f"batch-{bnum:03d}.md").write_text("\n".join(content), encoding="utf-8")

    readme = f"""# Althea — Paquete de investigación y prompts Lottie

## Conteo verificado en esta generación

- Catálogo externo `{EXTERNAL_VERSION}`: {summary['externalCount']} ejercicios.
- Semillas curadas de Althea: {summary['curatedEntryCount']} (enlaces a catálogo externo: {summary['curatedEntriesMatchedToExternal']}; ejercicios propios agregados: {summary['curatedEntriesWithoutExternalMatch']}).
- Total único esperado y generado: **{summary['uniqueExerciseCount']}**.
- Secundarios vacíos en catálogo: {summary['recordsWithEmptySecondaryMuscles']}.
- Ejercicios con instrucciones catalogadas: {summary['recordsWithCatalogInstructions']}; conjuntos de instrucciones diferentes: {summary['instructionSetCount']}.

## Contenido

- `manifest.json`: inventario estructurado y metadatos de todos los ejercicios.
- `inventory.csv`: inventario resumido.
- `prompts/individual/`: un prompt técnico individual por ejercicio.
- `prompts/batches/`: los mismos prompts agrupados en lotes de {chunk_size} para facilitar el trabajo de una IA.
- `research/sources.json`: referencias iniciales.
- `qa_template.json`: plantilla para evidencias de revisión.

## Importante

Este paquete no afirma que los 1.344 ejercicios ya estén individualmente investigados ni que sus Lottie estén generados. Deja preparada una tarea individual por ID y exige completar la investigación con fuentes antes de generar cada animación. La información que no esté demostrada debe quedar pendiente, nunca inventada.

Los ejercicios creados o compartidos por usuarios no se incluyen porque son datos dinámicos por cuenta. Los 62 registros de `src/data/exercises.json` no se incorporan: el servicio actual de Althea identifica esas semillas legacy como obsoletas.
"""
    (out_dir / "README.md").write_text(readme, encoding="utf-8")

    master = f"""# PROMPT MAESTRO — Althea: investigar todos los ejercicios y producir animaciones Lottie

Trabaja con el paquete completo y procesa **todos los {summary['uniqueExerciseCount']} IDs** de `manifest.json`. No hagas solamente una muestra ni entregues únicamente un plan. Para cada ejercicio, en orden de lotes, completa su investigación técnica, guarda la ficha estructurada y genera un archivo Lottie JSON individual.

## Fuentes y alcance

El inventario se construyó a partir de `{EXTERNAL_REPO}` versión `{EXTERNAL_VERSION}` y de la selección curada de `{APP_REPO}` rama `{APP_BRANCH}`. El catálogo externo aporta nombres, ids, grupo muscular, equipamiento, categoría, secundarios cuando existen, instrucciones iniciales y un GIF legado como referencia visual. No aporta descripción biomecánica independiente ni porcentajes musculares.

## Reglas que no puedes omitir

{chr(10).join('- ' + r for r in GLOBAL_RESEARCH_RULES)}

## Ficha técnica obligatoria por ID

Genera los campos `exerciseId`, `name`, `aliases`, `description`, `purpose`, `movementPattern`, `startingPosition`, `executionSteps`, `movementPhases`, `rangeOfMotion`, `breathing`, `equipment`, `machineDetails`, `primaryMuscles`, `secondaryMuscles`, `stabilizingMuscles`, `muscleContribution`, `difficulty`, `commonErrors`, `safetyNotes`, `variations`, `measurementMode`, `sources`, `confidence` y `researchStatus`. Cada campo debe ser específico del ejercicio. Si un dato no está probado, usa `null`, `[]` o `needs_review`, con explicación.

## Reglas de medición acordadas para Althea

{json.dumps(MEASUREMENT_POLICY, ensure_ascii=False, indent=2)}

## Animación Lottie obligatoria

{json.dumps(LOTTIE_SPEC, ensure_ascii=False, indent=2)}

Cada archivo debe llamarse según `lottieFile` del registro, usar vector shapes nativos y pasar validación JSON + render real. Genera una animación inequívoca del gesto completo: no basta con animar una persona genérica moviéndose. El equipo debe corresponder a la variante exacta. Guarda la ficha técnica y un registro QA por ID.

## Secuencia de trabajo

1. Abre `manifest.json` y verifica que tiene {summary['uniqueExerciseCount']} IDs únicos.
2. Procesa `prompts/batches/` por lotes; dentro de cada lote investiga cada ejercicio individualmente y no generalices las fichas.
3. Guarda fichas en `research/exercises/<exerciseId>.json` y Lottie en `lottie/<slug>.json`.
4. Valida cada Lottie con un reproductor compatible, no solo con un JSON parser.
5. Mantén `inventory.csv` actualizado con los estados reales. No declares completo un ejercicio si no tiene fuente técnica, animación generada y revisión visual.
6. Al terminar, entrega los archivos, el recuento por estado y la lista exacta de excepciones/pendientes. No marques como terminado ningún registro no procesado.

## Límite de seguridad epistemológica

No inventes ni rellenes por estética datos de biomecánica. No asignes porcentajes musculares arbitrarios. Los resultados EMG dependen de protocolo, normalización, población, carga y variante; informa solo valores directamente aplicables y cita el estudio.
"""
    (out_dir / "MASTER_PROMPT.md").write_text(master, encoding="utf-8")

    zip_path = out_dir.parent / f"{out_dir.name}.zip"
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for p in out_dir.rglob("*"):
            if p.is_file():
                z.write(p, p.relative_to(out_dir.parent))
    print(json.dumps({"outputDir": str(out_dir), "zip": str(zip_path), "summary": summary}, ensure_ascii=False, indent=2))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", default=".", help="Raíz local de Althea (por defecto: directorio actual)")
    parser.add_argument("--out", default="../althea-lottie-work", help="Directorio de salida (por defecto, fuera del repo)")
    parser.add_argument("--batch-size", type=int, default=25)
    parser.add_argument("--seeds-url", default=APP_SEEDS_RAW)
    parser.add_argument("--catalog-url", default=EXTERNAL_API)
    args = parser.parse_args()

    repo = Path(args.repo).resolve()
    seed_path = repo / "src" / "data" / "traditionalCatalog.ts"
    try:
        ts = seed_path.read_text(encoding="utf-8") if seed_path.exists() else fetch_text(args.seeds_url)
        external_text = fetch_text(args.catalog_url)
        external = json.loads(external_text)
        seeds = parse_ts_object_array(ts)
        records, summary = build_exercises(external, seeds)
        out_dir = (repo / args.out).resolve()
        write_pack(records, summary, out_dir, max(1, args.batch_size))
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
