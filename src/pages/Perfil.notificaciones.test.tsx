import { db } from '@/services/storage/db';
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import Perfil from './Perfil';

describe('Perfil — quitar hora de notificación', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
    localStorage.clear();
    await db.userProfile.put({ id: 'me', displayName: 'Nico', onboardingDone: true } as never);
    await db.notifConfigs.put({
      id: 'agua',
      kind: 'agua',
      title: 'Tomar agua',
      enabled: true,
      times: ['10:00', '12:00'],
      days: [true, true, true, true, true, false, false],
    } as never);
  });

  it('el botón × quita solo esa hora y no abre el editor', async () => {
    render(
      <MemoryRouter>
        <Perfil />
      </MemoryRouter>
    );

    fireEvent.click(await screen.findByRole('button', { name: /Notificaciones/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Quitar 10:00' }));

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Quitar 10:00' })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Quitar 12:00' })).toBeInTheDocument();
    expect(screen.queryByText('Seleccionar hora')).not.toBeInTheDocument();
  });
});
