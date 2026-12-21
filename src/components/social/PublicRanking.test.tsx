import type { PublicRankingResult } from '@/services/social/publicRanking';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PublicRankingCard } from './PublicRanking';

function ranking(overrides: Partial<PublicRankingResult> = {}): PublicRankingResult {
  return {
    rows: [
      { uid: 'u1', name: 'Ana', initials: 'AN', progressIndex: 70, eligible: true },
      { uid: 'old', name: 'Viejo', initials: 'VI', progressIndex: 99, eligible: false },
    ],
    myPosition: 21,
    total: 42,
    updatedAt: '2026-12-20T12:00:00.000Z',
    offline: false,
    ...overrides,
  };
}

function renderSocial(result: PublicRankingResult) {
  return render(
    <PublicRankingCard
      result={result}
      loading={false}
      myUid="u1"
      myIp={70}
      myName="Ana"
      myInitials="AN"
    />
  );
}

describe('PublicRankingCard · ranking social', () => {
  it('con reserva activa muestra puestos reservados, filtra no elegibles y no muestra el total', () => {
    const { container } = renderSocial(ranking());

    expect(screen.getByText('Ana')).toBeInTheDocument();
    expect(screen.queryByText('Viejo')).not.toBeInTheDocument();
    expect(screen.getByText('Los puestos 1 a 20 están reservados por ahora.')).toBeInTheDocument();
    expect(screen.getAllByText('Reservado')).toHaveLength(3);
    expect(screen.getByText('21')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\b42\b/);
    expect(container.textContent).not.toMatch(/de\s+\d+/);
  });

  it('con la reserva desactivada arma el podio solo con elegibles reales', () => {
    const { container } = renderSocial(
      ranking({
        rows: [
          { uid: 'u1', name: 'Ana', initials: 'AN', progressIndex: 90, eligible: true },
          { uid: 'b', name: 'Beto', initials: 'BE', progressIndex: 85, eligible: true },
          { uid: 'c', name: 'Caro', initials: 'CA', progressIndex: 80, eligible: true },
          { uid: 'd', name: 'Dani', initials: 'DA', progressIndex: 75, eligible: true },
          { uid: 'old', name: 'Viejo', initials: 'VI', progressIndex: 99, eligible: false },
        ],
        total: 100,
        myPosition: 1,
      })
    );

    expect(screen.getByRole('list', { name: 'Podio' })).toBeInTheDocument();
    expect(screen.getByText('Ana')).toBeInTheDocument();
    expect(screen.getByText('Beto')).toBeInTheDocument();
    expect(screen.getByText('Caro')).toBeInTheDocument();
    expect(screen.queryByText('Viejo')).not.toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\b100\b/);
    expect(screen.queryByText('Reservado')).not.toBeInTheDocument();
  });

  it('con menos de 3 elegibles deja el podio en construcción sin medallas', () => {
    renderSocial(
      ranking({
        rows: [
          { uid: 'a', name: 'Ana', initials: 'AN', progressIndex: 90, eligible: true },
          { uid: 'b', name: 'Beto', initials: 'BE', progressIndex: 85, eligible: true },
        ],
        total: 120,
        myPosition: 1,
      })
    );

    expect(
      screen.getByText('Podio en construcción: todavía no hay suficientes personas elegibles.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Podio' })).not.toBeInTheDocument();
  });
});
