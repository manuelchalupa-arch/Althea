import { db } from '@/services/storage/db';
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/exerciseGym', () => ({
  fetchAll: async () => ({
    exercises: [
      {
        id: 'pectorals/barbell-bench-press',
        name: 'Press de banca con barra',
        muscle: 'pectorals',
        bodyPart: 'chest',
        equipment: 'barbell',
        category: 'strength',
        secondaryMuscles: [],
        instructions: ['Bajá la barra al pecho'],
        file: '',
        gifUrl: 'https://example.com/bench.gif',
      },
    ],
  }),
  cacheSet: () => {},
  cacheGet: () => null,
}));

vi.mock('@/services/training/customExercises', async importOriginal => {
  const mod = await importOriginal<typeof import('@/services/training/customExercises')>();
  return { ...mod, listCustomExercises: async () => [] };
});

import Biblioteca from './Biblioteca';

describe('ET20 — A11y del diálogo de detalle de Biblioteca', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await db.delete();
    await db.open();
    localStorage.clear();
    await db.userProfile.put({ id: 'me', onboardingDone: true } as never);
  });

  it('abre el detalle como dialog, lo cierra con Escape devolviendo el foco y no cierra al pulsar dentro', async () => {
    render(
      <MemoryRouter>
        <Biblioteca />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByText('Press de banca con barra')).toBeInTheDocument();
    });

    const card = screen.getByRole('button', { name: /Ver detalle de Press de banca con barra/ });
    card.focus();
    fireEvent.click(card);

    const dialog = await screen.findByRole('dialog', { name: 'Press de banca con barra' });
    expect(dialog).toBeInTheDocument();
    // El foco inicial cae en el primer control real dentro del panel (favorito).
    const fav = screen.getByRole('button', { name: 'Marcar favorito' });
    expect(document.activeElement).toBe(fav);

    fireEvent.mouseDown(dialog);
    fireEvent.click(dialog);
    expect(screen.getByRole('dialog', { name: 'Press de banca con barra' })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(
      screen.queryByRole('dialog', { name: 'Press de banca con barra' })
    ).not.toBeInTheDocument();
    expect(document.activeElement).toBe(card);
  });

  it('trampa de Tab/Shift+Tab dentro del detalle', async () => {
    render(
      <MemoryRouter>
        <Biblioteca />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByText('Press de banca con barra')).toBeInTheDocument();
    });

    const card = screen.getByRole('button', { name: /Ver detalle de Press de banca con barra/ });
    fireEvent.click(card);
    const dialog = await screen.findByRole('dialog', { name: 'Press de banca con barra' });

    for (let i = 0; i < 6; i++) {
      fireEvent.keyDown(dialog, { key: 'Tab' });
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    for (let i = 0; i < 6; i++) {
      fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
  });

  it('cierra el detalle con clic fuera del diálogo', async () => {
    render(
      <MemoryRouter>
        <Biblioteca />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByText('Press de banca con barra')).toBeInTheDocument();
    });

    const card = screen.getByRole('button', { name: /Ver detalle de Press de banca con barra/ });
    fireEvent.click(card);

    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    expect(
      screen.queryByRole('dialog', { name: 'Press de banca con barra' })
    ).not.toBeInTheDocument();
  });
});
