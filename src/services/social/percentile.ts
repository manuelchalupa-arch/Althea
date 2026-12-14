/**
 * Percentil global opcional. Solo se llama si la persona dio su consentimiento.
 * Si no hay red, devuelve el último valor cacheado; si nunca hubo, null.
 * El agregado es anónimo: la Function guarda bandas de 5 puntos, no identidades.
 */
import { firebaseFunctions } from '@/services/firebase/config';
import { httpsCallable } from 'firebase/functions';

export const PERCENTILE_CACHE_KEY = 'althea:percentile';
const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface PercentileSnapshot {
  ip: number;
  percentile: number;
  updatedAt: string;
}

export type PercentileSource = 'network' | 'cache' | 'unavailable' | 'opt-out';

export interface PercentileResult {
  percentile: number | null;
  source: PercentileSource;
}

export function readPercentileCache(): PercentileSnapshot | null {
  try {
    const raw = localStorage.getItem(PERCENTILE_CACHE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<PercentileSnapshot>;
    if (
      typeof parsed.ip !== 'number' ||
      typeof parsed.percentile !== 'number' ||
      !Number.isFinite(parsed.percentile) ||
      typeof parsed.updatedAt !== 'string'
    ) {
      return null;
    }
    return {
      ip: parsed.ip,
      percentile: Math.max(0, Math.min(100, Math.round(parsed.percentile))),
      updatedAt: parsed.updatedAt,
    };
  } catch {
    return null;
  }
}

function saveCache(ip: number, percentile: number): void {
  try {
    localStorage.setItem(
      PERCENTILE_CACHE_KEY,
      JSON.stringify({ ip, percentile, updatedAt: new Date().toISOString() })
    );
  } catch {
    /* sin almacenamiento: el valor se muestra igual esta vez */
  }
}

function cachedResult(snapshot: PercentileSnapshot | null): PercentileResult {
  return snapshot
    ? { percentile: snapshot.percentile, source: 'cache' }
    : { percentile: null, source: 'unavailable' };
}

export async function loadPercentile(
  ip: number | null,
  optIn: boolean | undefined
): Promise<PercentileResult> {
  if (optIn !== true) {
    return { percentile: null, source: 'opt-out' };
  }
  const cached = readPercentileCache();
  if (
    cached &&
    ip !== null &&
    cached.ip === ip &&
    Date.now() - Date.parse(cached.updatedAt) < CACHE_MAX_AGE_MS
  ) {
    return { percentile: cached.percentile, source: 'cache' };
  }
  if (ip === null) {
    // Sin IP (calibrando) no se muestra un percentil viejo como si fuera actual.
    return { percentile: null, source: 'unavailable' };
  }
  try {
    const call = httpsCallable<{ ip: number }, { percentile: number | null }>(
      firebaseFunctions(),
      'publishProgress'
    );
    const response = await call({ ip });
    const percentile = Number(response.data?.percentile);
    if (Number.isFinite(percentile)) {
      const value = Math.max(0, Math.min(100, Math.round(percentile)));
      saveCache(ip, value);
      return { percentile: value, source: 'network' };
    }
    return cachedResult(cached);
  } catch {
    return cachedResult(cached);
  }
}

/** Al desactivar el consentimiento, la Function quita la banda del agregado. */
export async function revokePercentile(): Promise<void> {
  try {
    const call = httpsCallable<{ optOut: boolean }, { percentile: null }>(
      firebaseFunctions(),
      'publishProgress'
    );
    await call({ optOut: true });
  } catch {
    /* sin red: el agregado se corrige en la próxima conexión */
  }
}
