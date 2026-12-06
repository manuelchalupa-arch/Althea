import { db } from '@/services/storage/db';
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import Mas from './Mas';

describe('Mas — cierre accesible del diálogo de notificaciones', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map(t => t.clear()));
    localStorage.clear();
  });

  it('al hacer click en el botón de cerrar, el diálogo se cierra', async () => {
    render(
      <MemoryRouter>
        <Mas />
      </MemoryRouter>
    );
    fireEvent.click(await screen.findByRole('button', { name: /Notificación y recordatorio/i }));

    expect(
      await screen.findByRole('dialog', { name: /Notificación y recordatorio/i })
    ).toBeInTheDocument();
    const closeButton = screen.getByRole('button', { name: /Cerrar/ });
    expect(closeButton.tagName).toBe('BUTTON');
    fireEvent.click(closeButton);
    expect(
      screen.queryByRole('dialog', { name: /Notificación y recordatorio/i })
    ).not.toBeInTheDocument();
  });
});
