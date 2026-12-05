import { waitForPendingWrites, type Firestore } from 'firebase/firestore';

// Prioridad 0-C: confirmación de servidor. Complementa (no reemplaza) esperar
// setDoc/commit + drenar la cola. `waitForPendingWrites` espera las escrituras
// pendientes que existían al iniciar la llamada → ejecutar DESPUÉS de drenar.
//
// NOTA honesta: si `navigator.onLine === false`, se rechaza. Si vence el timeout,
// se rechaza. El timeout NO cancela escrituras que Firebase pudiera tener
// pendientes; el llamante debe bloquear y la operación seguir recuperable.
export async function waitForFirestoreServerAck(
  firestore: Firestore,
  timeoutMs = 20_000
): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('No hay conexión con el servidor');
  }

  let timeout: ReturnType<typeof setTimeout> | undefined;

  try {
    await Promise.race([
      waitForPendingWrites(firestore),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => {
          reject(new Error('No se pudo confirmar la sincronización con Firebase'));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timeout !== undefined) {
      clearTimeout(timeout);
    }
  }
}
