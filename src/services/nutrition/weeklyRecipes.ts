import { aiLimitMessage, getAiAuthHeaders, hasAiSession } from '@/services/ai/aiAuth';
import { getGroqHeaders, getProxyUrl } from '@/services/ai/groqConfig';
import { canMakeRequest, recordRequest } from '@/services/ai/groqUsage';
import { db } from '@/services/storage/db';
import type { DiaryEntry, DiaryIngredientRecord } from '@/services/storage/diaryStore';
import { addDaysToKey } from '@/utils/dates';
import type { MacroGoals } from './macroService';
import { currentLocalTime, mealSlotForTime } from './mealSlots';

// Recetario semanal: pool de recetas generadas para la semana (sin días fijos).
// Persistencia aditiva en recipeConfig (v34, ya existente): nunca borra ni pisa
// otras claves; antes de regenerar archiva el plan anterior.

export type RecipeTemperature = 'fria' | 'caliente' | 'mixta';

export interface WeeklyRecipeIngredient {
  name: string;
  grams: number;
}

export interface WeeklyRecipe {
  id: string;
  title: string;
  temperature: RecipeTemperature;
  /** Valores aproximados por porción. */
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  ingredients: WeeklyRecipeIngredient[];
  steps: string[];
}

export interface WeeklyPlanPreferences {
  restrictions: string;
  likes: string;
  temperature: RecipeTemperature;
}

export interface WeeklyPlan {
  weekStart: string;
  createdAt: string;
  goals: MacroGoals;
  preferences: WeeklyPlanPreferences;
  recipes: WeeklyRecipe[];
  source: 'ia' | 'local';
}

export interface DayMacros {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export type DayCompliance = 'cumplido' | 'parcial' | 'sin_registro';

export interface MacroPercentages {
  protein: number;
  carbs: number;
  fat: number;
}

export interface ShoppingAggregate {
  name: string;
  grams: number;
}

const PLAN_PREFIX = 'weeklyPlan:';
const ARCHIVE_PREFIX = 'weeklyPlanArchive:';

export function temperatureLabel(t: RecipeTemperature): string {
  if (t === 'fria') {
    return 'Fría';
  }
  if (t === 'caliente') {
    return 'Caliente';
  }
  return 'Mixta';
}

export function isRecipeTemperature(v: unknown): v is RecipeTemperature {
  return v === 'fria' || v === 'caliente' || v === 'mixta';
}

function normalizeTemperature(raw: unknown, fallback: RecipeTemperature): RecipeTemperature {
  if (isRecipeTemperature(raw)) {
    return raw;
  }
  const text = String(raw ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (text.includes('fri')) {
    return 'fria';
  }
  if (text.includes('cal')) {
    return 'caliente';
  }
  if (text.includes('mix')) {
    return 'mixta';
  }
  return fallback;
}

export function macroPercentages(macros: {
  protein: number;
  carbs: number;
  fat: number;
}): MacroPercentages {
  const p = Math.max(0, Number(macros.protein) || 0) * 4;
  const c = Math.max(0, Number(macros.carbs) || 0) * 4;
  const f = Math.max(0, Number(macros.fat) || 0) * 9;
  const total = p + c + f;
  if (total <= 0) {
    return { protein: 0, carbs: 0, fat: 0 };
  }
  return {
    protein: Math.round((p / total) * 100),
    carbs: Math.round((c / total) * 100),
    fat: Math.round((f / total) * 100),
  };
}

export function sumEntriesMacros(entries: DiaryEntry[]): DayMacros {
  let calories = 0;
  let protein = 0;
  let carbs = 0;
  let fat = 0;
  for (const e of entries) {
    calories += Number(e.macros?.calories) || 0;
    protein += Number(e.macros?.proteins) || 0;
    carbs += Number(e.macros?.carbs) || 0;
    fat += Number(e.macros?.fats) || 0;
  }
  return { calories, protein, carbs, fat };
}

/**
 * Cumplimiento diario derivado: el día se cumple cuando lo consumido llega al
 * menos al 90 % de kcal y proteínas, sin exceder el objetivo calórico en más de
 * un 10 % ni las grasas en más de un 15 %. Nunca se guarda un tilde manual.
 */
export function complianceForDay(
  totals: DayMacros,
  goals: MacroGoals,
  hasEntries: boolean
): DayCompliance {
  if (!hasEntries) {
    return 'sin_registro';
  }
  if (!(goals.calories > 0)) {
    return 'parcial';
  }
  const kcalMin = goals.calories * 0.9;
  const kcalMax = goals.calories * 1.1;
  const proteinMin = goals.protein > 0 ? goals.protein * 0.9 : 0;
  const fatMax = goals.fat > 0 ? goals.fat * 1.15 : Infinity;
  const ok =
    totals.calories >= kcalMin &&
    totals.calories <= kcalMax &&
    totals.protein >= proteinMin &&
    totals.fat <= fatMax;
  return ok ? 'cumplido' : 'parcial';
}

export function buildWeekSummary(
  weekStart: string,
  entries: DiaryEntry[],
  goals: MacroGoals
): Array<{
  date: string;
  name: string;
  compliance: DayCompliance;
  totals: DayMacros;
  hasEntries: boolean;
}> {
  const names = ['Lun', 'Mar', 'Mié', 'Jue', 'Vié', 'Sáb', 'Dom'];
  const byDate = new Map<string, DiaryEntry[]>();
  for (const e of entries) {
    const list = byDate.get(e.date);
    if (list) {
      list.push(e);
    } else {
      byDate.set(e.date, [e]);
    }
  }
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDaysToKey(weekStart, i);
    const dayEntries = byDate.get(date) ?? [];
    const totals = sumEntriesMacros(dayEntries);
    return {
      date,
      name: names[i],
      compliance: complianceForDay(totals, goals, dayEntries.length > 0),
      totals,
      hasEntries: dayEntries.length > 0,
    };
  });
}

export function buildShoppingList(recipes: WeeklyRecipe[]): ShoppingAggregate[] {
  const map = new Map<string, ShoppingAggregate>();
  for (const recipe of recipes) {
    for (const ing of recipe.ingredients) {
      const name = String(ing.name ?? '').trim();
      const grams = Number(ing.grams) || 0;
      if (!name || grams <= 0) {
        continue;
      }
      const key = name
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ');
      const current = map.get(key);
      if (current) {
        current.grams += grams;
      } else {
        map.set(key, { name, grams });
      }
    }
  }
  return [...map.values()]
    .map(item => ({ name: item.name, grams: Math.round(item.grams) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

// ── Persistencia ─────────────────────────────────────────────────────────────

function isWeeklyPlan(value: unknown): value is WeeklyPlan {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const v = value as Partial<WeeklyPlan>;
  return typeof v.weekStart === 'string' && Array.isArray(v.recipes);
}

export async function loadWeeklyPlan(weekStart: string): Promise<WeeklyPlan | null> {
  try {
    const row = await db.recipeConfig.get(`${PLAN_PREFIX}${weekStart}`);
    return row && isWeeklyPlan(row.value) ? row.value : null;
  } catch {
    return null;
  }
}

/** Guarda el plan de la semana. Si ya había uno, primero lo archiva (no se pierde). */
export async function saveWeeklyPlan(plan: WeeklyPlan): Promise<void> {
  const key = `${PLAN_PREFIX}${plan.weekStart}`;
  const existing = await db.recipeConfig.get(key);
  if (existing) {
    const base = `${ARCHIVE_PREFIX}${plan.weekStart}:${Date.now()}`;
    let archiveKey = base;
    let n = 1;
    while (await db.recipeConfig.get(archiveKey)) {
      archiveKey = `${base}-${n}`;
      n += 1;
    }
    await db.recipeConfig.put({
      key: archiveKey,
      value: existing.value,
      updatedAt: new Date().toISOString(),
    });
    import('@/services/sync/opQueue')
      .then(({ enqueueForCurrentUser }) => enqueueForCurrentUser('recipeConfig', archiveKey))
      .catch(() => {});
  }
  await db.recipeConfig.put({
    key,
    value: plan,
    updatedAt: plan.createdAt,
  });
  import('@/services/sync/opQueue')
    .then(({ enqueueForCurrentUser }) => enqueueForCurrentUser('recipeConfig', key))
    .catch(() => {});
}

// ── Generación ───────────────────────────────────────────────────────────────

/**
 * Acepta cualquier valor numérico positivo escrito por el usuario: enteros,
 * decimales con coma o punto y separadores de miles (1.822 = 1822). Devuelve
 * NaN si no es un número válido.
 */
export function parseGoalNumber(raw: string): number {
  let s = String(raw ?? '')
    .trim()
    .replace(/\s+/g, '')
    .replace(/(kcal|cal|gramos|grs?|g)$/i, '');
  if (!s) {
    return NaN;
  }

  const dots = (s.match(/\./g) ?? []).length;
  const commas = (s.match(/,/g) ?? []).length;
  if (dots > 0 && commas > 0) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (commas > 0) {
    if (/^[1-9]\d{0,2}(,\d{3})+$/.test(s)) {
      s = s.replace(/,/g, '');
    } else if (commas === 1) {
      s = s.replace(',', '.');
    } else {
      return NaN;
    }
  } else if (dots > 0 && /^[1-9]\d{0,2}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '');
  }

  if (!/^\d+(\.\d+)?$/.test(s)) {
    return NaN;
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function cleanGoals(goals: MacroGoals): MacroGoals {
  const n = (v: number, fallback: number) => {
    const x = Number(v);
    return Number.isFinite(x) && x > 0 ? Math.round(x * 100) / 100 : fallback;
  };
  return {
    calories: n(goals.calories, 2200),
    protein: n(goals.protein, 150),
    carbs: n(goals.carbs, 250),
    fat: n(goals.fat, 70),
  };
}

function cleanPreferences(prefs: WeeklyPlanPreferences): WeeklyPlanPreferences {
  return {
    restrictions: String(prefs.restrictions ?? '').slice(0, 500),
    likes: String(prefs.likes ?? '').slice(0, 500),
    temperature: isRecipeTemperature(prefs.temperature) ? prefs.temperature : 'mixta',
  };
}

function slug(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

function positiveNumber(v: unknown): number {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v);
  if (!Number.isFinite(n) || n <= 0) {
    return 0;
  }
  return Math.round(n * 10) / 10;
}

function parseIngredient(raw: unknown): WeeklyRecipeIngredient | null {
  if (typeof raw === 'string') {
    const text = raw.trim();
    if (!text) {
      return null;
    }
    const m = /^(\d+(?:[.,]\d+)?)\s*(?:g|gr|gramos)?\s*(?:de\s+)?(.+)$/i.exec(text);
    if (m) {
      const grams = positiveNumber(m[1]);
      const name = m[2].trim();
      return name ? { name, grams: grams || 100 } : null;
    }
    return { name: text, grams: 100 };
  }
  if (raw && typeof raw === 'object') {
    const o = raw as Record<string, unknown>;
    const name = String(o.name ?? o.label ?? o.ingredient ?? '').trim();
    if (!name) {
      return null;
    }
    const grams = positiveNumber(o.grams ?? o.quantity ?? o.amount ?? o.g);
    return { name, grams: grams || 100 };
  }
  return null;
}

function normalizeRecipes(raw: unknown, fallbackTemperature: RecipeTemperature): WeeklyRecipe[] {
  let list: unknown = null;
  if (Array.isArray(raw)) {
    list = raw;
  } else if (raw && typeof raw === 'object') {
    const o = raw as Record<string, unknown>;
    if (Array.isArray(o.recipes)) {
      list = o.recipes;
    } else if (Array.isArray(o.recetas)) {
      list = o.recetas;
    }
  }
  if (!Array.isArray(list)) {
    return [];
  }

  const out: WeeklyRecipe[] = [];
  list.forEach((item, index) => {
    if (!item || typeof item !== 'object') {
      return;
    }
    const o = item as Record<string, unknown>;
    const title = String(o.title ?? o.name ?? o.nombre ?? '')
      .trim()
      .slice(0, 120);
    if (!title) {
      return;
    }
    const calories = Math.round(positiveNumber(o.calories ?? o.kcal ?? o.calorias));
    if (calories <= 0) {
      return;
    }
    const protein = positiveNumber(o.protein ?? o.proteins ?? o.proteinas);
    const carbs = positiveNumber(o.carbs ?? o.carbohydrates ?? o.carbohidratos);
    const fat = positiveNumber(o.fat ?? o.fats ?? o.grasas);

    const rawIngredients = Array.isArray(o.ingredients)
      ? o.ingredients
      : Array.isArray(o.ingredientes)
        ? o.ingredientes
        : [];
    const ingredients = rawIngredients
      .map(parseIngredient)
      .filter((x): x is WeeklyRecipeIngredient => x !== null)
      .slice(0, 20);

    const rawSteps = o.steps ?? o.preparation ?? o.preparacion ?? o.instructions;
    let steps: string[] = [];
    if (Array.isArray(rawSteps)) {
      steps = rawSteps.map(s => String(s ?? '').trim()).filter(Boolean);
    } else if (typeof rawSteps === 'string') {
      steps = rawSteps
        .split(/\n+|;\s*/)
        .map(s => s.trim())
        .filter(Boolean);
    }

    const temperature = normalizeTemperature(
      o.temperature ?? o.temperatura ?? o.temp,
      fallbackTemperature
    );
    out.push({
      id: `ia-${slug(title) || 'receta'}-${index + 1}`,
      title,
      temperature,
      calories,
      protein,
      carbs,
      fat,
      ingredients,
      steps: steps.slice(0, 10),
    });
  });
  return out.slice(0, 12);
}

function parseJsonFromText(text: string): unknown {
  const cleaned = text.replace(/```(?:json)?/gi, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    /* buscar bloque JSON */
  }
  for (const [open, close] of [
    ['{', '}'],
    ['[', ']'],
  ] as const) {
    const a = cleaned.indexOf(open);
    const b = cleaned.lastIndexOf(close);
    if (a >= 0 && b > a) {
      try {
        return JSON.parse(cleaned.slice(a, b + 1));
      } catch {
        /* siguiente intento */
      }
    }
  }
  return null;
}

const AI_SYSTEM_PROMPT = `Sos un nutricionista que arma recetarios semanales en español de Argentina/Latam.
Respondés SIEMPRE y ÚNICAMENTE con JSON válido, sin markdown ni texto extra.
Las recetas son un pool semanal SIN días asignados: el usuario elige libremente qué comer cada día.
Respetá estrictamente las restricciones alimentarias y preferencias indicadas.
Cada receta debe incluir ingredientes con cantidades aproximadas en gramos y 2-3 pasos breves de preparación.
Los macros son aproximados por porción y deben ser coherentes con los ingredientes.`;

function buildUserPrompt(input: { goals: MacroGoals; preferences: WeeklyPlanPreferences }): string {
  const g = input.goals;
  const tempLabel =
    input.preferences.temperature === 'fria'
      ? 'solo comidas frías'
      : input.preferences.temperature === 'caliente'
        ? 'solo comidas calientes'
        : 'comidas frías y calientes mezcladas';
  return `Objetivo diario del usuario: ${g.calories} kcal · proteínas ${g.protein} g · carbohidratos ${g.carbs} g · grasas ${g.fat} g.
Restricciones alimentarias (alergias o alimentos que no come): ${input.preferences.restrictions || 'ninguna indicada'}.
Gustos y preferencias: ${input.preferences.likes || 'sin preferencias especiales'}.
Tipo de comida pedido: ${tempLabel}.

Generá exactamente 8 recetas variadas para almuerzo o cena, sin asignarlas a ningún día de la semana.
Formato exacto de respuesta:
{"recipes":[{"title":"Nombre","temperature":"fria|caliente|mixta","calories":600,"protein":45,"carbs":60,"fat":20,"ingredients":[{"name":"Ingrediente","grams":150}],"steps":["Paso 1","Paso 2"]}]}`;
}

async function tryGenerateWithAI(input: {
  goals: MacroGoals;
  preferences: WeeklyPlanPreferences;
}): Promise<WeeklyRecipe[] | null> {
  try {
    if (!hasAiSession()) {
      return null;
    }
    if (!canMakeRequest().ok) {
      return null;
    }
    const url = getProxyUrl();
    if (!url) {
      return null;
    }
    const headers = { ...getGroqHeaders(), ...(await getAiAuthHeaders()) };
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        task: 'routine', // el Worker usa formato JSON y 4096 tokens de salida
        messages: [
          { role: 'system', content: AI_SYSTEM_PROMPT },
          { role: 'user', content: buildUserPrompt(input) },
        ],
      }),
    });
    if (!res.ok) {
      let code: string | undefined;
      try {
        code = (await res.clone().json())?.error;
      } catch {
        /* cuerpo no JSON */
      }
      const msg = aiLimitMessage(res.status, code);
      if (msg) {
        return null;
      }
      return null;
    }
    const data = await res.json();
    const content: string = data?.choices?.[0]?.message?.content ?? '';
    const parsed = parseJsonFromText(content);
    const recipes = normalizeRecipes(parsed, input.preferences.temperature);
    if (recipes.length < 3) {
      return null;
    }
    recordRequest(content.length);
    return recipes;
  } catch {
    return null;
  }
}

interface LocalTemplate {
  title: string;
  temperature: RecipeTemperature;
  tags: string[];
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  ingredients: WeeklyRecipeIngredient[];
  steps: string[];
}

// Plan local de respaldo (IA no disponible o sin sesión). Valores aproximados
// de referencia, claramente marcados como plan local en la interfaz.
const LOCAL_TEMPLATES: LocalTemplate[] = [
  {
    title: 'Pollo al horno con papas y ensalada',
    temperature: 'caliente',
    tags: ['pollo'],
    calories: 620,
    protein: 48,
    carbs: 55,
    fat: 22,
    ingredients: [
      { name: 'Pechuga de pollo', grams: 180 },
      { name: 'Papa', grams: 200 },
      { name: 'Lechuga y tomate', grams: 100 },
      { name: 'Aceite de oliva', grams: 10 },
    ],
    steps: [
      'Condimentar el pollo y cocinarlo al horno hasta dorar.',
      'Hervir o hornear las papas.',
      'Servir con la ensalada y un hilo de aceite.',
    ],
  },
  {
    title: 'Ensalada de garbanzos y atún',
    temperature: 'fria',
    tags: ['pescado', 'legumbre'],
    calories: 490,
    protein: 38,
    carbs: 44,
    fat: 16,
    ingredients: [
      { name: 'Garbanzos cocidos', grams: 180 },
      { name: 'Atún al agua', grams: 100 },
      { name: 'Tomate', grams: 100 },
      { name: 'Aceite de oliva', grams: 10 },
    ],
    steps: [
      'Escurrir los garbanzos y el atún.',
      'Cortar el tomate en cubos.',
      'Mezclar todo y condimentar con aceite.',
    ],
  },
  {
    title: 'Fideos con boloñesa casera',
    temperature: 'caliente',
    tags: ['carne', 'gluten'],
    calories: 690,
    protein: 34,
    carbs: 82,
    fat: 24,
    ingredients: [
      { name: 'Fideos secos', grams: 90 },
      { name: 'Carne picada magra', grams: 110 },
      { name: 'Salsa de tomate', grams: 120 },
      { name: 'Cebolla', grams: 30 },
    ],
    steps: [
      'Hervir los fideos hasta que estén al dente.',
      'Rehogar la cebolla, sumar la carne y la salsa.',
      'Mezclar y servir.',
    ],
  },
  {
    title: 'Wrap de pollo y verduras',
    temperature: 'fria',
    tags: ['pollo', 'gluten'],
    calories: 520,
    protein: 38,
    carbs: 48,
    fat: 18,
    ingredients: [
      { name: 'Pan de wrap', grams: 70 },
      { name: 'Pollo cocido', grams: 130 },
      { name: 'Lechuga', grams: 40 },
      { name: 'Tomate', grams: 50 },
      { name: 'Palta', grams: 30 },
    ],
    steps: [
      'Distribuir el pollo y las verduras sobre el wrap.',
      'Agregar la palta y enrollar.',
      'Cortar por la mitad y servir.',
    ],
  },
  {
    title: 'Revuelto de huevos con tostadas',
    temperature: 'caliente',
    tags: ['huevo', 'gluten', 'lacteo'],
    calories: 430,
    protein: 24,
    carbs: 36,
    fat: 21,
    ingredients: [
      { name: 'Huevos', grams: 150 },
      { name: 'Pan integral', grams: 70 },
      { name: 'Queso fresco', grams: 30 },
    ],
    steps: [
      'Batir los huevos y cocinarlos en sartén antiadherente.',
      'Tostar el pan integral.',
      'Servir el revuelto con las tostadas.',
    ],
  },
  {
    title: 'Yogur con avena y frutas',
    temperature: 'fria',
    tags: ['lacteo'],
    calories: 390,
    protein: 22,
    carbs: 58,
    fat: 8,
    ingredients: [
      { name: 'Yogur natural', grams: 200 },
      { name: 'Avena', grams: 40 },
      { name: 'Manzana', grams: 120 },
      { name: 'Miel', grams: 10 },
    ],
    steps: [
      'Mezclar el yogur con la avena.',
      'Agregar la fruta en cubos.',
      'Endulzar apenas con un toque de miel.',
    ],
  },
  {
    title: 'Merluza al horno con verduras',
    temperature: 'caliente',
    tags: ['pescado'],
    calories: 470,
    protein: 42,
    carbs: 32,
    fat: 16,
    ingredients: [
      { name: 'Merluza', grams: 200 },
      { name: 'Zapallo', grams: 150 },
      { name: 'Zucchini', grams: 100 },
      { name: 'Aceite de oliva', grams: 10 },
    ],
    steps: [
      'Colocar la merluza y las verduras en una fuente.',
      'Hornear a fuego medio hasta que estén tiernas.',
      'Terminar con un hilo de aceite y condimentar.',
    ],
  },
  {
    title: 'Ensalada completa de quinoa y huevo',
    temperature: 'fria',
    tags: ['huevo', 'vegetariano'],
    calories: 460,
    protein: 26,
    carbs: 52,
    fat: 16,
    ingredients: [
      { name: 'Quinoa cocida', grams: 150 },
      { name: 'Huevo duro', grams: 100 },
      { name: 'Zanahoria', grams: 60 },
      { name: 'Lechuga', grams: 60 },
      { name: 'Aceite de oliva', grams: 10 },
    ],
    steps: [
      'Cocinar la quinoa y dejar enfriar.',
      'Picar las verduras y el huevo duro.',
      'Unir todo en un bowl y condimentar.',
    ],
  },
  {
    title: 'Salteado de verduras y tofu',
    temperature: 'caliente',
    tags: ['vegano', 'vegetariano'],
    calories: 450,
    protein: 26,
    carbs: 48,
    fat: 18,
    ingredients: [
      { name: 'Tofu firme', grams: 150 },
      { name: 'Brócoli', grams: 150 },
      { name: 'Morrón', grams: 80 },
      { name: 'Arroz integral cocido', grams: 120 },
      { name: 'Aceite de oliva', grams: 10 },
    ],
    steps: [
      'Saltear el tofu en cubos hasta dorar.',
      'Sumar las verduras y cocinar pocos minutos.',
      'Servir sobre el arroz integral.',
    ],
  },
  {
    title: 'Bowl de garbanzos, arroz y palta',
    temperature: 'fria',
    tags: ['vegano', 'vegetariano', 'legumbre'],
    calories: 480,
    protein: 20,
    carbs: 62,
    fat: 18,
    ingredients: [
      { name: 'Garbanzos cocidos', grams: 150 },
      { name: 'Arroz integral cocido', grams: 150 },
      { name: 'Palta', grams: 50 },
      { name: 'Tomate', grams: 80 },
      { name: 'Aceite de oliva', grams: 8 },
    ],
    steps: [
      'Mezclar los garbanzos con el arroz.',
      'Agregar el tomate y la palta en cubos.',
      'Condimentar con aceite y servir.',
    ],
  },
  {
    title: 'Ensalada de lentejas y vegetales',
    temperature: 'fria',
    tags: ['vegano', 'vegetariano', 'legumbre'],
    calories: 310,
    protein: 14,
    carbs: 36,
    fat: 11,
    ingredients: [
      { name: 'Lentejas cocidas', grams: 150 },
      { name: 'Tomate', grams: 80 },
      { name: 'Pepino', grams: 60 },
      { name: 'Cebolla', grams: 20 },
      { name: 'Aceite de oliva', grams: 10 },
    ],
    steps: [
      'Escurrir las lentejas y dejar enfriar.',
      'Cortar los vegetales en cubos.',
      'Mezclar todo y condimentar con aceite y limón.',
    ],
  },
  {
    title: 'Sopa de lentejas y verduras',
    temperature: 'caliente',
    tags: ['vegano', 'vegetariano', 'legumbre'],
    calories: 280,
    protein: 12,
    carbs: 42,
    fat: 8,
    ingredients: [
      { name: 'Lentejas cocidas', grams: 120 },
      { name: 'Calabaza', grams: 150 },
      { name: 'Cebolla', grams: 30 },
      { name: 'Aceite de oliva', grams: 10 },
    ],
    steps: [
      'Rehogar la cebolla con el aceite.',
      'Sumar la calabaza en cubos y caldo o agua.',
      'Agregar las lentejas y cocinar hasta que esté tierno.',
    ],
  },
  {
    title: 'Avena con manzana y semillas',
    temperature: 'fria',
    tags: ['vegano', 'vegetariano'],
    calories: 330,
    protein: 9,
    carbs: 56,
    fat: 9,
    ingredients: [
      { name: 'Avena', grams: 60 },
      { name: 'Manzana', grams: 150 },
      { name: 'Semillas de chía', grams: 10 },
      { name: 'Bebida vegetal', grams: 200 },
    ],
    steps: [
      'Dejar la avena en remojo con la bebida vegetal.',
      'Rallar la manzana y mezclar.',
      'Sumar las semillas de chía y servir frío.',
    ],
  },
  {
    title: 'Tortilla de espinaca y papa',
    temperature: 'caliente',
    tags: ['vegetariano', 'huevo'],
    calories: 430,
    protein: 26,
    carbs: 35,
    fat: 20,
    ingredients: [
      { name: 'Huevos', grams: 150 },
      { name: 'Papa', grams: 150 },
      { name: 'Espinaca', grams: 80 },
      { name: 'Aceite de oliva', grams: 8 },
    ],
    steps: [
      'Hervir la papa en cubos y saltear la espinaca.',
      'Batir los huevos y mezclar con la papa y la espinaca.',
      'Cocinar en sartén antiadherente hasta que cuaje de ambos lados.',
    ],
  },
];

function generateLocalRecipes(preferences: WeeklyPlanPreferences): WeeklyRecipe[] {
  const r = preferences.restrictions
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const vegan = /\bvegan/.test(r);
  const vegetarian = /\bvegetarian/.test(r);
  const excludeTags = new Set<string>();
  if (r.includes('gluten') || r.includes('celiac')) {
    excludeTags.add('gluten');
  }
  if (r.includes('lactosa') || r.includes('lacteo') || r.includes('leche')) {
    excludeTags.add('lacteo');
  }
  if (r.includes('huevo')) {
    excludeTags.add('huevo');
  }
  if (r.includes('pescado') || r.includes('marisco')) {
    excludeTags.add('pescado');
  }
  if (r.includes('carne')) {
    excludeTags.add('carne');
  }
  if (r.includes('pollo')) {
    excludeTags.add('pollo');
  }
  if (vegan || vegetarian) {
    excludeTags.add('pollo');
    excludeTags.add('carne');
    excludeTags.add('pescado');
  }
  if (vegan) {
    excludeTags.add('huevo');
    excludeTags.add('lacteo');
  }

  const tokens = r
    .split(/[^a-z0-9]+/)
    .filter(
      t =>
        t.length >= 4 &&
        ![
          'sine',
          'evitar',
          'evita',
          'alergia',
          'alergias',
          'intolerancia',
          'comida',
          'comidas',
          'alimento',
          'alimentos',
          'vegetariano',
          'vegetariana',
          'vegano',
          'vegana',
        ].includes(t)
    );

  const haystack = (t: LocalTemplate) =>
    `${t.title} ${t.ingredients.map(i => i.name).join(' ')} ${t.tags.join(' ')}`
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

  let chosen = LOCAL_TEMPLATES.filter(t => {
    if (preferences.temperature === 'fria' && t.temperature !== 'fria') {
      return false;
    }
    if (preferences.temperature === 'caliente' && t.temperature !== 'caliente') {
      return false;
    }
    if (t.tags.some(tag => excludeTags.has(tag))) {
      return false;
    }
    const hay = haystack(t);
    if (tokens.some(tok => hay.includes(tok))) {
      return false;
    }
    return true;
  });

  if (chosen.length < 3) {
    // Si el filtro de texto deja pocas recetas, se relaja el texto y, si hace
    // falta, el tipo de comida; NUNCA una restricción/alergia (excludeTags).
    const safe = LOCAL_TEMPLATES.filter(t => !t.tags.some(tag => excludeTags.has(tag)));
    const byTemp = safe.filter(t =>
      preferences.temperature === 'fria'
        ? t.temperature === 'fria'
        : preferences.temperature === 'caliente'
          ? t.temperature === 'caliente'
          : true
    );
    chosen = byTemp.length >= chosen.length ? byTemp : safe;
  }
  return chosen.slice(0, 8).map(t => ({
    id: `local-${slug(t.title)}`,
    title: t.title,
    temperature: t.temperature,
    calories: t.calories,
    protein: t.protein,
    carbs: t.carbs,
    fat: t.fat,
    ingredients: t.ingredients.map(i => ({ ...i })),
    steps: [...t.steps],
  }));
}

export interface GenerateWeeklyPlanInput {
  weekStart: string;
  goals: MacroGoals;
  preferences: WeeklyPlanPreferences;
}

/** Genera el recetario con IA (si hay sesión/servicio) o plan local, y lo guarda. */
export async function generateWeeklyPlan(input: GenerateWeeklyPlanInput): Promise<WeeklyPlan> {
  const goals = cleanGoals(input.goals);
  const preferences = cleanPreferences(input.preferences);
  const aiRecipes = await tryGenerateWithAI({ goals, preferences });
  const createdAt = new Date().toISOString();
  // Ids únicos por generación: el historial archivado y los consumos de una
  // semana anterior no se mezclan con una regeneración aunque la receta se repita.
  const stamp = Date.now().toString(36);
  const recipes = (aiRecipes ?? generateLocalRecipes(preferences)).map((r, i) => ({
    ...r,
    id: `${r.id}-${stamp}-${i + 1}`,
  }));
  const plan: WeeklyPlan = {
    weekStart: input.weekStart,
    createdAt,
    goals,
    preferences,
    recipes,
    source: aiRecipes ? 'ia' : 'local',
  };
  await saveWeeklyPlan(plan);
  return plan;
}

// ── Registros del diario ─────────────────────────────────────────────────────

export function recipeDiaryEntryId(recipeId: string, date: string): string {
  return `receta-${recipeId}-${date}`;
}

/**
 * Registro de una receta consumida: fecha la elige el calendario/día activo y
 * la franja (almuerzo/cena/etc.) se deduce de la hora local.
 */
export function buildRecipeDiaryEntry(
  recipe: WeeklyRecipe,
  date: string,
  time: string = currentLocalTime()
): DiaryEntry {
  const slot = mealSlotForTime(time);
  return {
    id: recipeDiaryEntryId(recipe.id, date),
    date,
    name: recipe.title,
    mealType: slot.label,
    servingLabel: '1 porción',
    amount: 1,
    unit: 'porción',
    time,
    macros: {
      calories: Math.max(0, Number(recipe.calories) || 0),
      proteins: Math.max(0, Number(recipe.protein) || 0),
      carbs: Math.max(0, Number(recipe.carbs) || 0),
      fats: Math.max(0, Number(recipe.fat) || 0),
    },
    addedAt: new Date().toISOString(),
    recipeId: recipe.id,
  };
}

export interface FreeMealInput {
  id?: string;
  name: string;
  date: string;
  time?: string;
  macros: { calories: number; proteins: number; carbs: number; fats: number };
  ingredients?: DiaryIngredientRecord[];
}

/** Comida libre (fuera del recetario): macros aproximados, marcada estimated. */
export function buildFreeMealDiaryEntry(input: FreeMealInput): DiaryEntry {
  const time = input.time ?? currentLocalTime();
  const slot = mealSlotForTime(time);
  const n = (v: number) => {
    const x = Number(v);
    return Number.isFinite(x) && x > 0 ? x : 0;
  };
  const id =
    input.id ?? `comida-libre-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return {
    id,
    date: input.date,
    name: String(input.name ?? '').trim() || 'Comida',
    mealType: slot.label,
    servingLabel: 'porción estimada',
    amount: 1,
    unit: 'porción',
    time,
    macros: {
      calories: n(input.macros.calories),
      proteins: n(input.macros.proteins),
      carbs: n(input.macros.carbs),
      fats: n(input.macros.fats),
    },
    ingredients: input.ingredients,
    estimated: true,
    addedAt: new Date().toISOString(),
  };
}
