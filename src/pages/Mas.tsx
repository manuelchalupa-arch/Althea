import { AltheaBadge, AltheaCard, AltheaCardHeader, AltheaKPICard } from '@/components/althea';
import { MAS_GROUPS } from '@/components/brand/icons';
import InstallAppButton from '@/components/install/InstallAppButton';
import { accentSectionForPath } from '@/components/navigation/sections';
import { DailyRemindersConfig } from '@/components/notifications/DailyRemindersConfig';
import { useActiveTrainingSession } from '@/hooks/useActiveTrainingSession';
import { useVisibleSections } from '@/hooks/useVisibleSections';
import { unifiedAllCompletedSets } from '@/services/history';
import { getActiveVersion, PROFILE_SCOPE } from '@/services/planning/cycleVersions';
import { db } from '@/services/storage/db';
import { dayKeyOffset, parseLocalDateKey, toDateKey, todayKey } from '@/utils/dates';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import SemanticIcon from '../components/ui/SemanticIcon';

interface MasStats {
  sessions90d: number;
  sets7d: number;
  routineName?: string;
  daysPerWeek?: number;
  weekNumber?: number;
}

// Icono Material por clave de icono de MAS_GROUPS (la clave Althea ≠ nombre semántico).
const GROUP_SEMANTIC_ICON: Record<string, string> = {
  library: 'menu_book',
  routines: 'fitness_center',
  energy: 'fitness_center',
  calendar: 'calendar_month',
  nutrition: 'restaurant_menu',
  progress: 'auto_graph',
  recovery: 'bedtime',
  coach: 'forum',
  profile: 'badge',
  crossfit: 'local_fire_department',
};

export default function Mas() {
  const [routineCount, setRoutineCount] = useState(0);
  const [showNotifModal, setShowNotifModal] = useState(false);
  const notificationButtonRef = useRef<HTMLButtonElement | null>(null);
  const notificationCloseRef = useRef<HTMLButtonElement | null>(null);
  const [stats, setStats] = useState<MasStats | null>(null);
  // (D) Misma fuente de verdad que Inicio/AppNav: sesión activa no finalizada.
  const { hasActiveSession } = useActiveTrainingSession();
  const { isVisible } = useVisibleSections();
  useEffect(() => {
    void import('@/services/storage/routineStore')
      .then(({ getAllRoutines }) => getAllRoutines().then(list => setRoutineCount(list.length)))
      .catch(() => {});
  }, []);

  // El modal tiene semántica de diálogo, cierre por Escape y bloquea el scroll
  // de fondo. Al cerrarlo devuelve el foco al botón que lo abrió.
  useEffect(() => {
    if (!showNotifModal) {
      return;
    }
    const previousOverflow = document.body.style.overflow;
    const notificationButton = notificationButtonRef.current;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowNotifModal(false);
      }
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    notificationCloseRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
      notificationButton?.focus();
    };
  }, [showNotifModal]);

  const handleNotificationDialogKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') {
      return;
    }
    const focusable = event.currentTarget.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
    );
    if (!focusable.length) {
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  // Métricas reales desde Dexie; sin datos → "Sin datos" (nunca ficticios).
  // Solo lo que ESTA pantalla muestra: Más es centro de accesos, no tablero.
  // El detalle (récords, macros, IMC) vive en Progreso / Nutrición / Perfil.
  useEffect(() => {
    (async () => {
      try {
        const sets = await unifiedAllCompletedSets().catch(() => []);
        const cut90Str = dayKeyOffset(todayKey(), -90);
        const cut7Str = dayKeyOffset(todayKey(), -7);
        const sets7d = sets.filter(s => toDateKey(s.createdAt) >= cut7Str).length;
        const sessions90d = await db.trainingSessions
          .where('calendarDate')
          .aboveOrEqual(cut90Str)
          .count()
          .catch(() => 0);

        let weekNumber: number | undefined;
        let routineName: string | undefined;
        let daysPerWeek: number | undefined;
        try {
          const p = await db.userProfile.get('me').catch(() => null);
          const pv = await getActiveVersion(PROFILE_SCOPE).catch(() => null);
          const { getAllRoutines, getActiveRoutineId } =
            await import('@/services/storage/routineStore');
          const [rawRoutines, activeRoutineId] = await Promise.all([
            getAllRoutines().catch(() => []),
            getActiveRoutineId().catch(() => null),
          ]);
          routineName = (rawRoutines.find(r => r.id === activeRoutineId) || rawRoutines[0])?.name;
          const start = ((pv?.cycle ?? p?.cycle) as { startDate?: string } | undefined)?.startDate;
          if (start) {
            weekNumber = Math.max(
              1,
              Math.floor((Date.now() - parseLocalDateKey(start).getTime()) / (7 * 86400000)) + 1
            );
          }
          const weekMap = ((pv?.cycle ?? p?.cycle) as { weekMap?: (number | null)[] } | undefined)
            ?.weekMap;
          daysPerWeek = weekMap ? weekMap.filter(d => d !== null).length : undefined;
        } catch {
          /* noop */
        }

        setStats({ sessions90d, sets7d, routineName, weekNumber, daysPerWeek });
      } catch {
        /* noop: las tarjetas muestran "Sin datos" */
      }
    })().catch(() => {});
  }, []);

  return (
    <div className="w-full bg-transparent pt-2 space-y-4 md:space-y-5">
      {/* ═══ HEADER ═══ */}
      <header className="flex items-center gap-4">
        <div className="w-11 h-11 rounded-xl bg-primary/10 border border-primary/30 flex items-center justify-center shrink-0">
          <SemanticIcon name="apps" size={22} className="text-[22px] text-primary" />
        </div>
        <div className="min-w-0">
          <h1 className="font-headline-lg text-lg text-on-surface font-semibold">Más</h1>
          <p className="font-body-md text-xs text-on-surface-variant">
            Centro de acceso y resumen de tu actividad.
          </p>
        </div>
        <InstallAppButton />
      </header>

      {stats ? (
        <section aria-label="Resumen de actividad">
          <AltheaCardHeader
            title="Resumen"
            subtitle="Tu actividad en un vistazo"
            icon="monitoring"
          />
          <div className="grid grid-cols-2 gap-3">
            <AltheaKPICard
              icon="calendar_month"
              label="Sesiones · 90 días"
              value={stats.sessions90d}
              subtitle={stats.sets7d ? `${stats.sets7d} series en 7 días` : 'Sin series recientes'}
              color="success"
            />
            <AltheaKPICard
              icon="menu_book"
              label="Rutinas"
              value={routineCount}
              subtitle="Registradas"
            />
          </div>

          <div className="mt-3">
            <AltheaCard level={2} padding="sm">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-aux text-[11px]">Rutina activa</span>
                <AltheaBadge variant="primary">
                  {stats.weekNumber ? `Semana ${stats.weekNumber}` : 'Sin ciclo'}
                </AltheaBadge>
              </div>
              <p className="font-headline-md text-lg text-on-surface font-semibold whitespace-normal break-words">
                {stats.routineName ?? 'Sin rutina activa'}
              </p>
              <p className="font-body-md text-sm text-on-surface-variant mt-0.5">
                {stats.daysPerWeek !== undefined
                  ? `${stats.daysPerWeek}× por semana`
                  : 'Sin datos de frecuencia'}
              </p>
            </AltheaCard>
          </div>
        </section>
      ) : null}

      {/* ═══ SECCIONES (fuente única MAS_GROUPS: mismos destinos que la barra lateral) ═══ */}
      <section aria-label="Accesos a secciones">
        <AltheaCardHeader
          title="Secciones"
          subtitle="Todo el contenido de Althea, ordenado"
          icon="tune"
        />
        {hasActiveSession && (
          <Link
            to="/entrenar"
            data-section={accentSectionForPath('/entrenar')}
            className="block min-h-[72px] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 rounded-xl mb-3"
          >
            <AltheaCard level={2} padding="sm" hover className="h-full border-primary/40">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-primary/10 border border-primary/30 flex items-center justify-center shrink-0">
                  <SemanticIcon name="tactic" size={20} className="text-[20px] text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-headline-md text-base text-on-surface font-semibold truncate">
                    Entrenar
                  </p>
                  <p className="font-body-md text-sm text-on-surface-variant truncate">
                    Sesión en curso — continuar
                  </p>
                </div>
                <SemanticIcon
                  name="chevron_right"
                  size={20}
                  className="text-[20px] text-on-surface-variant shrink-0"
                />
              </div>
            </AltheaCard>
          </Link>
        )}
        {MAS_GROUPS.map(g => {
          const items = g.items.filter(it => isVisible(it.icon as string));
          if (!items.length) {
            return null;
          }
          return (
            <div key={g.title} className="mb-3 last:mb-0">
              <p className="font-label-caps text-[10px] uppercase text-on-surface-variant tracking-wider mb-1.5">
                {g.title}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {items.map(l => (
                  <Link
                    key={l.to}
                    to={l.to}
                    data-section={accentSectionForPath(l.to)}
                    className="min-h-[56px] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 rounded-xl"
                  >
                    <AltheaCard level={2} padding="sm" hover className="h-full">
                      <div className="flex items-center gap-3">
                        <SemanticIcon
                          name={GROUP_SEMANTIC_ICON[l.icon] ?? 'apps'}
                          size={20}
                          className="text-[20px] text-accent shrink-0"
                        />
                        <p className="font-body-md text-[15px] leading-snug text-on-surface font-medium flex-1 min-w-0 whitespace-normal break-words">
                          {l.label}
                        </p>
                        <SemanticIcon
                          name="chevron_right"
                          size={20}
                          className="text-[20px] text-on-surface-variant shrink-0"
                        />
                      </div>
                    </AltheaCard>
                  </Link>
                ))}
                {/* Card-boton (no enlace): abre el modal de notificaciones
                        sin entrar en MAS_GROUPS ni en el sidebar. */}
                {g.title === 'Persona' && (
                  <button
                    type="button"
                    ref={notificationButtonRef}
                    onClick={() => setShowNotifModal(true)}
                    className="w-full min-h-[56px] text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 rounded-xl"
                  >
                    <AltheaCard level={2} padding="sm" hover className="h-full">
                      <div className="flex items-center gap-3">
                        <SemanticIcon
                          name="notifications_active"
                          size={20}
                          className="text-[20px] text-accent shrink-0"
                        />
                        <p className="font-body-md text-[15px] leading-snug text-on-surface font-medium flex-1 min-w-0 whitespace-normal break-words">
                          Notificación y recordatorio
                        </p>
                        <SemanticIcon
                          name="chevron_right"
                          size={20}
                          className="text-[20px] text-on-surface-variant shrink-0"
                        />
                      </div>
                    </AltheaCard>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </section>

      {showNotifModal && (
        /* althea-modal va en el WRAPPER (overlay): es la clase que lo saca del
           stacking context de .shell-content (z-10) para que la nav móvil
           (z-50) no tape el pie del panel. */
        <div
          data-modal-open="true"
          className="althea-modal fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-black/60 px-3 pt-[max(12px,env(safe-area-inset-top))] pb-[max(12px,env(safe-area-inset-bottom))] sm:items-center sm:p-4"
          onClick={() => setShowNotifModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="mas-notif-title"
            onKeyDown={handleNotificationDialogKeyDown}
            tabIndex={-1}
            className="w-full max-w-lg max-h-full overflow-y-auto overscroll-contain rounded-2xl bg-surface/90 backdrop-blur-md border border-outline-variant p-4 sm:p-5 space-y-3 shadow-al-md"
            onClick={e => e.stopPropagation()}
          >
            <div className="relative flex items-center justify-center min-h-[44px]">
              <h2
                id="mas-notif-title"
                className="font-headline-lg text-base font-semibold text-on-surface text-center px-10"
              >
                Notificación y recordatorio
              </h2>
              <button
                type="button"
                ref={notificationCloseRef}
                onClick={() => setShowNotifModal(false)}
                aria-label="Cerrar notificación y recordatorio"
                className="absolute right-0 min-w-[44px] min-h-[44px] rounded-lg flex items-center justify-center text-on-surface-variant hover:bg-surface-container-high transition-colors"
              >
                <SemanticIcon name="close" size={18} />
              </button>
            </div>
            <DailyRemindersConfig />
          </div>
        </div>
      )}
    </div>
  );
}
