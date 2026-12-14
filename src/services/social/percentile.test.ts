import { beforeEach, describe, expect, it, vi } from 'vitest';

const callMock = vi.fn();

vi.mock('@/services/firebase/config', () => ({
  firebaseFunctions: () => ({}),
}));

vi.mock('firebase/functions', () => ({
  httpsCallable: () => callMock,
}));

import { loadPercentile, PERCENTILE_CACHE_KEY, readPercentileCache } from './percentile';

function seedCache(ip: number, percentile: number) {
  localStorage.setItem(
    PERCENTILE_CACHE_KEY,
    JSON.stringify({ ip, percentile, updatedAt: new Date().toISOString() })
  );
}

describe('percentile', () => {
  beforeEach(() => {
    localStorage.clear();
    callMock.mockReset();
  });

  it('con el consentimiento apagado no llama a la Function', async () => {
    const result = await loadPercentile(76, false);
    expect(result).toEqual({ percentile: null, source: 'opt-out' });
    expect(callMock).not.toHaveBeenCalled();
  });

  it('sin conexión usa el último percentil cacheado', async () => {
    seedCache(76, 66);
    callMock.mockRejectedValue(new Error('offline'));
    const result = await loadPercentile(80, true);
    expect(result).toEqual({ percentile: 66, source: 'cache' });
  });

  it('sin conexión y sin caché devuelve null', async () => {
    callMock.mockRejectedValue(new Error('offline'));
    const result = await loadPercentile(76, true);
    expect(result).toEqual({ percentile: null, source: 'unavailable' });
    expect(readPercentileCache()).toBeNull();
  });

  it('con conexión devuelve el percentil y lo cachea', async () => {
    callMock.mockResolvedValue({ data: { percentile: 66.4 } });
    const result = await loadPercentile(76, true);
    expect(result).toEqual({ percentile: 66, source: 'network' });
    expect(readPercentileCache()).toMatchObject({ ip: 76, percentile: 66 });
  });

  it('reutiliza la caché fresca del mismo IP sin llamar de nuevo', async () => {
    seedCache(76, 66);
    const result = await loadPercentile(76, true);
    expect(result).toEqual({ percentile: 66, source: 'cache' });
    expect(callMock).not.toHaveBeenCalled();
  });
});
