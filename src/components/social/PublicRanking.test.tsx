import type { PublicRankingResult } from '@/services/social/publicRanking';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PublicRankingCard } from './PublicRanking';

function ranking(overrides: Partial<PublicRankingResult> = {}): PublicRankingResult {
  return {
    rows: [
      { uid: 'u1', name: 'Ana', initials: 'AN', progressIndex: 70, eligible: true },
      { uid: 'b', name: 'Beto', initials: 'BE', progressIndex: 85, eligible: true },
    ],
    myPosition: 21,
    total: 42,
    updatedAt: '2026-12-20T12:00:00.000Z',
    offline: false,
    ...overrides,
  };
}

function renderCard(result: PublicRankingResult, myIp: number | null = 70) {
  return render(<PublicRankingCard result={result} loading={false} myIp={myIp} />);
}

describe('PublicRankingCard · solo el puesto propio', () => {
  it('muestra únicamente el puesto propio, sin lista, podio, reserva ni totales', () => {
    const { container } = renderCard(ranking());

    expect(screen.getByText(/Tu puesto:/)).toBeInTheDocument();
    expect(screen.getByText('#21')).toBeInTheDocument();
    // Nada de lo ajeno: ni nombres de otras personas ni podio ni reserva.
    expect(screen.queryByText('Beto')).not.toBeInTheDocument();
    expect(screen.queryByText('Reservado')).not.toBeInTheDocument();
    expect(screen.queryByText(/reservados por ahora/)).not.toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    // Nunca la cantidad de participantes ni "de N".
    expect(container.textContent).not.toMatch(/\b42\b/);
    expect(container.textContent).not.toMatch(/de\s+\d+/);
  });

  it('sin puesto propio avanza a cumplir la rutina', () => {
    renderCard(ranking({ myPosition: null }));

    expect(
      screen.getByText('Tu puesto en el ranking se construye cumpliendo tu rutina.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/Tu puesto:/)).not.toBeInTheDocument();
  });

  it('sin IP local pide entrenar y abrir la app', () => {
    renderCard(ranking({ myPosition: null }), null);

    expect(
      screen.getByText('Entrená y abrí la app para entrar al ranking general.')
    ).toBeInTheDocument();
  });

  it('muestra el estado de carga mientras no hay resultado', () => {
    render(<PublicRankingCard result={null} loading myIp={70} />);

    expect(screen.getByText('Cargando ranking…')).toBeInTheDocument();
  });

  it('avisa cuando el resultado viene de caché sin conexión', () => {
    renderCard(ranking({ offline: true }));

    expect(screen.getByText(/Sin conexión: última actualización/)).toBeInTheDocument();
    expect(screen.getByText(/Tu puesto:/)).toBeInTheDocument();
  });
});
