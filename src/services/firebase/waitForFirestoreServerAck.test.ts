import type { Firestore } from 'firebase/firestore';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Mock de la API de firebase/firestore: controlamos waitForPendingWrites.
const waitForPendingWritesMock = vi.fn(async (..._a: unknown[]) => {});
vi.mock('firebase/firestore', () => ({
  waitForPendingWrites: (...a: unknown[]) => waitForPendingWritesMock(...a),
}));

import { waitForFirestoreServerAck } from './waitForFirestoreServerAck';

const fakeDb = {} as unknown as Firestore;
const ORIGINAL_ONLINE = typeof navigator !== 'undefined' ? navigator.onLine : true;
function setOnline(v: boolean) {
  Object.defineProperty(navigator, 'onLine', { value: v, configurable: true });
}

describe('waitForFirestoreServerAck', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    waitForPendingWritesMock.mockResolvedValue(undefined);
    setOnline(true);
  });
  afterEach(() => {
    setOnline(ORIGINAL_ONLINE);
    vi.useRealTimers();
  });

  it('resuelve si waitForPendingWrites resuelve', async () => {
    await expect(waitForFirestoreServerAck(fakeDb)).resolves.toBeUndefined();
    expect(waitForPendingWritesMock).toHaveBeenCalledWith(fakeDb);
  });

  it('rechaza si offline', async () => {
    setOnline(false);
    await expect(waitForFirestoreServerAck(fakeDb)).rejects.toThrow(/conexión/i);
    expect(waitForPendingWritesMock).not.toHaveBeenCalled();
  });

  it('propaga el error de Firebase', async () => {
    waitForPendingWritesMock.mockRejectedValueOnce(new Error('unavailable'));
    await expect(waitForFirestoreServerAck(fakeDb)).rejects.toThrow(/unavailable/i);
  });

  it('vence el timeout y rechaza (no cancela escrituras Firebase)', async () => {
    vi.useFakeTimers();
    waitForPendingWritesMock.mockReturnValueOnce(new Promise<void>(() => {})); // nunca resuelve
    const p = waitForFirestoreServerAck(fakeDb, 1000);
    const assertion = expect(p).rejects.toThrow(/No se pudo confirmar/i);
    await vi.advanceTimersByTimeAsync(1100);
    await assertion;
  });

  it('limpia el timeout tras resolver', async () => {
    const clearSpy = vi.spyOn(globalThis, 'clearTimeout');
    await waitForFirestoreServerAck(fakeDb, 5000);
    expect(clearSpy).toHaveBeenCalled();
    clearSpy.mockRestore();
  });
});
