import { clearUserDataOnAccountDelete } from './accountWipe';
import { db } from './db';

/**
 * Restauración de fábrica (Etapa aditiva; no se usa en flujos existentes).
 *
 * Borra TODO lo que tenga la aplicación (Dexie + claves locales de datos de
 * usuario y sesión, rutinas, historial, progreso, nutrición, preferencias
 * guardadas por la app, etc.) SALVO:
 *   - lo que se genera en el onboarding: el perfil 'me' con sus campos
 *     onboarding-generated, `onboardingDone`, `createdAt`, timestamps;
 *   - las semillas que la app regenera: `exercises` se vuelve a poblar vía
 *     `ensureSeeded()` (nunca se conserva contenido histórico del usuario);
 *   - preferencias/claves preservadas por `clearUserDataOnAccountDelete`
 *     (UI `althea:theme`/`althea:textscale`, claves Firebase SDK, claves ajenas);
 *   - claves de sincronización de producción / reglas / cloud: no se borra
 *     ningún dato remoto de Firebase. La sincronización podría volver a bajar
 *     datos de la nube en una sesión sincronizada; no se propagan borrados.
 *
 * Estado resultante: perfil onboarding intacto, `onboardingDone`, sin rutina;
 * el usuario queda listo para crear la rutina.
 */

/** Campos que el onboarding escribe al completar (y que sobreviven). */
export const ONBOARDING_PROFILE_KEYS = [
  'id',
  'createdAt',
  'trainingGoal',
  'goal',
  'goalPrimary',
  'goalsSecondary',
  'customGoal',
  'needsDescription',
  'limitations',
  'painAreas',
  'limitationDescription',
  'restrictions',
  'restrictionDescription',
  'excludedExercises',
  'excludedMovements',
  'availabilityNotes',
  'level',
  'experienceLevel',
  'availableDays',
  'equipment',
  'sessionDurationMin',
  'trainingTime',
  'schedule',
  'trainingModality',
  'coachIntensity',
  'coachTone',
  'onboardingDone',
  'updatedAt',
] as const;

export async function factoryResetKeepOnboarding(
  storage: Storage = globalThis.localStorage
): Promise<void> {
  const profile = ((await db.userProfile.get('me').catch(() => null)) || {}) as Record<
    string,
    unknown
  >;
  // Reconstruye el perfil EXACTAMENTE con lo generado en onboarding; se
  // descarta cualquier campo posterior al onboarding. No se pierde lo que el
  // propio onboarding haya fusionado (`schedule`, preferencias base).
  const preserved: Record<string, unknown> = { id: 'me' };
  for (const k of ONBOARDING_PROFILE_KEYS) {
    if (profile[k] !== undefined) {
      preserved[k] = profile[k];
    }
  }
  preserved.id = 'me';
  preserved.onboardingDone = true;
  preserved.updatedAt = new Date().toISOString();

  // Vacía Dexie completo + claves locales de datos; preserva UI/firebase/foreign.
  await clearUserDataOnAccountDelete(storage, {});

  // Re-seed de catálogo base (lo que genera la app al iniciar, no datos de usuario).
  try {
    const { ensureSeeded } = await import('./db');
    await ensureSeeded();
  } catch {
    /* si no se puede sembrar ahora, app la intenta al arrancar */
  }

  await db.userProfile.put(preserved as never);
}

export default factoryResetKeepOnboarding;
