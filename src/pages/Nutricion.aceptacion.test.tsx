import { db } from '@/services/storage/db';
import { addDiaryEntry } from '@/services/storage/diaryStore';
import { todayKey } from '@/utils/dates';
import '@testing-library/jest-dom';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Nutricion from './Nutricion';

// Aceptación funcional de Nutrición: objetivo + consumo del día tomado del
// diario/recetario, sin carga manual de macros, sin hidratación, sin lista de
// comidas y sin plato circular. Nada de lo ya guardado se pierde.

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
  trainingGoal: 'hypertrophy',
  availableDays: [1, 3, 5],
  schedule: { availableDays: [1, 3, 5] },
  units: { weight: 'kg', liquid: 'ml' },
  onboardingDone: true,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
} as never;

const num = (testid: string) =>
  Number((screen.getByTestId(testid).textContent ?? '').replace(/[^\d]/g, ''));

const texto = (testid: string) => screen.getByTestId(testid).textContent ?? '';

describe('Nutrición — aceptación funcional (flujo real)', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map(t => t.clear()));
    localStorage.clear();
  });

  afterEach(async () => {
    await Promise.all(db.tables.map(t => t.clear()));
  });

  it('1) no existe carga manual de macros ni registro libre de comidas', async () => {
    renderPage();
    await screen.findByTestId('summary-table');
    expect(screen.queryByRole('button', { name: /Registrar una comida/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Qué vas a comer')).not.toBeInTheDocument();
    expect(screen.queryByTestId('direct-macro')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Proteínas en gramos')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Carbohidratos en gramos')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Grasas en gramos')).not.toBeInTheDocument();
    // Sin hidratación ni lista de comidas en la pantalla.
    expect(screen.queryByTestId('day-meals')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Hidratación del día')).not.toBeInTheDocument();
  });

  it('2) los consumos guardados en el diario actualizan la tabla', async () => {
    await addDiaryEntry({
      id: 'consumo-guardado',
      date: todayKey(),
      name: 'Pollo con arroz',
      mealType: 'Almuerzo',
      servingLabel: 'plato',
      amount: 1,
      unit: 'plato',
      macros: { calories: 1895, proteins: 140, carbs: 210, fats: 55 },
      addedAt: new Date().toISOString(),
    });
    renderPage();
    await screen.findByTestId('summary-table');

    await waitFor(() => {
      expect(texto('consumed-protein')).toContain('140 g');
      expect(texto('consumed-carbs')).toContain('210 g');
      expect(texto('consumed-fat')).toContain('55 g');
      expect(num('consumed-calories')).toBe(1895);
    });
  });

  it('3) muestra una sugerencia por macro con el color de su segmento', async () => {
    await db.userProfile.put(PERFIL);
    renderPage();
    await screen.findByTestId('summary-table');
    const proteina = await screen.findByTestId('macro-suggestion-protein');
    const carbos = screen.getByTestId('macro-suggestion-carbs');
    const grasas = screen.getByTestId('macro-suggestion-fat');
    expect(proteina.textContent).toMatch(/Proteínas/);
    expect(carbos.textContent).toMatch(/Carbohidratos/);
    expect(grasas.textContent).toMatch(/Grasas/);
    expect(proteina.getAttribute('style')).toContain('var(--althea-protein)');
    expect(carbos.getAttribute('style')).toContain('var(--althea-primary)');
    expect(grasas.getAttribute('style')).toContain('var(--althea-fat)');
  });

  it('4) la hidratación quedó fuera de la pantalla y sus datos siguen intactos', async () => {
    const { addHydrationMl, getBottleDailySummary } =
      await import('@/services/recovery/hydrationBottles');
    await addHydrationMl(450);

    renderPage();
    await screen.findByTestId('summary-table');

    // Sin UI de hidratación en Nutrición…
    expect(screen.queryByLabelText('Hidratación del día')).not.toBeInTheDocument();
    expect(screen.queryByTestId('bottle-config-editor')).not.toBeInTheDocument();
    // …y el registro previo no se toca (cero pérdida de datos).
    const resumen = await getBottleDailySummary();
    expect(resumen.totalMl).toBe(450);
    expect(await db.hydrationBottleLogs.count()).toBeGreaterThan(0);
  });

  it('5) una comida guardada sigue sumando, pero ya no se lista ni se borra', async () => {
    await addDiaryEntry({
      id: 'historica-aceptacion',
      date: todayKey(),
      name: 'Milanesa con puré',
      mealType: 'Almuerzo',
      servingLabel: 'plato',
      amount: 400,
      unit: 'g',
      macros: { calories: 650, proteins: 35, carbs: 60, fats: 28 },
      addedAt: new Date().toISOString(),
    });
    renderPage();
    await screen.findByTestId('summary-table');

    // El registro sigue existiendo y sigue contando en los totales del día.
    expect(await db.nutritionDiary.get('historica-aceptacion')).toBeTruthy();
    await waitFor(() => expect(texto('consumed-protein')).toContain('35 g'));
    expect(num('consumed-calories')).toBeGreaterThanOrEqual(650);

    // Pero la pantalla no muestra la lista de comidas.
    expect(screen.queryByTestId('day-meals')).not.toBeInTheDocument();
    expect(screen.queryByText('Milanesa con puré')).not.toBeInTheDocument();
  });
});
