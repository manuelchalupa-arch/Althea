import { db } from '@/services/storage/db';
import { todayKey } from '@/utils/dates';
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import Calendario from './Calendario';

async function openToday() {
  render(
    <MemoryRouter>
      <Calendario />
    </MemoryRouter>
  );
  await screen.findByText('Calendario y recuperación');
  const btn = await screen.findByRole('button', { name: todayKey() });
  fireEvent.click(btn);
  await screen.findByText(/Gasto calórico del ejercicio:/);
}

describe('Calendario — comidas registradas visibles e independientes del entrenamiento', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map(t => t.clear()));
    localStorage.clear();
  });

  it('muestra las comidas del día (incluida la estimación) sin exigir una sesión de entrenamiento', async () => {
    const today = todayKey();
    await db.nutritionDiary.put({
      id: 'receta-1',
      date: today,
      name: 'Pollo con arroz',
      mealType: 'Almuerzo',
      servingLabel: '1 porción',
      amount: 1,
      unit: 'porción',
      time: '13:00',
      macros: { calories: 600, proteins: 45, carbs: 60, fats: 20 },
      recipeId: 'r1',
      addedAt: `${today}T13:00:00.000Z`,
    } as never);
    await db.nutritionDiary.put({
      id: 'libre-1',
      date: today,
      name: 'Cena familiar',
      mealType: 'Cena',
      servingLabel: 'porción estimada',
      amount: 1,
      unit: 'porción',
      time: '21:00',
      macros: { calories: 500, proteins: 25, carbs: 45, fats: 20 },
      estimated: true,
      addedAt: `${today}T21:00:00.000Z`,
    } as never);
    // Sesiones: 0. Las comidas deben verse igual (alimentación y entrenamiento son independientes).
    await db.trainingSessions.clear();

    await openToday();

    expect(await screen.findByTestId('calendar-meal-list')).toBeInTheDocument();
    expect(screen.getByText('Pollo con arroz')).toBeInTheDocument();
    expect(screen.getByText('Cena familiar')).toBeInTheDocument();
    expect(screen.getByText(/estimación/i)).toBeInTheDocument();
    expect(screen.getByText(/Sesiones: 0/)).toBeInTheDocument();
    expect(screen.getByTestId(`calendar-meals-${today}`)).toBeInTheDocument();
  }, 40000);
});
