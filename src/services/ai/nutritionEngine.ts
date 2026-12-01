// NUTRITION ENGINE — Macros, meal timing, suplementación, coherencia con entrenamiento
import type { UserProfile, TrainingGoal } from '@/types'
import { proteinRange, calcTMB, calcTDEE, calorieGoal, type ActivityLevel } from '@/utils/nutrition'
import { resolveTrainingGoal } from '@/utils/trainingGoal'

export interface NutritionContext {
  tdee: number | null
  calorieGoal: number | null
  macros: { protein: number; carbs: number; fat: number } | null
  proteinPerKg: number | null
  isAdequate: boolean
  gap: string | null
  // ─── Fase 3: Meal timing + suplementación ───
  mealTiming?: MealTimingRecommendation
  supplements?: SupplementRecommendation[]
  trainingNutrition?: TrainingNutritionAdvice
}

export interface MealTimingRecommendation {
  preWorkout: string
  postWorkout: string
  generalRule: string
  frequency: string
}

export interface SupplementRecommendation {
  name: string
  dosage: string
  timing: string
  reason: string
  priority: 'essential' | 'recommended' | 'optional'
}

export interface TrainingNutritionAdvice {
  caloricState: 'surplus' | 'maintenance' | 'deficit'
  deficitAggressive: boolean
  proteinAdequate: boolean
  message: string
}

/** Analizar estado nutricional vs objetivo de entrenamiento */
export async function analyzeNutrition(
  userProfile: Partial<UserProfile>,
  recentVolume?: number,
): Promise<NutritionContext> {
  const w = userProfile.weightKg
  const h = userProfile.heightCm
  const age = userProfile.age
  const sex = userProfile.sex
  const activity = (userProfile.activityLevel || 'moderado') as ActivityLevel
  const goal = (resolveTrainingGoal(userProfile) || 'hypertrophy') as TrainingGoal

  if (!w || !h) {
    return { tdee: null, calorieGoal: null, macros: null, proteinPerKg: null, isAdequate: false, gap: 'Faltan peso y altura para calcular nutrición.' }
  }

  const tmb = calcTMB(w, h, age, sex)
  const tdee = calcTDEE(tmb, activity, userProfile.schedule?.availableDays?.length || 3)
  const goalCals = calorieGoal(tdee, goal)
  const protRange = proteinRange(w, goal)

  // Macros estimados
  const prot = protRange?.low || Math.round(w * 1.8)
  const fat = Math.round((goalCals || tdee || 2000) * 0.25 / 9)
  const carbs = Math.round(((goalCals || tdee || 2000) - prot * 4 - fat * 9) / 4)

  // Evaluar si es adecuado
  let isAdequate = true
  let gap: string | null = null
  if (tdee && tdee < 1200) {
    isAdequate = false
    gap = 'El TDEE estimado es muy bajo, revisá tu nivel de actividad.'
  }
  if (goal === 'fat_loss' && tdee && goalCals && goalCals < tdee * 0.7) {
    gap = 'El déficit es agresivo (>30%). Considerá un déficit más moderado.'
  }

  // ─── Fase 3: Meal timing ───
  const mealTiming = buildMealTiming(goal)

  // ─── Fase 3: Suplementación ───
  const supplements = buildSupplements(goal, w)

  // ─── Fase 3: Coherencia entrenamiento-nutrición ───
  const trainingNutrition = buildTrainingNutritionAdvice(goal, tdee, goalCals, prot, w, recentVolume)

  return {
    tdee,
    calorieGoal: goalCals,
    macros: { protein: prot, carbs, fat },
    proteinPerKg: prot / w,
    isAdequate,
    gap,
    mealTiming,
    supplements,
    trainingNutrition,
  }
}

function buildMealTiming(goal: TrainingGoal): MealTimingRecommendation {
  switch (goal) {
    case 'strength':
      return {
        preWorkout: 'Comida completa 2-3h antes (proteína + carbohidratos complejos). Snack liviano 30-60min antes si es necesario.',
        postWorkout: 'Proteína de rápida absorción (30-40g) + carbohidratos simples dentro de los 60min post-entreno.',
        generalRule: 'Distribuir proteína en 4-5 comidas (0.4-0.5g/kg por comida). Comida principal 2-3h antes de entrenar.',
        frequency: '4-5 comidas/día, intervalos de 3-4h.',
      }
    case 'fat_loss':
      return {
        preWorkout: 'Proteína + fibra 1-2h antes. Evitar carbohidratos simples pre-entreno.',
        postWorkout: 'Proteína (30-40g) + carbohidratos moderados. Priorizar proteína sobre volumen calórico.',
        generalRule: 'Déficit calórico moderado. Comidas densas en nutrientes, pocas calorías vacías.',
        frequency: '3-4 comidas/día, intervalos de 4-5h. Ayuno intermitente opcional.',
      }
    case 'hypertrophy':
      return {
        preWorkout: 'Comida rica en carbohidratos + proteína 2-3h antes. Snack 30-60min antes si entrenás temprano.',
        postWorkout: 'Proteína (30-40g) + carbohidratos (1-1.5g/kg) dentro de los 90min post-entreno.',
        generalRule: 'Superávit calórico moderado (+10%). Carbohidratos alrededor del entreno para máximo rendimiento.',
        frequency: '4-5 comidas/día, intervalos de 3h. Snacks entre comidas.',
      }
    case 'mobility':
      return {
        preWorkout: 'Ligero: fruta + nueces 30-60min antes. Evitar comidas pesadas.',
        postWorkout: 'Comida balanceada normal. Sin requerimiento especial post-movilidad.',
        generalRule: 'Equilibrio general. Hidratación constante. Antiinflamatorios naturales (cúrcuma, jengibre).',
        frequency: '3 comidas/día + snacks opcionales.',
      }
    case 'general_health':
    default:
      return {
        preWorkout: 'Comida balanceada 1-2h antes. No entrenar en ayunas si es intenso.',
        postWorkout: 'Proteína + carbohidratos moderados. Comida completa dentro de 2h.',
        generalRule: 'Equilibrio entre macros. Calidad de alimentos > cantidad exacta. Constancia.',
        frequency: '3-4 comidas/día.',
      }
  }
}

function buildSupplements(goal: TrainingGoal, weightKg: number): SupplementRecommendation[] {
  const base: SupplementRecommendation[] = [
    {
      name: 'Creatina monohidratada',
      dosage: '3-5g/día',
      timing: 'Post-entreno o en cualquier momento del día',
      reason: 'Mejora rendimiento en esfuerzos de alta intensidad. Evidencia sólida.',
      priority: 'essential',
    },
    {
      name: 'Proteína whey',
      dosage: `${Math.round(weightKg * 0.3)}-${Math.round(weightKg * 0.5)}g por porción`,
      timing: 'Post-entreno o entre comidas',
      reason: 'Conveniencia para cubrir necesidades proteicas diarias.',
      priority: 'recommended',
    },
  ]

  if (goal === 'fat_loss') {
    base.push({
      name: 'Cafeína',
      dosage: '200-400mg/día',
      timing: '30-60min pre-entreno',
      reason: 'Aumenta oxidación de grasas y rendimiento. Evitar después de las 14h.',
      priority: 'recommended',
    })
  }

  if (goal === 'hypertrophy' || goal === 'strength') {
    base.push({
      name: 'Beta-alanina',
      dosage: '3-6g/día',
      timing: 'Dividido en 2-3 dosis',
      reason: 'Mejora tolerancia al esfuerzo de alta intensidad. Útil para series largas.',
      priority: 'optional',
    })
  }

  base.push({
    name: 'Vitamina D3',
    dosage: '1000-2000 UI/día',
    timing: 'Con comida grasa',
    reason: 'Déficit común. Importante para salud ósea y función muscular.',
    priority: 'recommended',
  })

  base.push({
    name: 'Omega-3 (EPA/DHA)',
    dosage: '1-2g EPA+DHA/día',
    timing: 'Con comida',
    reason: 'Antiinflamatorio. Recuperación y salud cardiovascular.',
    priority: 'optional',
  })

  return base
}

function buildTrainingNutritionAdvice(
  goal: TrainingGoal,
  tdee: number | null,
  goalCals: number | null,
  proteinG: number,
  weightKg: number,
  _recentVolume?: number,
): TrainingNutritionAdvice {
  const caloricState: TrainingNutritionAdvice['caloricState'] =
    goalCals && tdee ? goalCals > tdee * 1.05 ? 'surplus' : goalCals < tdee * 0.95 ? 'deficit' : 'maintenance' : 'maintenance'
  const deficitAggressive = caloricState === 'deficit' && goalCals !== null && goalCals !== undefined && tdee !== null && tdee !== undefined && goalCals < tdee * 0.7
  const proteinAdequate = proteinG / weightKg >= 1.6

  let message = ''
  if (deficitAggressive) {message = 'El déficit calórico es agresivo (>30%). Podría afectar rendimiento y recuperación. Considerá un déficit del 15-20%.'}
  else if (caloricState === 'deficit' && goal === 'hypertrophy') {message = 'Estás en déficit: la hipertrofia será más lenta. Priorizá proteína y volumen de entrenamiento.'}
  else if (caloricState === 'surplus' && goal === 'fat_loss') {message = 'Tenés superávit pero tu objetivo es perder grasa. Revisá tu plan nutricional.'}
  else if (!proteinAdequate) {message = `Proteína por debajo de 1.6g/kg (${(proteinG/weightKg).toFixed(1)}g/kg). Aumentá ingestiones proteicas.`}
  else {message = 'Nutrición coherente con tu objetivo. Mantené la constancia.'}

  return { caloricState, deficitAggressive, proteinAdequate, message }
}

// ---- Sugerencias del día (FASE 6) ----
// Solo lectura: combinan objetivo, diario, entrenamiento, recuperación e
// hidratación. Nunca registran consumo; la UI las muestra como sugerencias.
// Sin base mínima (metas + alguna señal del día) → mensaje de insuficiencia.
export interface NutritionSuggestion {
  title: string
  detail: string
  kind: 'protein' | 'calories' | 'training' | 'recovery' | 'hydration' | 'method'
  origin: 'dato' | 'cálculo'
}

export interface SuggestionInput {
  goals: { calories: number; protein: number; carbs: number; fat: number } | null
  dayTotals: { calories: number; protein: number; carbs: number; fat: number }
  mealsLogged: number
  trainingTodayName: string | null
  todayVolumeKg: number
  lastRecoveryScore: number | null
  hydrationMl: number | null
  hydrationGoalMl: number | null
  allergies: string[]
  dislikedFoods: string[]
  methodName: string | null
}

const PROTEIN_FOODS = [
  'Pechuga de pollo', 'Huevos', 'Skyr / yogur griego', 'Atún al natural',
  'Lentejas', 'Carne magra', 'Tofu', 'Leche descremada',
]

function passesRestrictions(food: string, allergies: string[], disliked: string[]): boolean {
  const f = food.toLowerCase()
  const blocked = [...allergies, ...disliked].map(s => s.toLowerCase()).filter(Boolean)
  return !blocked.some(b => b && (f.includes(b) || b.includes(f)))
}

export function buildNutritionSuggestions(input: SuggestionInput): NutritionSuggestion[] | null {
  const {
    goals, dayTotals, mealsLogged, trainingTodayName, todayVolumeKg,
    lastRecoveryScore, hydrationMl, hydrationGoalMl,
    allergies, dislikedFoods, methodName,
  } = input
  if (!goals) { return null }
  const out: NutritionSuggestion[] = []

  if (dayTotals.protein < goals.protein * 0.5) {
    const options = PROTEIN_FOODS.filter(f => passesRestrictions(f, allergies, dislikedFoods)).slice(0, 3)
    if (options.length > 0) {
      out.push({
        title: 'Refuerzo proteico',
        detail: `Llevás ${Math.round(dayTotals.protein)}g de ${goals.protein}g. Opciones: ${options.join(', ')}.`,
        kind: 'protein',
        origin: 'cálculo',
      })
    }
  }
  if (dayTotals.calories < goals.calories * 0.4 && mealsLogged <= 1) {
    out.push({
      title: 'Completá tus comidas',
      detail: `${mealsLogged} comida(s) · ${Math.round(dayTotals.calories)}/${goals.calories} kcal. Sumá la próxima.`,
      kind: 'calories',
      origin: 'cálculo',
    })
  }
  if (trainingTodayName && dayTotals.protein < goals.protein * 0.7) {
    out.push({
      title: `Post-entreno (${trainingTodayName})`,
      detail: `Hoy entrenás${todayVolumeKg > 0 ? ` (volumen reciente ${Math.round(todayVolumeKg)} kg)` : ''}. Incluí 30-40g de proteína en la hora posterior.`,
      kind: 'training',
      origin: 'dato',
    })
  }
  if (lastRecoveryScore !== null && lastRecoveryScore < 45) {
    out.push({
      title: 'Recuperación baja: comidas livianas',
      detail: `Tu recuperación es ${lastRecoveryScore}/100. Priorizá comidas fáciles de digerir e hidratación antes de entrenar intenso.`,
      kind: 'recovery',
      origin: 'dato',
    })
  }
  if (hydrationMl !== null && hydrationGoalMl !== null && hydrationMl < hydrationGoalMl * 0.5) {
    out.push({
      title: 'Hidratación',
      detail: `Llevás ${hydrationMl} de ${hydrationGoalMl} ml. Tomá un vaso grande ahora.`,
      kind: 'hydration',
      origin: 'dato',
    })
  }
  if (methodName) {
    out.push({
      title: `Método: ${methodName}`,
      detail: 'Mantené la estructura del método y registrá cada comida para medir adherencia real.',
      kind: 'method',
      origin: 'dato',
    })
  }
  return out
}

// ---- Sugerencias del día: exactamente una por macro ----
// Los colores son los mismos segmentos del MacroPlate (no una paleta nueva).
export const MACRO_SUGGESTION_COLORS = {
  carbs: 'var(--althea-primary)',
  protein: 'var(--althea-protein)',
  fat: 'var(--althea-fat)',
} as const

export interface MacroSuggestion {
  key: 'protein' | 'carbs' | 'fat'
  title: string
  detail: string
  color: string
}

type MealSlot = 'morning' | 'midday' | 'afternoon' | 'night'
export type MacroTempPreference = 'hot' | 'cold'

function mealSlotForHour(hour: number): MealSlot {
  if (hour >= 5 && hour <= 10) { return 'morning' }
  if (hour >= 11 && hour <= 14) { return 'midday' }
  if (hour >= 15 && hour <= 18) { return 'afternoon' }
  return 'night'
}

// Opciones por franja, preferencia térmica y macro (solo alimento, sin texto de momento).
const MACRO_OPTIONS: Record<MealSlot, Record<MacroTempPreference, Record<MacroSuggestion['key'], string[]>>> = {
  morning: {
    hot: {
      protein: ['Huevos revueltos', 'Omelette de queso', 'Leche tibia con cacao', 'Yogur tibio con granola'],
      carbs: ['Avena caliente', 'Tostadas integrales', 'Pan integral tostado', 'Porridge de avena'],
      fat: ['Mantequilla de maní', 'Frutos secos', 'Semillas de chía', 'Aceite de oliva'],
    },
    cold: {
      protein: ['Yogur griego', 'Ricota fresca', 'Batido de proteína', 'Queso fresco'],
      carbs: ['Fruta de estación', 'Granola con yogur', 'Tostadas integrales', 'Banana'],
      fat: ['Palta', 'Frutos secos', 'Semillas de chía', 'Mantequilla de maní'],
    },
  },
  midday: {
    hot: {
      protein: ['Pechuga de pollo a la plancha', 'Carne magra salteada', 'Lentejas guisadas', 'Pescado al horno'],
      carbs: ['Arroz integral', 'Papa al horno', 'Fideos integrales', 'Quinoa tibia'],
      fat: ['Aceite de oliva', 'Palta', 'Frutos secos', 'Semillas de girasol'],
    },
    cold: {
      protein: ['Atún al natural', 'Pollo frío en ensalada', 'Huevo duro', 'Queso fresco'],
      carbs: ['Ensalada de quinoa', 'Ensalada de arroz', 'Papa fría en ensalada', 'Tostadas integrales'],
      fat: ['Palta', 'Aceite de oliva', 'Olivas', 'Frutos secos'],
    },
  },
  afternoon: {
    hot: {
      protein: ['Leche tibia con proteína', 'Yogur tibio', 'Huevo revuelto', 'Queso fundido light'],
      carbs: ['Avena caliente', 'Tostadas integrales', 'Pan integral tostado', 'Torta de arroz tibia'],
      fat: ['Mantequilla de maní', 'Frutos secos', 'Semillas', 'Almendras'],
    },
    cold: {
      protein: ['Yogur griego', 'Queso fresco', 'Batido de proteína', 'Huevo duro'],
      carbs: ['Fruta de estación', 'Tostadas de arroz', 'Barrita de cereal', 'Banana'],
      fat: ['Almendras', 'Nueces', 'Mantequilla de maní', 'Semillas'],
    },
  },
  night: {
    hot: {
      protein: ['Pollo a la plancha', 'Pescado al horno', 'Tofu salteado', 'Huevos revueltos'],
      carbs: ['Verduras asadas', 'Batata al horno', 'Sopa de verduras', 'Arroz integral'],
      fat: ['Aceite de oliva', 'Palta', 'Frutos secos', 'Semillas de girasol'],
    },
    cold: {
      protein: ['Atún al natural', 'Yogur griego', 'Queso fresco', 'Huevo duro'],
      carbs: ['Ensalada con legumbres', 'Ensalada de verduras', 'Tostadas integrales', 'Fruta de estación'],
      fat: ['Aceite de oliva', 'Palta', 'Frutos secos', 'Olivas'],
    },
  },
}

function pickMacroFood(
  key: MacroSuggestion['key'],
  slot: MealSlot,
  pref: MacroTempPreference,
  tick: number,
  allergies: string[],
  disliked: string[],
): string {
  const pool = MACRO_OPTIONS[slot][pref][key].filter(f => passesRestrictions(f, allergies, disliked))
  const safe = pool.length > 0 ? pool : MACRO_OPTIONS[slot][pref][key]
  return safe[tick % safe.length]
}

export function buildMacroSuggestions(input: {
  goals: { protein: number; carbs: number; fat: number } | null
  totals: { protein: number; carbs: number; fat: number }
  allergies?: string[]
  dislikedFoods?: string[]
  /** Hora 0-23 para elegir la franja (por defecto, la hora actual). */
  hour?: number
  /** Contador de refresh: cicla opciones dentro de la franja. */
  tick?: number
  /** Preferencia térmica: caliente o frío/ambiente. */
  tempPreference?: MacroTempPreference
}): MacroSuggestion[] | null {
  const { goals } = input
  if (!goals) { return null }
  const slot = mealSlotForHour(input.hour ?? new Date().getHours())
  const tick = Math.max(0, Math.floor(input.tick ?? 0))
  const pref: MacroTempPreference = input.tempPreference === 'hot' ? 'hot' : 'cold'
  const allergies = input.allergies ?? []
  const disliked = input.dislikedFoods ?? []

  const pick = (key: MacroSuggestion['key']) => pickMacroFood(key, slot, pref, tick, allergies, disliked)
  return [
    { key: 'protein', title: 'Proteínas', detail: pick('protein'), color: MACRO_SUGGESTION_COLORS.protein },
    { key: 'carbs', title: 'Carbohidratos', detail: pick('carbs'), color: MACRO_SUGGESTION_COLORS.carbs },
    { key: 'fat', title: 'Grasas', detail: pick('fat'), color: MACRO_SUGGESTION_COLORS.fat },
  ]
}
