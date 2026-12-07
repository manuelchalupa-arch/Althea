import { type AltheaIconName } from '@/components/brand/AltheaIconRegistry';
import { MAS_GROUPS, NAV_ITEMS, type NavItem } from '@/components/brand/icons';
import { AltheaNav, type AltheaNavEntry } from '@/components/navigation/AltheaNav';
import { accentSectionForPath } from '@/components/navigation/sections';
import SemanticIcon from '@/components/ui/SemanticIcon';
import { useActiveTrainingSession } from '@/hooks/useActiveTrainingSession';
import { useRestLocked } from '@/hooks/useRestLocked';
import { useVisibleSections } from '@/hooks/useVisibleSections';
import { db } from '@/services/storage/db';
import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';

// Altura reservada por la barra móvil: usa la medida real publicada por
// ResizeObserver (--mobile-nav-total-height) y cae al fallback estático solo
// antes de la primera medición.
export const MOBILE_NAV_OFFSET =
  'var(--mobile-nav-total-height, calc(env(safe-area-inset-bottom, 0px) + 76px))';

const ICON_MAP: Record<string, AltheaIconName> = {
  home: 'inicio',
  training: 'entrenar',
  crossfit: 'crossfit',
  nutrition: 'nutricion',
  progress: 'progreso',
  calendar: 'calendario',
  more: 'mas',
  library: 'biblioteca',
  routines: 'rutinas',
  coach: 'coach',
  profile: 'perfil',
  recovery: 'recuperacion',
  energy: 'actividad',
};

function toAltheaEntry(item: NavItem): AltheaNavEntry {
  return {
    id: item.to,
    label: item.label,
    icon: ICON_MAP[item.icon] ?? 'mas',
  };
}

function applyNavWidth(collapsed: boolean) {
  try {
    document.documentElement.style.setProperty(
      '--navw',
      collapsed ? 'var(--navw-collapsed)' : '256px'
    );
  } catch {
    /* noop */
  }
}

export default function AppNav() {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      const v = localStorage.getItem('althea:nav-collapsed') === '1';
      applyNavWidth(v);
      return v;
    } catch {
      return false;
    }
  });
  const { isVisible } = useVisibleSections();
  const { hasActiveSession, status } = useActiveTrainingSession();
  const restLocked = useRestLocked();
  const { pathname } = useLocation();
  const trainingStarted = hasActiveSession && status !== 'READY';

  // Publica el offset de la barra móvil como variable CSS para que los FAB
  // (ChatWidget) u otros elementos flotantes lo consuman sin duplicar el valor.
  useEffect(() => {
    try {
      document.documentElement.style.setProperty('--mobile-nav-offset', MOBILE_NAV_OFFSET);
    } catch {
      /* noop */
    }
  }, []);

  // Publica la altura total de la navegación móvil mediante ResizeObserver,
  // para que el contenido y los FAB puedan reservar ese espacio exacto.
  const navRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const nav = navRef.current;
    // jsdom y navegadores viejos no exponen ResizeObserver: la altura publicada
    // queda en el fallback CSS (--mobile-nav-total-height, 76px).
    if (!nav || typeof ResizeObserver === 'undefined') {
      return;
    }
    const root = document.documentElement;
    const updateHeight = () => {
      root.style.setProperty(
        '--mobile-nav-total-height',
        `${nav.getBoundingClientRect().height}px`
      );
    };
    const observer = new ResizeObserver(updateHeight);
    observer.observe(nav);
    updateHeight();
    return () => {
      observer.disconnect();
      root.style.removeProperty('--mobile-nav-total-height');
    };
  }, []);

  // Modalidad del perfil (onboarding/perfil): 'gym' | 'crossfit' | 'both' | null.
  // null = aún sin preferencia cargada (se muestran los destinos habituales).
  // - 'gym': sin CrossFit.
  // - 'crossfit': sin rutinas/biblioteca/entrenar (fluye a CrossFit).
  // - 'both': todo visible.
  const [modality, setModality] = useState<'gym' | 'crossfit' | 'both' | null>(null);
  useEffect(() => {
    let alive = true;
    const sync = () => {
      db.userProfile
        .get('me')
        .then((p: any) => {
          if (alive) {
            setModality((p?.trainingModality as 'gym' | 'crossfit' | 'both') || null);
          }
        })
        .catch(() => {
          if (alive) {
            setModality(null);
          }
        });
    };
    sync();
    // Tras guardar preferencias en Perfil se recarga la modalidad sin remontar.
    window.addEventListener('althea:modality-changed', sync);
    window.addEventListener('storage', sync);
    return () => {
      alive = false;
      window.removeEventListener('althea:modality-changed', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const showCrossfit = modality !== 'gym';
  const showTraining = modality !== 'crossfit';

  // Entrenar solo aparece cuando el usuario ya comenzó; al finalizar desaparece.
  const primaryOrder = ['home', 'training', 'nutrition', 'crossfit', 'more'];
  const primaryItems = primaryOrder
    .map(icon => NAV_ITEMS.find(item => item.icon === icon))
    .filter((item): item is NavItem => Boolean(item))
    .filter(item => item.to !== '/entrenar' || (trainingStarted && showTraining))
    .filter(item => item.to !== '/crossfit' || showCrossfit);
  // Deduplicar por ICONO, no por ruta: '/progreso' y '/progresos' son dos
  // strings que renderizan la misma pagina (Progreso.tsx). Comparar por icono
  // cubre ese caso y cualquier alias futuro.
  const modules = MAS_GROUPS.flatMap(g => g.items)
    .filter(item => item.to !== '/entrenar')
    .filter(item => isVisible(item.icon as string))
    .filter(item => item.icon !== 'crossfit' || showCrossfit)
    .filter(item => showTraining || (item.icon !== 'routines' && item.icon !== 'library'))
    .filter(item => !primaryItems.some(n => n.icon === item.icon));

  const primaryEntries = primaryItems.map(toAltheaEntry);
  const moduleEntries = modules.map(toAltheaEntry);
  // Móvil: carrusel con TODOS los destinos visibles (sin "Más"), deduplicados
  // por icono; Entrenar solo con sesión activa.
  const mobileEntries = [...primaryItems, ...modules]
    .filter(item => item.icon !== 'more')
    .filter((item, i, arr) => arr.findIndex(x => x.icon === item.icon) === i)
    .map(toAltheaEntry);

  const toggle = () => {
    const nx = !collapsed;
    setCollapsed(nx);
    applyNavWidth(nx);
    try {
      localStorage.setItem('althea:nav-collapsed', nx ? '1' : '0');
    } catch {
      /* noop */
    }
  };

  const renderNavLink = (
    entry: AltheaNavEntry,
    props: { className: string; 'aria-current'?: 'page'; children: React.ReactNode }
  ) => (
    <NavLink
      to={entry.id}
      end={entry.id === '/'}
      title={entry.label}
      aria-label={entry.label}
      aria-disabled={restLocked && entry.id !== '/entrenar' ? true : undefined}
      onClick={e => {
        // Mientras el descanso corre, no se cambia de pestaña; se mantiene Entrenar.
        if (restLocked && entry.id !== '/entrenar') {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
      data-section={accentSectionForPath(entry.id)}
      className={({ isActive }) =>
        `${props.className} ${
          isActive ? '' : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
        }`
      }
    >
      {props.children}
    </NavLink>
  );

  return (
    <>
      <aside
        aria-label="Menú lateral"
        className="hidden md:flex fixed left-0 top-16 h-[calc(100vh-64px)] z-30 bg-surface/90 backdrop-blur-xl border-r border-outline-variant/40 transition-colors"
      >
        <div
          data-collapsed={collapsed ? 'true' : undefined}
          className="hidden lg:flex flex-col justify-between w-[var(--navw)] transition-[width] duration-200 py-5 px-3"
        >
          <div className="flex flex-col gap-5">
            <AltheaNav
              items={primaryEntries}
              activeId={pathname}
              variant="sidebar"
              hideLabels={collapsed}
              renderLink={renderNavLink}
              className="flex flex-col gap-1.5"
            />
            <div className="pt-4 border-t border-outline-variant/40 flex flex-col gap-1.5">
              {!collapsed && <p className="text-aux px-3 mb-1">Módulos</p>}
              <AltheaNav
                items={moduleEntries}
                activeId={pathname}
                variant="sidebar"
                hideLabels={collapsed}
                renderLink={renderNavLink}
                className="flex flex-col gap-1.5"
              />
            </div>
          </div>
          <div className="pt-4 border-t border-outline-variant/40">
            <button
              onClick={toggle}
              aria-label={collapsed ? 'Expandir menú' : 'Contraer menú'}
              className="tpress w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-colors font-medium min-h-[44px]"
            >
              <SemanticIcon name="menu" size={18} className="text-[18px]" />
              {!collapsed && (
                <span className="font-label-md text-label-md tracking-wide">Contraer</span>
              )}
            </button>
          </div>
        </div>

        <div className="lg:hidden flex flex-col justify-between w-16 py-5 px-2 items-center">
          <div className="flex flex-col gap-2 w-full items-center">
            <AltheaNav
              items={primaryEntries}
              activeId={pathname}
              variant="sidebar"
              renderLink={renderNavLink}
              className="flex flex-col gap-1.5 w-full items-center"
            />
            <div className="my-1 h-px w-8 bg-outline-variant/50" aria-hidden="true" />
            <AltheaNav
              items={moduleEntries.slice(0, 4)}
              activeId={pathname}
              variant="sidebar"
              renderLink={renderNavLink}
              className="flex flex-col gap-1.5 w-full items-center"
            />
          </div>
        </div>
      </aside>

      <div
        className="app-mobile-nav md:hidden fixed bottom-0 left-0 right-0 z-50 min-h-16 bg-surface/90 backdrop-blur-xl border-t border-primary/20 py-1.5 px-2 shadow-al-md pb-safe"
        ref={navRef}
      >
        <div className="w-full">
          <AltheaNav
            items={mobileEntries}
            activeId={pathname}
            variant="bar"
            renderLink={renderNavLink}
          />
        </div>
      </div>
    </>
  );
}
