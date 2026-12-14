/**
 * Percentil global anónimo.
 *
 * Solo se guarda la banda de 5 puntos en `progressPrivate/{uid}` y el
 * histograma agregado en `stats/progressIndex`. El agregado no contiene uid,
 * nombre, IP exacto ni ningún dato personal. La persona puede desactivar el
 * envío; al hacerlo se quita su banda del agregado.
 */
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

export const PROGRESS_BANDS = 20;
export const PROGRESS_BAND_WIDTH = 5;
export const PROGRESS_STATS_PATH = 'stats/progressIndex';

export interface ProgressPayload {
  uid: string;
  ip: number | null;
  optOut: boolean;
}

export function bandForIp(ip: number): number {
  return Math.max(0, Math.min(PROGRESS_BANDS - 1, Math.floor(ip / PROGRESS_BAND_WIDTH)));
}

export function normalizeBands(raw: unknown): number[] {
  const source = Array.isArray(raw) ? raw : [];
  return Array.from({ length: PROGRESS_BANDS }, (_, index) => {
    const value = Number(source[index]);
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  });
}

/** Quita la banda anterior (si cambió) y suma la nueva sin doble conteo. */
export function bandsAfterMove(
  bands: number[],
  previousBand: number | null,
  nextBand: number
): number[] {
  const next = normalizeBands(bands);
  if (previousBand !== null && previousBand >= 0 && previousBand < PROGRESS_BANDS) {
    if (previousBand !== nextBand) {
      next[previousBand] = Math.max(0, next[previousBand] - 1);
    }
  }
  if (previousBand !== nextBand) {
    next[nextBand] += 1;
  }
  return next;
}

/**
 * Percentil contra las demás personas: estrictamente por debajo más la mitad
 * de las que comparten banda, sin contarse a sí mismo.
 */
export function percentileForBands(bands: number[], band: number): number {
  const normalized = normalizeBands(bands);
  const total = normalized.reduce((sum, value) => sum + value, 0);
  const others = total - 1;
  if (others <= 0) {
    return 0;
  }
  const below = normalized.slice(0, band).reduce((sum, value) => sum + value, 0);
  const tied = Math.max(0, normalized[band] - 1);
  return Math.max(0, Math.min(100, Math.round(((below + tied / 2) / others) * 100)));
}

export function readProgressPayload(data: unknown, uid: string | undefined): ProgressPayload {
  if (!uid) {
    throw new HttpsError('unauthenticated', 'Se requiere una cuenta para el percentil.');
  }
  if (!data || typeof data !== 'object') {
    throw new HttpsError('invalid-argument', 'Datos inválidos.');
  }
  const payload = data as { ip?: unknown; optOut?: unknown };
  if (payload.optOut === true) {
    return { uid, ip: null, optOut: true };
  }
  if (
    typeof payload.ip !== 'number' ||
    !Number.isInteger(payload.ip) ||
    payload.ip < 0 ||
    payload.ip > 100
  ) {
    throw new HttpsError('invalid-argument', 'El IP debe ser un entero entre 0 y 100.');
  }
  return { uid, ip: payload.ip, optOut: false };
}

export const publishProgress = onCall(async request => {
  const payload = readProgressPayload(request.data, request.auth?.uid);
  const db = getFirestore();
  const statsRef = db.doc(PROGRESS_STATS_PATH);
  const privateRef = db.doc(`progressPrivate/${payload.uid}`);

  const percentile = await db.runTransaction(async transaction => {
    const [statsSnap, privateSnap] = await Promise.all([
      transaction.get(statsRef),
      transaction.get(privateRef),
    ]);
    const bands = normalizeBands((statsSnap.data() as { bands?: unknown } | undefined)?.bands);
    const rawPrevious = (privateSnap.data() as { band?: unknown } | undefined)?.band;
    const previousBand =
      typeof rawPrevious === 'number' &&
      Number.isInteger(rawPrevious) &&
      rawPrevious >= 0 &&
      rawPrevious < PROGRESS_BANDS
        ? rawPrevious
        : null;

    if (payload.optOut) {
      if (previousBand !== null) {
        bands[previousBand] = Math.max(0, bands[previousBand] - 1);
      }
      transaction.set(statsRef, {
        bands,
        total: bands.reduce((sum, value) => sum + value, 0),
        updatedAt: FieldValue.serverTimestamp(),
      });
      transaction.delete(privateRef);
      return null;
    }

    const band = bandForIp(payload.ip as number);
    const nextBands = bandsAfterMove(bands, previousBand, band);
    transaction.set(statsRef, {
      bands: nextBands,
      total: nextBands.reduce((sum, value) => sum + value, 0),
      updatedAt: FieldValue.serverTimestamp(),
    });
    // Solo la banda: sin uid, nombre, IP exacto ni historial.
    transaction.set(privateRef, { band, updatedAt: FieldValue.serverTimestamp() });
    return percentileForBands(nextBands, band);
  });

  return { percentile };
});

/**
 * Al borrar una cuenta (pedido explícito), retira también su banda del
 * agregado para que el histograma no conserve una presencia fantasma.
 */
export async function removeProgressPresence(uid: string): Promise<void> {
  const db = getFirestore();
  const statsRef = db.doc(PROGRESS_STATS_PATH);
  const privateRef = db.doc(`progressPrivate/${uid}`);
  await db.runTransaction(async transaction => {
    const [statsSnap, privateSnap] = await Promise.all([
      transaction.get(statsRef),
      transaction.get(privateRef),
    ]);
    if (!privateSnap.exists) {
      return;
    }
    const bands = normalizeBands((statsSnap.data() as { bands?: unknown } | undefined)?.bands);
    const rawBand = (privateSnap.data() as { band?: unknown } | undefined)?.band;
    if (
      typeof rawBand === 'number' &&
      Number.isInteger(rawBand) &&
      rawBand >= 0 &&
      rawBand < PROGRESS_BANDS
    ) {
      bands[rawBand] = Math.max(0, bands[rawBand] - 1);
    }
    transaction.set(statsRef, {
      bands,
      total: bands.reduce((sum, value) => sum + value, 0),
      updatedAt: FieldValue.serverTimestamp(),
    });
    transaction.delete(privateRef);
  });
}
