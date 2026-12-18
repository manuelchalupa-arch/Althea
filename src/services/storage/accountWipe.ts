import { db } from './db';

/** Clave donde se recuerda el último uid autenticado (nunca se borra). */
export const LAST_UID_KEY = 'althea:lastUid';

/**
 * ¿Hay que limpiar datos locales ante este login? Solo cuando ya había un
 * uid distinto recordado (cambio de cuenta). Primer login o mismo uid: no.
 */
export function shouldWipeOnAccountSwitch(lastUid: string | null, newUid: string): boolean {
  return !!lastUid && lastUid !== newUid;
}

/** Recuerda el uid autenticado actual (tolerante a storage bloqueado). */
export function rememberAccountUid(
  uid: string,
  storage: Storage | null = globalThis.localStorage
): void {
  try {
    storage?.setItem(LAST_UID_KEY, uid);
  } catch {
    /* noop */
  }
}

/** Claves de UI que NUNCA se borran (preferencias, no datos de usuario). */
export const PRESERVED_KEYS = ['althea:theme', 'althea:textscale', 'althea:nav-collapsed'] as const;

/** Prefijos exactos de claves que pertenecen a datos de usuario y se eliminan. */
export const USER_DATA_PREFIXES = [
  'onboard:',
  'coachMemory',
  'coachQA',
  'coachPrefs',
  'coachIntensity',
  'coachTrainingMethod',
  'rutinas:list',
  'rutina:activeId',
  'rutina:meta',
  'rutina:ex',
  'rutinas:',
  'rutina:',
  'session:',
  'althea:session',
  'althea:migration',
  'althea:result:',
  'exstate:',
  'neg:',
  'obs:',
  'observation:',
  'post:',
  'rec:',
  'recovery:',
  'nutri:diario',
  'nutri:diario_v2',
  'nutrition:adherence',
  'hydration:',
  'seed:',
  'exgym:',
  'gym:partmap',
  'syncQueue',
  'notifLog',
  'althea:notifLog:v1',
  'althea:notifs:v1',
  'althea:notifs:fired',
  'session:todayCompleted',
  'codulia_api_key',
  'althea:offlineMode',
  'althea:fcmToken',
  'althea:lastSync',
  'trainpwa-profile',
] as const;

/**
 * La cola grupal sobrevive al cambio de cuenta (§5.4): no entra en
 * USER_DATA_PREFIXES. Solo se elimina al borrar la cuenta, que es el único
 * llamado que activa este conjunto adicional.
 */
export const ACCOUNT_DELETE_ONLY_PREFIXES = [
  'althea:cfGroupOutbox:v1:',
  'althea:cfGroupPrivate:v1:',
  'althea:cfGroupExec:v1:',
  'althea:cfGroupWeek:v1:',
] as const;

/** Solo el sufijo de este uid: `...:{uid}` o `...:{uid}:...`, nunca `...:{uidOtro}`. */
function isGroupKeyOf(key: string, prefix: string, uid: string): boolean {
  if (!key.startsWith(prefix + uid)) {
    return false;
  }
  const rest = key.slice(prefix.length + uid.length);
  return rest === '' || rest.startsWith(':');
}

export function isUserDataKey(key: string, includeGroupQueue: boolean, uid?: string): boolean {
  if ((PRESERVED_KEYS as readonly string[]).includes(key)) {
    return false;
  }
  if ((USER_DATA_PREFIXES as readonly string[]).some(p => key === p || key.startsWith(p))) {
    return true;
  }
  // Sin uid conocido no se toca nada grupal: mejor dejar la clave que borrar
  // la de otra cuenta (§5.4).
  return (
    includeGroupQueue && !!uid && ACCOUNT_DELETE_ONLY_PREFIXES.some(p => isGroupKeyOf(key, p, uid))
  );
}

/**
 * Borrado selectivo de datos de usuario (eliminación de cuenta).
 * - Solo elimina claves explícitas de datos de usuario.
 * - Preserva preferencias UI, claves Firebase SDK y cualquier clave ajena.
 * - La cola y las cachés grupales se incluyen solo con `includeGroupQueue`
 *   (borrado de cuenta) y se limitan al uid indicado, nunca a otros uid.
 * - Vacía Dexie (base 'trainPWA') vía API oficial.
 */
export async function clearUserDataOnAccountDelete(
  storage: Storage = globalThis.localStorage,
  options: {
    includeGroupQueue?: boolean;
    uid?: string;
    /** Cambio de cuenta: conserva las copias locales de seguridad. */
    preserveSnapshots?: boolean;
  } = {}
): Promise<{ removedKeys: string[]; dexieDeleted: boolean }> {
  const removedKeys: string[] = [];
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k) {
      keys.push(k);
    }
  }
  for (const k of keys) {
    if (isUserDataKey(k, options.includeGroupQueue === true, options.uid)) {
      // Un key bloqueado no debe abortar el borrado del resto ni de Dexie.
      try {
        storage.removeItem(k);
        removedKeys.push(k);
      } catch {
        /* sigue */
      }
    }
  }
  let dexieDeleted = false;
  try {
    // Vaciar tablas en vivo. NUNCA db.delete()/deleteDatabase aquí: si queda
    // una petición de delete PENDIENTE y bloqueada por una conexión abierta
    // (p.ej. el sync que corre en paralelo al cambiar de cuenta), TODA
    // operación Dexie posterior se cola para siempre en silencio — el guardado
    // del onboarding nunca completaría y el usuario quedaba sin poder empezar.
    await db.open();
    await db.transaction('rw', db.tables, async () => {
      for (const t of db.tables) {
        // Las copias de seguridad no son datos activos: se preservan en un
        // cambio de cuenta y se borran explícitamente al eliminar cuenta/reset.
        if (t.name === 'accountSnapshots') {
          continue;
        }
        await t.clear();
      }
    });
    if (!options.preserveSnapshots) {
      try {
        if (options.uid) {
          await db.accountSnapshots.where('uid').equals(options.uid).delete();
        } else {
          await db.accountSnapshots.clear();
        }
      } catch {
        /* noop: la limpieza principal ya terminó */
      }
    }
    dexieDeleted = true;
  } catch {
    dexieDeleted = false;
  }
  return { removedKeys, dexieDeleted };
}
