import '@testing-library/jest-dom';
import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// App completo con red/auth mockeados. El foco es el gate de recuperación:
// la pantalla "Recuperando tus datos" solo bloquea SIN datos locales; con
// locales la app queda usable de inmediato y el restore corre en segundo
// plano (spec 025). Sin locales el bloqueo se conserva (cero pérdida).

const h = vi.hoisted(() => ({
  fire: null as ((u: { uid: string; email: string }) => void) | null,
}));

vi.mock('@/services/firebase/config', () => ({
  isFirebaseConfigured: () => true,
}));

vi.mock('@/services/firebase/auth', () => ({
  onUser: (cb: (u: { uid: string; email: string }) => void) => {
    h.fire = cb;
  },
  currentUser: () => ({ uid: 'uid-test', email: 'nico@test.com' }),
  getOfflineMode: () => false,
  signOut: vi.fn(async () => {}),
  completeGoogleRedirect: vi.fn(async () => null),
}));

vi.mock('@/services/firebase/sync', () => ({
  autoRestore: vi.fn(),
  localUserDataEmpty: vi.fn(),
  firestoreRemote: vi.fn(),
}));

vi.mock('@/services/firebase/originMigration', () => ({
  isNetlifyOrigin: () => false,
  migrateOriginToPages: vi.fn(),
}));

vi.mock('@/services/storage/onboardingGate', () => ({
  resolveOnboardingGate: vi.fn(async () => false),
}));

vi.mock('@/services/notifications/scheduler', () => ({
  checkAndFire: vi.fn(async () => {}),
}));
vi.mock('@/services/feedback/feedbackService', () => ({
  flushOutbox: vi.fn(async () => {}),
}));
vi.mock('@/services/sync/engine', () => ({
  processQueue: vi.fn(async () => {}),
}));
vi.mock('@/services/firebase/messaging', () => ({
  listenForeground: vi.fn(),
}));

vi.mock('@/components/notifications/RequiredActionGate', () => ({
  RequiredActionGate: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('@/pages/Inicio', () => ({
  default: () => <div data-testid="inicio-screen" />,
}));

vi.mock('@/components/chat/ChatWidget', () => ({
  default: () => null,
}));

import { autoRestore, localUserDataEmpty } from '@/services/firebase/sync';
import App from './App';

async function enterApp(uid: string) {
  localStorage.setItem('althea:lastUid', uid);
  render(<App />);
  await waitFor(() => expect(h.fire).toBeTruthy());
  await act(async () => {
    h.fire!({ uid, email: 'nico@test.com' });
  });
}

describe('App — restore de Firebase en segundo plano (025)', () => {
  beforeEach(() => {
    h.fire = null;
    vi.mocked(autoRestore).mockReset();
    vi.mocked(localUserDataEmpty).mockReset();
    localStorage.clear();
  });

  it('con datos locales entra de inmediato y el restore corre en segundo plano', async () => {
    vi.mocked(localUserDataEmpty).mockResolvedValue(false);
    vi.mocked(autoRestore).mockReturnValue(new Promise(() => {})); // nunca resuelve

    await enterApp('uid-bg');

    expect(await screen.findByTestId('inicio-screen')).toBeInTheDocument();
    expect(screen.queryByText(/Recuperando tus datos/)).not.toBeInTheDocument();
    expect(autoRestore).toHaveBeenCalledWith('uid-bg', false);
  });

  it('sin datos locales (dispositivo nuevo) sigue bloqueando hasta restaurar', async () => {
    vi.mocked(localUserDataEmpty).mockResolvedValue(true);
    vi.mocked(autoRestore).mockReturnValue(new Promise(() => {}));

    await enterApp('uid-nuevo');

    expect(await screen.findByText('Recuperando tus datos')).toBeInTheDocument();
    expect(screen.queryByTestId('inicio-screen')).not.toBeInTheDocument();
    expect(autoRestore).toHaveBeenCalledWith('uid-nuevo', true);
  });

  it('con datos locales un restore fallido no bloquea el uso de la app', async () => {
    vi.mocked(localUserDataEmpty).mockResolvedValue(false);
    vi.mocked(autoRestore).mockResolvedValue('failed');

    await enterApp('uid-fallo-fondo');

    expect(await screen.findByTestId('inicio-screen')).toBeInTheDocument();
    expect(screen.queryByText(/Recuperando tus datos/)).not.toBeInTheDocument();
    expect(screen.queryByText(/No pudimos recuperar tu informaci/)).not.toBeInTheDocument();
  });

  it('sin datos locales un restore fallido conserva el bloqueo con reintento', async () => {
    vi.mocked(localUserDataEmpty).mockResolvedValue(true);
    vi.mocked(autoRestore).mockResolvedValue('failed');

    await enterApp('uid-fallo-vacio');

    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    expect(screen.queryByTestId('inicio-screen')).not.toBeInTheDocument();
  });
});
