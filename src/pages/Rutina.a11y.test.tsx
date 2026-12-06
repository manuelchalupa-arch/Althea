import { db } from '@/services/storage/db';
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/exerciseGym', () => ({
  fetchAll: async () => ({ exercises: [] }),
  fetchByMuscle: async () => ({ exercises: [] }),
  fetchOne: async () => null,
  cacheSet: () => {},
  cacheGet: () => null,
}));

import Rutina from './Rutina';

describe('Rutina — cierre accesible de diálogos', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await Promise.all(db.tables.map(t => t.clear()));
    localStorage.clear();
  });

  it('al hacer click en el botón de cerrar, el diálogo se cierra', async () => {
    render(
      <MemoryRouter>
        <Rutina />
      </MemoryRouter>
    );
    fireEvent.click(await screen.findByText(/Nueva rutina/));

    expect(await screen.findByRole('heading', { name: 'Crear nueva rutina' })).toBeInTheDocument();
    const closeButton = screen.getByRole('button', { name: /Cerrar/ });
    expect(closeButton.tagName).toBe('BUTTON');
    fireEvent.click(closeButton);
    expect(screen.queryByRole('heading', { name: 'Crear nueva rutina' })).not.toBeInTheDocument();
  });
});
