import {
  CoachErrorBoundary,
  EntrenarErrorBoundary,
  ErrorBoundary,
  NutricionErrorBoundary,
  ProgresoErrorBoundary,
} from '@/components/ErrorBoundary';

import { AppRecoveryScreen } from '@/components/AppRecoveryScreen';
import {
  isMobileSplashConsumedThisDocument,
  MOBILE_SPLASH_BREAKPOINT,
  SPLASH_SKIP_EVENT,
  SplashScreen,
} from '@/components/SplashScreen';
import { MeanderFrieze } from '@/components/brand/MeanderFrieze';
import { AppHeader, TempleBackdrop } from '@/components/brand/temple';
import AppNav from '@/components/layout/AppNav';
import RestRouteGuard from '@/components/navigation/RestRouteGuard';
import { accentSectionForPath } from '@/components/navigation/sections';
import { RequiredActionGate } from '@/components/notifications/RequiredActionGate';
import UpdateConfirmDialog from '@/components/pwa/UpdateConfirmDialog';
import {
  clearInviteReturn,
  consumeInviteReturn,
  isInvitePath,
  rememberInviteReturn,
} from '@/services/crossfit/groups/inviteReturn';
import { getActiveVersion, PROFILE_SCOPE } from '@/services/planning/cycleVersions';
import { applyUpdate } from '@/services/pwa/manualUpdate';
import { db } from '@/services/storage/db';
import { resolveOnboardingGate } from '@/services/storage/onboardingGate';
import { weekdayOfKey } from '@/utils/dates';
import { lazy, Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';

const restoringUids = new Set<string>();

// Lazy load all pages to reduce initial bundle size
const Inicio = lazy(() => import('@/pages/Inicio'));
const Entrenar = lazy(() => import('@/pages/Entrenar'));
const Crossfit = lazy(() => import('@/pages/Crossfit'));
const CrossfitInvitacion = lazy(() => import('@/pages/crossfit/CrossfitInvitacion'));
const Progresos = lazy(() => import('@/pages/Progreso'));
const Coach = lazy(() => import('@/pages/Coach'));
const Mas = lazy(() => import('@/pages/Mas'));
const Social = lazy(() => import('@/pages/Social'));
const Onboarding = lazy(() => import('@/pages/Onboarding'));
const Biblioteca = lazy(() => import('@/pages/Biblioteca'));
const Rutina = lazy(() => import('@/pages/Rutina'));
const Calendario = lazy(() => import('@/pages/Calendario'));
const Nutricion = lazy(() => import('@/pages/Nutricion'));
const Recuperacion = lazy(() => import('@/pages/Recuperacion'));
const Perfil = lazy(() => import('@/pages/Perfil'));
const Actividad = lazy(() => import('@/pages/Actividad'));
const Login = lazy(() => import('@/pages/Login'));
const FeedbackEntry = lazy(() => import('@/pages/FeedbackEntry'));
const FeedbackThreadPage = lazy(() => import('@/pages/FeedbackThreadPage'));
// ChatWidget queda en un chunk separado para no cargar Firebase ni el Coach
// antes de que se abra. Si Pages entrega HTML de una publicación anterior y
// falla la descarga del chunk, se permite UNA recarga para obtener el manifiesto
// actual; se evita un bucle infinito y la información local sigue en Dexie.
const CHAT_CHUNK_RETRY_KEY = 'althea:chat-chunk-retry';
const ChatWidget = lazy(() =>
  import('@/components/chat/ChatWidget')
    .then(module => {
      try {
        sessionStorage.removeItem(CHAT_CHUNK_RETRY_KEY);
      } catch {
        /* noop */
      }
      return module;
    })
    .catch(error => {
      try {
        if (!sessionStorage.getItem(CHAT_CHUNK_RETRY_KEY)) {
          sessionStorage.setItem(CHAT_CHUNK_RETRY_KEY, '1');
          window.location.reload();
        }
      } catch {
        /* noop */
      }
      throw error;
    })
);

// Fallback component for lazy loading
function PageLoader() {
  return (
    <div className="flex h-[calc(100vh-52px)] items-center justify-center bg-surface">
      <div className="text-center space-y-4">
        <div className="animate-spin rounded-full h-8 w-8 border-2 border-primary border-t-transparent mx-auto" />
        <p className="text-on-surface-variant text-sm">Cargando…</p>
      </div>
    </div>
  );
}

// Wrapper component that adds Suspense to lazy-loaded pages
function LazyPage({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<PageLoader />}>{children}</Suspense>;
}

async function isTrainingDayLocal(dateStr: string): Promise<boolean> {
  try {
    // Los cambios manuales de día (override) mandan sobre la planificación:
    // es una decisión explícita del usuario, no un fallback.
    const { getOverrideDay } = await import('@/services/storage/sessionOverrideStore');
    const override = await getOverrideDay(dateStr).catch(() => null);
    if (override !== null && override !== undefined) {
      return true;
    }
    const { getAllRoutines, getActiveRoutineId } = await import('@/services/storage/routineStore');
    const raw = await getAllRoutines();
    const activeId = await getActiveRoutineId();
    const active = raw?.find((r: any) => r.id === activeId) || raw?.[0];
    const pv = await getActiveVersion(PROFILE_SCOPE).catch(() => null);
    const cyc = pv?.cycle ?? active?.cycle;
    // Sin planificación o con error de lectura: desconocido NO es entrenamiento.
    if (!cyc?.weekMap) {
      return false;
    }
    const dow = weekdayOfKey(dateStr);
    return (cyc.weekMap[dow] ?? null) !== null;
  } catch {
    return false;
  }
}

function Layout() {
  const loc = useLocation();
  const navigate = useNavigate();
  const hideNav = loc.pathname === '/onboarding' || loc.pathname === '/login';

  // La invitación se recuerda mientras se resuelven sesión y onboarding.
  // Solo se guarda una ruta válida; cualquier otra pantalla la descarta.
  useEffect(() => {
    if (isInvitePath(loc.pathname)) {
      rememberInviteReturn(loc.pathname);
    } else if (loc.pathname !== '/onboarding' && loc.pathname !== '/login') {
      clearInviteReturn();
    }
  }, [loc.pathname]);

  const [updateReady, setUpdateReady] = useState(false);
  const [updateDialogOpen, setUpdateDialogOpen] = useState(false);
  const [appRecovery, setAppRecovery] = useState<
    | 'checking-auth'
    | 'restoring'
    | 'ready'
    | 'offline-with-local-data'
    | 'recovery-required'
    | 'unauthenticated'
  >('checking-auth' as any);
  const [authChecked, setAuthChecked] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [isFirebaseConfigured, setIsFirebaseConfigured] = useState(false);
  const [isOfflineMode, setIsOfflineMode] = useState(false);
  // true cuando el import de config resolvió (con o sin Firebase). Sin este
  // guard, authChecked se liberaba en el montaje y el gate corría antes de
  // tener la decisión de sesión → onboarding forzado en vacío.
  const [configResolved, setConfigResolved] = useState(false);
  // Incrementa cuando termina un restore, para re-evaluar el gate de onboarding.
  const [gateTick, setGateTick] = useState(0);

  // El splash es decorativo: si la recuperación de la cuenta se demora, se
  // retira para mostrar el estado real (conexión + reintento) en su lugar.
  // Solo afecta la capa visual; no toca auth, sync ni datos.
  useEffect(() => {
    if (appRecovery !== 'restoring' && appRecovery !== 'recovery-required') {
      return;
    }
    const id = window.setTimeout(() => {
      window.dispatchEvent(new Event(SPLASH_SKIP_EVENT));
    }, 1200);
    return () => window.clearTimeout(id);
  }, [appRecovery]);

  // M9 (spec 030): el splash es decorativo — en cuanto la app tiene pantalla
  // real (gate liberado) se retira tras un suelo de 600 ms de marca. El video
  // completo solo se ve si la app tarda más que él. No toca auth ni datos.
  useEffect(() => {
    if (!authChecked || appRecovery === 'restoring' || appRecovery === 'recovery-required') {
      return;
    }
    const id = window.setTimeout(() => {
      window.dispatchEvent(new Event(SPLASH_SKIP_EVENT));
    }, 600);
    return () => window.clearTimeout(id);
  }, [authChecked, appRecovery]);

  // Initialize Firebase config at top level
  useEffect(() => {
    let alive = true;
    import('@/services/firebase/config')
      .then(m => {
        if (alive) {
          setIsFirebaseConfigured(m.isFirebaseConfigured());
          setConfigResolved(true);
        }
      })
      .catch(() => {
        if (alive) {
          setConfigResolved(true);
        }
      });
    return () => {
      alive = false;
    };
  }, []);

  // Initialize offline mode at top level (only after Firebase is configured)
  useEffect(() => {
    if (!isFirebaseConfigured) {
      return;
    }
    let alive = true;
    import('@/services/firebase/auth')
      .then(({ getOfflineMode }) => {
        if (alive) {
          setIsOfflineMode(getOfflineMode());
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [isFirebaseConfigured]);

  // Gate de cuenta: si Firebase está configurado y no hay sesión ni modo offline → /login
  useEffect(() => {
    let alive = true;
    if (!configResolved) {
      return;
    }
    if (!isFirebaseConfigured) {
      if (alive) {
        setNeedsLogin(false);
        setAuthChecked(true);
      }
      return;
    }
    if (isOfflineMode) {
      if (alive) {
        setNeedsLogin(false);
        setAuthChecked(true);
      }
      return;
    }
    import('@/services/firebase/auth')
      .then(({ onUser }) => {
        if (alive) {
          onUser(u => {
            if (!alive) {
              return;
            }
            // Cambio de cuenta en el mismo navegador: los datos locales pertenecen
            // al usuario anterior. Se limpian para que no contaminen al nuevo
            // (misma utilidad que eliminación de cuenta; preserva preferencias UI).
            // Primer login (sin uid previo): se conservan (datos anónimos propios).
            if (u) {
              void (async () => {
                // Esperar el restore solo si no hay nada local que mostrar
                // (dispositivo nuevo o tras el wipe): los datos del mail están
                // al entrar, sin recargar a mano. Si ya hay datos locales, el
                // restore corre en segundo plano y no demora la entrada.
                let restoreFirst = false;
                // true cuando la app ya quedo usable con datos locales (fondo).
                let released = false;
                try {
                  const { shouldWipeOnAccountSwitch, rememberAccountUid } =
                    await import('@/services/storage/accountWipe');
                  const lastUid = localStorage.getItem('althea:lastUid');
                  const abortAccountSwitch = async () => {
                    try {
                      const { signOut } = await import('@/services/firebase/auth');
                      await signOut();
                    } catch {
                      /* noop */
                    }
                    if (alive) {
                      setNeedsLogin(true);
                      setAuthChecked(true);
                    }
                  };
                  if (shouldWipeOnAccountSwitch(lastUid, u.uid)) {
                    // Copia local de seguridad ANTES del wipe: si la restauración
                    // del UID nuevo falla, lo local del UID anterior sigue recuperable.
                    const { createAccountSnapshot } =
                      await import('@/services/storage/accountSnapshot');
                    const snapshot = lastUid ? await createAccountSnapshot(lastUid) : null;
                    if (!snapshot) {
                      // Sin copia no se borra nada: se cierra sesión para no perder datos.
                      await abortAccountSwitch();
                      return;
                    }
                    const { clearUserDataOnAccountDelete } =
                      await import('@/services/storage/accountWipe');
                    const wipe = await clearUserDataOnAccountDelete(undefined, {
                      preserveSnapshots: true,
                    });
                    if (!wipe.dexieDeleted) {
                      // El wipe no se completó: no mezclar datos de dos UIDs.
                      await abortAccountSwitch();
                      return;
                    }
                    rememberAccountUid(u.uid);
                    restoreFirst = true;
                  } else {
                    if (!lastUid) {
                      rememberAccountUid(u.uid);
                    }
                    // Con datos locales vacíos el restore es obligatorio (no en
                    // segundo plano): el perfil de la cuenta tiene que estar antes
                    // de que el gate de onboarding decida.
                    const { localUserDataEmpty } = await import('@/services/firebase/sync');
                    restoreFirst = await localUserDataEmpty();
                  }
                } catch {
                  /* noop: jamás bloquear el login */
                }
                try {
                  const { autoRestore, localUserDataEmpty } =
                    await import('@/services/firebase/sync');
                  // P0-E: ?nico coordinador; no dos restauraciones paralelas por UID.
                  if (restoringUids.has(u.uid)) {
                    return;
                  }
                  restoringUids.add(u.uid);
                  // Con datos locales la entrada NO espera el restore: entra ya y
                  // la restauracion corre en segundo plano (los reintentos ya
                  // corren en visibilitychange/online). Sin locales (dispositivo
                  // nuevo o tras wipe de cambio de cuenta) si se bloquea: el
                  // perfil tiene que bajar antes del gate de onboarding.
                  if (alive && !restoreFirst) {
                    released = true;
                    setAuthChecked(true);
                  }
                  if (alive && restoreFirst) {
                    setAppRecovery('restoring');
                  }
                  try {
                    // force: sin throttle cuando hay que bajar el perfil primero.
                    // autoRestore reutiliza restoreUserData / coordinador com?n; NO esconde errores.
                    const status = await autoRestore(u.uid, restoreFirst);
                    if (!alive) {
                      return;
                    }
                    const localData = !(await localUserDataEmpty().catch(() => true));
                    // Una vez liberada con locales, un fallo posterior no vuelve a bloquear.
                    const canUse = released || localData;
                    // Origen Netlify: subir todo lo local, verificar contra el
                    // servidor y recién entonces mover a pages.dev. Si falla,
                    // no redirige: la app sigue funcionando en Netlify.
                    try {
                      const { isNetlifyOrigin, migrateOriginToPages } =
                        await import('@/services/firebase/originMigration');
                      if (isNetlifyOrigin()) {
                        await migrateOriginToPages(u.uid);
                        if (!alive) {
                          return;
                        }
                      }
                    } catch {
                      /* noop */
                    }
                    if (status === 'restored' || status === 'new-account') {
                      setAppRecovery('ready');
                      if (alive) {
                        setAuthChecked(true);
                      }
                    } else if (status === 'offline') {
                      setAppRecovery(canUse ? 'offline-with-local-data' : 'recovery-required');
                      if (alive && canUse) {
                        setAuthChecked(true);
                      }
                    } else {
                      // incomplete/failed: sin locales NO liberar gate (NO
                      // onboarding, NO borrar); con locales no se bloquea.
                      setAppRecovery(canUse ? 'offline-with-local-data' : 'recovery-required');
                      if (alive && canUse) {
                        setAuthChecked(true);
                      }
                    }
                    if (alive) {
                      setGateTick(t => t + 1);
                    }
                  } finally {
                    restoringUids.delete(u.uid);
                  }
                } catch (e) {
                  // NO .catch(()=>{}); sin locales no se libera el gate en fallo.
                  // Tambien libera el coordinador: un fallo aqui no puede dejar
                  // al uid "en restauracion" para siempre.
                  restoringUids.delete(u.uid);
                  // !released && !restoreFirst: excepcion previa a liberar con
                  // locales ya verificados (localUserDataEmpty=false) -> entra.
                  if (alive && !released && !restoreFirst) {
                    setAuthChecked(true);
                  } else if (alive && !released) {
                    setAppRecovery('recovery-required');
                  }
                }
                // liberar gate solo si no requiere recuperaci?n
                if (alive) {
                  setNeedsLogin(false);
                }
              })();
            } else {
              // Esperar redirect de Google antes de mandar a /login: evita el
              // bucle "vuelve de Google -> null -> login -> recarga" en m?vil.
              void (async () => {
                try {
                  const { completeGoogleRedirect } = await import('@/services/firebase/auth');
                  const redirectUser = await completeGoogleRedirect();
                  if (!alive || redirectUser) {
                    return;
                  }
                } catch {
                  /* noop */
                }
                if (alive) {
                  setNeedsLogin(true);
                  setAuthChecked(true);
                }
              })();
            }
          });
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [isFirebaseConfigured, isOfflineMode, configResolved]);

  // Migrar rutinas de localStorage a Dexie al iniciar
  useEffect(() => {
    import('@/services/storage/routineStore')
      .then(({ migrateRoutinesFromLocalStorage }) => {
        return migrateRoutinesFromLocalStorage();
      })
      .catch(() => {});
  }, []);

  // Scheduler de notificaciones locales: revisa cada minuto + al volver a la app.
  useEffect(() => {
    let alive = true;
    const run = async () => {
      try {
        const { checkAndFire } = await import('@/services/notifications/scheduler');
        await checkAndFire(kind => {
          if (kind === 'comoEstas' || kind === 'cuestionario') {
            navigate('/recuperacion');
          }
        }, isTrainingDayLocal);
      } catch {
        /* noop */
      }
      // Cola de feedback (003 US2): reintento periódico de hilos/mensajes
      // locales no confirmados. Vacía = no hace llamadas de red.
      try {
        const { flushOutbox } = await import('@/services/feedback/feedbackService');
        await flushOutbox();
      } catch {
        /* noop: lo pendiente se conserva en la cola */
      }
      // P0-C: drenado peri?dico REAL de la cola de sincronizaci?n (no solo indicador).
      try {
        const { isFirebaseConfigured } = await import('@/services/firebase/config');
        if (isFirebaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine)) {
          const { currentUser } = await import('@/services/firebase/auth');
          const u = currentUser();
          if (u) {
            const { processQueue } = await import('@/services/sync/engine');
            const { firestoreRemote } = await import('@/services/firebase/sync');
            await processQueue(u.uid, firestoreRemote(u.uid));
          }
        }
      } catch {
        /* noop: lo pendiente se conserva en la cola; sin ocultar errores arriba */
      }
    };
    void run();
    // Push en primer plano: al tocar abre destino (cuestionario si viene marcado)
    import('@/services/firebase/messaging')
      .then(({ listenForeground }) => {
        listenForeground(data => {
          if (data?.open === 'recuperacion') {
            navigate('/recuperacion');
          }
        });
      })
      .catch(() => {});
    const id = setInterval(() => {
      if (alive) {
        void run();
      }
    }, 60000);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        void run();
        void (async () => {
          try {
            const { isFirebaseConfigured } = await import('@/services/firebase/config');
            if (!isFirebaseConfigured()) {
              return;
            }
            const { currentUser } = await import('@/services/firebase/auth');
            const u = currentUser();
            if (!u) {
              return;
            }
            const { autoRestore } = await import('@/services/firebase/sync');
            await autoRestore(u.uid, false);
          } catch {
            /* noop */
          }
        })();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    // ET21: al recuperar conexión, subir operaciones pendientes (idempotente, sin duplicar).
    const onOnline = async () => {
      // Feedback pendiente (003 US2): reenvío inmediato al volver la conexión.
      import('@/services/feedback/feedbackService').then(m => m.flushOutbox()).catch(() => {});
      try {
        const { isFirebaseConfigured } = await import('@/services/firebase/config');
        if (!isFirebaseConfigured()) {
          return;
        }
        const { currentUser } = await import('@/services/firebase/auth');
        const u = currentUser();
        if (!u) {
          return;
        }
        const { autoRestore, localUserDataEmpty } = await import('@/services/firebase/sync');
        // Local vacío o cuenta borrada en otro dispositivo: forzar restore/check.
        const force = await localUserDataEmpty();
        await autoRestore(u.uid, force);
        try {
          const { isNetlifyOrigin, migrateOriginToPages } =
            await import('@/services/firebase/originMigration');
          if (isNetlifyOrigin()) {
            await migrateOriginToPages(u.uid);
          }
        } catch {
          /* noop */
        }
      } catch {
        /* noop: lo pendiente se conserva */
      }
    };
    window.addEventListener('online', onOnline);
    return () => {
      alive = false;
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('online', onOnline);
    };
  }, [navigate]);

  useEffect(() => {
    // La app NO se recarga sola: un SW nuevo queda esperando y solo se aplica
    // al presionar ⟳ (confirmAndUpdate). Aquí solo se detecta para el aviso.
    if (!('serviceWorker' in navigator)) {
      return;
    }
    let alive = true;
    const check = () => {
      navigator.serviceWorker
        .getRegistration()
        .then(async reg => {
          if (!reg) {
            return;
          }
          await reg.update().catch(() => {});
          if (alive) {
            setUpdateReady(!!reg.waiting);
          }
        })
        .catch(() => {});
    };
    check();
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        check();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  useEffect(() => {
    // Gate de onboarding: recién cuando la sesión y el restore quedaron
    // resueltos (authChecked). Antes, un dispositivo nuevo parecía "sin datos"
    // y mandaba al usuario a reconfigurar un perfil que ya existe en la nube.
    if (authChecked) {
      import('@/services/firebase/auth')
        .then(({ currentUser }) => {
          const u = currentUser();
          resolveOnboardingGate(u?.email, u?.uid)
            .then(needsOnboarding => {
              // El onboarding ya no se salta en la invitación: se recuerda el
              // destino y Onboarding vuelve a él al guardar el perfil.
              if (needsOnboarding && loc.pathname !== '/onboarding') {
                rememberInviteReturn(loc.pathname);
                navigate('/onboarding', { replace: true });
              } else if (!needsOnboarding && loc.pathname === '/onboarding') {
                // Perfil completo (local o restaurado desde la nube): el onboarding
                // forzado ya no aplica — volver al inicio sin reconfigurar nada.
                navigate('/', { replace: true });
              }
            })
            .catch(() => {
              /* noop */
            });
        })
        .catch(() => {
          /* noop */
        });
    }
  }, [loc.pathname, navigate, authChecked, gateTick]);

  // P0-E: recupera??o total; n?o liberar uso normal; n?o perfil vazio
  if (appRecovery === 'restoring' || appRecovery === 'recovery-required') {
    return (
      <AppRecoveryScreen
        state={appRecovery}
        online={typeof navigator === 'undefined' ? true : navigator.onLine}
        onRetry={() => setAppRecovery('checking-auth')}
      />
    );
  }
  if (!authChecked) {
    return (
      <AppRecoveryScreen
        state="checking-auth"
        online={typeof navigator === 'undefined' ? true : navigator.onLine}
      />
    );
  }
  if (needsLogin && loc.pathname !== '/login') {
    // Conserva la ruta actual (por ejemplo una invitación) después de entrar.
    return <Login onDone={() => setNeedsLogin(false)} />;
  }
  return (
    <div className="shell-safe-top">
      <RequiredActionGate>
        <TempleBackdrop />
        {!hideNav && <AppHeader onRequestUpdate={() => setUpdateDialogOpen(true)} />}
        {!hideNav && (
          <MeanderFrieze
            height={3}
            color="rgb(var(--c-gold-rgb) / 0.4)"
            className="shell-content-nudge"
          />
        )}
        {/* Sin z-10: crea un stacking context que atrapa los modales fixed de las
          páginas por debajo de la nav móvil (z-50, hermana posterior) y tapa sus
          botones. Los overlays (.althea-modal, z-10000) compiten en la raíz. */}
        <div
          data-section={accentSectionForPath(loc.pathname)}
          className="shell-content app-main-content relative mx-auto max-w-[1440px] min-w-0 px-4 sm:px-6 lg:px-8 xl:px-10 pt-4 sm:pt-6 transition-[margin-left] duration-200"
        >
          <Routes>
            <Route
              path="/login"
              element={
                <LazyPage>
                  <Login onDone={() => navigate(consumeInviteReturn() ?? '/', { replace: true })} />
                </LazyPage>
              }
            />
            <Route
              path="/feedback"
              element={
                <LazyPage>
                  <FeedbackEntry />
                </LazyPage>
              }
            />
            <Route
              path="/admin/feedback"
              element={
                <LazyPage>
                  <FeedbackEntry adminOnly />
                </LazyPage>
              }
            />
            <Route
              path="/feedback/thread/:id"
              element={
                <LazyPage>
                  <FeedbackThreadPage />
                </LazyPage>
              }
            />
            <Route
              path="/"
              element={
                <LazyPage>
                  <Inicio />
                </LazyPage>
              }
            />
            <Route
              path="/entrenar"
              element={
                <LazyPage>
                  <EntrenarErrorBoundary componentName="Entrenar">
                    <Entrenar />
                  </EntrenarErrorBoundary>
                </LazyPage>
              }
            />
            <Route
              path="/crossfit/invitacion/:token"
              element={
                <LazyPage>
                  <ErrorBoundary componentName="Invitacion">
                    <CrossfitInvitacion />
                  </ErrorBoundary>
                </LazyPage>
              }
            />
            <Route
              path="/crossfit"
              element={
                <LazyPage>
                  <ErrorBoundary componentName="Crossfit">
                    <Crossfit />
                  </ErrorBoundary>
                </LazyPage>
              }
            />
            <Route
              path="/progresos"
              element={
                <LazyPage>
                  <ProgresoErrorBoundary componentName="Progreso">
                    <Progresos />
                  </ProgresoErrorBoundary>
                </LazyPage>
              }
            />
            <Route
              path="/progreso"
              element={
                <LazyPage>
                  <ProgresoErrorBoundary componentName="Progreso">
                    <Progresos />
                  </ProgresoErrorBoundary>
                </LazyPage>
              }
            />
            <Route
              path="/coach"
              element={
                <LazyPage>
                  <CoachErrorBoundary componentName="Coach">
                    <Coach />
                  </CoachErrorBoundary>
                </LazyPage>
              }
            />
            <Route
              path="/mas"
              element={
                <LazyPage>
                  <Mas />
                </LazyPage>
              }
            />
            <Route
              path="/social"
              element={
                <LazyPage>
                  <Social />
                </LazyPage>
              }
            />
            <Route
              path="/onboarding"
              element={
                <LazyPage>
                  <Onboarding />
                </LazyPage>
              }
            />
            <Route
              path="/biblioteca"
              element={
                <LazyPage>
                  <Biblioteca />
                </LazyPage>
              }
            />
            <Route
              path="/rutina"
              element={
                <LazyPage>
                  <Rutina />
                </LazyPage>
              }
            />
            <Route
              path="/rutinas"
              element={
                <LazyPage>
                  <Rutina />
                </LazyPage>
              }
            />
            <Route
              path="/calendario"
              element={
                <LazyPage>
                  <Calendario />
                </LazyPage>
              }
            />
            <Route
              path="/nutricion"
              element={
                <LazyPage>
                  <NutricionErrorBoundary componentName="Nutricion">
                    <Nutricion />
                  </NutricionErrorBoundary>
                </LazyPage>
              }
            />
            <Route
              path="/recuperacion"
              element={
                <LazyPage>
                  <Recuperacion />
                </LazyPage>
              }
            />
            <Route
              path="/perfil"
              element={
                <LazyPage>
                  <Perfil />
                </LazyPage>
              }
            />
            <Route
              path="/actividad"
              element={
                <LazyPage>
                  <Actividad />
                </LazyPage>
              }
            />
          </Routes>
        </div>
        {!hideNav && <AppNav />}
        {/* La página Coach ya contiene su propia conversación completa. No montar
          el chat flotante allí para evitar dos interfaces de chat simultáneas. */}
        {!hideNav && loc.pathname !== '/coach' && (
          <Suspense fallback={null}>
            <ChatWidget />
          </Suspense>
        )}
        {updateReady && (
          <div
            role="status"
            style={{ top: 'calc(var(--safe-top) + 0.5rem)' }}
            className="fixed left-2 right-2 z-50 flex items-center justify-center gap-3 bg-tertiary text-on-tertiary text-sm p-2.5 rounded-xl shadow-al-md"
          >
            <span>Nueva versión disponible</span>
            <button
              type="button"
              onClick={() => setUpdateDialogOpen(true)}
              aria-label="Actualizar ahora"
              title="Actualizar ahora"
              className="inline-flex items-center justify-center w-11 h-11 rounded-lg bg-on-tertiary/15 hover:bg-on-tertiary/25 transition-colors font-bold text-lg"
            >
              ⟳
            </button>
          </div>
        )}
        <UpdateConfirmDialog
          open={updateDialogOpen}
          onCancel={() => setUpdateDialogOpen(false)}
          onConfirm={() => {
            setUpdateDialogOpen(false);
            void applyUpdate();
          }}
        />
        <OnlineBanner />
      </RequiredActionGate>
    </div>
  );
}
function OnlineBanner() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true),
      off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  if (online) {
    return null;
  }
  return (
    <div
      style={{ top: 'var(--safe-top)' }}
      className="fixed left-0 right-0 z-40 bg-surface-container text-on-surface text-xs text-center py-1 border-b border-outline-variant"
    >
      Modo offline — todo funciona localmente
    </div>
  );
}

import { applyAppearance } from '@/utils/appearance';
import { useCallback } from 'react';

export default function App() {
  const [ready, setReady] = useState(false);
  // El splash se muestra una sola vez por documento: si esta carga ya lo
  // consumió (remontaje del árbol sin recarga), no se vuelve a armar.
  // Solo lectura aquí; la marca la escribe SplashScreen al iniciar.
  const [splashVisible, setSplashVisible] = useState(() => {
    if (typeof window === 'undefined') {
      return true;
    }
    if (window.innerWidth >= MOBILE_SPLASH_BREAKPOINT) {
      return false;
    }
    return !isMobileSplashConsumedThisDocument();
  });
  const handleSplashComplete = useCallback(() => {
    setSplashVisible(false);
  }, []);
  useEffect(() => {
    applyAppearance();
    // Abrir Dexie antes del primer render. Las sesiones sin terminar de otro
    // día NO se cierran solas: Entrenar ofrece el banner de reanudar.
    db.open()
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);
  if (!ready) {
    return <div className="p-8 text-center">Cargando…</div>;
  }
  // Boundary global: evita pantalla blanca/negra ante un error de render en
  // cualquier parte del árbol (los boundaries por página están dentro de Routes).
  // El splash es un overlay transitorio SOLO móvil: la app (router + Layout
  // con sus rutas reales, incluida "/" = Inicio) siempre está montada
  // debajo. Cuando el splash termina, desaparece y queda visible la
  // pantalla que a Althea le corresponde (Inicio, login u onboarding).
  return (
    <ErrorBoundary componentName="App">
      <BrowserRouter>
        <RestRouteGuard />
        <Layout />
      </BrowserRouter>
      {splashVisible && <SplashScreen onComplete={handleSplashComplete} />}
    </ErrorBoundary>
  );
}
