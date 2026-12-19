import { db } from '@/services/storage/db';
import { addDiaryEntry, type DiaryEntry } from '@/services/storage/diaryStore';
import { beforeEach, describe, expect, it } from 'vitest';
import { mealSlotForTime } from './mealSlots';
import {
  buildFreeMealDiaryEntry,
  buildRecipeDiaryEntry,
  buildShoppingList,
  buildWeekSummary,
  complianceForDay,
  generateWeeklyPlan,
  loadWeeklyPlan,
  macroPercentages,
  parseGoalNumber,
  recipeDiaryEntryId,
  saveWeeklyPlan,
  type WeeklyPlan,
  type WeeklyRecipe,
} from './weeklyRecipes';

const GOALS = { calories: 2000, protein: 150, carbs: 220, fat: 70 };

const recipe = (id: string, title = 'Receta'): WeeklyRecipe => ({
  id,
  title,
  temperature: 'caliente',
  calories: 500,
  protein: 40,
  carbs: 50,
  fat: 15,
  ingredients: [{ name: 'Pollo', grams: 150 }],
  steps: ['Cocinar'],
});

describe('weeklyRecipes — franjas horarias, cumplimiento y persistencia', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map(t => t.clear()));
    localStorage.clear();
  });

  it('clasifica la franja horaria automática según los rangos acordados', () => {
    expect(mealSlotForTime('05:00').label).toBe('Desayuno');
    expect(mealSlotForTime('09:59').label).toBe('Desayuno');
    expect(mealSlotForTime('10:00').label).toBe('Snack (media mañana)');
    expect(mealSlotForTime('11:59').label).toBe('Snack (media mañana)');
    expect(mealSlotForTime('12:00').label).toBe('Almuerzo');
    expect(mealSlotForTime('15:29').label).toBe('Almuerzo');
    expect(mealSlotForTime('15:30').label).toBe('Merienda');
    expect(mealSlotForTime('19:29').label).toBe('Merienda');
    expect(mealSlotForTime('19:30').label).toBe('Cena');
    expect(mealSlotForTime('04:59').label).toBe('Cena');
    expect(mealSlotForTime('hora-invalida').label).toBe('Cena');
  });

  it('calcula cumplimiento diario derivado (no manual) contra el objetivo', () => {
    expect(complianceForDay({ calories: 0, protein: 0, carbs: 0, fat: 0 }, GOALS, false)).toBe(
      'sin_registro'
    );
    expect(
      complianceForDay({ calories: 2000, protein: 150, carbs: 220, fat: 70 }, GOALS, true)
    ).toBe('cumplido');
    // 90 % de kcal y proteína, sin pasarse de grasas: cumple.
    expect(
      complianceForDay({ calories: 1800, protein: 135, carbs: 200, fat: 70 }, GOALS, true)
    ).toBe('cumplido');
    // por debajo del 90 % de kcal o proteína: parcial.
    expect(
      complianceForDay({ calories: 1799, protein: 150, carbs: 200, fat: 60 }, GOALS, true)
    ).toBe('parcial');
    expect(
      complianceForDay({ calories: 2000, protein: 134, carbs: 200, fat: 60 }, GOALS, true)
    ).toBe('parcial');
    // exceso de kcal (>110 %) o grasas (>115 %): parcial.
    expect(
      complianceForDay({ calories: 2201, protein: 150, carbs: 220, fat: 70 }, GOALS, true)
    ).toBe('parcial');
    expect(
      complianceForDay({ calories: 2000, protein: 150, carbs: 220, fat: 81 }, GOALS, true)
    ).toBe('parcial');
    // objetivo calórico inválido: no se puede cumplir.
    expect(
      complianceForDay(
        { calories: 100, protein: 10, carbs: 10, fat: 10 },
        { ...GOALS, calories: 0 },
        true
      )
    ).toBe('parcial');
  });

  it('acepta valores numéricos enteros, decimales y con separador de miles', () => {
    expect(parseGoalNumber('1822')).toBe(1822);
    expect(parseGoalNumber('1.822')).toBe(1822);
    expect(parseGoalNumber('1,822')).toBe(1822);
    expect(parseGoalNumber('1822,5')).toBe(1822.5);
    expect(parseGoalNumber('1.822,5')).toBe(1822.5);
    expect(parseGoalNumber('1822.5')).toBe(1822.5);
    expect(parseGoalNumber(' 2.000 kcal ')).toBe(2000);
    expect(parseGoalNumber('150 g')).toBe(150);
    expect(parseGoalNumber('0,5')).toBe(0.5);
    expect(parseGoalNumber('0.500')).toBe(0.5);
    expect(Number.isNaN(parseGoalNumber(''))).toBe(true);
    expect(Number.isNaN(parseGoalNumber('abc'))).toBe(true);
    expect(Number.isNaN(parseGoalNumber('-5'))).toBe(true);
  });

  it('calcula proporciones de macros y lista de supermercado acumulada', () => {
    expect(macroPercentages({ protein: 0, carbs: 0, fat: 0 })).toEqual({
      protein: 0,
      carbs: 0,
      fat: 0,
    });
    expect(macroPercentages({ protein: 100, carbs: 50, fat: 0 })).toEqual({
      protein: 67,
      carbs: 33,
      fat: 0,
    });
    const list = buildShoppingList([
      {
        ...recipe('a'),
        ingredients: [
          { name: 'Tomate', grams: 100 },
          { name: 'Aceite de oliva', grams: 10 },
        ],
      },
      {
        ...recipe('b'),
        ingredients: [
          { name: 'tomate', grams: 50 },
          { name: 'Tomate', grams: 25 },
          { name: 'Sin cantidad', grams: 0 },
        ],
      },
    ]);
    expect(list.find(i => /tomate/i.test(i.name))?.grams).toBe(175);
    expect(list.filter(i => /tomate/i.test(i.name))).toHaveLength(1);
    expect(list.find(i => /aceite/i.test(i.name))?.grams).toBe(10);
    expect(list.find(i => /sin cantidad/i.test(i.name))).toBeUndefined();
  });

  it('construye la semana de lunes a domingo con el total diario derivado del diario', () => {
    const weekStart = '2026-12-14';
    const entries: DiaryEntry[] = [
      {
        id: 'e1',
        date: '2026-12-14',
        name: 'Receta',
        mealType: 'Almuerzo',
        servingLabel: '1 porción',
        amount: 1,
        unit: 'porción',
        macros: { calories: 2000, proteins: 150, carbs: 220, fats: 70 },
        addedAt: new Date().toISOString(),
      },
      {
        id: 'e2',
        date: '2026-12-15',
        name: 'Otra',
        mealType: 'Cena',
        servingLabel: '1 porción',
        amount: 1,
        unit: 'porción',
        macros: { calories: 500, proteins: 20, carbs: 50, fats: 10 },
        addedAt: new Date().toISOString(),
      },
    ];
    const days = buildWeekSummary(weekStart, entries, GOALS);
    expect(days.map(d => d.name)).toEqual(['Lun', 'Mar', 'Mié', 'Jue', 'Vié', 'Sáb', 'Dom']);
    expect(days[0].date).toBe('2026-12-14');
    expect(days[6].date).toBe('2026-12-20');
    expect(days[0].compliance).toBe('cumplido');
    expect(days[1].compliance).toBe('parcial');
    expect(days[2].compliance).toBe('sin_registro');
  });

  it('arma entradas de receta y comida libre con fecha y franja inferidas', () => {
    const r = buildRecipeDiaryEntry(recipe('r1', 'Pollo al horno'), '2026-12-19', '13:10');
    expect(r.id).toBe(recipeDiaryEntryId('r1', '2026-12-19'));
    expect(r.date).toBe('2026-12-19');
    expect(r.mealType).toBe('Almuerzo');
    expect(r.time).toBe('13:10');
    expect(r.recipeId).toBe('r1');
    expect(r.macros).toEqual({ calories: 500, proteins: 40, carbs: 50, fats: 15 });
    expect(r.estimated).toBeUndefined();

    const f = buildFreeMealDiaryEntry({
      name: 'Comida familiar',
      date: '2026-12-19',
      time: '20:45',
      macros: { calories: 700, proteins: 35, carbs: 70, fats: 25 },
    });
    expect(f.estimated).toBe(true);
    expect(f.mealType).toBe('Cena');
    expect(f.date).toBe('2026-12-19');
    expect(f.time).toBe('20:45');
  });

  it('genera plan local respetando restricciones y sin proveedores externos', async () => {
    const plan = await generateWeeklyPlan({
      weekStart: '2026-12-14',
      goals: GOALS,
      preferences: {
        restrictions: 'vegano, sin gluten, sin lactosa, sin huevo',
        likes: '',
        temperature: 'caliente',
      },
    });
    expect(plan.source).toBe('local');
    expect(plan.recipes.length).toBeGreaterThan(0);
    expect(new Set(plan.recipes.map(r => r.id)).size).toBe(plan.recipes.length);
    for (const r of plan.recipes) {
      const text = `${r.title} ${r.ingredients.map(i => i.name).join(' ')}`
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      expect(text).not.toMatch(/pollo|carne|atun|merluza|huevo|yogur|queso|fideos|wrap/);
      expect(r.temperature).toBe('caliente');
      expect(r.ingredients.length).toBeGreaterThan(0);
      expect(r.steps.length).toBeGreaterThan(0);
    }
    expect(await loadWeeklyPlan('2026-12-14')).toEqual(plan);
  });

  it('genera recetario frío cuando se pide y conserva datos previos al regenerar', async () => {
    const earlier = await generateWeeklyPlan({
      weekStart: '2026-12-14',
      goals: GOALS,
      preferences: { restrictions: '', likes: '', temperature: 'fria' },
    });
    expect(earlier.recipes.length).toBeGreaterThanOrEqual(3);
    expect(earlier.recipes.every(r => r.temperature === 'fria')).toBe(true);

    // Datos preexistentes que no deben perderse al regenerar la semana.
    const otherKey = { key: 'otraConfig', value: { conservar: true }, updatedAt: 't0' };
    await db.recipeConfig.put(otherKey);
    await addDiaryEntry({
      id: 'diario-previo',
      date: '2026-12-14',
      name: 'Comida previa',
      mealType: 'Almuerzo',
      servingLabel: 'plato',
      amount: 1,
      unit: 'plato',
      macros: { calories: 400, proteins: 20, carbs: 40, fats: 12 },
      addedAt: new Date().toISOString(),
    });

    const before = await db.recipeConfig.toArray();
    const archivedBefore = before.filter(r => r.key.startsWith('weeklyPlanArchive:')).length;

    const again = await generateWeeklyPlan({
      weekStart: '2026-12-14',
      goals: { ...GOALS, calories: 2100 },
      preferences: { restrictions: '', likes: 'pollo', temperature: 'mixta' },
    });

    const rows = await db.recipeConfig.toArray();
    const archived = rows.filter(r => r.key.startsWith('weeklyPlanArchive:'));
    expect(archived.length).toBe(archivedBefore + 1);
    // El plan anterior sigue íntegro en el historial.
    const archivedValues = archived.map(r => r.value as WeeklyPlan);
    expect(archivedValues.some(p => p.createdAt === earlier.createdAt)).toBe(true);
    expect((await db.recipeConfig.get('weeklyPlan:2026-12-14'))?.value).toEqual(again);
    expect(await db.recipeConfig.get('otraConfig')).toEqual(otherKey);
    expect(await db.nutritionDiary.get('diario-previo')).toBeTruthy();
    expect(await db.nutritionDiary.count()).toBe(1);
  });

  it('guardar dos veces un plan archiva el anterior sin pisar el historial', async () => {
    const base: WeeklyPlan = {
      weekStart: '2026-12-21',
      createdAt: '2026-12-21T10:00:00.000Z',
      goals: GOALS,
      preferences: { restrictions: '', likes: '', temperature: 'mixta' },
      recipes: [recipe('r1')],
      source: 'local',
    };
    await saveWeeklyPlan(base);
    const next = { ...base, createdAt: '2026-12-21T11:00:00.000Z', recipes: [recipe('r2')] };
    await saveWeeklyPlan(next);
    expect((await loadWeeklyPlan('2026-12-21'))?.recipes[0].id).toBe('r2');
    const rows = await db.recipeConfig.toArray();
    const archived = rows.filter(r => r.key.startsWith('weeklyPlanArchive:2026-12-21'));
    expect(archived.length).toBe(1);
    expect((archived[0].value as WeeklyPlan).recipes[0].id).toBe('r1');
  });
});
