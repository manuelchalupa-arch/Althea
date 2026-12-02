/**
 * Recuperación de módulos diferidos tras un despliegue.
 *
 * El service worker (registerType 'prompt') sigue sirviendo el index.html
 * pre-cacheado de la versión anterior: esa página pide chunks con hashes viejos
 * que el servidor ya no tiene y Vite emite vite:preloadError. Recargar no
 * alcanza porque el mismo service worker controla la pestaña, así que el
 * segundo fallo desregistra el service worker (solo si la red responde) y
 * recarga contra la red.
 *
 * Como máximo se recuperan 2 veces por ventana; después el ErrorBoundary
 * muestra el error y no hay bucle de recargas.
 */
const RECOVERY_KEY = 'althea:dynamic-import-recovery';
const RESET_MS = 60_000;
const MAX_RECOVERIES = 2;

type RecoveryWindow = Pick<Window, 'addEventListener' | 'location' | 'sessionStorage' | 'fetch'>;

type RecoveryState = { count: number; at: number };

function readState(storage: Storage): RecoveryState {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(RECOVERY_KEY) ?? '');
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      typeof (parsed as RecoveryState).count === 'number' &&
      typeof (parsed as RecoveryState).at === 'number'
    ) {
      return { count: (parsed as RecoveryState).count, at: (parsed as RecoveryState).at };
    }
  } catch {
    // Estado corrupto o clave vieja: se empieza de cero.
  }
  return { count: 0, at: 0 };
}

function unregisterServiceWorkers(target: RecoveryWindow): Promise<void> {
  const regs = (
    target as unknown as {
      navigator?: {
        serviceWorker?: { getRegistrations?: () => Promise<ServiceWorkerRegistration[]> };
      };
    }
  ).navigator?.serviceWorker;
  if (!regs?.getRegistrations) {
    return Promise.resolve();
  }
  return regs
    .getRegistrations()
    .then(list => Promise.all(list.map(r => r.unregister().catch(() => false))))
    .then(() => undefined)
    .catch(() => undefined);
}

export function installDynamicImportRecovery(target: RecoveryWindow): void {
  target.addEventListener('vite:preloadError', (event: Event) => {
    let storage: Storage;
    try {
      storage = target.sessionStorage;
    } catch {
      // Si el navegador bloquea el almacenamiento de sesión, no recuperar:
      // es preferible conservar el ErrorBoundary a arriesgar un bucle infinito.
      return;
    }

    let state = readState(storage);
    const now = Date.now();
    // Una falla vieja no es el mismo incidente: la ventana reinicia el conteo.
    if (state.at > 0 && now - state.at > RESET_MS) {
      state = { count: 0, at: 0 };
    }
    if (state.count >= MAX_RECOVERIES) {
      // Tercer fallo: dejar que React muestre el ErrorBoundary.
      return;
    }

    state = { count: state.count + 1, at: now };
    try {
      storage.setItem(RECOVERY_KEY, JSON.stringify(state));
    } catch {
      return;
    }

    if (state.count === 1) {
      event.preventDefault();
      target.location.reload();
      return;
    }

    // Segundo fallo: no se cancela el error (el ErrorBoundary se muestra ya) y,
    // en paralelo, se retira el service worker con el HTML viejo para que la
    // recarga siguiente vaya a la red. Sin red no se toca el SW: se conserva
    // el arranque offline y el usuario queda en el ErrorBoundary.
    void (async () => {
      try {
        const res = await target.fetch('/index.html', { cache: 'no-store', method: 'HEAD' });
        if (!res.ok) {
          return;
        }
      } catch {
        return;
      }
      await unregisterServiceWorkers(target);
      target.location.reload();
    })();
  });
}
