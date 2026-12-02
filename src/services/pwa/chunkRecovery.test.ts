import { describe, expect, it, vi } from 'vitest';
import { installDynamicImportRecovery } from './chunkRecovery';

type SetupOptions = {
  fetchImpl?: unknown;
  serviceWorker?: {
    getRegistrations: () => Promise<Array<{ unregister: () => Promise<boolean> }>>;
  };
};

function setup(opts: SetupOptions = {}) {
  let listener: ((event: Event) => void) | undefined;
  const values = new Map<string, string>();
  const reload = vi.fn();
  const target = {
    addEventListener: (_type: string, callback: EventListenerOrEventListenerObject) => {
      listener = callback as (event: Event) => void;
    },
    sessionStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
    },
    location: { reload },
    ...(opts.fetchImpl ? { fetch: opts.fetchImpl } : {}),
    ...(opts.serviceWorker ? { navigator: { serviceWorker: opts.serviceWorker } } : {}),
  } as unknown as Window;

  installDynamicImportRecovery(target);
  return {
    fire: () => {
      const event = new Event('vite:preloadError', { cancelable: true });
      listener?.(event);
      return event;
    },
    reload,
  };
}

// El camino del segundo fallo es asincrónico (probe de red -> unregister -> reload).
const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));

describe('installDynamicImportRecovery', () => {
  it('recarga una vez y evita que Vite propague la falla inicial', () => {
    const { fire, reload } = setup();
    const event = fire();

    expect(event.defaultPrevented).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('no entra en un bucle si el chunk vuelve a fallar después de recargar', () => {
    const { fire, reload } = setup();
    fire();
    const secondEvent = fire();

    expect(reload).toHaveBeenCalledTimes(1);
    expect(secondEvent.defaultPrevented).toBe(false);
  });

  it('al segundo fallo desregistra el service worker con el HTML viejo y recarga contra la red', async () => {
    const unregister = vi.fn(() => Promise.resolve(true));
    const { fire, reload } = setup({
      fetchImpl: () => Promise.resolve({ ok: true }),
      serviceWorker: { getRegistrations: () => Promise.resolve([{ unregister }]) },
    });

    fire();
    const secondEvent = fire();
    // El ErrorBoundary se muestra de inmediato mientras se retira el SW.
    expect(secondEvent.defaultPrevented).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    await flush();
    expect(unregister).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('sin red no retira el service worker ni recarga: conserva el arranque offline', async () => {
    const unregister = vi.fn(() => Promise.resolve(true));
    const { fire, reload } = setup({
      fetchImpl: () => Promise.reject(new Error('offline')),
      serviceWorker: { getRegistrations: () => Promise.resolve([{ unregister }]) },
    });

    fire();
    const secondEvent = fire();
    expect(secondEvent.defaultPrevented).toBe(false);

    await flush();
    expect(unregister).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reinicia el conteo cuando el incidente anterior ya pasó', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const { fire, reload } = setup();

    fire();
    expect(reload).toHaveBeenCalledTimes(1);

    now.mockReturnValue(1_000_000 + 61_000);
    const laterEvent = fire();
    expect(laterEvent.defaultPrevented).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
    now.mockRestore();
  });
});
