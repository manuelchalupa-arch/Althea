import { db } from '@/services/storage/db';
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Actividad from './Actividad';
import Inicio from './Inicio';

vi.mock('@/services/ai/aiService', () => ({
  aiService: { getChatCompletion: vi.fn().mockResolvedValue({ content: '' }) },
}));

describe('Inicio — botón Actividad', () => {
  beforeEach(async () => {
    await db.activitySessions.clear().catch(() => {});
    localStorage.removeItem('althea:gymPaymentDate');
  });

  it('el botón Actividad aparece en Inicio', async () => {
    render(
      <MemoryRouter>
        <Inicio />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Actividad libre' })).toBeInTheDocument();
    });
  });

  it('el botón se llama «Actividad libre» y muestra su icono', async () => {
    render(
      <MemoryRouter>
        <Inicio />
      </MemoryRouter>
    );
    let btn: HTMLElement | null = null;
    await waitFor(() => {
      btn = screen.getByRole('button', { name: 'Actividad libre' });
      expect(btn).toBeInTheDocument();
    });
    expect(btn!.textContent).toContain('Actividad libre');
    expect(btn!.querySelector('svg')).not.toBeNull();
  });

  it('la cuota del gimnasio abre el selector de fecha de pago', async () => {
    render(
      <MemoryRouter>
        <Inicio />
      </MemoryRouter>
    );
    const btn = await screen.findByRole('button', { name: 'Cuota gimnasio' });
    expect(btn.querySelector('svg')).not.toBeNull();
    fireEvent.click(btn);
    expect(await screen.findByTestId('gym-quota-input')).toBeInTheDocument();
  });

  it('muestra los días restantes hasta el vencimiento de la cuota', async () => {
    const { todayKey } = await import('@/utils/dates');
    const { gymExpiry } = await import('@/components/gym/GymPaymentCard');
    const payment = todayKey();
    localStorage.setItem('althea:gymPaymentDate', payment);
    const { daysLeft } = gymExpiry(payment);

    render(
      <MemoryRouter>
        <Inicio />
      </MemoryRouter>
    );
    const box = await screen.findByTestId('gym-quota-expiry');
    expect(box.textContent).toContain(`Vence en ${daysLeft} días`);
    expect(box.getAttribute('data-status')).toBe('ok');
  });

  it('muestra la cuota vencida con los días transcurridos', async () => {
    const { todayKey, dayKeyOffset } = await import('@/utils/dates');
    const { gymExpiry } = await import('@/components/gym/GymPaymentCard');
    const payment = dayKeyOffset(todayKey(), -40);
    localStorage.setItem('althea:gymPaymentDate', payment);
    const { daysLeft } = gymExpiry(payment);

    render(
      <MemoryRouter>
        <Inicio />
      </MemoryRouter>
    );
    const box = await screen.findByTestId('gym-quota-expiry');
    expect(box.textContent).toContain(`Venció hace ${Math.abs(daysLeft)} días`);
    expect(box.getAttribute('data-status')).toBe('expired');
  });

  it('el botón abre /actividad en una pestaña nueva', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    render(
      <MemoryRouter>
        <Inicio />
      </MemoryRouter>
    );
    let btn: HTMLElement | null = null;
    await waitFor(() => {
      btn = screen.getByRole('button', { name: 'Actividad libre' });
      expect(btn).toBeInTheDocument();
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(btn!);
    expect(open).toHaveBeenCalledWith('/actividad', '_blank');
    open.mockRestore();
  });

  it('la página /actividad continúa funcionando', async () => {
    render(
      <MemoryRouter>
        <Actividad />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByLabelText('Actividad')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Guardar sesión' })).toBeInTheDocument();
  });

  it('muestra las calorías activas registradas hoy (deporte)', async () => {
    const { todayKey } = await import('@/utils/dates');
    const { saveActivitySession } = await import('@/services/activity/activityService');
    await saveActivitySession({
      activityId: 'correr',
      calendarDate: todayKey(),
      startedAt: `${todayKey()}T08:00:00.000Z`,
      durationMinutes: 30,
      weightKg: 70,
      variantId: '6mph',
      sessionRpe: 3,
    });
    render(
      <MemoryRouter>
        <Inicio />
      </MemoryRouter>
    );
    await waitFor(() => {
      const row = screen.getByTestId('inicio-activas-hoy');
      expect(row.textContent).toMatch(/kcal/);
      expect(row.textContent).not.toMatch(/sin datos/);
    });
  });

  it('no mezcla Energía/Impulso en la tarjeta de racha', async () => {
    render(
      <MemoryRouter>
        <Inicio />
      </MemoryRouter>
    );
    await screen.findByTestId('inicio-racha-card');
    expect(screen.queryByText('Impulso de hoy')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Puntos de Impulso' })).not.toBeInTheDocument();
  });
});
