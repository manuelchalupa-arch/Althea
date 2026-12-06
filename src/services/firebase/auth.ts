import {
  createUserWithEmailAndPassword,
  signOut as fbSignOut,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  updateProfile,
  type User,
} from 'firebase/auth';

let googleRedirectResult: Promise<User | null> | null = null;

export function completeGoogleRedirect(): Promise<User | null> {
  if (!googleRedirectResult) {
    googleRedirectResult = getRedirectResult(firebaseAuth())
      .then(cred => {
        if (!cred?.user) {
          return null;
        }
        setOfflineMode(false);
        return cred.user;
      })
      .catch((e: any) => {
        throw new Error(toMessage(e?.code || '', 'No se pudo iniciar sesión con Google.'));
      });
  }
  return googleRedirectResult;
}

function shouldUseRedirectForGoogle(): boolean {
  if (typeof navigator === 'undefined') {
    return false;
  }
  const ua = navigator.userAgent || '';
  const mobile =
    /iP(hone|ad|od)|Android/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone =
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return mobile || standalone;
}

export async function signInWithGoogle(): Promise<User | null> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  await authPersistenceReady();
  if (shouldUseRedirectForGoogle()) {
    await signInWithRedirect(firebaseAuth(), provider);
    return null;
  }
  try {
    const cred = await signInWithPopup(firebaseAuth(), provider);
    setOfflineMode(false);
    return cred.user;
  } catch (e: any) {
    const code = e?.code || '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      code === 'auth/cancelled-popup-request'
    ) {
      await signInWithRedirect(firebaseAuth(), provider);
      return null;
    }
    throw new Error(toMessage(code, 'No se pudo iniciar sesi?n con Google.'));
  }
}

import { authPersistenceReady, firebaseAuth, isFirebaseConfigured } from './config';

export type { User };

const OFFLINE_KEY = 'althea:offlineMode';

export function getOfflineMode(): boolean {
  try {
    return localStorage.getItem(OFFLINE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setOfflineMode(v: boolean) {
  try {
    localStorage.setItem(OFFLINE_KEY, v ? '1' : '0');
  } catch {}
}

export function toMessage(code: string, fallback: string): string {
  const map: Record<string, string> = {
    'auth/email-already-in-use': 'Ese correo ya está registrado. Iniciá sesión.',
    'auth/invalid-email': 'Correo electrónico inválido.',
    'auth/weak-password': 'Contraseña muy débil (mínimo 6 caracteres).',
    'auth/user-not-found': 'No hay cuenta con ese correo.',
    'auth/wrong-password': 'Contraseña incorrecta.',
    'auth/invalid-credential': 'Correo o contraseña incorrectos.',
    'auth/too-many-requests': 'Demasiados intentos. Esperá unos minutos.',
    'auth/network-request-failed': 'Sin conexión. Revisá internet e intentá de nuevo.',
    'auth/popup-closed-by-user': 'Se cerró la ventana de Google. Volvé a intentarlo.',
    'auth/cancelled-popup-request': 'Se cerró la ventana de Google. Volvé a intentarlo.',
  };
  return map[code] || fallback;
}

export async function signUp(email: string, password: string, displayName?: string): Promise<User> {
  try {
    await authPersistenceReady();
    const cred = await createUserWithEmailAndPassword(firebaseAuth(), email.trim(), password);
    const name = (displayName || '').trim();
    if (name) {
      try {
        await updateProfile(cred.user, { displayName: name });
      } catch {
        /* noop */
      }
    }
    setOfflineMode(false);
    return cred.user;
  } catch (e: any) {
    throw new Error(toMessage(e?.code || '', 'No se pudo crear la cuenta.'));
  }
}

export async function signIn(email: string, password: string): Promise<User> {
  try {
    await authPersistenceReady();
    const cred = await signInWithEmailAndPassword(firebaseAuth(), email.trim(), password);
    setOfflineMode(false);
    return cred.user;
  } catch (e: any) {
    throw new Error(toMessage(e?.code || '', 'No se pudo iniciar sesión.'));
  }
}

export async function resetPassword(email: string): Promise<void> {
  try {
    await sendPasswordResetEmail(firebaseAuth(), email.trim());
  } catch (e: any) {
    throw new Error(toMessage(e?.code || '', 'No se pudo enviar el correo.'));
  }
}

export async function signOut(): Promise<void> {
  if (!isFirebaseConfigured()) {
    return;
  }
  // No ocultar errores de Firebase: el llamante debe poder verificar el cierre.
  await fbSignOut(firebaseAuth());
}

export function currentUser(): User | null {
  if (!isFirebaseConfigured()) {
    return null;
  }
  try {
    return firebaseAuth().currentUser;
  } catch {
    return null;
  }
}

export function onUser(cb: (u: User | null) => void): () => void {
  if (!isFirebaseConfigured()) {
    cb(null);
    return () => {};
  }
  return onAuthStateChanged(firebaseAuth(), cb);
}
