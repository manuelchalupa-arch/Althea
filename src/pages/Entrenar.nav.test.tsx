import { db } from '@/services/storage/db';
import { todayKey } from '@/utils/dates';
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/exerciseGym', () => ({
  fetchAll: async () => ({ exercises: [] }),
  fetchByMuscle: async () => ({ exercises: [] }),
  fetchOne: async () => null,
  cacheSet: () => {},
  cacheGet: () => null,
}));

import Entrenar from './Entrenar';

const EXERCISES = [
  { exId: 'press', name: 'Press', sets: 1, reps: 8, weight: 80 },
  { exId: 'remo', name: 'Remo', sets: 1, reps: 8, weight: 60 },
  { exId: 'sentadilla', name: 'Sentadilla', sets: 1, reps: 8, weight: 100 },
];

describe('Entrenar — navegación estable 0→1→2→1→0→1 sin resets', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await db.delete();
    await db.open();
    localStorage.clear();
  });

  it('Siguiente/Anterior conservan índice, series y sesión única', async () => {
    const { createReadySession, transitionSession } =
      await import('@/services/training/sessionStore');
    const today = todayKey();
    // Flujo real: Inicio crea la sesión; Entrenar la muestra en curso
    const created = await createReadySession({
      calendarDate: today,
      routineId: 'r1',
      routineName: 'Rutina',
      plannedDay: 1,
      plannedDayName: 'Pecho',
      actualDay: 1,
      actualDayName: 'Pecho',
      exercises: EXERCISES,
    });
    await transitionSession(created.sessionId, 'IN_PROGRESS');
    render(
      <MemoryRouter>
        <Entrenar />
      </MemoryRouter>
    );

    // Pantalla inicial = ejercicio 1 (Press)
    await screen.findByLabelText('Ejercicio siguiente', undefined, { timeout: 10000 });
    expect(screen.getByLabelText('Ejercicio anterior')).toBeDisabled();
    // R6: el label 'Finalizar entrenamiento' es COHERENTE en todas las barras
    // y aparece UNA sola vez en pantalla (resumen lateral); la fila de
    // navegación de ejercicios ya no lo duplica.
    const navRow = () => screen.getByLabelText('Ejercicio anterior').parentElement as HTMLElement;
    expect(within(navRow()).queryByLabelText('Finalizar entrenamiento')).not.toBeInTheDocument();

    const shownExercise = () => {
      // El h2 del ejercicio actual contiene su nombre
      const h2s = document.querySelectorAll('h2');
      for (const h of Array.from(h2s)) {
        const t = (h.textContent || '').toLowerCase();
        for (const name of ['press', 'remo', 'sentadilla']) {
          if (t.includes(name)) {
            return name;
          }
        }
      }
      return null;
    };

    // 0 → 1 → 2 (el último solo deja Anterior: Siguiente desaparece y
    // Finalizar NO se duplica en la fila)
    fireEvent.click(screen.getByLabelText('Ejercicio siguiente'));
    await waitFor(
      () => {
        expect(shownExercise()).toBe('remo');
      },
      { timeout: 8000 }
    );
    fireEvent.click(screen.getByLabelText('Ejercicio siguiente'));
    await waitFor(
      () => {
        expect(screen.queryByLabelText('Ejercicio siguiente')).not.toBeInTheDocument();
      },
      { timeout: 8000 }
    );
    // Esperar efectos async y verificar que NO volvió a 0
    await new Promise(r => setTimeout(r, 500));
    expect(within(navRow()).queryByLabelText('Finalizar entrenamiento')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Ejercicio siguiente')).not.toBeInTheDocument();
    expect(screen.getAllByLabelText('Finalizar entrenamiento')).toHaveLength(1);
    expect(shownExercise()).toBe('sentadilla');

    // 2 → 1 → 0
    fireEvent.click(screen.getByLabelText('Ejercicio anterior'));
    await waitFor(() => {
      expect(screen.getByLabelText('Ejercicio siguiente')).toBeInTheDocument();
    });
    expect(shownExercise()).toBe('remo');
    fireEvent.click(screen.getByLabelText('Ejercicio anterior'));
    await waitFor(() => {
      expect(screen.getByLabelText('Ejercicio anterior')).toBeDisabled();
    });
    expect(shownExercise()).toBe('press');

    // 0 → 1 de nuevo (continuar aunque el anterior esté completo)
    fireEvent.click(screen.getByLabelText('Ejercicio siguiente'));
    await waitFor(() => {
      expect(shownExercise()).toBe('remo');
    });

    // Una sola sesión en todo el flujo (sin duplicados por navegar)
    expect(await db.trainingSessions.count()).toBe(1);
    // Edición con mismo registro y sin duplicados: cubierto en
    // trainingUx.test.tsx (tabla) y trainingFlow.test.ts (servicio).
  }, 30000);

  it('la tarjeta de ejercicio siguiente es un botón nativo y navega al ejercitarse', async () => {
    const { createReadySession, transitionSession } =
      await import('@/services/training/sessionStore');
    const today = todayKey();
    const created = await createReadySession({
      calendarDate: today,
      routineId: 'r1',
      routineName: 'Rutina',
      plannedDay: 1,
      plannedDayName: 'Pecho',
      actualDay: 1,
      actualDayName: 'Pecho',
      exercises: EXERCISES,
    });
    await transitionSession(created.sessionId, 'IN_PROGRESS');
    render(
      <MemoryRouter>
        <Entrenar />
      </MemoryRouter>
    );

    await screen.findByLabelText('Ejercicio siguiente', undefined, { timeout: 10000 });
    fireEvent.click(screen.getByRole('button', { name: 'Más opciones de la sesión' }));
    const card = (await screen.findAllByText('Sentadilla'))
      .map(el => el.closest('button'))
      .find((el): el is HTMLButtonElement => el instanceof HTMLButtonElement);
    expect(card).toBeDefined();
    expect(card?.getAttribute('type')).toBe('button');

    fireEvent.click(card!);
    await waitFor(
      () => {
        const h2s = Array.from(document.querySelectorAll('h2'));
        expect(h2s.some(h => (h.textContent || '').toLowerCase().includes('sentadilla'))).toBe(
          true
        );
      },
      { timeout: 8000 }
    );
  }, 30000);
});
