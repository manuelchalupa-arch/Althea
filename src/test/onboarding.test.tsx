import Onboarding from '@/pages/Onboarding';
import { clearOnboardingDraft, db, getOnboardingDraft } from '@/services/storage/db';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BrowserRouter, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type User = ReturnType<typeof userEvent.setup>;

const renderOnboarding = () =>
  render(
    <BrowserRouter>
      <Onboarding />
    </BrowserRouter>
  );
const nextBtn = () => screen.getByText('Siguiente →');
const ready = async () => {
  await waitFor(() => expect(screen.queryByText('Cargando…')).not.toBeInTheDocument());
};

async function reachPreferences(user: User) {
  await user.click(screen.getByText('Gimnasio tradicional'));
  await user.click(nextBtn());
  await user.click(screen.getByText('Ganar masa muscular'));
  await user.click(nextBtn());
  await user.click(screen.getByText('Principiante'));
  await user.click(nextBtn());
  await user.click(screen.getByText('Lun'));
  await user.click(nextBtn());
  await user.click(screen.getByText('Personalizar equipamiento'));
  await user.click(screen.getByText('Mancuernas'));
  await user.click(nextBtn());
  await user.click(nextBtn()); // restricciones: se puede seguir sin ninguna
  expect(screen.getByText('Preferencias (opcional)')).toBeInTheDocument();
}

async function finish(user: User) {
  await user.click(nextBtn()); // preferencias → resumen
  await user.click(nextBtn()); // resumen → instalar/notificaciones
  await user.click(screen.getByText('COMENZAR →'));
}

describe('Onboarding — alta mínima de entrenamiento', () => {
  beforeEach(async () => {
    await db.open();
    await clearOnboardingDraft();
    await db.userProfile.clear();
  });
  afterEach(() => vi.clearAllMocks());

  it('1. empieza por modalidad y muestra 9 pasos', async () => {
    renderOnboarding();
    await ready();
    expect(screen.getByText('PASO 1 DE 9')).toBeInTheDocument();
    expect(screen.getByText('¿Cómo entrenás?')).toBeInTheDocument();
  });

  it('2. exige modalidad, objetivo, nivel, días y equipamiento', async () => {
    const user = userEvent.setup();
    renderOnboarding();
    await ready();

    await user.click(nextBtn());
    expect(screen.getByText('Elegí tu modalidad de entrenamiento')).toBeInTheDocument();
    await user.click(screen.getByText('CrossFit'));
    await user.click(nextBtn());
    await user.click(nextBtn());
    expect(screen.getByText('Seleccioná tu objetivo principal')).toBeInTheDocument();
    await user.click(screen.getByText('Otro'));
    await user.click(nextBtn());
    expect(screen.getByText('Especificá tu objetivo personalizado')).toBeInTheDocument();
    await user.type(screen.getByPlaceholderText('Especificá tu objetivo'), 'Mi objetivo');
    await user.click(nextBtn());
    await user.click(nextBtn());
    expect(screen.getByText('Seleccioná tu nivel de experiencia')).toBeInTheDocument();
    await user.click(screen.getByText('Avanzado'));
    await user.click(nextBtn());
    await user.click(nextBtn());
    expect(screen.getByText('Seleccioná al menos un día disponible')).toBeInTheDocument();
    await user.click(screen.getByText('Mar'));
    await user.click(nextBtn());
    await user.click(nextBtn());
    expect(screen.getByText('Seleccioná al menos un equipamiento disponible')).toBeInTheDocument();
  });

  it('selecciona presets de espacio y guarda el equipamiento compatible', async () => {
    const user = userEvent.setup();
    renderOnboarding();
    await ready();
    await user.click(screen.getByText('Gimnasio tradicional'));
    await user.click(nextBtn());
    await user.click(screen.getByText('Ganar masa muscular'));
    await user.click(nextBtn());
    await user.click(screen.getByText('Principiante'));
    await user.click(nextBtn());
    await user.click(screen.getByText('Lun'));
    await user.click(nextBtn());
    await user.click(screen.getByText('Solo máquinas'));
    await user.click(nextBtn());
    await user.click(nextBtn());
    await user.click(nextBtn());
    await user.click(nextBtn()); // resumen → instalar/notificaciones
    await user.click(screen.getByText('COMENZAR →'));

    await waitFor(async () => {
      const profile: any = await db.userProfile.get('me');
      expect(profile.equipment).toEqual(['maquina', 'polea']);
    });
  });

  it('3. valida la duración en preferencias y permite seguir', async () => {
    const user = userEvent.setup();
    renderOnboarding();
    await ready();
    await reachPreferences(user);

    const input = screen.getByDisplayValue('60');
    await user.clear(input);
    await user.type(input, '10');
    await user.click(nextBtn());
    expect(screen.getByText('Duración entre 20 y 180 minutos')).toBeInTheDocument();
    await user.clear(input);
    await user.type(input, '40');
    await user.click(nextBtn());
    expect(screen.getByText('Todo listo')).toBeInTheDocument();
  });

  it('4. guarda el perfil sin rutina, IMC ni datos físicos inventados', async () => {
    const user = userEvent.setup();
    renderOnboarding();
    await ready();
    await reachPreferences(user);
    await finish(user);

    await waitFor(async () => {
      const p: any = await db.userProfile.get('me');
      expect(p).toBeDefined();
      expect(p.trainingGoal).toBe('hypertrophy');
      expect(p.experienceLevel).toBe('beginner');
      expect(p.level).toBe('principiante');
      expect(p.availableDays).toEqual([1]);
      expect(p.equipment).toEqual(['mancuernas']);
      expect(p.sessionDurationMin).toBe(60);
      expect(p.onboardingDone).toBe(true);
      expect(p.bmi).toBeUndefined();
      expect(p.targetWeightKg).toBeUndefined();
      expect(p.nutritionTargets).toBeUndefined();
      expect(p.cycle).toBeUndefined();
      expect(p.schedule.sessionTimeAvailable).toBe(60);
    });
  });

  it('5. persiste restricciones, dolencias y movimientos excluidos', async () => {
    const user = userEvent.setup();
    renderOnboarding();
    await ready();
    await reachPreferences(user);
    await user.click(screen.getByText('Atrás')); // preferencias → restricciones
    await user.click(screen.getByText('Sí'));
    await user.click(screen.getByText('hombros'));
    await user.type(screen.getByPlaceholderText('Contanos cuál / detalles'), 'Dolor al press');
    await user.click(screen.getByText('tiempo'));
    await user.type(screen.getByPlaceholderText('Detalle de restricciones'), '45 min');
    await user.click(screen.getByText('Sentadilla'));
    await user.click(nextBtn());
    await finish(user);

    await waitFor(async () => {
      const p: any = await db.userProfile.get('me');
      expect(p.limitations).toContain('dolor');
      expect(p.limitations).toContain('tiempo');
      expect(p.painAreas).toContain('hombros');
      expect(p.limitationDescription).toBe('Dolor al press');
      expect(p.restrictionDescription).toBe('45 min');
      expect(p.excludedMovements).toEqual(['Sentadilla']);
    });
  });

  it('6. guarda objetivos secundarios y estilo Coach sin guardar una intensidad de entrenamiento eliminada', async () => {
    const user = userEvent.setup();
    renderOnboarding();
    await ready();
    await reachPreferences(user);
    const chips = screen.getAllByText('Perder grasa / bajar de peso');
    await user.click(chips[0]);
    await user.click(screen.getByText('Motivacional'));
    await finish(user);

    await waitFor(async () => {
      const p: any = await db.userProfile.get('me');
      expect(p.goalsSecondary).toContain('Perder grasa / bajar de peso');
      expect(p.coachIntensity).toBe('motivacional');
      expect(p.trainingIntensity).toBeUndefined();
      expect(p.exigencia).toBeUndefined();
    });
  });

  it('7. conserva perfiles existentes (sin limpieza destructiva)', async () => {
    await db.userProfile.put({
      id: 'me',
      displayName: 'Existente',
      email: 'viejo@mail.com',
      weightKg: 80,
      bmi: '24.69',
      onboardingDone: false,
      createdAt: new Date().toISOString(),
    } as any);
    const user = userEvent.setup();
    renderOnboarding();
    await ready();
    await reachPreferences(user);
    await finish(user);

    await waitFor(async () => {
      const p: any = await db.userProfile.get('me');
      expect(p.displayName).toBe('Existente');
      expect(p.email).toBe('viejo@mail.com');
      expect(p.weightKg).toBe(80);
      expect(p.bmi).toBe('24.69');
      expect(p.onboardingDone).toBe(true);
    });
  });

  it('8. limpia el borrador al terminar', async () => {
    const user = userEvent.setup();
    renderOnboarding();
    await ready();
    await reachPreferences(user);
    await finish(user);
    await waitFor(async () => expect(await getOnboardingDraft()).toBeNull());
  });

  it('9. una cuenta nueva vuelve a la invitación tras completar el perfil', async () => {
    const invitePath = `/crossfit/invitacion/${'a'.repeat(64)}`;
    sessionStorage.setItem('althea:groups-invite-return', invitePath);
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/onboarding']}>
        <Onboarding />
        <Routes>
          <Route path="*" element={<RouteProbe />} />
        </Routes>
      </MemoryRouter>
    );
    await ready();
    await reachPreferences(user);
    await finish(user);

    await waitFor(() => expect(screen.getByTestId('ruta-actual').textContent).toBe(invitePath));
    expect(sessionStorage.getItem('althea:groups-invite-return')).toBeNull();
    sessionStorage.removeItem('althea:groups-invite-return');
  });
});

function RouteProbe() {
  const loc = useLocation();
  return <div data-testid="ruta-actual">{loc.pathname}</div>;
}
