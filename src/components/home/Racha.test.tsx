import { db } from '@/services/storage/db';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Racha } from './Racha';

vi.mock('@/services/social/publicRanking', () => ({
  publishPublicRanking: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/services/social/progressData', () => ({
  loadProgressIndex: vi.fn().mockResolvedValue({ ip: null }),
}));
vi.mock('@/services/social/percentile', () => ({
  loadPercentile: vi.fn().mockResolvedValue(null),
  revokePercentile: vi.fn().mockResolvedValue(undefined),
}));

const TODAY = '2026-12-11'; // viernes

function cycleWithRests(restsDow: number[]) {
  return {
    startDate: '2026-12-07',
    trainingDays: [{ n: 1, name: 'Full body' }],
    weekMap: [1, 1, 1, 1, 1, 1, 1].map((n, dow) => (restsDow.includes(dow) ? null : n)),
  };
}

async function seedProfile(restsDow = [3, 0], extra: Record<string, unknown> = {}) {
  await db.userProfile.put({
    id: 'me',
    cycle: cycleWithRests(restsDow),
    ...extra,
  } as never);
}

async function seedSession(date: string) {
  await db.trainingSessions.put({
    id: `s-${date}`,
    sessionId: `s-${date}`,
    routineId: 'r1',
    calendarDate: date,
    sessionStatus: 'COMPLETED',
  } as never);
}

function renderRacha() {
  return render(
    <MemoryRouter>
      <Racha />
    </MemoryRouter>
  );
}

describe('Racha · UI racha v2', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 11, 12, 0, 0));
    vi.stubEnv('VITE_FEATURE_STREAK_V2', '1');
    vi.clearAllMocks();
    await db.delete();
    await db.open();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('muestra el contador de descansos, el aviso de riesgo y confirma la marca en un diálogo accesible', async () => {
    await seedProfile();
    await seedSession('2026-12-07');
    await seedSession('2026-12-08');

    renderRacha();

    expect(await screen.findByText('Descansos esta semana: 1 de 2')).toBeInTheDocument();
    // Primera falta del jueves: 0 días perdidos, racha en riesgo.
    expect(
      screen.getByText('Racha en riesgo: la próxima falta sin ficha te resta días.')
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Hoy descanso' }));

    const dialog = screen.getByRole('dialog', { name: 'Marcar hoy como descanso' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveTextContent('Usa 1 de tus 2 descansos de esta semana');
    expect(dialog).toHaveTextContent('te quedarían 0');

    fireEvent.click(screen.getByRole('button', { name: 'Sí, marcar descanso' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(await screen.findByText('Hoy descanso marcado ✓')).toBeInTheDocument();
    expect(screen.getByText('Descansos esta semana: 2 de 2')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hoy descanso' })).not.toBeInTheDocument();
    expect(screen.getByText('Hoy es descanso planificado')).toBeInTheDocument();

    // El estado quedó persistido como fila activa (sin borrar nada).
    const marks = await db.streakRestMarks.toArray();
    expect(marks).toHaveLength(1);
    expect(marks[0]).toMatchObject({ id: TODAY, date: TODAY });
    expect(marks[0].canceledAt).toBeUndefined();

    // Cancelar la marca la deja cancelada por canceledAt y restaura el botón.
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar marca' }));
    expect(await screen.findByRole('button', { name: 'Hoy descanso' })).toBeInTheDocument();
    expect(screen.getByText('Descansos esta semana: 1 de 2')).toBeInTheDocument();
    const canceled = await db.streakRestMarks.get(TODAY);
    expect(canceled?.canceledAt).toBeTruthy();
    expect(await db.streakRestMarks.count()).toBe(1);
  });

  it('el diálogo se cierra con Escape sin marcar nada', async () => {
    await seedProfile();
    await seedSession('2026-12-07');
    renderRacha();

    fireEvent.click(await screen.findByRole('button', { name: 'Hoy descanso' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(await db.streakRestMarks.count()).toBe(0);
  });

  it('deshabilita la marca con el mensaje de cuota agotada y lo asocia por aria-describedby', async () => {
    await seedProfile();
    await seedSession('2026-12-07');
    // Dos marcas activas en la semana: cupo de 2 agotado sin ser hoy.
    await db.streakRestMarks.bulkPut([
      { id: '2026-12-08', date: '2026-12-08', markedAt: '2026-12-08T09:00:00.000Z' },
      { id: '2026-12-10', date: '2026-12-10', markedAt: '2026-12-10T09:00:00.000Z' },
    ]);

    renderRacha();

    expect(await screen.findByText('Descansos esta semana: 2 de 2')).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Hoy descanso' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-describedby', 'rest-quota-exhausted');
    expect(screen.getByText('Ya usaste tus 2 descansos de esta semana.')).toBeInTheDocument();
  });

  it('con una rutina sin días de descanso muestra el mensaje específico y el botón deshabilitado', async () => {
    await seedProfile([]);
    await seedSession('2026-12-07');

    renderRacha();

    expect(
      await screen.findByText('Tu rutina no tiene días de descanso esta semana.')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hoy descanso' })).toBeDisabled();
  });

  it('con la racha pausada no ofrece marcar descanso', async () => {
    await seedProfile([3, 0], {
      streakPauses: [{ start: '2026-12-11', end: '2026-12-11', createdAt: 'pausa-hoy' }],
    });

    renderRacha();

    expect(await screen.findByText('Hoy en pausa: no se marca descanso.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hoy descanso' })).not.toBeInTheDocument();
  });

  it('con VITE_FEATURE_STREAK_V2=0 vuelve a la UI anterior sin controles de descanso ni riesgo', async () => {
    vi.stubEnv('VITE_FEATURE_STREAK_V2', '0');
    await seedProfile();
    await seedSession('2026-12-07');

    renderRacha();

    expect(await screen.findByLabelText(/Racha actual:/)).toBeInTheDocument();
    expect(screen.queryByText(/Descansos esta semana:/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hoy descanso' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Racha en riesgo/)).not.toBeInTheDocument();
  });
});
