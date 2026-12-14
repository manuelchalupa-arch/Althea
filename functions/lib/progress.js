'use strict';
Object.defineProperty(exports, '__esModule', { value: true });
exports.publishProgress =
  exports.PROGRESS_STATS_PATH =
  exports.PROGRESS_BAND_WIDTH =
  exports.PROGRESS_BANDS =
    void 0;
exports.bandForIp = bandForIp;
exports.normalizeBands = normalizeBands;
exports.bandsAfterMove = bandsAfterMove;
exports.percentileForBands = percentileForBands;
exports.readProgressPayload = readProgressPayload;
exports.removeProgressPresence = removeProgressPresence;
/**
 * Percentil global anónimo.
 *
 * Solo se guarda la banda de 5 puntos en `progressPrivate/{uid}` y el
 * histograma agregado en `stats/progressIndex`. El agregado no contiene uid,
 * nombre, IP exacto ni ningún dato personal. La persona puede desactivar el
 * envío; al hacerlo se quita su banda del agregado.
 */
const firestore_1 = require('firebase-admin/firestore');
const https_1 = require('firebase-functions/v2/https');
exports.PROGRESS_BANDS = 20;
exports.PROGRESS_BAND_WIDTH = 5;
exports.PROGRESS_STATS_PATH = 'stats/progressIndex';
function bandForIp(ip) {
  return Math.max(
    0,
    Math.min(exports.PROGRESS_BANDS - 1, Math.floor(ip / exports.PROGRESS_BAND_WIDTH))
  );
}
function normalizeBands(raw) {
  const source = Array.isArray(raw) ? raw : [];
  return Array.from({ length: exports.PROGRESS_BANDS }, (_, index) => {
    const value = Number(source[index]);
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  });
}
/** Quita la banda anterior (si cambió) y suma la nueva sin doble conteo. */
function bandsAfterMove(bands, previousBand, nextBand) {
  const next = normalizeBands(bands);
  if (previousBand !== null && previousBand >= 0 && previousBand < exports.PROGRESS_BANDS) {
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
function percentileForBands(bands, band) {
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
function readProgressPayload(data, uid) {
  if (!uid) {
    throw new https_1.HttpsError('unauthenticated', 'Se requiere una cuenta para el percentil.');
  }
  if (!data || typeof data !== 'object') {
    throw new https_1.HttpsError('invalid-argument', 'Datos inválidos.');
  }
  const payload = data;
  if (payload.optOut === true) {
    return { uid, ip: null, optOut: true };
  }
  if (
    typeof payload.ip !== 'number' ||
    !Number.isInteger(payload.ip) ||
    payload.ip < 0 ||
    payload.ip > 100
  ) {
    throw new https_1.HttpsError('invalid-argument', 'El IP debe ser un entero entre 0 y 100.');
  }
  return { uid, ip: payload.ip, optOut: false };
}
exports.publishProgress = (0, https_1.onCall)(async request => {
  const payload = readProgressPayload(request.data, request.auth?.uid);
  const db = (0, firestore_1.getFirestore)();
  const statsRef = db.doc(exports.PROGRESS_STATS_PATH);
  const privateRef = db.doc(`progressPrivate/${payload.uid}`);
  const percentile = await db.runTransaction(async transaction => {
    const [statsSnap, privateSnap] = await Promise.all([
      transaction.get(statsRef),
      transaction.get(privateRef),
    ]);
    const bands = normalizeBands(statsSnap.data()?.bands);
    const rawPrevious = privateSnap.data()?.band;
    const previousBand =
      typeof rawPrevious === 'number' &&
      Number.isInteger(rawPrevious) &&
      rawPrevious >= 0 &&
      rawPrevious < exports.PROGRESS_BANDS
        ? rawPrevious
        : null;
    if (payload.optOut) {
      if (previousBand !== null) {
        bands[previousBand] = Math.max(0, bands[previousBand] - 1);
      }
      transaction.set(statsRef, {
        bands,
        total: bands.reduce((sum, value) => sum + value, 0),
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
      });
      transaction.delete(privateRef);
      return null;
    }
    const band = bandForIp(payload.ip);
    const nextBands = bandsAfterMove(bands, previousBand, band);
    transaction.set(statsRef, {
      bands: nextBands,
      total: nextBands.reduce((sum, value) => sum + value, 0),
      updatedAt: firestore_1.FieldValue.serverTimestamp(),
    });
    // Solo la banda: sin uid, nombre, IP exacto ni historial.
    transaction.set(privateRef, { band, updatedAt: firestore_1.FieldValue.serverTimestamp() });
    return percentileForBands(nextBands, band);
  });
  return { percentile };
});
/**
 * Al borrar una cuenta (pedido explícito), retira también su banda del
 * agregado para que el histograma no conserve una presencia fantasma.
 */
async function removeProgressPresence(uid) {
  const db = (0, firestore_1.getFirestore)();
  const statsRef = db.doc(exports.PROGRESS_STATS_PATH);
  const privateRef = db.doc(`progressPrivate/${uid}`);
  await db.runTransaction(async transaction => {
    const [statsSnap, privateSnap] = await Promise.all([
      transaction.get(statsRef),
      transaction.get(privateRef),
    ]);
    if (!privateSnap.exists) {
      return;
    }
    const bands = normalizeBands(statsSnap.data()?.bands);
    const rawBand = privateSnap.data()?.band;
    if (
      typeof rawBand === 'number' &&
      Number.isInteger(rawBand) &&
      rawBand >= 0 &&
      rawBand < exports.PROGRESS_BANDS
    ) {
      bands[rawBand] = Math.max(0, bands[rawBand] - 1);
    }
    transaction.set(statsRef, {
      bands,
      total: bands.reduce((sum, value) => sum + value, 0),
      updatedAt: firestore_1.FieldValue.serverTimestamp(),
    });
    transaction.delete(privateRef);
  });
}
//# sourceMappingURL=progress.js.map
