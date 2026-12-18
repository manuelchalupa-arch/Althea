import { db } from '@/services/storage/db';
import { addDiaryEntry } from '@/services/storage/diaryStore';
import { todayKey } from '@/utils/dates';
import '@testing-library/jest-dom';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Nutricion from './Nutricion';

// Aceptación funcional de Nutrición tras la limpieza 023: objetivo + consumo
// del día + carga directa de macros. Sin hidratación, sin lista de comidas y
// sin plato circular. Nada de lo ya guardado se pierde.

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

async function cargarMacro(
  user: ReturnType<typeof userEvent.setup>,
  label: string,
  gramos: string
) {
  const input = await screen.findByLabelText(`${label} en gramos`);
  await user.clear(input);
  await user.type(input, gramos);
  await user.tab();
}

describe('Nutrición — aceptación funcional (flujo real)', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map(t => t.clear()));
    localStorage.clear();
  });

  afterEach(async () => {
    await Promise.all(db.tables.map(t => t.clear()));
  });

  it('1) no existe el registro de comidas: solo carga directa de macros', async () => {
    renderPage();
    await screen.findByTestId('summary-table');
    expect(screen.queryByRole('button', { name: /Registrar una comida/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Qué vas a comer')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Proteínas en gramos')).toBeInTheDocument();
    expect(screen.getByLabelText('Carbohidratos en gramos')).toBeInTheDocument();
    expect(screen.getByLabelText('Grasas en gramos')).toBeInTheDocument();
    // Sin hidratación ni lista de comidas en la pantalla.
    expect(screen.queryByTestId('day-meals')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Hidratación del día')).not.toBeInTheDocument();
  });

  it('2) cargar los tres macros actualiza consumo y tabla', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByTestId('summary-table');

    await cargarMacro(user, 'Proteínas', '140');
    await cargarMacro(user, 'Carbohidratos', '210');
    await cargarMacro(user, 'Grasas', '55');

    await waitFor(() => {
      expect(texto('consumed-protein')).toContain('140 g');
      expect(texto('consumed-carbs')).toContain('210 g');
      expect(texto('consumed-fat')).toContain('55 g');
    });
    // 140*4 + 210*4 + 55*9 = 1895
    await waitFor(() => expect(num('consumed-calories')).toBe(1895));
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
