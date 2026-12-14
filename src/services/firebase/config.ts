import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  connectAuthEmulator,
  getAuth,
  setPersistence,
  type Auth,
} from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, type Functions } from 'firebase/functions';

// Configuración vía variables VITE_FIREBASE_* (ver .env.example).
// Si faltan, Firebase queda deshabilitado y la app funciona 100% offline.
// Lectura por miembro (nunca el objeto import.meta.env completo): evita que Vite
// inline TODAS las variables VITE_* (incluidas secretos no referenciados) en el bundle.
const env = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || '',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '',
};

function readConfig() {
  const cfg = {
    apiKey: env.apiKey,
    authDomain: env.authDomain,
    projectId: env.projectId,
    storageBucket: env.storageBucket,
    messagingSenderId: env.messagingSenderId,
    appId: env.appId,
  };
  if (!cfg.apiKey || !cfg.projectId) {
    return null;
  }

  // En Firebase Hosting, usa el mismo dominio de la app para el helper OAuth.
  // Esto evita que Safari y navegadores móviles bloqueen el iframe/almacenamiento
  // cross-site durante el retorno de Google. En otros hosts conserva authDomain.
  const hostingDomain =
    typeof window !== 'undefined' && window.location.hostname === `${cfg.projectId}.web.app`
      ? window.location.hostname
      : cfg.authDomain;

  return { ...cfg, authDomain: hostingDomain };
}

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let firestore: Firestore | null = null;
let functions: Functions | null = null;
let persistenceReady: Promise<void> | null = null;

export function isFirebaseConfigured(): boolean {
  return readConfig() !== null;
}

// Firebase Emulator Suite: SOLO desarrollo local, opt-in explícito.
// Requiere VITE_FIREBASE_EMULATOR=1 + project demo- + host local; sin fallback
// a producción; prohíbe activarlo en compilaciones de producción.
const EMULATOR_MODE = import.meta.env.DEV && import.meta.env.VITE_FIREBASE_EMULATOR === '1';

function ensure(): { app: FirebaseApp; auth: Auth; db: Firestore } {
  const cfg = readConfig();
  if (!cfg) {
    throw new Error('Firebase no configurado: faltan variables VITE_FIREBASE_* (ver .env.example)');
  }
  if (import.meta.env.PROD && import.meta.env.VITE_FIREBASE_EMULATOR === '1') {
    throw new Error('Emulador prohibido en producción.');
  }
  if (!app) {
    app = getApps().length ? getApps()[0]! : initializeApp(cfg);
    auth = getAuth(app);
    firestore = getFirestore(app);
    functions = getFunctions(app);
    if (EMULATOR_MODE) {
      if (!import.meta.env.DEV) {
        throw new Error('Emulador solo en desarrollo local.');
      }
      if (!cfg.projectId.startsWith('demo-')) {
        throw new Error('Emulador requiere un project id demo-.');
      }
      const host =
        typeof window !== 'undefined' &&
        (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
          ? window.location.hostname
          : '127.0.0.1';
      // Conectar Auth, Firestore y Functions ANTES de cualquier operación.
      connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
      connectFirestoreEmulator(firestore, host, 8080);
      connectFunctionsEmulator(functions, host, 5001);
      persistenceReady = Promise.resolve();
    } else {
      // Sesión persistente en el dispositivo (funciona offline tras el primer
      // login). La promesa se expone para esperarla antes de cada login:
      // sin ella, signIn podría correr antes de aplicar la persistencia.
      persistenceReady = setPersistence(auth, browserLocalPersistence).catch(() => {});
    }
  }
  return { app, auth: auth!, db: firestore! };
}

/** Resuelta cuando la persistencia local de Firebase Auth está aplicada. */
export function authPersistenceReady(): Promise<void> {
  ensure();
  return persistenceReady ?? Promise.resolve();
}

export function firebaseAuth(): Auth {
  return ensure().auth;
}

export function firebaseDb(): Firestore {
  return ensure().db;
}

export function firebaseFunctions(): Functions {
  ensure();
  return functions!;
}
