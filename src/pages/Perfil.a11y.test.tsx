import { db } from '@/services/storage/db';
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import Perfil from './Perfil';

describe('Perfil — cierre accesible de diálogos', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
    localStorage.clear();
    await db.userProfile.put({ id: 'me', displayName: 'Nico', onboardingDone: true } as never);
  });

  it('el backdrop del diálogo de cierre de sesión es un botón nativo y cierra', async () => {
    render(
      <MemoryRouter>
        <Perfil />
      </MemoryRouter>
    );
    fireEvent.click(await screen.findByRole('button', { name: /Cerrar sesión/i }));

    const backdrop = screen.getByRole('button', {
      name: 'Cerrar confirmación de cierre de sesión',
    });
    expect(backdrop.tagName).toBe('BUTTON');
    fireEvent.click(backdrop);
    expect(screen.queryByText(/Cerrar sesión\?/)).not.toBeInTheDocument();
  });

  it('el backdrop del diálogo de eliminación es un botón nativo y cierra', async () => {
    render(
      <MemoryRouter>
        <Perfil />
      </MemoryRouter>
    );
    fireEvent.click(await screen.findByRole('button', { name: /Eliminar cuenta/i }));

    const backdrop = screen.getByRole('button', {
      name: 'Cerrar confirmación de eliminación',
    });
    expect(backdrop.tagName).toBe('BUTTON');
    fireEvent.click(backdrop);
    expect(screen.queryByRole('heading', { name: 'Eliminar cuenta' })).not.toBeInTheDocument();
  });

  it('el backdrop del selector de ejercicios es un botón nativo y cierra', async () => {
    render(
      <MemoryRouter>
        <Perfil />
      </MemoryRouter>
    );
    fireEvent.click(await screen.findByRole('button', { name: /Preferencias/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Seleccionar ejercicios/i }));

    const backdrop = screen.getByRole('button', { name: 'Cerrar ejercicios excluidos' });
    expect(backdrop.tagName).toBe('BUTTON');
    fireEvent.click(backdrop);
    expect(screen.queryByRole('heading', { name: 'Ejercicios excluidos' })).not.toBeInTheDocument();
  });
});
