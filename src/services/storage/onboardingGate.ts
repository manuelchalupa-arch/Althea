import { db } from './db'

/**
 * ¿Hay que enviar al usuario a /onboarding?
 *
 * Gate único (App.tsx) que se ejecuta DESPUÉS de resolverse la sesión y el
 * restore de la cuenta, para no mandar a reconfigurar en un dispositivo nuevo
 * mientras los datos de Firestore aún no bajaron.
 *
 * Reglas:
 * - Sin perfil o onboarding incompleto → sí (flujo normal).
 * - Perfil completado → no, salvo que falte el email.
 * - Perfil completado sin email: se sella con el de la sesión actual
 *   (aditivo e idempotente) en lugar de forzar de nuevo el onboarding —
 *   re-loguearse nunca debe interpretarse como crear un usuario nuevo.
 * - Sin sesión no hay email que sellar y no tiene sentido reconfigurar:
 *   se respeta el perfil existente.
 * - Sello `althea:profileDone:{uid}` en localStorage (fuera de los prefijos
 *   que limpia el wipe de cuenta): si el perfil local se perdió pero este uid
 *   ya completó el onboarding, NO se vuelve a pedir mientras el restore baja
 *   el perfil de vuelta.
 */

const SEAL_PREFIX = 'althea:profileDone:'

function hasSeal(uid?: string | null): boolean {
  if (!uid) { return false }
  try { return localStorage.getItem(SEAL_PREFIX + uid) === '1' } catch { return false }
}

function seal(uid?: string | null): void {
  if (!uid) { return }
  try { localStorage.setItem(SEAL_PREFIX + uid, '1') } catch { /* noop */ }
}

export async function resolveOnboardingGate(
  sessionEmail?: string | null,
  uid?: string | null,
): Promise<boolean> {
  const p = await db.userProfile.get('me').catch(() => null)
  if (!p?.onboardingDone) {
    // Perfil ausente/incompleto: solo se salta si este uid ya estaba sellado
    // (el onboarding se hizo antes y lo local se limpió).
    return !hasSeal(uid)
  }
  seal(uid)
  if (p.email) { return false }
  if (sessionEmail) {
    await db.userProfile
      .update('me', { email: sessionEmail })
      .catch(() => { /* si falla, el próximo inicio reintenta */ })
  }
  return false
}
