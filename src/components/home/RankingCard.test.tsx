import type { RankingCardStatus } from '@/services/social/rankingStatus';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RankingCard } from './RankingCard';

vi.mock('@/services/social/progressData', () => ({
  loadProgressIndex: vi.fn().mockResolvedValue({ ip: 60 }),
}));
vi.mock('@/services/social/rankingStatus', () => ({
  loadRankingCardStatus: vi.fn(),
}));

const { loadProgressIndex } = await import('@/services/social/progressData');
const { loadRankingCardStatus } = await import('@/services/social/rankingStatus');

function status(overrides: Partial<RankingCardStatus> = {}): RankingCardStatus {
  return {
    eligible: true,
    reasons: [],
    position: 26,
    reserved: true,
    reservedCount: 20,
    updatedAt: '2026-12-11T12:00:00.000Z',
    offline: false,
    hasCache: false,
    ...overrides,
  };
}

function renderCard() {
  return render(<RankingCard />);
}

describe('RankingCard — tarjeta de ranking en Inicio', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(loadProgressIndex).mockResolvedValue({ ip: 60 } as never);
    vi.mocked(loadRankingCardStatus).mockResolvedValue(status() as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('muestra el estado de cálculo mientras carga', async () => {
    vi.mocked(loadRankingCardStatus).mockReturnValue(new Promise(() => {}));
    renderCard();
    expect(screen.getByRole('status')).toHaveTextContent('Calculando tu puesto');
  });

  it('muestra el puesto propio sin exponer el total', async () => {
    renderCard();
    expect(await screen.findByTestId('ranking-position')).toHaveTextContent('#26');
    // Nunca debe aparecer la cantidad total de participantes.
    for (const node of document.querySelectorAll(
      '[aria-label], [data-testid], p, li, h3, strong'
    )) {
      expect(node.textContent ?? '').not.toMatch(/\btotal\b/i);
      expect(node.textContent ?? '').not.toMatch(/\bde \d+ (personas|usuarios|participantes)\b/i);
    }
  });

  it('no muestra la reserva, el podio ni a otras personas', async () => {
    renderCard();
    await screen.findByTestId('ranking-position');

    expect(screen.queryByText('Reservado')).toBeNull();
    expect(screen.queryByText(/reservados por ahora/)).toBeNull();
    expect(screen.queryByLabelText('Podio reservado')).toBeNull();
    expect(screen.queryByRole('list', { name: 'Podio' })).toBeNull();
    expect(screen.queryByText(/Podio en construcción/)).toBeNull();
  });

  it('explica qué falta cuando no es elegible, sin cifras de otros', async () => {
    vi.mocked(loadRankingCardStatus).mockResolvedValue(
      status({ eligible: false, reasons: ['misses'], position: null })
    );
    renderCard();
    expect(
      await screen.findByText('Tu puesto en el ranking se construye cumpliendo tu rutina.')
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Qué te falta para entrar al ranking')).toHaveTextContent(
      'Tuviste días sin cumplir'
    );
    expect(screen.queryByTestId('ranking-position')).toBeNull();
  });

  it('sin rutina activa muestra el motivo no-routine', async () => {
    vi.mocked(loadRankingCardStatus).mockResolvedValue(
      status({ eligible: false, reasons: ['no-routine'], position: null })
    );
    renderCard();
    expect(
      await screen.findByText(/Activá una rutina para empezar a cumplirla/)
    ).toBeInTheDocument();
  });

  it('avisa cuando está sin conexión con la caché guardada', async () => {
    vi.mocked(loadRankingCardStatus).mockResolvedValue(status({ offline: true, hasCache: true }));
    renderCard();
    expect(
      await screen.findByText('Sin conexión: mostrando tu último estado guardado.')
    ).toBeInTheDocument();
    expect(screen.getByTestId('ranking-position')).toHaveTextContent('#26');
  });

  it('sin conexión y sin caché no inventa un puesto', async () => {
    vi.mocked(loadRankingCardStatus).mockResolvedValue(
      status({ offline: true, hasCache: false, position: null })
    );
    renderCard();
    expect(await screen.findByText(/no pudimos actualizar tu ranking/)).toBeInTheDocument();
    expect(screen.queryByTestId('ranking-position')).toBeNull();
  });

  it('muestra error con role=alert si falla la carga', async () => {
    vi.mocked(loadRankingCardStatus).mockRejectedValue(new Error('boom'));
    renderCard();
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo cargar tu ranking.');
  });

  it('recarga al volver el foco a la ventana', async () => {
    renderCard();
    await screen.findByTestId('ranking-position');
    expect(loadRankingCardStatus).toHaveBeenCalledTimes(1);
    fireEvent(window, new Event('focus'));
    await waitFor(() => expect(loadRankingCardStatus).toHaveBeenCalledTimes(2));
    expect(loadProgressIndex).toHaveBeenCalled();
  });
});
