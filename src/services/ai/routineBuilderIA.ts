import { TRADITIONAL_SEEDS } from '@/data/traditionalCatalog';
import { METHOD_COACHING_STYLES } from '@/services/ai/coachPersonality';
import type { TrainingMethodId } from '@/services/ai/trainingMethods';
import { getMethod } from '@/services/ai/trainingMethodsDB';
import { fetchByMuscle, type Exercise } from '@/services/exerciseGym';
import { EXERCISE_GYM_BASE as GYM_BASE } from '@/services/exerciseGymBase';
import { db } from '@/services/storage/db';
import {
  DEFAULT_TARGET_DURATION_SEC,
  MEASUREMENT_EXCEPTION_IDS,
  measurementModesFor,
} from '@/services/training/measurementCatalog';
import type { MeasurementMode } from '@/types';
import { todayKey } from '@/utils/dates';
import { GROUP_MAP, PIERNA_FAMILY, displayMuscle, parseDayMuscles } from '@/utils/muscleMap';
import { buildAiTrainingContext, getTrainingPreferences } from '@/utils/profilePreferences';
import { exercisePurpose, type ExercisePurpose } from '@/utils/stretching';
import { aiLimitMessage, getAiAuthHeaders, isLimitError, stripLimitPrefix } from './aiAuth';
import { getGroqHeaders, getProxyUrl } from './groqConfig';
import {
  modeContext,
  validateSetForMode,
  type ExerciseModes,
  type MeasuredSet,
  type NormalizedMeasuredSet,
} from './measurementIA';

const RATE_LIMIT_KEY = 'groq:lastRequestAt';
const MIN_GAP_MS = 12_000;

/** 'both' (gimnasio + crossfit) se planifica con la lógica de sesiones funcionales/WOD. */
function isCrossfitModality(m?: 'gym' | 'crossfit' | 'both'): boolean {
  return m === 'crossfit' || m === 'both';
}

export interface UserWants {
  goal: string;
  daysPerWeek: number;
  focus: string;
  injuryNote: string;
  /** Pedido libre en lenguaje natural: la IA interpreta prioridades, ejercicios, equipo, etc. */
  description?: string;
  /** Preferencias del perfil: mandan cuando el pedido libre no dice lo contrario. */
  level?: 'beginner' | 'intermediate' | 'advanced';
  durationMin?: number;
  modality?: 'gym' | 'crossfit' | 'both';
  allowedEquipment?: string[];
  excludedMovements?: string[];
  excludedExerciseIds?: string[];
  trainingIntensity?: number;
  availableDays?: number[];
  methodId?: TrainingMethodId;
  coachTone?: string;
  historyOptions?: string[];
  equipmentLabel?: string;
  warmupEnabled?: boolean;
  stretchingEnabled?: boolean;
  cardioTiming?: 'none' | 'start' | 'end' | 'both';
  cardioIntensity?: 'light' | 'hard';
}

/** Días mencionados explícitamente en el pedido libre ("4 días", "cuatro veces"). */
export function detectDaysMention(description: string): number | null {
  const text = (description || '').toLowerCase();
  if (!text.trim()) {
    return null;
  }
  const words: Record<string, number> = { dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7 };
  const m =
    text.match(/(\d+)\s*(d[ií]as?|veces|sesiones)/) ||
    text.match(/(dos|tres|cuatro|cinco|seis|siete)\s*(d[ií]as?|veces|sesiones)/);
  if (!m) {
    return null;
  }
  const n = Number(m[1]) || words[m[1]] || 0;
  return n >= 2 && n <= 7 ? n : null;
}

export type RoutineSplit = 'torso_piernas' | 'push_pull_legs' | 'full_body';

/** Instrucciones estructuradas extraídas del texto libre. Mandan sobre los valores por defecto. */
export interface RoutineInstructions {
  days: number | null;
  split: RoutineSplit | null;
  sessionMinutes: number | null;
  /** Músculos de la API (pectorals, lats, quads…). */
  priorities: string[];
  /** Equipamiento permitido (dumbbell, barbell, lever…). null = sin restricción. */
  equipment: string[] | null;
  /** Frases normalizadas que deben aparecer. */
  includes: string[];
  /** Frases normalizadas que no deben aparecer. */
  excludes: string[];
  level: 'beginner' | 'intermediate' | 'advanced' | null;
  lowVolumeHighIntensity: boolean;
  gradualProgression: boolean;
  sequence?: RoutineSequenceRequirements;
}

export interface RoutineSequenceRequirements {
  warmupCount: number;
  primaryCount: number;
  primarySupersets: boolean;
  secondaryCount: number;
  cooldownCount: number;
}

export interface GeneratedRoutine {
  name: string;
  cycle: {
    startDate: string;
    trainingDays: { n: number; name: string }[];
    weekMap: (number | null)[];
    methodId: TrainingMethodId;
    methodJustification: string;
  };
  dayExercises: Record<
    number,
    {
      id: string;
      exId: string;
      sets: number;
      reps?: number;
      weight?: number;
      gifUrl?: string;
      name?: string;
      muscle?: string;
      restSec?: number;
      transitionRestSec?: number;
      supersetId?: string | null;
      supersetOrder?: number | null;
      isStretch?: boolean;
      sequenceRole?: 'warmup' | 'primary' | 'secondary' | 'cooldown';
      durationMin?: number;
      measurementMode?: MeasurementMode;
      measurementModes?: MeasurementMode[];
      defaultMeasurementMode?: MeasurementMode;
      targetWeightKg?: number;
      targetReps?: number;
      targetRepsCount?: number;
      targetDurationSec?: number;
      normalizedSet?: NormalizedMeasuredSet;
      modeContext?: ReturnType<typeof modeContext>;
    }[]
  >;
  explanation: {
    goal: string;
    method: string;
    distribution: string;
    intensity: string;
    progression: string;
    keyFeatures: string[];
    /** Prioridades interpretadas del pedido libre (ej. "piernas"). */
    priorities?: string[];
  };
}

// ─── Lectura del pedido libre ───────────────────────────────────────────────

function plainText(s: string): string {
  return (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function normalizedName(name: string): string {
  return plainText(name)
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** ¿El nombre del ejercicio coincide con la frase? Tolera plurales y palabras sueltas. */
function matchesTerm(name: string, term: string): boolean {
  const n = normalizedName(name);
  const t = normalizedName(term);
  if (!t) {
    return false;
  }
  if (n.includes(t)) {
    return true;
  }
  const words = t.split(' ').filter(w => w.length >= 3);
  if (words.length === 0) {
    return false;
  }
  return words.every(w => n.includes(w) || n.includes(w.replace(/s$/, '')));
}

function matchesAny(name: string, terms: string[]): boolean {
  return terms.some(t => matchesTerm(name, t));
}

const GENERIC_WORDS = new Set([
  'rutina',
  'rutinas',
  'ejercicio',
  'ejercicios',
  'entrenamiento',
  'dia',
  'dias',
  'semana',
  'semanas',
  'peso',
  'pesas',
  'trabajo',
  'sesion',
  'sesiones',
  'gym',
  'gimnasio',
  'nada',
  'algo',
  'eso',
  'esto',
  'los',
  'las',
  'el',
  'la',
  'un',
  'una',
  'unos',
  'unas',
  'de',
  'del',
  'que',
  'y',
  'e',
  'o',
  'en',
  'con',
  'por',
  'para',
  'mi',
  'mis',
  'tus',
  'sus',
  'muy',
  'mas',
  'menos',
  'solo',
  'solamente',
]);

function termsFrom(chunk: string): string[] {
  return plainText(chunk)
    .split(/[,;\/]|\s+(?:y|e|ni)\s+/)
    .map(t => t.replace(/[^a-z0-9\s-]/g, ' ').trim())
    .filter(t => t.length >= 3)
    .filter(t => t.split(/\s+/).length <= 4)
    .filter(t => !t.split(/\s+/).every(w => GENERIC_WORDS.has(w)));
}

function extractPhrases(text: string, re: RegExp): string[] {
  const out = new Set<string>();
  const rx = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
  let m: RegExpExecArray | null;
  while ((m = rx.exec(plainText(text)))) {
    for (const term of termsFrom(m[1] || '')) {
      out.add(term);
    }
  }
  return [...out];
}

const EQUIPMENT_TERMS: Array<[RegExp, string[]]> = [
  [/mancuernas?|dumbbells?/, ['dumbbell']],
  [/\bbarras?\b(?!\s*z)/, ['barbell']],
  [/\bbarra z\b|\bez.?bar\b/, ['ez-bar']],
  [/\bmaquinas?\b|\bmachines?\b/, ['machine']],
  [/\bpoleas?\b|\bcables?\b/, ['cable']],
  [/\bbandas?\b|\belasticos?\b/, ['band']],
  [/kettlebells?|pesa rusa/, ['kettlebell']],
  [/\bsmith\b/, ['smith']],
  [/peso corporal|bodyweight|sin equipo/, ['bodyweight']],
];

function detectEquipment(text: string): string[] | null {
  const t = plainText(text);
  const allowed = new Set<string>();
  for (const [re, eqs] of EQUIPMENT_TERMS) {
    if (re.test(t)) {
      eqs.forEach(e => allowed.add(e));
    }
  }
  return allowed.size ? [...allowed] : null;
}

function detectMinutes(t: string): number | null {
  if (/hora y media/.test(t)) {
    return 90;
  }
  if (/\b(?:una|1) hora\b/.test(t)) {
    return 60;
  }
  if (/media hora/.test(t)) {
    return 30;
  }
  const m = t.match(/(\d{1,3})\s*(?:min|minutos)/);
  if (!m) {
    return null;
  }
  const n = Number(m[1]);
  return n >= 15 && n <= 180 ? n : null;
}

function detectSplit(t: string): RoutineSplit | null {
  if (/\btorso\b|\btren superior\b[\s\S]*\btren inferior\b|upper[\s\S]*lower/.test(t)) {
    return 'torso_piernas';
  }
  if (/empuje|push/.test(t) && /tir[oó]n|pull/.test(t)) {
    return 'push_pull_legs';
  }
  if (/cuerpo completo|full.?body/.test(t)) {
    return 'full_body';
  }
  return null;
}

function addMuscleAliases(sentence: string, out: Set<string>) {
  if (/\bbrazos?\b/.test(sentence)) {
    out.add('biceps');
    out.add('triceps');
    out.add('forearms');
  }
  if (/\btorso\b/.test(sentence)) {
    ['pectorals', 'lats', 'upper-back', 'delts'].forEach(m => out.add(m));
  }
}

/** Convierte el pedido de bloques consecutivos a una estructura verificable. */
export function parseRoutineSequence(description = ''): RoutineSequenceRequirements | undefined {
  // Se admite texto corrido, saltos reales o "\\n" literal.
  const sections = (description || '')
    .split(/\r?\n|[.;]+/)
    .map(part => plainText(part).replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const countIn = (section: string, max: number): number => {
    const words = section.split(/\s+/);
    const numberWords: Record<string, number> = {
      un: 1,
      uno: 1,
      una: 1,
      dos: 2,
      tres: 3,
      cuatro: 4,
      cinco: 5,
      seis: 6,
      siete: 7,
    };
    for (let i = 0; i < words.length - 1; i++) {
      const amount = Number(words[i]) || numberWords[words[i]] || 0;
      if (amount > 0 && amount <= max && /^ejercicio(s)?$/.test(words[i + 1])) {
        return amount;
      }
    }
    return 0;
  };

  const warmSection = sections.find(
    section =>
      section.includes('estiramiento') ||
      section.includes('calentamiento') ||
      section.includes('calentar')
  );
  const primarySection = sections.find(section => section.includes('grupo muscular principal'));
  const secondarySection = sections.find(section => section.includes('grupo muscular secundario'));
  const cardioSection = sections.find(
    section =>
      section.includes('cardio') &&
      (section.includes('suave') ||
        section.includes('bajar') ||
        section.includes('ritmo cardiaco') ||
        section.includes('recuperacion'))
  );

  const warmupCount = warmSection ? countIn(warmSection, 3) : 0;
  const primaryCount = primarySection ? countIn(primarySection, 8) : 0;
  const secondaryCount = secondarySection ? countIn(secondarySection, 8) : 0;

  if (!warmupCount || !primaryCount || !secondaryCount || !cardioSection) {
    return undefined;
  }

  return {
    warmupCount,
    primaryCount,
    primarySupersets: Boolean(
      primarySection &&
      (primarySection.includes('superserie') ||
        primarySection.includes('super serie') ||
        primarySection.includes('super-series'))
    ),
    secondaryCount,
    cooldownCount: 1,
  };
}

export function parseRoutineInstructions(description = ''): RoutineInstructions {
  const raw = description || '';
  const text = plainText(raw);
  const priorities = new Set<string>();
  for (const sentence of text.split(/[.;\n]/)) {
    if (
      /priorid|prioriz|enfasis|poco desarrollad|debil|mejorar|reforzar|mas (?:grande|fuerte|volumen|trabajo)|darle? mas/.test(
        sentence
      )
    ) {
      parseDayMuscles(sentence).forEach(m => priorities.add(m));
      addMuscleAliases(sentence, priorities);
    }
  }
  const sequence = parseRoutineSequence(raw);
  return {
    ...(sequence ? { sequence } : {}),
    days: detectDaysMention(raw),
    split: detectSplit(text),
    sessionMinutes: detectMinutes(text),
    priorities: [...priorities],
    equipment: detectEquipment(text),
    includes: extractPhrases(
      raw,
      /(?:incluir|incluye|inclui|agregar|agrega|mete|sumar|suma|quiero hacer|quiero usar|quiero trabajar)\s+([^.;\n]+)/
    ),
    excludes: extractPhrases(
      raw,
      /(?:no quiero|no queria|no incluir|evitar|evita|excluir|excluye|exclui|nada de|\bsin\b)\s+([^.;\n]+)/
    ),
    level: /principiante|beginner|novat/.test(text)
      ? 'beginner'
      : /avanzad/.test(text)
        ? 'advanced'
        : /intermedi/.test(text)
          ? 'intermediate'
          : null,
    lowVolumeHighIntensity:
      /menos ejercicios|pocos ejercicios|mayor intensidad|mas intensidad|alta intensidad|series pesadas|pocas reps/.test(
        text
      ),
    gradualProgression: /progresion gradual|progresivo|paulatin|de a poco/.test(text),
  };
}

// ─── Plantillas y catálogo ─────────────────────────────────────────────────

type DayTemplate = { name: string; muscles: string[] };

const TORSO_A = ['pectorals', 'lats', 'upper-back', 'delts'];
const TORSO_B = ['lats', 'upper-back', 'pectorals', 'delts', 'biceps', 'triceps'];
const LEGS = [...PIERNA_FAMILY];
const PUSH = ['pectorals', 'delts', 'triceps'];
const PULL = ['lats', 'upper-back', 'biceps', 'traps'];
const FULL_BODY = [
  'pectorals',
  'lats',
  'quads',
  'hamstrings',
  'delts',
  'abs',
  'triceps',
  'biceps',
  'glutes',
  'calves',
];

export function splitTemplates(split: RoutineSplit, days: number): DayTemplate[] {
  const n = clampDays(days);
  if (split === 'torso_piernas') {
    return Array.from({ length: n }, (_, i) => {
      const pair = Math.floor(i / 2);
      return i % 2 === 0
        ? {
            name: `Torso ${String.fromCharCode(65 + pair)}`,
            muscles: pair % 2 === 0 ? TORSO_A : TORSO_B,
          }
        : { name: `Piernas ${String.fromCharCode(65 + pair)}`, muscles: LEGS };
    });
  }
  if (split === 'push_pull_legs') {
    const base = [
      { name: 'Empuje', muscles: PUSH },
      { name: 'Tirón', muscles: PULL },
      { name: 'Piernas', muscles: LEGS },
    ];
    return Array.from({ length: n }, (_, i) => {
      const b = base[i % base.length];
      const round = Math.floor(i / base.length);
      return { name: round === 0 ? b.name : `${b.name} ${round + 1}`, muscles: b.muscles };
    });
  }
  return Array.from({ length: n }, (_, i) => {
    const start = (i * 3) % FULL_BODY.length;
    return {
      name: n === 1 ? 'Cuerpo completo' : `Cuerpo completo ${i + 1}`,
      muscles: [...FULL_BODY.slice(start), ...FULL_BODY.slice(0, start)],
    };
  });
}

function splitLabel(split: RoutineSplit | null): string | null {
  if (split === 'torso_piernas') {
    return 'torso / piernas';
  }
  if (split === 'push_pull_legs') {
    return 'empuje / tirón / piernas';
  }
  if (split === 'full_body') {
    return 'cuerpo completo';
  }
  return null;
}

function clampDays(days: number): number {
  return Math.max(1, Math.min(7, Math.round(Number(days) || 4)));
}

function maxExercisesPerDay(
  instructions: RoutineInstructions,
  profileMinutes?: number | null
): number {
  if (instructions.sequence) {
    const s = instructions.sequence;
    return s.warmupCount + s.primaryCount + s.secondaryCount + s.cooldownCount;
  }
  if (instructions.lowVolumeHighIntensity) {
    return 3;
  }
  const minutes = instructions.sessionMinutes ?? (Number(profileMinutes) || 60);
  if (minutes <= 45) {
    return 3;
  }
  if (minutes <= 75) {
    return 4;
  }
  if (minutes <= 105) {
    return 5;
  }
  return 6;
}

function volumeForGoal(
  level: string,
  lowVolume: boolean,
  goal: string
): { sets: number; reps: number } {
  const sets = level === 'beginner' ? 2 : level === 'advanced' ? 4 : 3;
  const reps = /fuerza/i.test(goal) ? 6 : /resistencia|grasa|perdida/i.test(goal) ? 15 : 10;
  if (!lowVolume) {
    return { sets, reps };
  }
  return { sets: Math.min(5, sets + 1), reps: Math.min(reps, 8) };
}

function maxSetsForLevel(level: string): number {
  if (level === 'beginner') {
    return 3;
  }
  if (level === 'advanced') {
    return 6;
  }
  return 5;
}

type PoolEx = ExerciseModes & {
  id: string;
  name: string;
  eq: string;
  gif: string;
  muscle: string;
  purpose?: ExercisePurpose;
  measurementMode?: MeasurementMode;
  targetWeightKg?: number;
  targetReps?: number;
  targetRepsCount?: number;
  targetDurationSec?: number;
};
type RoutineExercise = GeneratedRoutine['dayExercises'][number][number];

function normalizeEquipmentName(value: string): string {
  const normalized = String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[_-]+/g, ' ');
  const aliases: Record<string, string> = {
    barra: 'barbell',
    barras: 'barbell',
    mancuerna: 'dumbbell',
    mancuernas: 'dumbbell',
    maquina: 'machine',
    maquinas: 'machine',
    polea: 'cable',
    poleas: 'cable',
    'peso corporal': 'bodyweight',
    'sin equipo': 'none',
    ninguno: 'none',
    'no equipment': 'none',
    bandas: 'band',
    banda: 'band',
  };
  return aliases[normalized] || normalized;
}

function isNoEquipmentValue(value: string): boolean {
  const equipment = normalizeEquipmentName(value);
  return equipment === 'bodyweight' || equipment === 'none';
}

/** El peso corporal no es un implemento para preparación, movilidad o estiramiento. */
function isEquipmentFreePreparation(item: {
  purpose?: ExercisePurpose;
  equipment?: string;
  category?: string;
  name?: string;
  focus?: string;
}): boolean {
  return exercisePurpose(item) !== 'conventional' && isNoEquipmentValue(item.equipment || '');
}

/** "Máquinas" admite variantes del catálogo; poleas siguen siendo una opción separada. */
function equipmentMatches(actual: string, allowed: string[]): boolean {
  const actualKey = normalizeEquipmentName(actual);
  return allowed.some(value => {
    const selected = normalizeEquipmentName(value);
    if (selected === 'machine') {
      return ['machine', 'lever', 'smith', 'sled'].includes(actualKey);
    }
    return selected === actualKey;
  });
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Catálogo curado por músculo. Antes se enviaban los primeros 8 ejercicios
 * alfabéticos (estiramientos y bandas), lo que hacía que la IA repitiera
 * siempre lo mismo. Se filtran estiramientos, equipo y exclusiones, y se
 * prioriza fuerza/compuestos con una rotación estable por pedido.
 */
async function loadMusclePools(
  instructions: RoutineInstructions,
  seed: number,
  excludedIds: string[] = []
): Promise<Record<string, PoolEx[]>> {
  const rawMuscles = [...new Set(Object.values(GROUP_MAP))];
  const muscles = rawMuscles
    .flatMap(m => (m === '__piernas__' ? PIERNA_FAMILY : [m]))
    .filter(Boolean);
  const fetches = await Promise.allSettled(muscles.map(m => fetchByMuscle(m)));
  const excluded = new Set(excludedIds);
  const seen = new Set<string>();
  const pools: Record<string, PoolEx[]> = {};
  const warmupPool: PoolEx[] = [];
  const cardioPool: PoolEx[] = [];

  for (let i = 0; i < muscles.length; i++) {
    const r = fetches[i];
    if (r.status !== 'fulfilled' || !r.value?.exercises) {
      continue;
    }
    const muscle = muscles[i];
    const limit = instructions.priorities.includes(muscle) ? 16 : 12;
    const candidates = r.value.exercises
      .filter((e: Exercise) => !excluded.has(e.id) && !seen.has(e.id))
      // Excepciones documentadas (carga + distancia/tiempo) fuera del generador.
      .filter((e: Exercise) => !MEASUREMENT_EXCEPTION_IDS.includes(e.id))
      .filter((e: Exercise) => !matchesAny(e.name, instructions.excludes))
      .filter(
        (e: Exercise) =>
          !instructions.equipment?.length ||
          equipmentMatches(e.equipment, instructions.equipment) ||
          isEquipmentFreePreparation(e)
      )
      .map((e: Exercise) => {
        let score = 0;
        if (matchesAny(e.name, instructions.includes)) {
          score += 100;
        }
        if (e.category === 'strength') {
          score += 4;
        }
        score += Math.min(6, e.secondaryMuscles?.length || 0);
        if (instructions.priorities.includes(e.muscle)) {
          score += 5;
        }
        score += (hashStr(`${e.id}|${seed}`) % 1000) / 500;
        return { e, score, purpose: exercisePurpose(e) };
      });

    const conventional: typeof candidates = [];
    for (const item of candidates) {
      const { e, purpose } = item;
      const candidate: PoolEx = {
        id: e.id,
        name: e.name,
        eq: e.equipment,
        gif: e.gifUrl,
        muscle: e.muscle || muscle,
        purpose,
        ...modeFieldsOf(e),
      };
      if (purpose !== 'conventional') {
        warmupPool.push(candidate);
        seen.add(e.id);
        continue;
      }
      if (e.muscle === 'cardio' || e.bodyPart === 'cardio' || e.category === 'cardio') {
        cardioPool.push(candidate);
        seen.add(e.id);
        continue;
      }
      conventional.push(item);
    }

    const picked: PoolEx[] = [];
    for (const { e, purpose } of conventional.sort((a, b) => b.score - a.score)) {
      if (picked.length >= limit) {
        break;
      }
      if (seen.has(e.id)) {
        continue;
      }
      seen.add(e.id);
      picked.push({
        id: e.id,
        name: e.name,
        eq: e.equipment,
        gif: e.gifUrl,
        muscle: e.muscle || muscle,
        purpose,
        ...modeFieldsOf(e),
      });
    }
    pools[muscle] = picked;
  }

  // La IA también dispone de la biblioteca curada local de Althea. Este
  // catálogo incluye estiramientos/movilidad que no siempre aparecen en la API.
  const curatedWarmups: PoolEx[] = TRADITIONAL_SEEDS.filter(
    seed => seed.purpose === 'stretch' || seed.purpose === 'warmup' || seed.purpose === 'mobility'
  )
    .filter(seed => !excluded.has(seed.id) && !(seed.gymId && excluded.has(seed.gymId)))
    .filter(seed => !matchesAny(seed.name, instructions.excludes))
    .filter(
      seed =>
        !instructions.equipment?.length ||
        equipmentMatches(seed.equipment, instructions.equipment) ||
        isEquipmentFreePreparation({
          purpose: seed.purpose,
          equipment: seed.equipment,
          name: seed.name,
          focus: seed.focus,
        })
    )
    .map(seed => ({
      id: seed.gymId || seed.id,
      name: seed.name,
      eq: seed.equipment,
      gif: seed.gymId ? `${GYM_BASE}/api/es/exercises/${seed.gymId}.gif` : '',
      muscle: seed.muscle,
      purpose: seed.purpose,
      ...modeFieldsOf(seed),
    }));
  const warmRank = (p: PoolEx) => (p.purpose === 'stretch' ? 0 : p.purpose === 'warmup' ? 1 : 2);
  const uniqueWarmups = new Map([...curatedWarmups, ...warmupPool].map(item => [item.id, item]));
  pools.__warmup__ = [...uniqueWarmups.values()]
    .sort((a, b) => warmRank(a) - warmRank(b))
    .slice(0, 8);
  pools.__cardio__ = cardioPool.slice(0, 8);
  return pools;
}

type ModeContext = ReturnType<typeof modeContext>;
type ModeSource = ExerciseModes & { measurementMode?: MeasurementMode };

type ClassifiableSource = ModeSource & Partial<PoolEx> & { equipment?: string; category?: string };

/**
 * Modalidad del ejercicio: usa la declarada por la fuente y, si falta, cae en
 * el clasificador central (la fuente externa no trae `measurementModes`).
 */
function resolvedModes(source: ClassifiableSource): ExerciseModes {
  if (source.measurementModes?.length) {
    return source;
  }
  return (
    measurementModesFor({
      id: source.id,
      name: source.name,
      equipment: source.equipment ?? source.eq,
      category: source.category,
    }) ?? {}
  );
}

/** Propaga la modalidad del catálogo sin inventarla; lo ausente queda ausente. */
function modeFieldsOf(source: ClassifiableSource): Partial<PoolEx> {
  const modes = resolvedModes(source);
  const out: Partial<PoolEx> = {};
  if (modes.measurementModes) {
    out.measurementModes = modes.measurementModes;
  }
  if (modes.defaultMeasurementMode) {
    out.defaultMeasurementMode = modes.defaultMeasurementMode;
  }
  if (source.measurementMode) {
    out.measurementMode = source.measurementMode;
  }
  if (source.targetWeightKg !== undefined) {
    out.targetWeightKg = source.targetWeightKg;
  }
  if (source.targetReps !== undefined) {
    out.targetReps = source.targetReps;
  }
  if (source.targetRepsCount !== undefined) {
    out.targetRepsCount = source.targetRepsCount;
  }
  if (source.targetDurationSec !== undefined) {
    out.targetDurationSec = source.targetDurationSec;
  }
  return out;
}

function modeContextFor(
  exercise: ClassifiableSource
): ModeContext & { measurementMode: MeasurementMode } {
  const modes = resolvedModes(exercise);
  const base = modeContext(modes);
  const chosen = exercise.measurementMode ?? base.defaultMeasurementMode;
  if (!chosen) {
    throw new Error('El ejercicio no tiene modalidad canónica.');
  }
  return { ...modeContext(modes, chosen), measurementMode: chosen };
}

function measuredSetFor(exercise: RoutineExercise, mode: MeasurementMode): MeasuredSet {
  const normalized = exercise.normalizedSet;
  return {
    measurementMode: exercise.measurementMode ?? normalized?.measurementMode ?? mode,
    ...(exercise.weight !== undefined ? { weight: exercise.weight } : {}),
    ...(exercise.reps !== undefined ? { reps: exercise.reps } : {}),
    ...(exercise.targetWeightKg !== undefined
      ? { targetWeightKg: exercise.targetWeightKg }
      : normalized?.targetWeightKg !== undefined
        ? { targetWeightKg: normalized.targetWeightKg }
        : {}),
    ...(exercise.targetReps !== undefined
      ? { targetReps: exercise.targetReps }
      : normalized?.targetReps !== undefined
        ? { targetReps: normalized.targetReps }
        : {}),
    ...(exercise.targetRepsCount !== undefined
      ? { targetRepsCount: exercise.targetRepsCount }
      : {}),
    ...(exercise.targetDurationSec !== undefined
      ? { targetDurationSec: exercise.targetDurationSec }
      : normalized?.targetDurationSec !== undefined
        ? { targetDurationSec: normalized.targetDurationSec }
        : {}),
    ...(exercise.durationMin !== undefined ? { durationMin: exercise.durationMin } : {}),
  };
}

function validatedExercise(exercise: RoutineExercise, source: ModeSource = {}): RoutineExercise {
  const context = modeContextFor({
    ...source,
    ...exercise,
    measurementModes: exercise.measurementModes ?? source.measurementModes,
    defaultMeasurementMode: exercise.defaultMeasurementMode ?? source.defaultMeasurementMode,
  });
  const mode = context.measurementMode ?? context.defaultMeasurementMode;
  const canonical = {
    measurementModes: context.measurementModes,
    defaultMeasurementMode: context.defaultMeasurementMode,
  };
  if (!Number.isInteger(exercise.sets) || exercise.sets < 1) {
    throw new Error(`Series inválidas para ${exercise.exId}.`);
  }
  const set = measuredSetFor(exercise, mode);
  for (let index = 0; index < exercise.sets; index++) {
    const result = validateSetForMode(set, mode, canonical);
    if (!result.ok) {
      throw new Error(
        `${exercise.exId}: ${result.error || 'serie incompatible con la modalidad.'}`
      );
    }
  }
  return { ...exercise, ...context, modeContext: context };
}

// Etapa 4: validación final. Ninguna rutina se devuelve sin superar la
// validación de modalidades. Reutiliza validatedExercise/validateSetForMode.
export function assertRoutineModesValid(routine: GeneratedRoutine): void {
  const days = routine.dayExercises || {};
  for (const key of Object.keys(days)) {
    const day = Number(key);
    days[day] = (days[day] || []).map(exercise => {
      // Etapa 4: rechazar ejercicios sin modalidad válida; no aceptar compatibilidad histórica.
      if (!Array.isArray(exercise.measurementModes) || exercise.measurementModes.length === 0) {
        throw new Error(`${exercise.exId}: ejercicio sin modalidad válida.`);
      }
      return validatedExercise(exercise);
    });
  }
}

// (Duración por defecto 45 s importada de measurementCatalog; las
// preparaciones la ajustan en makePrep.)

function newExercise(c: PoolEx, sets: number, reps: number): RoutineExercise {
  const base: RoutineExercise = {
    id: uid(),
    exId: c.id,
    name: c.name,
    muscle: c.muscle,
    sets,
    gifUrl: c.gif || `${GYM_BASE}/api/es/exercises/${c.id}.gif`,
  };
  const context = modeContextFor(c);
  const exercise: RoutineExercise = {
    ...base,
    // DURATION no exige ni inventa repeticiones ni peso.
    ...(context.measurementMode === 'DURATION' ? {} : { reps }),
    ...(context.measurementMode === 'WEIGHT_REPS' ? { weight: c.targetWeightKg ?? 0 } : {}),
    ...(context.measurementMode === 'DURATION'
      ? { targetDurationSec: c.targetDurationSec ?? DEFAULT_TARGET_DURATION_SEC }
      : {}),
  };
  return validatedExercise(exercise, c);
}

function fillDay(
  list: RoutineExercise[],
  muscles: string[],
  pools: Record<string, PoolEx[]>,
  used: Set<string>,
  target: number,
  make: (c: PoolEx) => RoutineExercise,
  allowUsed: boolean
) {
  const groups = muscles.filter(m => (pools[m]?.length ?? 0) > 0);
  const order = groups.length
    ? groups
    : Object.keys(pools).filter(m => !m.startsWith('__') && m !== 'cardio');
  for (let round = 0; list.length < target; round++) {
    let added = false;
    for (const m of order) {
      const cand = (pools[m] || []).find(
        c => !list.some(x => x.exId === c.id) && (allowUsed || !used.has(c.id))
      );
      if (!cand) {
        continue;
      }
      list.push(validatedExercise(make(cand), cand));
      used.add(cand.id);
      added = true;
      if (list.length >= target) {
        break;
      }
    }
    if (!added) {
      break;
    }
  }
}

type DayEntry = { name: string; muscles: string[]; list: RoutineExercise[]; max: number };

function ensureIncludes(
  days: DayEntry[],
  catalog: PoolEx[],
  instructions: RoutineInstructions,
  make: (c: PoolEx) => RoutineExercise
) {
  for (const term of instructions.includes) {
    if (days.some(d => d.list.some(x => matchesAny(x.name || '', [term])))) {
      continue;
    }
    const cand = catalog.find(c => matchesAny(c.name, [term]));
    if (!cand) {
      continue;
    }
    const target = days.find(d => d.muscles.includes(cand.muscle)) || days[0];
    if (!target || target.list.some(x => x.exId === cand.id)) {
      continue;
    }
    if (target.list.length >= target.max) {
      const idx = [...target.list]
        .reverse()
        .findIndex(x => !matchesAny(x.name || '', instructions.includes));
      if (idx >= 0) {
        target.list.splice(target.list.length - 1 - idx, 1);
      }
    }
    target.list.push(validatedExercise(make(cand), cand));
  }
}

function resolveCatalog(
  raw: any,
  catalog: Map<string, PoolEx>,
  instructions: RoutineInstructions
): PoolEx | null {
  const id = String(raw?.exId || raw?.id || '').trim();
  const direct = catalog.get(id);
  if (direct && !matchesAny(direct.name, instructions.excludes)) {
    return direct;
  }
  const wanted = String(raw?.name || '').trim();
  if (!wanted) {
    return null;
  }
  for (const c of catalog.values()) {
    if (matchesTerm(c.name, wanted)) {
      return c;
    }
  }
  return null;
}

type SequenceRole = 'warmup' | 'primary' | 'secondary' | 'cooldown';

function applyRequestedSequence(
  entry: DayEntry,
  pools: Record<string, PoolEx[]>,
  wants: UserWants,
  instructions: RoutineInstructions,
  make: (c: PoolEx) => RoutineExercise,
  dayIndex = 0
): RoutineExercise[] {
  const s = instructions.sequence;
  if (!s) {
    return entry.list;
  }
  const eligible = (items: PoolEx[]) =>
    items
      .filter(c => c.purpose === undefined || c.purpose === 'conventional')
      .filter(c => !matchesAny(c.name, instructions.excludes));
  const keys = Object.keys(pools).filter(k => !k.startsWith('__') && k !== 'cardio');
  const preferred = [
    ...parseDayMuscles(wants.focus || ''),
    ...entry.list.map(e => e.muscle || ''),
    ...entry.muscles,
  ].filter((m, i, a) => m && m !== 'cardio' && a.indexOf(m) === i);
  const counts = new Map<string, number>();
  for (const e of entry.list) {
    if (e.muscle && e.muscle !== 'cardio') {
      counts.set(e.muscle, (counts.get(e.muscle) || 0) + 1);
    }
  }
  const order = [
    ...preferred,
    ...[...counts.entries()].sort((a, b) => b[1] - a[1]).map(([m]) => m),
    ...keys,
  ].filter((m, i, a) => keys.includes(m) && a.indexOf(m) === i);
  const primaryMuscle = order.find(m => eligible(pools[m] || []).length >= s.primaryCount);
  if (!primaryMuscle) {
    throw new Error(
      `No se encontraron ${s.primaryCount} ejercicios del grupo muscular principal en el catálogo disponible.`
    );
  }
  const pairs: Record<string, string[]> = {
    pectorals: ['triceps', 'delts'],
    lats: ['biceps', 'upper-back'],
    'upper-back': ['biceps', 'lats'],
    biceps: ['triceps', 'forearms'],
    triceps: ['biceps', 'pectorals'],
    delts: ['traps', 'triceps'],
    quads: ['hamstrings', 'glutes'],
    hamstrings: ['quads', 'glutes'],
    glutes: ['quads', 'hamstrings'],
    calves: ['quads', 'hamstrings'],
    abs: ['spine', 'traps'],
    traps: ['delts', 'upper-back'],
  };
  const secondaryOrder = [
    ...order.filter(m => m !== primaryMuscle),
    ...(pairs[primaryMuscle] || []),
    ...keys,
  ].filter((m, i, a) => m !== primaryMuscle && a.indexOf(m) === i);
  const secondaryMuscle = secondaryOrder.find(
    m => eligible(pools[m] || []).length >= s.secondaryCount
  );
  if (!secondaryMuscle) {
    throw new Error(
      `No se encontraron ${s.secondaryCount} ejercicios de un grupo muscular secundario distinto.`
    );
  }
  const warmPool = (pools.__warmup__ || []).slice().sort((a, b) => {
    const rank = (p: PoolEx) => (p.purpose === 'stretch' ? 0 : p.purpose === 'warmup' ? 1 : 2);
    return rank(a) - rank(b);
  });
  const cardioPool = eligible(pools.__cardio__ || []);
  if (warmPool.length < s.warmupCount) {
    throw new Error(
      'El catálogo no devolvió ejercicios de estiramiento/calentamiento. No se generó una rutina incompleta.'
    );
  }
  if (cardioPool.length < s.cooldownCount) {
    throw new Error(
      'El catálogo no devolvió ejercicios de cardio suave. No se generó una rutina incompleta.'
    );
  }

  const old = new Map(entry.list.map(e => [e.exId, e]));
  const picked = (items: PoolEx[], n: number, rotate = false) => {
    const existing = new Set(entry.list.map(e => e.exId));
    const sorted = [...items].sort(
      (a, b) => Number(existing.has(b.id)) - Number(existing.has(a.id))
    );
    const start = rotate && sorted.length ? (dayIndex * n) % sorted.length : 0;
    const ordered = rotate ? [...sorted.slice(start), ...sorted.slice(0, start)] : sorted;
    return ordered.slice(0, n).map(c => (old.get(c.id) ? { ...old.get(c.id)! } : make(c)));
  };
  const mark = (items: RoutineExercise[], role: SequenceRole) =>
    items.map(e => ({ ...e, sequenceRole: role }));
  const warm = mark(picked(warmPool, s.warmupCount, true), 'warmup').map(e => ({
    ...e,
    isStretch: true,
    sets: 1,
    restSec: 15,
    supersetId: null,
    supersetOrder: null,
  }));
  const main = mark(picked(eligible(pools[primaryMuscle] || []), s.primaryCount), 'primary');
  const secondary = mark(
    picked(eligible(pools[secondaryMuscle] || []), s.secondaryCount),
    'secondary'
  );
  const cool = mark(picked(cardioPool, s.cooldownCount, true), 'cooldown').map(e => ({
    ...e,
    sets: 1,
    restSec: 0,
    supersetId: null,
    supersetOrder: null,
  }));
  if (s.primarySupersets) {
    for (let i = 0; i + 1 < main.length; i += 2) {
      const id = `ai-ss-${entry.name.replace(/[^a-z0-9]/gi, '').toLowerCase()}-${i / 2 + 1}`;
      main[i] = { ...main[i], supersetId: id, supersetOrder: 0, transitionRestSec: 15 };
      main[i + 1] = { ...main[i + 1], supersetId: id, supersetOrder: 1, transitionRestSec: 15 };
    }
  }
  const poolSourceFor = (exercise: RoutineExercise): ModeSource =>
    Object.values(pools)
      .flat()
      .find(c => c.id === exercise.exId) ?? exercise;
  return [...warm, ...main, ...secondary, ...cool].map(exercise =>
    validatedExercise(exercise, poolSourceFor(exercise))
  );
}

function normalizeRoutine(
  parsed: any,
  wants: UserWants,
  instructions: RoutineInstructions,
  ctx: { profile: any; exercises: Record<string, PoolEx[]> }
): GeneratedRoutine {
  const days = clampDays(instructions.days ?? wants.daysPerWeek);
  const previous: any[] = Array.isArray(parsed.cycle?.trainingDays)
    ? parsed.cycle.trainingDays
    : [];
  // La rutina principal solo puede resolver ejercicios convencionales.
  // Preparación, estiramientos y cardio se agregan después desde pools separados.
  const catalog = new Map<string, PoolEx>();
  for (const [muscle, list] of Object.entries(ctx.exercises)) {
    if (muscle.startsWith('__') || muscle === 'cardio') {
      continue;
    }
    for (const e of list) {
      if (e.purpose && e.purpose !== 'conventional') {
        continue;
      }
      catalog.set(e.id, { ...e, muscle: e.muscle || muscle });
    }
  }
  const catalogList = [...catalog.values()];
  const allMuscles = [
    ...new Set(
      Object.entries(ctx.exercises)
        .filter(([key]) => !key.startsWith('__') && key !== 'cardio')
        .flatMap(([, list]) => list.map(e => e.muscle))
    ),
  ];
  const max = maxExercisesPerDay(instructions, ctx.profile?.sessionDurationMin);
  const min = Math.min(3, max);
  const level =
    instructions.level || wants.level || (ctx.profile?.experienceLevel as string) || 'intermediate';
  const v = volumeForGoal(level, instructions.lowVolumeHighIntensity, wants.goal);
  const make = (c: PoolEx) => newExercise(c, v.sets, v.reps);
  const used = new Set<string>();
  const entries: DayEntry[] = [];

  const explicit = instructions.split ? splitTemplates(instructions.split, days) : null;
  for (let i = 0; i < days; i++) {
    const oldDay = previous[i];
    const oldN = oldDay?.n ?? i + 1;
    const rawList: any[] = Array.isArray(parsed.dayExercises?.[oldN])
      ? parsed.dayExercises[oldN]
      : [];
    const name = explicit?.[i]?.name || oldDay?.name || `Día ${i + 1}`;
    const parsedMuscles = parseDayMuscles(name);
    const muscles = explicit?.[i]?.muscles?.length
      ? explicit[i].muscles
      : parsedMuscles.length
        ? parsedMuscles
        : allMuscles;
    const list: RoutineExercise[] = [];
    const seenDay = new Set<string>();

    for (const raw of rawList) {
      if (list.length >= max) {
        break;
      }
      const hit = resolveCatalog(raw, catalog, instructions);
      if (!hit || seenDay.has(hit.id) || used.has(hit.id)) {
        continue;
      }

      let context: ModeContext & { measurementMode: MeasurementMode };
      try {
        // La modalidad proviene exclusivamente del catálogo; la IA no puede alterarla.
        context = modeContextFor(hit);
      } catch {
        continue;
      }
      const validated = validateSetForMode(raw, context.measurementMode, hit);
      if (!validated.ok || !validated.normalized) {
        continue;
      }

      seenDay.add(hit.id);
      used.add(hit.id);
      const normalized = validated.normalized;
      const sets = clampNum(Number(raw?.sets) || v.sets, 1, maxSetsForLevel(level));
      let normalizedSet = normalized;
      let reps: number | undefined;
      let weight: number | undefined;

      if (normalized.measurementMode !== 'DURATION') {
        reps = normalized.targetReps;
        if (instructions.lowVolumeHighIntensity && reps !== undefined) {
          reps = clampNum(reps, 4, 10);
        }
        normalizedSet = { ...normalized, targetReps: reps };
        if (normalized.measurementMode === 'WEIGHT_REPS') {
          weight = normalized.targetWeightKg;
        }
      }

      list.push({
        id: uid(),
        exId: hit.id,
        name: hit.name,
        muscle: hit.muscle,
        sets,
        ...(reps !== undefined ? { reps } : {}),
        ...(weight !== undefined ? { weight } : {}),
        ...context,
        measurementMode: context.measurementMode,
        normalizedSet,
        ...(normalized.targetDurationSec !== undefined
          ? { targetDurationSec: normalized.targetDurationSec }
          : {}),
        gifUrl: hit.gif || `${GYM_BASE}/api/es/exercises/${hit.id}.gif`,
        restSec: Number(raw?.restSec) > 0 ? Number(raw.restSec) : undefined,
        supersetId: raw?.supersetId ? String(raw.supersetId) : undefined,
        supersetOrder: raw?.supersetId ? Number(raw.supersetOrder) || 0 : undefined,
      });
    }

    fillDay(list, muscles, ctx.exercises, used, max, make, false);
    if (list.length < min) {
      fillDay(list, muscles, ctx.exercises, used, min, make, true);
    }
    entries.push({ name, muscles, list, max });
  }

  ensureIncludes(entries, catalogList, instructions, make);
  if (isCrossfitModality(wants.modality)) {
    entries.forEach((d, i) => {
      d.name = `WOD ${i + 1}`;
    });
  }

  // Recorte: el pedido de duración/volumen puede imponer un máximo menor al de la IA.
  for (const d of entries) {
    if (d.list.length <= d.max) {
      continue;
    }
    const keep = d.list.filter(x => matchesAny(x.name || '', instructions.includes));
    const rest = d.list.filter(x => !keep.includes(x)).slice(0, Math.max(0, d.max - keep.length));
    d.list.length = 0;
    d.list.push(...keep, ...rest);
  }

  // Superseries: solo bloques con 2+ integrantes reales del mismo día.
  entries.forEach((entry, idx) => {
    const dayN = idx + 1;
    const byBlock = new Map<string, any[]>();
    for (const ex of entry.list) {
      if (!ex.supersetId) {
        continue;
      }
      const list = byBlock.get(ex.supersetId) || [];
      list.push(ex);
      byBlock.set(ex.supersetId, list);
    }
    const valid = new Set(
      [...byBlock.entries()].filter(([, list]) => list.length >= 2).map(([id]) => id)
    );
    let order = 0;
    for (const ex of entry.list) {
      if (ex.supersetId && valid.has(ex.supersetId)) {
        ex.supersetId = `ss-${dayN}-${ex.supersetId}`;
        ex.supersetOrder = order++;
        ex.transitionRestSec = 15;
      } else {
        ex.supersetId = null;
        ex.supersetOrder = null;
      }
    }
  });

  if (instructions.sequence) {
    for (const [dayIndex, entry] of entries.entries()) {
      entry.list = applyRequestedSequence(
        entry,
        ctx.exercises,
        wants,
        instructions,
        make,
        dayIndex
      );
      entry.max = entry.list.length;
    }
  }
  parsed.cycle.trainingDays = entries.map((d, i) => ({ n: i + 1, name: d.name }));
  parsed.dayExercises = Object.fromEntries(entries.map((d, i) => [i + 1, d.list]));

  // weekMap: exactamente los días elegidos, sin referencias a días recortados.
  const rawWeek: any[] = Array.isArray(parsed.cycle.weekMap) ? parsed.cycle.weekMap : [];
  const selectedWeekdays = [
    ...new Set(
      (wants.availableDays || []).map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6)
    ),
  ].slice(0, days);
  const weekMap: (number | null)[] = Array(7).fill(null);
  if (selectedWeekdays.length === days) {
    selectedWeekdays.forEach((dow, i) => {
      weekMap[dow] = i + 1;
    });
  } else {
    for (let dow = 0; dow < 7; dow++) {
      const value = Number(rawWeek[dow]);
      if (Number.isFinite(value) && value >= 1 && value <= days && !weekMap.includes(value)) {
        weekMap[dow] = value;
      }
    }
    for (let d = 1; d <= days; d++) {
      if (weekMap.includes(d)) {
        continue;
      }
      const free = [1, 2, 3, 4, 5, 6, 0].find(i => weekMap[i] === null);
      if (free !== undefined) {
        weekMap[free] = d;
      }
    }
  }
  parsed.cycle.weekMap = weekMap;

  if (!parsed.explanation) {
    parsed.explanation = {
      goal: wants.goal,
      method: parsed.cycle.methodJustification || 'Método seleccionado por IA',
      distribution: `${days} días por semana`,
      intensity: 'Moderada a alta según nivel',
      progression: 'Aumentar carga o repeticiones cada semana',
      keyFeatures: [
        'Personalizada por IA',
        'Basada en tu perfil',
        'Ejercicios verificados',
        ...(isCrossfitModality(wants.modality)
          ? ['Modalidad CrossFit: sesiones funcionales/WOD.']
          : []),
      ],
    };
  }
  if (
    (!Array.isArray(parsed.explanation.priorities) || parsed.explanation.priorities.length === 0) &&
    instructions.priorities.length > 0
  ) {
    parsed.explanation.priorities = instructions.priorities.map(m => displayMuscle(m));
  }
  return parsed as GeneratedRoutine;
}

function applySessionPreparation(
  routine: GeneratedRoutine,
  wants: UserWants,
  exercises: Record<string, PoolEx[]>
): GeneratedRoutine {
  const warmups = exercises.__warmup__ || [];
  const warmupCandidates = warmups.filter(x => x.purpose === 'warmup' || x.purpose === 'mobility');
  const stretchCandidates = warmups.filter(x => x.purpose === 'stretch');
  const cardio = exercises.__cardio__ || [];
  const usedWarmups = new Set<string>();
  const usedStretches = new Set<string>();
  const usedCardio = new Set<string>();
  const makePrep = (
    item: PoolEx,
    role: 'warmup' | 'cooldown',
    stretch = false
  ): RoutineExercise => {
    const context = modeContextFor(item);
    const mode = context.measurementMode ?? context.defaultMeasurementMode;
    const prep: RoutineExercise = {
      ...newExercise(item, 1, 1),
      restSec: 0,
      sequenceRole: role,
      isStretch: stretch,
    };
    if (mode === 'DURATION') {
      delete prep.reps;
      // La preparación se prescribe en minutos (3/5), no en el default 45 s.
      delete prep.targetDurationSec;
      prep.durationMin = role === 'cooldown' ? 5 : 3;
    }
    return validatedExercise(prep, item);
  };
  const pickRotating = (
    pool: PoolEx[],
    dayIndex: number,
    usedToday: Set<string>,
    usedAcrossWeek: Set<string>
  ): PoolEx | undefined => {
    if (!pool.length) {
      return undefined;
    }
    const offset = dayIndex % pool.length;
    const ordered = [...pool.slice(offset), ...pool.slice(0, offset)];
    return (
      ordered.find(item => !usedToday.has(item.id) && !usedAcrossWeek.has(item.id)) ||
      ordered.find(item => !usedToday.has(item.id))
    );
  };
  const dayKeys = Object.keys(routine.dayExercises).sort((a, b) => Number(a) - Number(b));
  for (let dayIndex = 0; dayIndex < dayKeys.length; dayIndex++) {
    const key = dayKeys[dayIndex];
    const core = routine.dayExercises[Number(key)] || [];
    const usedToday = new Set<string>(core.map(ex => ex.exId));
    const before: RoutineExercise[] = [];
    const after: RoutineExercise[] = [];
    const hasWarmup = core.some(ex => ex.sequenceRole === 'warmup');
    const hasStretch = core.some(ex => ex.isStretch);
    const hasCardio = core.some(
      ex => ex.muscle === 'cardio' || (ex.sequenceRole === 'cooldown' && !ex.isStretch)
    );
    if (wants.warmupEnabled && !hasWarmup) {
      const item = pickRotating(warmupCandidates, dayIndex, usedToday, usedWarmups);
      if (item) {
        before.push(makePrep(item, 'warmup'));
        usedToday.add(item.id);
        usedWarmups.add(item.id);
      }
    }
    if ((wants.cardioTiming === 'start' || wants.cardioTiming === 'both') && !hasCardio) {
      const item = pickRotating(cardio, dayIndex, usedToday, usedCardio);
      if (item) {
        before.push(makePrep(item, 'cooldown'));
        usedToday.add(item.id);
        usedCardio.add(item.id);
      }
    }
    if (wants.stretchingEnabled && !hasStretch) {
      const item = pickRotating(stretchCandidates, dayIndex, usedToday, usedStretches);
      if (item) {
        after.push(makePrep(item, 'cooldown', true));
        usedToday.add(item.id);
        usedStretches.add(item.id);
      } else {
        throw new Error(
          'No se encontró un estiramiento compatible en el catálogo. La rutina no se guardó incompleta.'
        );
      }
    }
    if ((wants.cardioTiming === 'end' || wants.cardioTiming === 'both') && !hasCardio) {
      const item = pickRotating(cardio, dayIndex, usedToday, usedCardio);
      if (item) {
        after.push(makePrep(item, 'cooldown'));
        usedToday.add(item.id);
        usedCardio.add(item.id);
      }
    }
    routine.dayExercises[Number(key)] = [...before, ...core, ...after];
  }
  return routine;
}

function clampNum(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function isAvailable(): boolean {
  try {
    return getProxyUrl().length > 0;
  } catch {
    return false;
  }
}

function goalToMethodId(goal: string): TrainingMethodId {
  const g = goal.toLowerCase();
  if (g.includes('fuerza')) {
    return 'strength';
  }
  if (g.includes('perdida_grasa') || g.includes('grasa')) {
    return 'hiit';
  }
  if (g.includes('resistencia')) {
    return 'strength_endurance';
  }
  if (g.includes('hipertrofia')) {
    return 'hypertrophy';
  }
  return 'hypertrophy';
}

// Fallback local 100% offline — usa misma estructura que IA pero sin API.
// Declara explícitamente qué instrucciones aplica y cuáles no puede interpretar.
async function generateRoutineFallback(
  wants: UserWants,
  instructions: RoutineInstructions,
  reason?: string
): Promise<GeneratedRoutine> {
  const methodId = wants.methodId || goalToMethodId(wants.goal);
  const { buildCycleFromMethod } = await import('@/utils/cycle');
  const cycle = buildCycleFromMethod(methodId, undefined, todayKey());
  const desiredDays = clampDays(instructions.days ?? wants.daysPerWeek);
  const profile: any = (await db.userProfile.get('me').catch(() => null)) || {};
  const seed = hashStr([wants.description || '', wants.goal, wants.focus, desiredDays].join('|'));
  const excludedIds = [
    ...new Set([...(profile.excludedExercises || []), ...(wants.excludedExerciseIds || [])]),
  ];
  const pools = await loadMusclePools(instructions, seed, excludedIds);
  const catalog = Object.values(pools).flat();
  const fallbackMuscles = FULL_BODY.slice(0, 6);
  const templates: DayTemplate[] = instructions.split
    ? splitTemplates(instructions.split, desiredDays)
    : Array.from({ length: desiredDays }, (_, i) => {
        const name =
          cycle.trainingDays[i % Math.max(1, cycle.trainingDays.length)]?.name || `Día ${i + 1}`;
        const parsed = parseDayMuscles(name);
        return { name, muscles: parsed.length ? parsed : fallbackMuscles };
      });
  const max = maxExercisesPerDay(instructions, profile.sessionDurationMin);
  const min = Math.min(3, max);
  const level =
    instructions.level || wants.level || (profile.experienceLevel as string) || 'intermediate';
  const v = volumeForGoal(level, instructions.lowVolumeHighIntensity, wants.goal);
  const make = (c: PoolEx) => newExercise(c, v.sets, v.reps);
  const used = new Set<string>();
  const entries: DayEntry[] = [];

  for (const t of templates) {
    const list: RoutineExercise[] = [];
    fillDay(list, t.muscles, pools, used, max, make, false);
    if (list.length < min) {
      fillDay(list, t.muscles, pools, used, min, make, true);
    }
    entries.push({ name: t.name, muscles: t.muscles, list, max });
  }
  ensureIncludes(entries, catalog, instructions, make);
  if (instructions.sequence) {
    for (const entry of entries) {
      entry.list = applyRequestedSequence(entry, pools, wants, instructions, make);
      entry.max = entry.list.length;
    }
  }
  if (isCrossfitModality(wants.modality)) {
    entries.forEach((d, i) => {
      d.name = `WOD ${i + 1}`;
    });
  }

  const weekMap: (number | null)[] = [null, null, null, null, null, null, null];
  const selectedDays = [
    ...new Set(
      (wants.availableDays || []).map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6)
    ),
  ].slice(0, desiredDays);
  (selectedDays.length === desiredDays
    ? selectedDays
    : [1, 2, 3, 4, 5, 6, 0].slice(0, desiredDays)
  ).forEach((dow, i) => {
    weekMap[dow] = i + 1;
  });

  const label = splitLabel(instructions.split);
  const applied: string[] = [];
  if (instructions.split) {
    applied.push(`split ${label}`);
  }
  if (instructions.sessionMinutes) {
    applied.push(`sesiones de ${instructions.sessionMinutes} min`);
  }
  if (instructions.priorities.length) {
    applied.push(`prioridad ${instructions.priorities.map(displayMuscle).join(', ')}`);
  }
  if (instructions.equipment) {
    applied.push('equipo permitido');
  }
  if (instructions.excludes.length) {
    applied.push('exclusiones');
  }
  if (instructions.lowVolumeHighIntensity) {
    applied.push('menos ejercicios y más intensidad');
  }

  return {
    name: isCrossfitModality(wants.modality)
      ? `Rutina CrossFit — ${desiredDays} días`
      : `Rutina ${wants.goal} — ${desiredDays} días${label ? ` (${label})` : ''}`,
    cycle: {
      ...cycle,
      trainingDays: entries.map((d, i) => ({ n: i + 1, name: d.name })),
      weekMap,
      methodId,
      methodJustification: `Método ${methodId} por objetivo ${wants.goal}${label ? ` y split ${label}` : ''}.`,
    },
    dayExercises: Object.fromEntries(entries.map((d, i) => [i + 1, d.list])),
    explanation: {
      goal: wants.goal,
      method: methodId,
      distribution: `${desiredDays} días/semana${label ? ` — ${label}` : ''}`,
      intensity: instructions.lowVolumeHighIntensity
        ? 'Alta: menos ejercicios, más series'
        : 'Moderada (ajustable en cada serie)',
      progression: instructions.gradualProgression
        ? 'Progresión gradual: sumá carga o reps de a poco'
        : 'Subí 2.5 kg cuando completes todas las reps',
      keyFeatures: [
        reason || 'Generada localmente: no hay IA externa configurada.',
        applied.length
          ? `Aplica del pedido: ${applied.join(', ')}.`
          : 'Aplica días, foco, equipo y exclusiones disponibles.',
        'No interpreta condiciones narrativas fuera de días, split, duración, prioridades, equipo y exclusiones.',
        'Ejercicios verificados del catálogo.',
        ...(isCrossfitModality(wants.modality)
          ? ['Modalidad CrossFit: sesiones funcionales/WOD.']
          : []),
      ],
      priorities: instructions.priorities.map(m => displayMuscle(m)),
    },
  };
}

function uid(): string {
  return `ai-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function canRequestNow(): { ok: boolean; waitSec: number } {
  try {
    const last = Number(localStorage.getItem(RATE_LIMIT_KEY) || '0');
    const elapsed = Date.now() - last;
    if (elapsed < MIN_GAP_MS) {
      return { ok: false, waitSec: Math.ceil((MIN_GAP_MS - elapsed) / 1000) };
    }
    return { ok: true, waitSec: 0 };
  } catch {
    return { ok: true, waitSec: 0 };
  }
}

function markRequested() {
  try {
    localStorage.setItem(RATE_LIMIT_KEY, String(Date.now()));
  } catch {
    /* noop */
  }
}

type CompactEx = PoolEx;

async function collectContext(
  instructions: RoutineInstructions,
  seed: number,
  historyOptions: string[] = [],
  excludedExerciseIds: string[] = []
): Promise<{
  profile: any;
  history: string;
  style: any;
  methodName: string;
  exercises: Record<string, CompactEx[]>;
}> {
  const profile = ((await db.userProfile.get('me').catch(() => null)) as any) || {};
  // Método vigente de la planificación (canónico). Snapshot profile.cycle como
  // fallback; 'hypertrophy' solo si no hay ninguna fuente (comportamiento previo).
  let canonicalMethodId: string | null = null;
  try {
    const { getActiveVersion, PROFILE_SCOPE } = await import('@/services/planning/cycleVersions');
    const pv = await getActiveVersion(PROFILE_SCOPE).catch(() => null);
    canonicalMethodId = pv?.methodId ?? pv?.cycle?.methodId ?? null;
  } catch {
    /* noop */
  }
  const coachingMethod = (profile?.coachMethodView ||
    canonicalMethodId ||
    profile?.cycle?.methodId ||
    'hypertrophy') as TrainingMethodId;
  const style = METHOD_COACHING_STYLES[coachingMethod];
  const method = getMethod(coachingMethod);

  let history = '';
  try {
    const selected = new Set(historyOptions);
    const sessions: any[] = await db.trainingSessions.toArray().catch(() => []);
    const done = sessions
      .filter(s => ['COMPLETED', 'PARTIAL'].includes(s.sessionStatus))
      .sort((a, b) => (a.calendarDate || '').localeCompare(b.calendarDate || ''))
      .slice(-4);
    const lines: string[] = [];
    for (const session of done) {
      const exercises: any[] = await db.sessionExercises
        .where('sessionId')
        .equals(session.id)
        .toArray()
        .catch(() => []);
      if (selected.has('previousRoutine')) {
        const names = exercises.slice(0, 5).map(e => e.exerciseName || e.exerciseId);
        lines.push(`${session.calendarDate} ${session.sessionStatus}: ${names.join(',')}`);
      }
      if (selected.has('replaced')) {
        const replaced = exercises
          .filter(e => e.status === 'REPLACED' || e.replacement)
          .map(
            e =>
              `${e.exerciseName || e.exerciseId}→${e.replacement?.replacementExerciseId || 'reemplazo'} (${e.replacement?.reason || 'motivo no registrado'})`
          );
        if (replaced.length) {
          lines.push(`Reemplazos: ${replaced.slice(0, 4).join(';')}`);
        }
      }
      if (selected.has('skipped')) {
        const skipped = exercises
          .filter(e => e.status === 'SKIPPED')
          .map(
            e =>
              `${e.exerciseName || e.exerciseId}: ${e.skipReason || e.skipComment || 'sin motivo'}`
          );
        if (skipped.length) {
          lines.push(`Omitidos: ${skipped.slice(0, 4).join(';')}`);
        }
      }
      if (selected.has('observations')) {
        const notes = exercises
          .filter(e => e.observation?.text || e.notes)
          .map(e => `${e.exerciseName || e.exerciseId}: ${e.observation?.text || e.notes}`);
        if (notes.length) {
          lines.push(`Observaciones: ${notes.slice(0, 4).join(';')}`);
        }
      }
      if (selected.has('loadsReps')) {
        const sets: any[] = await db
          .table('setRecords')
          .where('sessionId')
          .equals(session.id)
          .toArray()
          .catch(() => []);
        const actual = sets
          .filter(
            set =>
              set.status === 'COMPLETED' &&
              // DURATION no es peso×reps: se excluye de "cargas/reps reales".
              set.measurementMode !== 'DURATION' &&
              ((set.actualReps ?? 0) > 0 ||
                (set.actualWeight !== null && set.actualWeight !== undefined))
          )
          .slice(0, 8)
          .map(set => `${set.exerciseId} ${set.actualWeight ?? 'sin peso'}kg×${set.actualReps}`);
        if (actual.length) {
          lines.push(`Cargas/reps reales: ${actual.join(';')}`);
        }
      }
    }
    const surveys: any[] = await db.postWorkoutSurveys.toArray().catch(() => []);
    const recentSurveys = surveys
      .sort((a, b) => (a.calendarDate || '').localeCompare(b.calendarDate || ''))
      .slice(-4);
    const painSignals = recentSurveys
      .filter(s => s.pain === 1)
      .map(s => `${s.calendarDate}: ${s.painZone || 'zona no indicada'} ${s.painDetail || ''}`);
    if (painSignals.length) {
      lines.push(`ALERTA DE DOLOR (siempre obligatoria): ${painSignals.join(';')}`);
    }
    if (selected.has('rating') && recentSurveys.length) {
      lines.push(
        `Valoración de sesiones (1-5): ${recentSurveys.map(s => s.sessionRating).join(',')}`
      );
    }
    history = lines.join(' | ').slice(0, 2400);
  } catch {
    /* el historial nunca debe bloquear una rutina nueva */
  }

  const excludedIds = [...new Set([...(profile.excludedExercises || []), ...excludedExerciseIds])];
  const exercises = await loadMusclePools(instructions, seed, excludedIds);
  return { profile, history, style, methodName: method?.nameEs || coachingMethod, exercises };
}

function buildPrompt(
  ctx: {
    profile: any;
    history: string;
    style: any;
    methodName: string;
    exercises: Record<string, CompactEx[]>;
  },
  wants: UserWants,
  instructions: RoutineInstructions,
  corrections: string[] = []
): string {
  const p = ctx.profile || {};
  const today = todayKey();
  const days = clampDays(instructions.days ?? wants.daysPerWeek);
  // El pedido explícito manda sobre la preferencia por defecto del perfil.
  const time =
    instructions.sessionMinutes ??
    wants.durationMin ??
    (Number(p.sessionDurationMin || p.schedule?.sessionDurationMin) || 60);
  const maxPerDay = maxExercisesPerDay(instructions, time);
  const level = wants.level || instructions.level || p.experienceLevel || 'intermediate';
  const allowed = instructions.equipment || wants.allowedEquipment || p.equipment || [];
  const equipment = allowed.join(', ') || 'gimnasio';
  const rawDescription = (wants.description || '').trim();
  // El wizard envía un resumen interno de datos ya presentes en campos estructurados.
  // No volver a presentarlo como texto libre porque puede contradecir las restricciones.
  const description = rawDescription.startsWith(
    'Preferencias estructuradas del generador de rutinas.'
  )
    ? ''
    : rawDescription;
  const label = splitLabel(instructions.split);
  const exactDays =
    wants.availableDays?.length === days
      ? wants.availableDays
          .map(d => ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'][d])
          .join(', ')
      : '';
  const selectedMethod = wants.methodId ? getMethod(wants.methodId) : null;
  const coachStyleText: Record<string, string> = {
    profesional: 'comunicación técnica, equilibrada y explicaciones claras basadas en evidencia',
    motivacional: 'refuerzo positivo, acompañamiento y foco en adherencia y constancia',
    duro: 'feedback directo, objetivos concretos y responsabilidad, sin presión insegura',
    extremo:
      'tono muy enérgico y desafiante, sin elevar cargas, volumen o riesgo por encima de lo apropiado',
  };
  const coachGuidance =
    coachStyleText[String(wants.coachTone || p.coachIntensity || 'profesional').toLowerCase()] ||
    coachStyleText.profesional;

  // El modelo solo recibe ejercicios convencionales. Preparación, estiramientos
  // y cardio se mantienen en catálogos separados y los inserta Althea localmente.
  const groups = Object.entries(ctx.exercises)
    .filter(([key]) => !key.startsWith('__') && key !== 'cardio')
    .sort(([a], [b]) => {
      const score = (key: string) => (instructions.priorities.includes(key) ? -1 : 0);
      return score(a) - score(b);
    });
  const selected = new Map<string, string[]>();
  let selectedCount = 0;
  let selectedChars = 0;
  for (let round = 0; round < 10 && selectedCount < 48; round++) {
    for (const [muscle, list] of groups) {
      const exercise = list[round];
      if (!exercise || selectedCount >= 72) {
        continue;
      }
      const modes = Array.isArray(exercise.measurementModes) ? exercise.measurementModes : [];
      const mode = exercise.measurementMode ?? exercise.defaultMeasurementMode ?? modes[0] ?? '';
      const modeCtx = JSON.stringify({
        measurementModes: modes,
        defaultMeasurementMode: exercise.defaultMeasurementMode ?? modes[0] ?? null,
        measurementMode: mode || null,
      });
      const entry = `${exercise.id}|${exercise.name}|${exercise.eq}|${modeCtx}`;
      const delta = entry.length + 1;
      if (selectedChars + delta > 4200) {
        continue;
      }
      const bucket = selected.get(muscle) || [];
      bucket.push(entry);
      selected.set(muscle, bucket);
      selectedCount++;
      selectedChars += delta;
    }
  }
  const exLines = [...selected.entries()]
    .map(([muscle, items]) => `${muscle}:${items.join(';')}`)
    .join('\n');

  const hardRules = [
    `- Días por semana: ${days}.`,
    exactDays
      ? `- Días exactos obligatorios: ${exactDays}. Asigná cada sesión exclusivamente a esos días; el resto es descanso.`
      : '',
    wants.methodId
      ? `- Método elegido por el usuario: ${selectedMethod?.nameEs || wants.methodId}. No lo sustituyas.`
      : '',
    '- dayExercises debe contener exclusivamente ejercicios convencionales. No incluyas calentamiento, estiramientos, movilidad ni cardio: Althea los incorpora desde catálogos separados.',
    wants.warmupEnabled ? '- Althea insertará el calentamiento al comienzo de cada sesión.' : '',
    wants.stretchingEnabled
      ? '- Althea insertará estiramientos sin implementos al final de cada sesión, sin forzar rangos ni provocar dolor.'
      : '',
    wants.cardioTiming && wants.cardioTiming !== 'none'
      ? `- Althea insertará cardio ${wants.cardioTiming === 'both' ? 'al inicio y al final' : wants.cardioTiming === 'start' ? 'al inicio' : 'al final'}; no lo incluyas en dayExercises. Intensidad ${wants.cardioIntensity === 'hard' ? 'alta' : 'suave'}.`
      : '',
    instructions.sequence
      ? `- Secuencia final OBLIGATORIA por día: ${instructions.sequence.warmupCount} preparación + ${instructions.sequence.primaryCount} ejercicio(s) principal(es) + ${instructions.sequence.secondaryCount} secundario(s) + ${instructions.sequence.cooldownCount} cardio. En dayExercises entregá solo los bloques principal/secundario; Althea inserta preparación/cardio. Los principales deben organizarse en superseries de a pares.`
      : '',
    label ? `- Split obligatorio: ${label}.` : '- Split: el que mejor responda al pedido.',
    `- Duración máxima: ${time} min → como máximo ${maxPerDay} ejercicios por día.`,
    instructions.priorities.length
      ? `- Prioridades (más volumen/frecuencia): ${instructions.priorities.map(displayMuscle).join(', ')}.`
      : '',
    instructions.equipment
      ? `- Equipo permitido: ${equipment}. No uses otro.`
      : `- Equipo disponible: ${equipment}.`,
    instructions.includes.length ? `- Debe incluir: ${instructions.includes.join(', ')}.` : '',
    instructions.excludes.length
      ? `- No incluir: ${instructions.excludes.join(', ')} (ni variantes equivalentes).`
      : '',
    `- Nivel: ${level}. ${instructions.lowVolumeHighIntensity ? 'Menos ejercicios y mayor intensidad.' : ''}`,

    wants.excludedMovements?.length
      ? `- Movimientos prohibidos: ${wants.excludedMovements.join(', ')} (ni variantes).`
      : '',
    wants.excludedExerciseIds?.length
      ? `- IDs de ejercicios prohibidos: ${wants.excludedExerciseIds.join(', ')}.`
      : '',
    wants.modality === 'crossfit' || wants.modality === 'both'
      ? '- Modalidad CrossFit: WOD/metcon/funcional; no splits por músculo aislado.'
      : '- Modalidad: gimnasio tradicional.',
    instructions.gradualProgression ? '- Progresión gradual y explícita.' : '',
  ]
    .filter(Boolean)
    .join('\n');

  const prompt = `Eres un entrenador personal experto en fuerza e hipertrofia. Genera una rutina de entrenamiento en formato JSON.

PEDIDO DEL USUARIO (texto libre, es la fuente principal; interpretalo literalmente):
${description || '(sin pedido libre; usá los datos estructurados de abajo)'}

RESTRICCIONES DEL PEDIDO (obligatorias; mandan sobre cualquier valor por defecto):
${hardRules}

DATOS DE ENTRENAMIENTO DEL USUARIO (sin datos personales):
${buildAiTrainingContext(p)}
Pedido estructurado: objetivo ${wants.goal}; nivel ${level}; tiempo ${time} min; equipo ${equipment}; modalidad ${wants.modality || p.trainingModality || 'gym'}.
Método elegido: ${selectedMethod?.nameEs || wants.methodId || ctx.methodName}. Coach: ${wants.coachTone || p.coachIntensity || 'profesional'} (${coachGuidance}); solo modifica comunicación y énfasis, nunca seguridad.
Historial habilitado por el usuario: ${ctx.history || 'sin historial relevante'}
${corrections.length ? `\nCORRECCIONES OBLIGATORIAS (la propuesta anterior fue rechazada):\n${corrections.map(c => `- ${c}`).join('\n')}` : ''}

CÓMO INTERPRETAR EL PEDIDO LIBRE:
- Un músculo "poco desarrollado" o "débil" es una PRIORIDAD: más volumen semanal y mejor frecuencia, sin abandonar el resto.
- Respetá los ejercicios que pidió incluir y NO incluyas los que rechazó (ni variantes equivalentes).
- Adaptá el volumen a nivel, duración e historial. Principiante 2-3 series por ejercicio, intermedio 3-4, avanzado 4-5.
- Contá el trabajo indirecto: no sumes volumen de un músculo como si cada ejercicio solo lo trabajara él.
- Progresión gradual y RIR 2-3 en la mayoría de las series.
- Si hay dolor o lesión, evitá los movimientos que puedan agravarlo y dejá la consulta profesional en la explicación.
- Podés agrupar 2 o 3 ejercicios en superserie SOLO si tiene sentido: mismo "supersetId" (ej. "ss1") y "supersetOrder" 0,1,2. El resto sin supersetId.

EJERCICIOS DISPONIBLES (usá exclusivamente estos IDs exactos):
${exLines}

INSTRUCCIONES:
1. Elegí ejercicios SOLO de la lista anterior. Usá el ID exacto. Nunca inventes IDs.
2. Respetá equipo, lesiones, exclusiones e inclusiones del pedido.
3. Cargas SOLO en WEIGHT_REPS: calculá targetWeightKg/weight según historial; si no hay historial poné 0. REPS: sin peso. DURATION: targetDurationSec, sin peso ni reps. Respetá el protocolo de medición (modeContext) de cada ejercicio; no inventes valores.
4. Generá exactamente ${days} días de entrenamiento. Si el pedido pide un split, respetalo.
5. No repitas el mismo ejercicio dentro del día. Entre días, evitá repetir el mismo ID si hay alternativa del mismo grupo muscular.
6. Distribuí el volumen según las prioridades y el tiempo disponible.
7. weekMap: 7 valores (Dom=0,Lun=1,Mar=2,Mié=3,Jue=4,Vie=5,Sáb=6). null=descanso, N=número de día. Cada día debe aparecer una vez.
8. No repitas nombre, músculo ni gifUrl por ejercicio: Althea los completa desde el catálogo usando exId.
9. "priorities": lista breve de las prioridades que interpretaste (ej. ["piernas","brazos"]).
10. No hagas preguntas en la respuesta: las restricciones de arriba ya resuelven el pedido.

Responde SOLO con este JSON (sin explicaciones, sin markdown):
{
  "name": "Nombre de la rutina",
  "cycle": {
    "startDate": "${today}",
    "trainingDays": [
      {"n": 1, "name": "Empuje"},
      {"n": 2, "name": "Tirón"}
    ],
    "weekMap": [null, 1, 2, null, 3, null, null],
    "methodId": "hypertrophy",
    "methodJustification": "Por qué este método"
  },
  "dayExercises": {
    "1": [
      {
        "exId": "chest/barbell-bench-press",
        "sets": 4,
        "reps": 10,
        "weight": 0
      }
    ],
    "2": []
  },
  "explanation": {
    "goal": "Objetivo de la rutina",
    "method": "Método elegido y por qué",
    "distribution": "Distribución semanal",
    "intensity": "Nivel de intensidad",
    "progression": "Cómo progresar",
    "priorities": ["piernas"],
    "keyFeatures": ["Característica 1", "Característica 2"]
  }
}`;
  if (prompt.length > 10_500) {
    throw new Error(
      'La información del perfil y el pedido superan el tamaño seguro para la IA. Acortá el texto de instrucciones y volvé a intentarlo.'
    );
  }
  return prompt;
}

function extractFencedJSON(s: string): string | null {
  const open = s.indexOf('```');
  if (open < 0) {
    return null;
  }
  let rest = s.slice(open + 3);
  if (rest.toLowerCase().startsWith('json')) {
    rest = rest.slice(4);
  }
  rest = rest.replace(/^\s+/, '');
  const close = rest.indexOf('```');
  if (close < 0) {
    return null;
  }
  return rest.slice(0, close).trim();
}

function extractJSON(text: string): string {
  // Try direct parse
  try {
    JSON.parse(text);
    return text;
  } catch {
    /* continue */
  }

  // Try extracting from markdown code block
  const inner = extractFencedJSON(text);
  if (inner) {
    try {
      JSON.parse(inner);
      return inner;
    } catch {
      /* continue */
    }
  }

  // Try finding first { to last }
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const candidate = text.slice(firstBrace, lastBrace + 1);
    try {
      JSON.parse(candidate);
      return candidate;
    } catch {
      /* continue */
    }
  }

  // Try replacing common issues
  const noFences = text.replace(/```/g, '');
  const firstB = noFences.indexOf('{');
  const trimmed = firstB >= 0 ? noFences.slice(firstB) : noFences;
  const lastB = trimmed.lastIndexOf('}');
  const cleaned = (lastB >= 0 ? trimmed.slice(0, lastB + 1) : trimmed).trim();
  try {
    JSON.parse(cleaned);
    return cleaned;
  } catch {
    /* continue */
  }

  throw new Error('No se pudo extraer JSON válido de la respuesta.');
}

async function callAi(prompt: string): Promise<string> {
  const res = await fetch(getProxyUrl(), {
    method: 'POST',
    headers: { ...getGroqHeaders(), ...(await getAiAuthHeaders()) },
    body: JSON.stringify({
      task: 'routine',
      messages: [
        {
          role: 'system',
          content:
            'Eres un entrenador personal. Respondes SOLO con JSON valido, nada de texto explicativo. ' +
            'Nunca emitas mensajes de error, codigos Firebase/auth (p. ej. "auth/missing-initial-state") ni texto fuera del JSON; si no podés cumplir, respondé JSON valido. ' +
            'PROTOCOLO DE MEDICION POR EJERCICIO (Medicion P1): respetá el modeContext del ejercicio del catálogo; ' +
            'measurementMode canónico del catálogo manda y no podés alterarlo; elegí measurementMode solo dentro de measurementModes; ' +
            'no inventes valores ausentes ni mezcles campos de modos distintos; no emitas series incompatibles con la modalidad; ' +
            'WEIGHT_REPS → emití targetWeightKg (número finito >=0; 0 si no hay historial) + targetReps (entero >0) [alias reps + weight]; sin durationMin ni targetDurationSec; ' +
            'REPS → emití targetReps (entero >0) [alias reps]; sin targetWeightKg/weight ni duración; ' +
            'DURATION → emití targetDurationSec (número finito >0 en segundos); sin targetWeightKg/weight ni reps/targetReps; no inventes durationMin.',
        },
        { role: 'user', content: prompt },
      ],
      // El Worker fija el modelo, el límite de salida y el formato JSON.
    }),
  });

  if (!res.ok) {
    let code: string | undefined;
    try {
      code = (await res.clone().json())?.error;
    } catch {
      /* status */
    }
    const limit = aiLimitMessage(res.status, code);
    if (limit) {
      throw new Error(limit);
    }
    throw new Error(`Error del servicio de IA ${res.status}`);
  }

  const data = await res.json();
  return data.choices?.[0]?.message?.content || '';
}

export interface RoutineValidationResult {
  ok: boolean;
  issues: string[];
  warnings: string[];
  estimatedMinutes: number[];
  suggestion?: string;
}

/** Estimación determinista: calentamiento fijo + series × (reps × 3s + descanso) + transiciones. */
export function estimateRoutineMinutes(routine: GeneratedRoutine): number[] {
  return Object.values(routine.dayExercises).map(list => {
    const seconds = list.reduce((sum, ex) => {
      const sets = Math.max(1, Number(ex.sets) || 3);
      const rest = Math.max(30, Number(ex.restSec) || 60);
      const transition = Number(ex.transitionRestSec) || 15;
      if (ex.measurementMode === 'DURATION') {
        const raw = ex.targetDurationSec ?? ex.normalizedSet?.targetDurationSec;
        const durationSec = typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : 0;
        return sum + sets * (durationSec + rest) + transition;
      }
      const reps = Math.max(1, Number(ex.reps) || 10);
      return sum + sets * (reps * 3 + rest) + transition;
    }, 0);
    return Math.round(8 + seconds / 60);
  });
}

type CatalogEntry = { id: string; name?: string; eq?: string; purpose?: ExercisePurpose };

/** Rechaza propuestas inválidas; la duración incompatible se informa con alternativa. */
export function validateGeneratedRoutine(
  routine: GeneratedRoutine,
  wants: UserWants,
  instructions: RoutineInstructions,
  catalog: Map<string, CatalogEntry>
): RoutineValidationResult {
  const issues: string[] = [];
  const warnings: string[] = [];
  const days = clampDays(instructions.days ?? wants.daysPerWeek);
  const allowed = instructions.equipment || wants.allowedEquipment || [];
  const banned = [...(wants.excludedMovements || []), ...instructions.excludes];
  const bannedIds = new Set(wants.excludedExerciseIds || []);

  if (routine.cycle?.trainingDays?.length !== days) {
    issues.push(
      `Estructura: se esperaban ${days} días y vinieron ${routine.cycle?.trainingDays?.length ?? 0}.`
    );
  }
  const week = routine.cycle?.weekMap || [];
  const planned = week.filter((n): n is number => n !== null && n !== undefined);
  if (
    week.length !== 7 ||
    planned.length !== days ||
    new Set(planned).size !== days ||
    planned.some(n => n < 1 || n > days)
  ) {
    issues.push('weekMap: cada día debe aparecer una vez y los descansos deben ser null.');
  }
  for (let n = 1; n <= days; n++) {
    const list = routine.dayExercises?.[n];
    if (!Array.isArray(list) || list.length === 0) {
      issues.push(`Día ${n} sin ejercicios.`);
    }
  }

  if (instructions.sequence) {
    const s = instructions.sequence;
    const expected = s.warmupCount + s.primaryCount + s.secondaryCount + s.cooldownCount;
    for (const [day, list] of Object.entries(routine.dayExercises || {})) {
      if (list.length !== expected) {
        issues.push(
          `Día ${day}: la secuencia requiere ${expected} ejercicios y se generaron ${list.length}.`
        );
      }
      const roles = list.map(ex => ex.sequenceRole);
      const wanted = [
        ...Array(s.warmupCount).fill('warmup'),
        ...Array(s.primaryCount).fill('primary'),
        ...Array(s.secondaryCount).fill('secondary'),
        ...Array(s.cooldownCount).fill('cooldown'),
      ];
      if (JSON.stringify(roles) !== JSON.stringify(wanted)) {
        issues.push(`Día ${day}: no se respetó el orden solicitado.`);
      }
      if (s.primarySupersets) {
        const main = list.filter(ex => ex.sequenceRole === 'primary');
        const validPairs =
          main.every(ex => Boolean(ex.supersetId)) &&
          new Set(main.map(ex => ex.supersetId)).size === Math.ceil(s.primaryCount / 2);
        if (!validPairs) {
          issues.push(`Día ${day}: faltan las superseries del grupo principal.`);
        }
      }
    }
  }
  for (const [n, list] of Object.entries(routine.dayExercises || {})) {
    for (const ex of list) {
      const entry = catalog.get(ex.exId);
      if (!entry) {
        issues.push(`Día ${n}: ejercicio inexistente en el catálogo (${ex.exId}).`);
        continue;
      }
      const preparationWithoutImplement =
        (ex.isStretch || (entry.purpose !== undefined && entry.purpose !== 'conventional')) &&
        isNoEquipmentValue(entry.eq || '');
      if (
        allowed.length &&
        entry.eq &&
        !equipmentMatches(entry.eq, allowed) &&
        !preparationWithoutImplement
      ) {
        issues.push(
          `Día ${n}: ${entry.name || ex.exId} usa ${entry.eq}, equipamiento no disponible.`
        );
      }
      if (bannedIds.has(ex.exId)) {
        issues.push(`Día ${n}: ejercicio excluido (${ex.exId}).`);
      }
      const hit = banned.find(term => matchesAny(ex.name || entry.name || '', [term]));
      if (hit) {
        issues.push(`Día ${n}: movimiento excluido (${hit}).`);
      }
      if (!Number.isInteger(ex.sets) || ex.sets < 1 || ex.sets > 6) {
        issues.push(`Día ${n}: series inválidas (${ex.sets}).`);
      }
      // P1: la validez de reps/peso/duración depende de la modalidad.
      // DURATION no exige reps; REPS no exige peso; incompatibles se rechazan.
      if ((ex.measurementMode as MeasurementMode | undefined) !== 'DURATION') {
        // WEIGHT_REPS/REPS exigen reps enteras 1..30; DURATION no exige reps.
        if (!Number.isInteger(ex.reps) || (ex.reps ?? 0) < 1 || (ex.reps ?? 0) > 30) {
          issues.push(`Día ${n}: repeticiones inválidas (${ex.reps}).`);
        }
      }
      const check = validateSetForMode(
        {
          measurementMode: ex.measurementMode,
          ...(ex.weight !== undefined ? { weight: ex.weight } : {}),
          ...(ex.reps !== undefined ? { reps: ex.reps } : {}),
          ...(ex.targetWeightKg !== undefined ? { targetWeightKg: ex.targetWeightKg } : {}),
          ...(ex.targetReps !== undefined ? { targetReps: ex.targetReps } : {}),
          ...(ex.targetRepsCount !== undefined ? { targetRepsCount: ex.targetRepsCount } : {}),
          ...(ex.targetDurationSec !== undefined
            ? { targetDurationSec: ex.targetDurationSec }
            : {}),
          ...(ex.durationMin !== undefined ? { durationMin: ex.durationMin } : {}),
        },
        ex.measurementMode ?? 'WEIGHT_REPS',
        {
          measurementModes:
            ex.measurementModes ?? (ex.measurementMode ? [ex.measurementMode] : ['WEIGHT_REPS']),
          defaultMeasurementMode: ex.defaultMeasurementMode,
        }
      );
      if (!check.ok) {
        issues.push(
          `Día ${n}: ${ex.exId}: ${check.error ?? 'serie incompatible con la modalidad.'}`
        );
      }
    }
  }

  if (isCrossfitModality(wants.modality)) {
    const names = (routine.cycle?.trainingDays || []).map(d => d.name).join(' ');
    const text =
      `${routine.name || ''} ${(routine.explanation?.keyFeatures || []).join(' ')}`.toLowerCase();
    if (!/crossfit|wod|metcon|funcional/.test(text)) {
      issues.push('Modalidad CrossFit: faltan sesiones WOD/metcon/funcional.');
    }
    if (/pecho|espalda|b[ií]ceps|tr[ií]ceps/.test(names)) {
      issues.push('CrossFit no debe usar split por músculo aislado.');
    }
  }

  const estimatedMinutes = estimateRoutineMinutes(routine);
  const target = instructions.sessionMinutes ?? wants.durationMin ?? 60;
  const low = Math.max(15, target * 0.65);
  const high = target * 1.35;
  const bad = estimatedMinutes.map((m, i) => ({ m, i })).filter(x => x.m < low || x.m > high);
  if (bad.length) {
    const x = bad[0];
    const short = x.m < low;
    warnings.push(`Sesión ${x.i + 1}: ${x.m} min estimados para ${target} min disponibles.`);
    const spare = Math.max(1, Math.min(3, Math.round((target - x.m) / 12)));
    // La alternativa es accionable y no inventa datos del usuario.
    const alt = short
      ? `Sumá ${spare} ejercicio${spare === 1 ? '' : 's'} o una serie por ejercicio para llegar a ${target} min.`
      : `Reducí ejercicios o series para llegar a ${target} min.`;
    return { ok: issues.length === 0, issues, warnings, estimatedMinutes, suggestion: alt };
  }

  return { ok: issues.length === 0, issues, warnings, estimatedMinutes };
}

class RoutineValidationError extends Error {}

function catalogOf(exercises: Record<string, CatalogEntry[]>): Map<string, CatalogEntry> {
  return new Map(
    Object.values(exercises)
      .flat()
      .map(e => [e.id, { ...e, purpose: e.purpose }])
  );
}

function withProfilePreferences(wants: UserWants, profile: any): UserWants {
  const p = getTrainingPreferences(profile);
  const allowed = p.equipment.length ? p.equipment : undefined;
  return {
    ...wants,
    level: wants.level || p.level,
    durationMin: wants.durationMin || p.sessionDurationMin,
    modality: wants.modality || p.modality,
    allowedEquipment: wants.allowedEquipment?.length ? wants.allowedEquipment : allowed,
    excludedMovements: [
      ...new Set([...(p.excludedMovements || []), ...(wants.excludedMovements || [])]),
    ],
    excludedExerciseIds: [
      ...new Set([...(p.excludedExercises || []), ...(wants.excludedExerciseIds || [])]),
    ],
    trainingIntensity: wants.trainingIntensity || p.trainingIntensity,
  };
}

async function fallbackWithDurationNotice(
  wants: UserWants,
  instructions: RoutineInstructions,
  reason: string
): Promise<GeneratedRoutine> {
  const routine = await generateRoutineFallback(wants, instructions, reason);
  const estimates = estimateRoutineMinutes(routine);
  const target = instructions.sessionMinutes || wants.durationMin || 60;
  if (estimates.some(m => m < target * 0.65 || m > target * 1.35)) {
    routine.explanation.keyFeatures.push(
      `Sesión estimada en ${estimates[0]} min para ${target} min disponibles: ajustá ejercicios o series en la rutina.`
    );
  }
  assertRoutineModesValid(routine);
  return routine;
}

export async function generateRoutineWithAI(wants: UserWants): Promise<GeneratedRoutine> {
  const profile = ((await db.userProfile.get('me').catch(() => null)) as any) || {};
  const effective = withProfilePreferences(wants, profile);
  if (!effective.availableDays?.length) {
    const profileDays = Array.isArray(profile.availableDays)
      ? profile.availableDays
      : profile.schedule?.availableDays;
    if (Array.isArray(profileDays) && profileDays.length) {
      effective.availableDays = profileDays.map(Number);
    }
  }
  const instructions = parseRoutineInstructions(effective.description || '');

  // El equipamiento estructurado del cuestionario/perfil es la fuente de verdad.
  // No volver a inferirlo del resumen textual generado por la propia interfaz.
  if (effective.allowedEquipment?.length) {
    instructions.equipment = [...effective.allowedEquipment];
  }

  if (!instructions.sessionMinutes && effective.durationMin) {
    instructions.sessionMinutes = effective.durationMin;
  }

  if (!instructions.level && effective.level) {
    instructions.level = effective.level;
  }

  if (effective.excludedMovements?.length) {
    instructions.excludes = [
      ...new Set([...instructions.excludes, ...effective.excludedMovements]),
    ];
  }

  const seed = hashStr(
    [effective.description || '', effective.goal, effective.focus, effective.daysPerWeek].join('|')
  );

  // Sin configuración del proxy se conserva el funcionamiento offline.
  if (!isAvailable()) {
    return fallbackWithDurationNotice(
      effective,
      instructions,
      'Generada localmente: no hay IA externa configurada.'
    );
  }

  const cooldown = canRequestNow();

  if (!cooldown.ok) {
    throw new Error(`Rate limit: esperá ${cooldown.waitSec}s antes de generar otra rutina.`);
  }

  const ctx = await collectContext(
    instructions,
    seed,
    effective.historyOptions || [],
    effective.excludedExerciseIds || []
  );
  const catalog = catalogOf(ctx.exercises);
  let corrections: string[] = [];

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const prompt = buildPrompt(ctx, effective, instructions, corrections);

      markRequested();

      const content = await callAi(prompt);

      if (!content) {
        throw new Error('Respuesta vacía del servicio de IA.');
      }

      let parsed: any;

      try {
        parsed = JSON.parse(extractJSON(content));
      } catch {
        throw new Error('La IA no devolvió JSON válido. Reintentá.');
      }

      if (parsed.cycle) {
        parsed.cycle.methodId = (effective.methodId ||
          parsed.cycle.methodId ||
          'hypertrophy') as TrainingMethodId;

        if (!parsed.cycle.startDate) {
          parsed.cycle.startDate = todayKey();
        }
      }

      if (!parsed.cycle?.trainingDays?.length || !parsed.dayExercises) {
        throw new Error('La rutina generada no tiene la estructura correcta.');
      }

      const routine = applySessionPreparation(
        normalizeRoutine(parsed, effective, instructions, ctx),
        effective,
        ctx.exercises
      );

      const totalExercises = Object.values(routine.dayExercises).reduce(
        (acc: number, list: any) => acc + (Array.isArray(list) ? list.length : 0),
        0
      );

      if (totalExercises === 0) {
        throw new Error('La IA no devolvió ejercicios del catálogo.');
      }

      const validation = validateGeneratedRoutine(routine, effective, instructions, catalog);

      if (!validation.ok) {
        if (attempt === 0) {
          corrections = validation.issues;
          continue;
        }

        throw new RoutineValidationError(
          `La propuesta de IA no es válida: ${validation.issues.join(' ')}`
        );
      }

      if (validation.suggestion) {
        routine.explanation.keyFeatures = routine.explanation.keyFeatures || [];

        routine.explanation.keyFeatures.push(validation.suggestion);
      }

      assertRoutineModesValid(routine);
      return routine;
    } catch (e: unknown) {
      if (e instanceof RoutineValidationError) {
        throw new Error(e.message);
      }

      const message =
        e instanceof Error
          ? e.message
          : String(e || 'Error desconocido al comunicarse con Cloudflare.');

      if (isLimitError(message)) {
        throw new Error(stripLimitPrefix(message));
      }

      const retryableGenerationError =
        /Respuesta vacía del servicio de IA|La IA no devolvió JSON válido|La rutina generada no tiene la estructura correcta|La IA no devolvió ejercicios del catálogo|Error del servicio de IA (?:500|502|503|504)|Failed to fetch|NetworkError|Load failed/i.test(
          message
        );
      if (attempt === 0 && retryableGenerationError) {
        corrections = [
          `El intento anterior no fue utilizable (${message}). Generá nuevamente la rutina completa, respetando todos los campos y devolviendo JSON válido.`,
        ];
        continue;
      }

      console.error('[Althea IA] Falló la generación.', {
        message,
        type: e instanceof Error ? e.name : 'Error',
      });

      throw new Error(`No se pudo generar la rutina con IA: ${message}. Podés reintentar.`);
    }
  }

  throw new Error(
    'La IA no pudo generar una rutina válida después de dos intentos. Volvé a intentarlo.'
  );
}

export function isRoutineAIAvailable(): boolean {
  return true; // Fallback local garantiza que "Crear con IA" siempre esté disponible, con o sin proxy
}
