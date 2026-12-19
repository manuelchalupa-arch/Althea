import { interpretDish } from '@/services/nutrition/recipeInterpreter';
import { db } from '@/services/storage/db';
import { addDiaryEntry } from '@/services/storage/diaryStore';
import { addDaysToKey, todayKey } from '@/utils/dates';
import '@testing-library/jest-dom';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import Nutricion from './Nutricion';
import fuenteNutricion from './Nutricion.tsx?raw';

// Pantalla de Nutrición: consumo tomado del diario/recetario, sin carga manual
// de macros en gramos, sin lista de comidas, sin hidratación y sin plato circular.
// Todo funciona sin proveedores externos.

const renderPage = () =>
  render(
    <MemoryRouter>
      <Nutricion />
    </MemoryRouter>
  );

const PERFIL = {
  id: 'me',
  displayName: 'Nico',
  weightKg: 80,
  heightCm: 180,
  age: 30,
  sex: 'M',
  activityLevel: 'moderado',
  goalPrimary: 'hypertrophy',
  trainingGoal: 'hypertrophy',
  trainingTime: '18:00',
  availableDays: [1, 3, 5],
  schedule: { availableDays: [1, 3, 5] },
  units: { weight: 'kg', liquid: 'ml' },
  onboardingDone: true,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
} as never;

/** número que se ve en un elemento con testid (los miles van con punto) */
const num = (testid: string) =>
  Number((screen.getByTestId(testid).textContent ?? '').replace(/[^\d]/g, ''));

const texto = (testid: string) => screen.getByTestId(testid).textContent ?? '';

describe('Nutrición — consumo desde el diario sin proveedores externos', () => {
  beforeEach(async () => {
    // Se vacían las tablas en vez de cerrar Dexie: la pantalla deja consultas en
    // vuelo al desmontar y cerrarla aqui las convertia en rechazos sin manejar.
    await Promise.all(db.tables.map(t => t.clear()));
    localStorage.clear();
  });

  it('día vacío: consumo en 0 y sin registros', async () => {
    renderPage();
    await screen.findByTestId('summary-table');
    const table = screen.getByTestId('summary-table');
    expect(within(table).getByText('OBJETIVO DIARIO')).toBeInTheDocument();
    expect(within(table).getByText('CONSUMO DIARIO')).toBeInTheDocument();
    expect(within(table).getByText('CALORÍAS')).toBeInTheDocument();
    expect(within(table).getByText('GRASAS')).toBeInTheDocument();
    expect(within(table).getByText('CARBOHIDRATOS')).toBeInTheDocument();
    expect(within(table).getByText('PROTEÍNAS')).toBeInTheDocument();
    expect(texto('consumed-calories')).toContain('0 kcal');
    expect(screen.queryByTestId('day-meals')).not.toBeInTheDocument();
  });

  it('no ofrece carga manual de proteínas, carbohidratos ni grasas en gramos', async () => {
    renderPage();
    await screen.findByTestId('summary-table');

    expect(screen.queryByTestId('direct-macro')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Proteínas en gramos')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Carbohidratos en gramos')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Grasas en gramos')).not.toBeInTheDocument();
  });

  it('las entradas previas de carga directa se conservan y siguen sumando', async () => {
    const id = `macro-proteins-${todayKey()}`;
    await addDiaryEntry({
      id,
      date: todayKey(),
      name: 'Carga directa · proteínas',
      mealType: 'Carga directa',
      servingLabel: '120 g',
      amount: 120,
      unit: 'g',
      macros: { calories: 480, proteins: 120, carbs: 0, fats: 0 },
      addedAt: new Date().toISOString(),
    });
    renderPage();
    await screen.findByTestId('summary-table');

    // Dato histórico intacto y contando en los totales del día.
    expect(await db.nutritionDiary.get(id)).toBeTruthy();
    await waitFor(() => expect(texto('consumed-protein')).toContain('120 g'));
    expect(num('consumed-calories')).toBe(480);
    // No hay lista de comidas en la pantalla.
    expect(screen.queryByTestId('day-meals')).not.toBeInTheDocument();
  });

  it('una comida histórica sigue guardada y sigue sumando, sin UI de lista', async () => {
    await addDiaryEntry({
      id: 'historica-1',
      date: todayKey(),
      name: 'Yogur con banana',
      mealType: 'Desayuno',
      servingLabel: '1 bowl',
      amount: 250,
      unit: 'g',
      macros: { calories: 300, proteins: 15, carbs: 40, fats: 8 },
      addedAt: new Date().toISOString(),
    });
    renderPage();
    await screen.findByTestId('summary-table');

    // Sigue en la base y sigue contando en los totales del día.
    expect(await db.nutritionDiary.get('historica-1')).toBeTruthy();
    await waitFor(() => expect(texto('consumed-carbs')).toContain('40 g'));
    expect(num('consumed-calories')).toBeGreaterThanOrEqual(300);

    // Pero no hay lista ni botón de borrado en la pantalla.
    expect(screen.queryByTestId('day-meals')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Eliminar /)).not.toBeInTheDocument();
    expect(screen.queryByText('Yogur con banana')).not.toBeInTheDocument();
  });

  it('funciona sin ninguna credencial externa y sin cliente de API nutricional', async () => {
    renderPage();
    await screen.findByTestId('summary-table');

    // Ninguna credencial de proveedor externo queda en el dispositivo.
    const externalKeys = Object.keys(localStorage).filter(k =>
      /ninja|calorie|codulia|nutrition_?api/i.test(k)
    );
    expect(externalKeys).toEqual([]);

    // No queda ningun cliente HTTP de nutricion en el arbol de modulos.
    const servicios = import.meta.glob('/src/services/**/*.ts');
    expect(
      Object.keys(servicios).filter(p => /codulia|nutritionApi|ninjaService|foodProvider/i.test(p))
    ).toEqual([]);
    expect(fuenteNutricion).not.toMatch(/nutricion-api-arg|codulia|x-api-key/i);

    // Y la interpretación local de alimentos sigue disponible para históricos.
    const plato = interpretDish('100 g de pechuga de pollo');
    expect(plato).not.toBeNull();
    expect(plato!.ingredients.length).toBeGreaterThan(0);
    expect(plato!.totals.proteins).toBeGreaterThan(0);
    expect(plato!.totals.calories).toBeGreaterThan(0);
    expect(plato!.ingredients.some(i => /pollo/i.test(i.label))).toBe(true);
  });

  it('usa los objetivos reales del perfil, no las metas de referencia', async () => {
    await db.userProfile.put(PERFIL);
    const { getMacroGoals } = await import('@/services/nutrition/macroService');
    const goals = await getMacroGoals();
    expect(goals.calories).not.toBe(2200);

    renderPage();
    await screen.findByTestId('summary-table');
    await waitFor(() => expect(num('goal-calories')).toBe(goals.calories));
    expect(num('goal-protein')).toBe(goals.protein);
    expect(num('goal-carbs')).toBe(goals.carbs);
    expect(num('goal-fat')).toBe(goals.fat);
    // sin la aclaración de metas de referencia
    expect(screen.queryByText(/Metas de referencia/i)).not.toBeInTheDocument();
  });

  it('sin peso ni altura aclara que las metas son de referencia en vez de inventar datos', async () => {
    renderPage();
    await screen.findByTestId('summary-table');
    expect(screen.getByText(/Metas de referencia/i)).toBeInTheDocument();
  });

  it('un día nuevo arranca en cero: lo registrado ayer no se suma a hoy', async () => {
    const ayer = addDaysToKey(todayKey(), -1);
    expect(ayer).not.toBe(todayKey());
    await addDiaryEntry({
      id: 'ayer-1',
      date: ayer,
      name: 'Arroz con pollo de ayer',
      mealType: 'Almuerzo',
      servingLabel: 'ración',
      amount: 300,
      unit: 'g',
      macros: { calories: 700, proteins: 45, carbs: 80, fats: 18 },
      addedAt: new Date().toISOString(),
    });
    renderPage();
    await screen.findByTestId('summary-table');
    // La comida de ayer sigue guardada en la base, pero no se muestra hoy
    expect(await db.nutritionDiary.get('ayer-1')).toBeTruthy();
    // la comida de ayer está guardada pero no cuenta para el consumo de hoy
    expect(texto('consumed-carbs')).toContain('0 g');
    expect(num('consumed-calories')).toBe(0);
    expect(screen.queryByTestId('day-meals')).not.toBeInTheDocument();
  });

  it('superar el objetivo diario se avisa en la tabla', async () => {
    await db.userProfile.put(PERFIL);
    const { getMacroGoals } = await import('@/services/nutrition/macroService');
    const goals = await getMacroGoals();

    // Una entrada previa que ya pasa el objetivo de grasas.
    await addDiaryEntry({
      id: `macro-fats-${todayKey()}`,
      date: todayKey(),
      name: 'Carga directa · grasas',
      mealType: 'Carga directa',
      servingLabel: `${goals.fat + 30} g`,
      amount: goals.fat + 30,
      unit: 'g',
      macros: { calories: goals.calories + 100, proteins: 0, carbs: 0, fats: goals.fat + 30 },
      addedAt: new Date().toISOString(),
    });

    renderPage();
    await screen.findByTestId('summary-table');
    await waitFor(() =>
      expect(Number(texto('consumed-fat').replace(/[^\d]/g, ''))).toBe(goals.fat + 30)
    );

    // estado "excedido" visible en la tabla
    expect(screen.getAllByTestId('macro-status-superado').length).toBeGreaterThan(0);
    // y el exceso calórico en el resumen
    await waitFor(() => expect(num('consumed-calories')).toBeGreaterThan(goals.calories));
  });
});
