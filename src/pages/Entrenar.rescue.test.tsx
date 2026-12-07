import { db } from '@/services/storage/db';
import { DEFAULT_CYCLE } from '@/utils/cycle';
import { todayKey } from '@/utils/dates';
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/exerciseGym', () => ({
  fetchAll: async () => ({ exercises: [] }),
  fetchByMuscle: async () => ({ exercises: [] }),
  fetchOne: async () => null,
  cacheSet: () => {},
  cacheGet: () => null,
}));

import Entrenar, { validTrainingDayN } from './Entrenar';

const renderEntrenar = () =>
  render(
    <MemoryRouter initialEntries={['/entrenar']}>
      <Routes>
        <Route path="/entrenar" element={<Entrenar />} />
        <Route path="/" element={<div data-testid="inicio">Inicio</div>} />
      </Routes>
    </MemoryRouter>
  );

async function seedCurrentRoutine(over: { id?: string; dayKey?: number } = {}) {
  const { saveAllRoutines } = await import('@/services/storage/routineStore');
  const id = over.id ?? 'r-new';
  const dayKey = over.dayKey ?? 1;
  await saveAllRoutines(
    [
      {
        id,
        name: 'Rutina nueva',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        rotationDays: 30,
        cycle: {
          ...DEFAULT_CYCLE,
          weekMap: [1, null, null, null, null, null, null],
          trainingDays: [{ n: dayKey, name: 'Día nuevo' }],
        },
        dayExercises: {
          [dayKey]: [
            {
              id: 'a',
              exId: 'press',
              name: 'Press',
              sets: 1,
              reps: 5,
              weight: null,
              muscle: 'pectorales',
            },
          ],
        },
      } as never,
    ],
    id
  );
}

function staleSession(over: Record<string, unknown> = {}) {
  const now = new Date().toISOString();
  return {
    id: 'stale',
    sessionId: 'stale',
    userId: 'me',
    routineId: 'r-old',
    plannedDay: 1,
    actualDay: 1,
    plannedDayName: 'Día viejo',
    actualDayName: 'Día viejo',
    calendarDate: '2000-01-01',
    sessionStatus: 'IN_PROGRESS',
    createdAt: now,
    updatedAt: now,
    ...over,
  };
}

beforeEach(async () => {
  vi.clearAllMocks();
  await Promise.all(db.tables.map(t => t.clear()));
  localStorage.clear();
});

describe('validTrainingDayN — día válido de la rutina actual', () => {
  it('prefiere el día pedido; si no existe elige un día con ejercicios; si no hay, no inventa', async () => {
    await seedCurrentRoutine({ dayKey: 3 });
    expect(await validTrainingDayN(3, DEFAULT_CYCLE)).toBe(3);
    expect(await validTrainingDayN(1, DEFAULT_CYCLE)).toBe(3); // día viejo inválido → válido actual
    expect(await validTrainingDayN(999, DEFAULT_CYCLE)).toBe(3);
  });

  it('sin rutina con ejercicios devuelve el día pedido sin inventar', async () => {
    expect(await validTrainingDayN(2, DEFAULT_CYCLE)).toBe(2);
  });
});

describe('Entrenar rescue — sesión atascada sin ejercicios no es callejón sin salida', () => {
  it('exs vacío: NO muestra "No se pudieron cargar los ejercicios"; Cancelar guarda motivo + comentario', async () => {
    // Sesión de HOY sin ejercicios + sin rutina armada (nada que rearmar).
    await db.trainingSessions.put(staleSession({ calendarDate: todayKey() }) as never);
    localStorage.setItem('althea:session:activeId', 'stale');
    renderEntrenar();

    await screen.findByRole('button', { name: 'Cancelar sesión' }, { timeout: 10000 });
    expect(screen.queryByText('No se pudieron cargar los ejercicios de la sesión.')).toBeNull();
    expect(screen.queryByText('Reintentar cargar rutina')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar sesión' }));
    fireEvent.change(await screen.findByRole('combobox'), { target: { value: 'Falta de tiempo' } });
    fireEvent.change(screen.getByPlaceholderText('Comentario (opcional)'), {
      target: { value: 'ocupado' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelación' }));

    await waitFor(async () => {
      const s = await db.trainingSessions.get('stale');
      expect(s?.sessionStatus).toBe('CANCELLED');
    });
    const s = (await db.trainingSessions.get('stale')) as unknown as {
      cancelReason?: string;
      cancelComment?: string;
    };
    expect(s.cancelReason).toBe('Falta de tiempo');
    expect(s.cancelComment).toBe('ocupado');
  }, 60000);

  it('sesión vieja + rutina cambiada: cancelar con motivo cierra la vieja y reabre la rutina vigente hoy', async () => {
    await seedCurrentRoutine({ id: 'r-new' });
    await db.trainingSessions.put(staleSession({}) as never);
    localStorage.setItem('althea:session:activeId', 'stale');
    renderEntrenar();

    // resumeBanner (otra fecha) con salida rescate.
    await screen.findByRole('button', { name: 'Cancelar sesión' }, { timeout: 10000 });
    expect(screen.queryByText('No se pudieron cargar los ejercicios de la sesión.')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar sesión' }));
    fireEvent.change(await screen.findByRole('combobox'), {
      target: { value: 'Cambio de planes' },
    });
    fireEvent.change(screen.getByPlaceholderText('Comentario (opcional)'), {
      target: { value: 'cambié la rutina' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelación' }));

    await waitFor(async () => {
      const stale = await db.trainingSessions.get('stale');
      expect(stale?.sessionStatus).toBe('CANCELLED');
    });
    const stale = (await db.trainingSessions.get('stale')) as unknown as {
      cancelReason?: string;
      cancelComment?: string;
    };
    expect(stale.cancelReason).toBe('Cambio de planes');
    expect(stale.cancelComment).toBe('cambié la rutina');

    // Nueva sesión con la rutina vigente + hoy + ejercicios.
    let created: Record<string, unknown> | undefined;
    await waitFor(async () => {
      const all = (await db.trainingSessions.toArray()) as unknown as Array<
        Record<string, unknown>
      >;
      created = all.find(s => s.sessionId !== 'stale' && s.calendarDate === todayKey());
      expect(created).toBeTruthy();
    });
    expect(created?.routineId).toBe('r-new');
    expect(created?.sessionStatus).toBe('READY');
    expect(created?.actualDayName).toBe('Día nuevo');
    const ses = await db.sessionExercises
      .where('sessionId')
      .equals(created?.sessionId as string)
      .toArray();
    expect(ses.length).toBeGreaterThan(0);
  }, 60000);
});
