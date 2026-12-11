import {
  AltheaBadge,
  AltheaButton,
  AltheaEmpty,
  AltheaPanel,
  AltheaSelect,
} from '@/components/althea';
import { AltheaTimePicker } from '@/components/althea/AltheaTimePicker';
import BrandIcon from '@/components/brand/BrandIcon';
import {
  IconBody,
  IconClipboard,
  IconDumbbell,
  IconFire,
  IconHeart,
  IconLightning,
  IconShield,
  IconSleep,
  IconTarget,
  IconUser,
  IconUtensils,
  IconWater,
} from '@/components/brand/FitnessIcons';
import InstallAppButton from '@/components/install/InstallAppButton';
import { DataOwnership } from '@/components/profile/DataOwnership';
import { LogoutSyncBlockedModal } from '@/components/sync/LogoutSyncBlockedModal';
import { SyncStatusCard } from '@/components/sync/SyncStatusCard';
import {
  toggleGroupExcluded,
  TRADITIONAL_GROUPS,
  traditionalItems,
  type TraditionalGroupId,
  type TraditionalItem,
} from '@/data/traditionalCatalog';
import { TOGGLEABLE_SECTIONS, useVisibleSections } from '@/hooks/useVisibleSections';
import { resolveCoachTone } from '@/services/ai/coachPersonality';
import type { TrainingMethodId } from '@/services/ai/trainingMethods';
import { getMethod } from '@/services/ai/trainingMethodsDB';
import * as Gym from '@/services/exerciseGym';
import {
  loadConfigs,
  permissionStatus,
  requestPermission,
  saveConfigs,
  type NotifConfig,
  type NotifKind,
} from '@/services/notifications/scheduler';
import { getCanonicalMethodId } from '@/services/planning/cycleVersions';
import { db } from '@/services/storage/db';
import type { LogoutSyncResult } from '@/services/sync/protectedLogout';
import {
  applyAppearance,
  getTextScale,
  getTheme,
  setAppearance as saveAppearance,
} from '@/utils/appearance';
import { todayKey } from '@/utils/dates';
import { prettyExId } from '@/utils/format';
import { resolveAvailableDays, resolveExperienceLevel } from '@/utils/profilePreferences';
import { normalizeSex } from '@/utils/sex';
import { ChevronDown, ChevronUp, Minus, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { v4 as uuid } from 'uuid';
import SemanticIcon from '../components/ui/SemanticIcon';

const PROFILE_EQUIPMENT_PRESETS: { id: string; label: string; equipment: string[] }[] = [
  {
    id: 'gym-full',
    label: 'Gimnasio completo',
    equipment: ['barra', 'mancuernas', 'maquina', 'polea', 'peso_corporal', 'banda', 'kettlebell'],
  },
  {
    id: 'gym-limited',
    label: 'Gimnasio limitado',
    equipment: ['mancuernas', 'maquina', 'peso_corporal'],
  },
  { id: 'machines', label: 'Solo máquinas', equipment: ['maquina', 'polea'] },
  {
    id: 'no-machines',
    label: 'Sin máquinas',
    equipment: ['barra', 'mancuernas', 'peso_corporal', 'banda', 'kettlebell'],
  },
  {
    id: 'home',
    label: 'Entreno en casa',
    equipment: ['mancuernas', 'peso_corporal', 'banda', 'kettlebell'],
  },
  { id: 'bodyweight', label: 'Solo peso corporal', equipment: ['peso_corporal'] },
  {
    id: 'crossfit-box',
    label: 'Box de CrossFit',
    equipment: ['barra', 'mancuernas', 'peso_corporal', 'banda', 'kettlebell'],
  },
];

const GOAL_MAP: Record<string, { label: string; icon: React.ReactNode; color: string }> = {
  hypertrophy: {
    label: 'Hipertrofia',
    icon: <IconDumbbell className="w-5 h-5" />,
    color: 'bg-primary-container/30 border-primary/40 text-primary',
  },
  strength: {
    label: 'Fuerza',
    icon: <IconFire className="w-5 h-5" />,
    color: 'bg-secondary-container/30 border-secondary/40 text-secondary',
  },
  fat_loss: {
    label: 'Pérdida de grasa',
    icon: <IconLightning className="w-5 h-5" />,
    color: 'bg-tertiary-container/30 border-tertiary/40 text-tertiary',
  },
  mobility: {
    label: 'Movilidad',
    icon: <IconBody className="w-5 h-5" />,
    color: 'bg-surface-container-high/70 border-outline-variant text-on-surface-variant',
  },
  general_health: {
    label: 'Salud general',
    icon: <IconHeart className="w-5 h-5" />,
    color: 'bg-error-container/30 border-error/40 text-error',
  },
};

const NOTIF_TYPES: { kind: NotifKind | 'custom'; label: string; icon: React.ReactNode }[] = [
  { kind: 'entrenamiento', label: 'Entrenamiento', icon: <IconDumbbell className="w-5 h-5" /> },
  { kind: 'agua', label: 'Hidratación', icon: <IconWater className="w-5 h-5" /> },
  { kind: 'proteina', label: 'Nutrición', icon: <IconUtensils className="w-5 h-5" /> },
  { kind: 'recuperacion', label: 'Recuperación', icon: <IconSleep className="w-5 h-5" /> },
  { kind: 'cuestionario', label: 'Check-in', icon: <IconClipboard className="w-5 h-5" /> },
  { kind: 'comoEstas', label: '¿Cómo estás?', icon: <IconHeart className="w-5 h-5" /> },
  { kind: 'coach', label: 'Coach', icon: <IconLightning className="w-5 h-5" /> },
  { kind: 'custom', label: 'Personalizada', icon: <IconTarget className="w-5 h-5" /> },
];

function getInitials(name: string) {
  return (
    name
      .split(' ')
      .map(w => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 2) || '?'
  );
}

const COACH_TONES: { id: string; label: string; desc: string }[] = [
  {
    id: 'ABUELITOS',
    label: 'Profesional',
    desc: 'Técnico, equilibrado y basado en criterios científicos',
  },
  {
    id: 'PADELERO',
    label: 'Motivacional',
    desc: 'Acompaña, refuerza la constancia y reconoce avances',
  },
  {
    id: 'ARNOLD',
    label: 'Exigente',
    desc: 'Directo, disciplinado y orientado al cumplimiento del plan',
  },
  {
    id: 'PSYCHO',
    label: 'Extremo',
    desc: 'Muy intenso en el tono, sin anular límites de seguridad',
  },
];

const COACH_LEVELS = [1, 2, 3, 4, 5];

const BIBLIO_MUSCLES = [
  { value: '__all__', label: 'Todos los grupos' },
  ...TRADITIONAL_GROUPS.map(g => ({ value: g.id, label: g.label })),
];

/* ─── Sección colapsable ─── */
function Section({
  title,
  icon,
  children,
  defaultOpen = false,
}: {
  title: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-xl bg-surface-container-low/80 backdrop-blur-sm border border-outline-variant/50 overflow-hidden">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between p-4 hover:bg-surface-container-high/30 transition-colors"
      >
        <div className="flex items-center gap-2.5">
          {icon && <span className="text-primary">{icon}</span>}
          <span className="font-body-md text-[15px] font-medium">{title}</span>
        </div>
        {open ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
      </button>
      {open && <div className="px-4 pb-4 border-t border-outline-variant/30">{children}</div>}
    </div>
  );
}

/* ─── Modal de hora ─── */
function TimePickerModal({
  value,
  onChange,
  onClose,
}: {
  value: string;
  onChange: (v: string) => void;
  onClose: () => void;
}) {
  const [h, setH] = useState(() => {
    const [hh = '08'] = value.split(':');
    return hh;
  });
  const [m, setM] = useState(() => {
    const [, mm = '00'] = value.split(':');
    return mm;
  });
  return (
    <div className="fixed inset-0 flex items-center justify-center z-50 p-4 althea-modal">
      <button
        type="button"
        aria-label="Cerrar selector de hora"
        className="absolute inset-0 w-full h-full bg-black/60"
        onClick={onClose}
      />
      <div className="relative bg-surface-container/95 backdrop-blur-md border border-outline-variant rounded-2xl w-full max-w-xs p-5 space-y-4">
        <h3 className="font-headline-lg text-base font-semibold text-on-surface text-center">
          Seleccionar hora
        </h3>
        <div className="althea-time-picker__fields">
          <div className="althea-time-stepper">
            <span>Hora</span>
            <button
              type="button"
              aria-label="Aumentar hora"
              onClick={() => setH(v => String((Number(v) + 1) % 24).padStart(2, '0'))}
            >
              <Plus size={18} />
            </button>
            <strong>{h}</strong>
            <button
              type="button"
              aria-label="Disminuir hora"
              onClick={() => setH(v => String((Number(v) + 23) % 24).padStart(2, '0'))}
            >
              <Minus size={18} />
            </button>
          </div>
          <span>:</span>
          <div className="althea-time-stepper">
            <span>Minutos</span>
            <button
              type="button"
              aria-label="Aumentar minutos"
              onClick={() => setM(v => String((Number(v) + 15) % 60).padStart(2, '0'))}
            >
              <Plus size={18} />
            </button>
            <strong>{m}</strong>
            <button
              type="button"
              aria-label="Disminuir minutos"
              onClick={() => setM(v => String((Number(v) + 45) % 60).padStart(2, '0'))}
            >
              <Minus size={18} />
            </button>
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={onClose}
            className="flex-1 py-2.5 min-h-[48px] rounded-lg bg-surface-container-high border border-outline-variant font-label-caps text-[10px] uppercase text-on-surface-variant"
          >
            Cancelar
          </button>
          <button
            onClick={() => {
              onChange(`${h}:${m}`);
              onClose();
            }}
            className="flex-1 py-2.5 min-h-[48px] rounded-lg bg-primary text-on-primary font-label-caps text-[10px] uppercase font-bold"
          >
            Guardar
          </button>
        </div>
      </div>
    </div>
  );
}

/* ─── Modal crear notificación ─── */
function AddNotifModal({
  onAdd,
  onClose,
}: {
  onAdd: (cfg: NotifConfig) => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState<'type' | 'time'>('type');
  const [kind, setKind] = useState<NotifKind | 'custom'>('entrenamiento');
  const [customTitle, setCustomTitle] = useState('');
  const [time, setTime] = useState('08:00');

  const handleAdd = () => {
    const title =
      kind === 'custom'
        ? customTitle.trim()
        : NOTIF_TYPES.find(t => t.kind === kind)?.label || 'Recordatorio';
    if (!title) {
      return;
    }
    onAdd({
      id: `custom_${Date.now()}`,
      kind: kind as NotifKind,
      title,
      enabled: true,
      times: [time],
      days: [true, true, true, true, true, false, false],
    });
    onClose();
  };

  if (step === 'time') {
    return (
      <div className="fixed inset-0 flex items-center justify-center z-50 p-4 althea-modal">
        <button
          type="button"
          aria-label="Cerrar"
          className="absolute inset-0 w-full h-full bg-black/60"
          onClick={onClose}
        />
        <div className="relative bg-surface-container/95 backdrop-blur-md border border-outline-variant rounded-2xl w-full max-w-xs p-5 space-y-4">
          <h3 className="font-headline-lg text-base font-semibold text-on-surface">¿A qué hora?</h3>
          <TimePickerModal value={time} onChange={setTime} onClose={() => {}} />
          <div className="flex gap-2 mt-2">
            <button
              onClick={() => setStep('type')}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 min-h-[48px] rounded-lg bg-surface-container-high border border-outline-variant font-label-caps text-[10px] uppercase text-on-surface-variant"
            >
              <SemanticIcon name="chevron_left" size={16} ariaHidden />
              Atrás
            </button>
            <button
              onClick={handleAdd}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 min-h-[48px] rounded-lg bg-primary text-on-primary font-label-caps text-[10px] uppercase font-bold"
            >
              <SemanticIcon name="add" size={16} ariaHidden />
              Agregar
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 flex items-center justify-center z-50 p-4 althea-modal">
      <button
        type="button"
        aria-label="Cerrar"
        className="absolute inset-0 w-full h-full bg-black/60"
        onClick={onClose}
      />
      <div className="relative bg-surface-container/95 backdrop-blur-md border border-outline-variant rounded-2xl w-full max-w-xs p-5 space-y-4">
        <h3 className="font-headline-lg text-base font-semibold text-on-surface">
          Nueva notificación
        </h3>
        <div className="space-y-2">
          {NOTIF_TYPES.map(t => (
            <button
              key={t.kind}
              onClick={() => setKind(t.kind)}
              aria-pressed={kind === t.kind}
              className={`w-full flex items-center gap-3 p-3 rounded-xl border transition ${kind === t.kind ? 'bg-surface-container-high border-primary/50' : 'bg-surface-container/50 border-outline-variant/50 hover:border-outline-variant'}`}
            >
              <span className="text-primary">{t.icon}</span>
              <span className="font-body-md text-[15px] text-on-surface">{t.label}</span>
            </button>
          ))}
        </div>
        {kind === 'custom' && (
          <input
            value={customTitle}
            onChange={e => setCustomTitle(e.target.value)}
            placeholder="¿Qué quieres recordar?"
            className="w-full bg-surface-container-high/50 border border-outline-variant rounded-xl p-3 font-body-md text-[15px] text-on-surface"
          />
        )}
        <button
          onClick={() => setStep('time')}
          className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 min-h-[48px] rounded-lg bg-primary text-on-primary font-label-caps text-[10px] uppercase font-bold"
        >
          <SemanticIcon name="chevron_right" size={16} ariaHidden />
          Siguiente
        </button>
      </div>
    </div>
  );
}

/* ─── Main Perfil ─── */
export default function Perfil() {
  const [profile, setProfile] = useState<any>(null);
  // R2: distingue "cargando" (null + !loaded) de "no existe" (null + loaded).
  // Sin este flag un guardado temprano crearía un perfil nuevo con defaults
  // por encima del existente que todavía se estaba cargando.
  const [profileLoaded, setProfileLoaded] = useState(false);
  // Fuente canónica del método del ciclo (FASE 1M-B): versión activa de
  // db.cycleVersions. profile.cycle queda SÓLO como fallback legacy.
  const [canonicalMethodId, setCanonicalMethodId] = useState<TrainingMethodId | undefined>(
    undefined
  );
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    name: '',
    age: '',
    sex: '',
    heightCm: '',
    weightKg: '',
    targetWeightKg: '',
    bodyFatPct: '',
    muscleMassKg: '',
    activityLevel: 'moderado',
    restrictions: '',
    allergies: '',
    dislikedFoods: '',
  });
  const [notifCfgs, setNotifCfgs] = useState<NotifConfig[]>([]);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unknown'>('unknown');
  // DEAD-007: la activación de push existía en messaging.ts sin ningún control
  // en la interfaz. enablePush() valida Firebase, soporte del navegador, permiso
  // y VAPID por pasos, y falla con un mensaje accionable en cada caso.
  const [pushState, setPushState] = useState<'idle' | 'working' | 'done'>('idle');
  const [pushError, setPushError] = useState<string | null>(null);
  const [showAddNotif, setShowAddNotif] = useState(false);
  const [editTimeId, setEditTimeId] = useState<string | null>(null);
  const [editTimeIdx, setEditTimeIdx] = useState<number>(0);
  const [theme, setTheme] = useState(getTheme);
  const [textScale, setTextScale] = useState(getTextScale);
  const [showLogout, setShowLogout] = useState(false);
  // Prioridad 0-D: cierre protegido. null = no bloqueado; objeto = modal fullscreen.
  const [logoutBlocked, setLogoutBlocked] = useState<LogoutSyncResult | null>(null);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [email, setEmail] = useState<string | null>(null);
  const [firebaseReady, setFirebaseReady] = useState(false);
  const [coachTone, setCoachTone] = useState('');
  const [coachLevel, setCoachLevel] = useState(3);
  const [trainPrefs, setTrainPrefs] = useState({
    duration: 60,
    time: '18:00',
    level: 'intermediate',
    modality: 'gym',
    availability: '',
    equipment: [] as string[],
    availableDays: [] as number[],
  });
  const [trainPrefsSaved, setTrainPrefsSaved] = useState(false);
  const [excluded, setExcluded] = useState<string[]>([]);
  const { isVisible: isSectionVisible, toggle: toggleSection } = useVisibleSections();
  const [showBiblio, setShowBiblio] = useState(false);
  const [biblioMuscle, setBiblioMuscle] = useState('__all__');
  const [biblioItems, setBiblioItems] = useState<TraditionalItem[]>([]);
  const [biblioLoading, setBiblioLoading] = useState(false);

  useEffect(() => {
    db.userProfile
      .get('me')
      .then(p => {
        if (p) {
          setProfile(p);
          // Fuente canónica del método del ciclo (FASE 1M-B). Si no hay versión
          // activa devuelve el snapshot legacy profile.cycle.methodId.
          getCanonicalMethodId(p)
            .then(setCanonicalMethodId)
            .catch(() => {
              /* fallback legacy */
            });
          setCoachTone(p.coachTone || '');
          setCoachLevel(p.coachLevel || 3);
          setTrainPrefs({
            duration: Number(p.sessionDurationMin) || 60,
            time: p.trainingTime || p.schedule?.preferredTime || '18:00',
            level: resolveExperienceLevel(p),
            modality:
              p.trainingModality === 'crossfit'
                ? 'crossfit'
                : p.trainingModality === 'both'
                  ? 'both'
                  : 'gym',
            availability: p.availabilityNotes || '',
            equipment: Array.isArray(p.equipment) ? p.equipment : [],
            availableDays: resolveAvailableDays(p),
          });
          setExcluded(p.excludedExercises || []);
          setForm({
            name: p.displayName || '',
            age: String(p.age || ''),
            // Vacío sigue significando "sin definir". Un valor legacy del
            // onboarding ('masculino'…) se normaliza al código canónico.
            sex: p.sex ? normalizeSex(p.sex) : '',
            heightCm: String(p.heightCm || ''),
            weightKg: String(p.weightKg || ''),
            targetWeightKg: String(p.targetWeightKg || ''),
            bodyFatPct: String(p.bodyFatPct || ''),
            muscleMassKg: String(p.muscleMassKg || ''),
            activityLevel: p.activityLevel || 'moderado',
            restrictions: (p.nutritionPrefs?.restrictions || []).join(', '),
            allergies: (p.nutritionPrefs?.allergies || []).join(', '),
            dislikedFoods: (p.nutritionPrefs?.dislikedFoods || []).join(', '),
          });
        }
      })
      .catch(() => {
        /* perfil ilegible: queda como inexistente ya cargado */
      })
      .finally(() => setProfileLoaded(true));
    loadConfigs()
      .then(setNotifCfgs)
      .catch(() => {});
    permissionStatus()
      .then(setNotifPerm)
      .catch(() => setNotifPerm('unknown'));

    import('@/services/firebase/config')
      .then(({ isFirebaseConfigured }) => {
        const ready = isFirebaseConfigured();
        setFirebaseReady(ready);
        if (ready) {
          void import('@/services/firebase/auth')
            .then(({ onUser }) => {
              onUser(u => setEmail(u?.email || null));
            })
            .catch(() => {});
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!showBiblio) {
      return;
    }
    setBiblioLoading(true);
    // Síntesis: solo ejercicios tradicionales (sin variantes del catálogo).
    // Todos los grupos de una vez; el filtro se aplica al render.
    const cacheKey = 'trad:all';
    const cached = Gym.cacheGet(cacheKey) as TraditionalItem[] | null;
    if (cached) {
      setBiblioItems(cached);
      setBiblioLoading(false);
      return;
    }
    Gym.fetchAll()
      .then(r => {
        const list = traditionalItems(r.exercises || []);
        setBiblioItems(list);
        Gym.cacheSet(cacheKey, list);
        setBiblioLoading(false);
      })
      .catch(() => {
        setBiblioItems([]);
        setBiblioLoading(false);
      });
  }, [showBiblio]);

  const saveProfile = async () => {
    // R2: mientras el perfil no terminó de cargar no se guarda nada — un put
    // con base = profile ?? default pisaría el perfil existente con defaults.
    // profileLoaded && !profile sí es creación legítima (usuario sin perfil).
    if (!profileLoaded) {
      return;
    }
    const data: any = {
      displayName: form.name || undefined,
      age: Number(form.age) || undefined,
      sex: form.sex || undefined,
      heightCm: Number(form.heightCm) || undefined,
      weightKg: Number(form.weightKg) || undefined,
      targetWeightKg: Number(form.targetWeightKg) || undefined,
      bodyFatPct: Number(form.bodyFatPct) || undefined,
      muscleMassKg: Number(form.muscleMassKg) || undefined,
      activityLevel: form.activityLevel,
      // FASE 2 S4 — las restricciones alimentarias van SOLO en nutritionPrefs
      // (fuente canónica). Antes se escribían también en profile.restrictions,
      // que es el campo de ENTRENAMIENTO del onboarding: esa escritura
      // duplicada mezclaba ambos dominios y hacía que los lectores de IA
      // tomaran una restricción dietética como si fuera de equipamiento.
      // profile.restrictions conserva sus datos de entrenamiento previos
      // porque el put sigue extendiendo el perfil existente.
      nutritionPrefs: {
        restrictions: form.restrictions
          ? form.restrictions
              .split(',')
              .map(s => s.trim())
              .filter(Boolean)
          : [],
        allergies: form.allergies
          ? form.allergies
              .split(',')
              .map(s => s.trim())
              .filter(Boolean)
          : [],
        dislikedFoods: form.dislikedFoods
          ? form.dislikedFoods
              .split(',')
              .map(s => s.trim())
              .filter(Boolean)
          : [],
      },
    };
    const base = profile ?? { id: 'me', onboardingDone: true, createdAt: new Date().toISOString() };
    await db.userProfile.put({ ...base, ...data, updatedAt: new Date().toISOString() });
    setProfile({ ...base, ...data });
    const today = todayKey();
    // Solo registra una medición si hay datos reales: sin ellos se insertaría
    // una fila vacía por cada guardado, contaminando el histórico de Progreso.
    if (data.weightKg || data.bodyFatPct || data.muscleMassKg) {
      await db.table('bodyMeasurements').put({
        id: uuid(),
        localDate: today,
        weightKg: data.weightKg,
        heightCm: data.heightCm,
        bodyFatPct: data.bodyFatPct,
        muscleMassKg: data.muscleMassKg,
        createdAt: new Date().toISOString(),
      });
    }
    setEditing(false);
  };

  const updateGoal = async (goal: string) => {
    if (!profile) {
      return;
    }
    await db.userProfile.put({
      ...profile,
      trainingGoal: goal,
      updatedAt: new Date().toISOString(),
    });
    setProfile({ ...profile, trainingGoal: goal });
  };

  const saveTrainingPrefs = async () => {
    if (!profile) {
      return;
    }
    const duration = Math.max(20, Math.min(180, Number(trainPrefs.duration) || 60));
    const patch: any = {
      sessionDurationMin: duration,
      trainingTime: trainPrefs.time,
      experienceLevel: trainPrefs.level,
      level:
        trainPrefs.level === 'beginner'
          ? 'principiante'
          : trainPrefs.level === 'advanced'
            ? 'avanzado'
            : 'intermedio',
      trainingModality: trainPrefs.modality,
      equipment: trainPrefs.equipment,
      availableDays: trainPrefs.availableDays,
      availableDaysVersion: 2,
      availabilityNotes: trainPrefs.availability,
      schedule: {
        ...(profile.schedule || {}),
        availableDays: trainPrefs.availableDays,
        preferredTime: trainPrefs.time,
        sessionTimeAvailable: duration,
      },
    };
    await db.userProfile.put({ ...profile, ...patch, updatedAt: new Date().toISOString() });
    setProfile({ ...profile, ...patch });
    // Notifica a la nav (y otras vistas) para que refresquen la modalidad guardada.
    window.dispatchEvent(new CustomEvent('althea:modality-changed'));
    setTrainPrefsSaved(true);
    setTimeout(() => setTrainPrefsSaved(false), 1800);
  };

  const saveCoachTone = async (tone: string) => {
    if (!profile) {
      return;
    }
    await db.userProfile.put({ ...profile, coachTone: tone, updatedAt: new Date().toISOString() });
    setProfile({ ...profile, coachTone: tone });
    setCoachTone(tone);
  };

  const saveCoachLevel = async (level: number) => {
    if (!profile) {
      return;
    }
    await db.userProfile.put({
      ...profile,
      coachLevel: level,
      updatedAt: new Date().toISOString(),
    });
    setProfile({ ...profile, coachLevel: level });
    setCoachLevel(level);
  };

  const persistExcluded = async (nx: string[]) => {
    if (!profile) {
      return;
    }
    await db.userProfile.put({
      ...profile,
      excludedExercises: nx,
      updatedAt: new Date().toISOString(),
    });
    setProfile({ ...profile, excludedExercises: nx });
    setExcluded(nx);
  };

  const toggleExcluded = (id: string) =>
    persistExcluded(excluded.includes(id) ? excluded.filter(x => x !== id) : [...excluded, id]);

  const toggleExcludedGroup = (g: TraditionalGroupId) =>
    persistExcluded(toggleGroupExcluded(biblioItems, g, excluded));

  const persistNotifs = (nx: NotifConfig[]) => {
    setNotifCfgs(nx);
    saveConfigs(nx).catch(() => {});
  };

  const toggleNotif = (id: string) => {
    const nx = notifCfgs.map(c => (c.id === id ? { ...c, enabled: !c.enabled } : c));
    persistNotifs(nx);
  };

  const addNotif = (cfg: NotifConfig) => {
    const nx = [...notifCfgs, cfg];
    persistNotifs(nx);
  };

  const removeNotif = (id: string) => {
    const nx = notifCfgs.filter(c => c.id !== id);
    persistNotifs(nx);
  };

  const updateTime = (id: string, oldTime: string, newTime: string) => {
    const nx = notifCfgs.map(c => {
      if (c.id !== id) {
        return c;
      }
      const times = c.times
        .map(t => (t === oldTime ? newTime : t))
        .sort((a, b) => a.localeCompare(b));
      return { ...c, times };
    });
    persistNotifs(nx);
  };

  const removeTime = (id: string, time: string) => {
    const nx = notifCfgs.map(c =>
      c.id === id ? { ...c, times: c.times.filter(t => t !== time) } : c
    );
    persistNotifs(nx);
  };

  const handleLogout = async () => {
    // Prioridad 0-D: `firebaseReady === false` NO puede conservar comportamiento
    // previo. Sin nube no se puede verificar protección → bloqueo explícito.
    const finishLogout = async () => {
      try {
        const { signOut } = await import('@/services/firebase/auth');
        await signOut(); // no traga errores: si lanza, no afirmar cierre
      } catch (e) {
        setLogoutBlocked({
          ok: false,
          online: typeof navigator === 'undefined' ? true : navigator.onLine,
          pending: -1,
          failedOps: 0,
          uploadFailed: 0,
          downloadFailed: 0,
          reason: 'sync_error',
          message:
            'No se pudo cerrar la sesión en Firebase. ' + (e instanceof Error ? e.message : ''),
        });
        return;
      }
      // Confirmar el cierre antes de redirigir.
      try {
        const { currentUser } = await import('@/services/firebase/auth');
        if (currentUser() !== null) {
          setLogoutBlocked({
            ok: false,
            online: typeof navigator === 'undefined' ? true : navigator.onLine,
            pending: -1,
            failedOps: 0,
            uploadFailed: 0,
            downloadFailed: 0,
            reason: 'sync_error',
            message: 'Firebase no confirmó el cierre de sesión.',
          });
          return;
        }
      } catch {
        /* noop */
      }
      setEmail(null);
      setShowLogout(false);
      setLogoutBlocked(null);
      window.location.href = '/login';
    };

    if (!firebaseReady) {
      setLogoutBlocked({
        ok: false,
        online: typeof navigator === 'undefined' ? true : navigator.onLine,
        pending: -1,
        failedOps: 0,
        uploadFailed: 0,
        downloadFailed: 0,
        reason: 'not_configured',
        message: 'Firebase no está configurado; no se puede verificar el respaldo.',
      });
      return;
    }

    let uid: string | null = null;
    try {
      const { currentUser } = await import('@/services/firebase/auth');
      uid = currentUser()?.uid ?? null;
    } catch {
      /* noop */
    }
    if (!uid) {
      await finishLogout(); // no hay sesión Firebase que proteger ni cerrar
      return;
    }

    // Prioridad 0-D: sincronizar + verificar ANTES de cerrar. signOut SOLO si ok.
    setLogoutBusy(true);
    try {
      const { syncBeforeLogout } = await import('@/services/sync/protectedLogout');
      const result = await syncBeforeLogout(uid);
      if (!result.ok) {
        setLogoutBlocked(result); // bloquear; no signOut; no perder datos
        return;
      }
      await finishLogout();
    } catch (e) {
      setLogoutBlocked({
        ok: false,
        online: typeof navigator === 'undefined' ? true : navigator.onLine,
        pending: -1,
        failedOps: 0,
        uploadFailed: 0,
        downloadFailed: 0,
        reason: 'sync_error',
        message: e instanceof Error ? e.message : 'error de sincronización',
      });
    } finally {
      setLogoutBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirm !== 'ELIMINAR') {
      return;
    } // confirmación explícita
    setDeleteError('');
    // P0-F FAIL CLOSED: no existe backend administrativo (Cloud Functions +
    // Firebase Admin SDK) verificado. NO se ejecuta deleteAllUserCloudData,
    // NO deleteUser, NO se borra local, NO se crea tombstone. Cuenta intacta.
    const msg =
      'La eliminación permanente todavía no está disponible: requiere un backend ' +
      'administrativo seguro (reautenticación interactiva + operación remota ' +
      'durable + Firebase Admin SDK). No se ha borrado nada; tu cuenta y tus datos siguen intactos.';
    setDeleteError(msg);
    return;
  };
  const goal = profile?.trainingGoal ? GOAL_MAP[profile.trainingGoal] : undefined;
  // Canónico-primero (FASE 1M-B): la versión activa de db.cycleVersions manda;
  // el snapshot legacy profile.cycle sólo rellena cuando no hay versión.
  const cycleMethodId =
    canonicalMethodId ?? (profile?.cycle?.methodId as TrainingMethodId | undefined);
  const cycleMethod = cycleMethodId ? getMethod(cycleMethodId) : null;
  const derivedTone = resolveCoachTone({
    coachTone,
    coachIntensity: profile?.coachIntensity,
    methodId: cycleMethodId,
  });

  return (
    <div className="min-h-screen bg-transparent pb-24 sm:px-5 lg:px-8 xl:px-6 2xl:px-8 w-full mx-auto pt-2 md:py-6 space-y-6">
      {/* ═══ HEADER ═══ */}
      <AltheaPanel className="relative overflow-hidden">
        <div className="absolute -right-16 -top-16 w-48 h-48 bg-accent/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 flex items-center gap-4">
          <div className="w-16 h-16 rounded-full bg-accent/10 border-2 border-accent/30 flex items-center justify-center shrink-0">
            <span className="font-headline-lg text-xl text-accent font-bold">
              {getInitials(form.name || 'A')}
            </span>
          </div>
          <div className="flex-1 min-w-0">
            <h1 className="font-headline-lg text-lg text-on-surface font-semibold truncate">
              {form.name || 'Atleta'}
            </h1>
            {goal && (
              <div
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border mt-1 text-xs font-medium ${goal.color}`}
              >
                <span aria-hidden="true">{goal.icon}</span> {goal.label}
              </div>
            )}
          </div>
        </div>
        {/* Métricas (peso/altura): viven en Datos personales; el IMC, en
            Nutrición — no se repiten en el encabezado. */}
      </AltheaPanel>

      {/* ═══ DATOS PERSONALES ═══ */}
      <Section title="Datos personales" icon={<IconUser className="w-5 h-5" />} defaultOpen={false}>
        {editing ? (
          <div className="space-y-3 pt-3">
            <div className="grid grid-cols-2 gap-2">
              <label className="font-label-caps text-[12px] uppercase text-outline tracking-widest font-bold text-on-surface">
                Nombre
                <input
                  value={form.name}
                  onChange={e => setForm({ ...form, name: e.target.value })}
                  className="w-full mt-1 bg-surface-container-high/50 border border-outline-variant rounded-lg p-3 font-body-md text-base text-on-surface"
                />
              </label>
              <label className="font-label-caps text-[12px] uppercase text-outline tracking-widest font-bold text-on-surface">
                Edad
                <input
                  value={form.age}
                  onChange={e => setForm({ ...form, age: e.target.value })}
                  type="number"
                  className="w-full mt-1 bg-surface-container-high/50 border border-outline-variant rounded-lg p-3 font-body-md text-base text-on-surface"
                />
              </label>
              <label className="font-label-caps text-[12px] uppercase text-outline tracking-widest font-bold text-on-surface">
                Sexo
                <select
                  value={form.sex}
                  onChange={e => setForm({ ...form, sex: e.target.value })}
                  className="w-full mt-1 bg-surface-container-high/50 border border-outline-variant rounded-lg p-3 font-body-md text-base text-on-surface"
                >
                  <option value="">—</option>
                  <option value="M">M</option>
                  <option value="F">F</option>
                  <option value="X">X</option>
                </select>
              </label>
              <label className="font-label-caps text-[12px] uppercase text-outline tracking-widest font-bold text-on-surface">
                Actividad
                <select
                  value={form.activityLevel}
                  onChange={e => setForm({ ...form, activityLevel: e.target.value })}
                  className="w-full mt-1 bg-surface-container-high/50 border border-outline-variant rounded-lg p-3 font-body-md text-base text-on-surface"
                >
                  <option value="sedentario">Sedentario</option>
                  <option value="poco_activo">Poco activo</option>
                  <option value="moderado">Moderado</option>
                  <option value="muy_activo">Muy activo</option>
                  <option value="extremadamente_activo">Extremadamente activo</option>
                </select>
              </label>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <label className="font-label-caps text-[12px] uppercase text-outline tracking-widest font-bold text-on-surface">
                Peso kg
                <input
                  value={form.weightKg}
                  onChange={e => setForm({ ...form, weightKg: e.target.value })}
                  type="number"
                  step={0.1}
                  className="w-full mt-1 bg-surface-container-high/50 border border-outline-variant rounded-lg p-3 font-body-md text-base text-on-surface"
                />
              </label>
              <label className="font-label-caps text-[12px] uppercase text-outline tracking-widest font-bold text-on-surface">
                Altura cm
                <input
                  value={form.heightCm}
                  onChange={e => setForm({ ...form, heightCm: e.target.value })}
                  type="number"
                  className="w-full mt-1 bg-surface-container-high/50 border border-outline-variant rounded-lg p-3 font-body-md text-base text-on-surface"
                />
              </label>
              <label className="font-label-caps text-[12px] uppercase text-outline tracking-widest font-bold text-on-surface">
                Peso obj.
                <input
                  value={form.targetWeightKg}
                  onChange={e => setForm({ ...form, targetWeightKg: e.target.value })}
                  type="number"
                  step={0.1}
                  className="w-full mt-1 bg-surface-container-high/50 border border-outline-variant rounded-lg p-3 font-body-md text-base text-on-surface"
                />
              </label>
            </div>
            {/* Grasa % y Músculo kg se ocultan de la UI: siguen en form y en el perfil,
                y el guardado los conserva intactos (sin pedirlos de nuevo). */}
            <label className="font-label-caps text-[12px] uppercase text-outline tracking-wider font-bold text-on-surface">
              Restricciones alimentarias
              <input
                value={form.restrictions}
                onChange={e => setForm({ ...form, restrictions: e.target.value })}
                placeholder="Ej: vegetariano, sin lactosa"
                className="w-full mt-1 bg-surface-container-high/50 border border-outline-variant rounded-lg p-3 font-body-md text-[15px] text-on-surface"
              />
            </label>
            <label className="font-label-caps text-[12px] uppercase text-outline tracking-wider font-bold text-on-surface">
              Alergias
              <input
                value={form.allergies}
                onChange={e => setForm({ ...form, allergies: e.target.value })}
                placeholder="Ej: frutos secos"
                className="w-full mt-1 bg-surface-container-high/50 border border-outline-variant rounded-lg p-3 font-body-md text-[15px] text-on-surface"
              />
            </label>
            <div className="flex gap-2">
              <button
                onClick={() => setEditing(false)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 min-h-[48px] rounded-lg bg-surface-container-high border border-outline-variant font-label-caps text-[12px] uppercase text-on-surface-variant"
              >
                <SemanticIcon name="close" size={16} ariaHidden />
                Cancelar
              </button>
              <button
                onClick={saveProfile}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 min-h-[48px] rounded-lg bg-primary text-on-primary font-label-caps text-[12px] uppercase font-bold"
              >
                <SemanticIcon name="done" size={16} ariaHidden />
                Guardar
              </button>
            </div>
          </div>
        ) : (
          <div className="pt-3 space-y-2">
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
              {[
                ['Nombre', form.name || '—'],
                ['Edad', form.age ? `${form.age} años` : '—'],
                ['Sexo', form.sex || '—'],
                ['Peso', form.weightKg ? `${form.weightKg} kg` : '—'],
                ['Altura', form.heightCm ? `${form.heightCm} cm` : '—'],
                ['Peso obj.', form.targetWeightKg ? `${form.targetWeightKg} kg` : '—'],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between">
                  <span className="text-on-surface-variant">{k}</span>
                  <span className="text-on-surface font-medium">{v}</span>
                </div>
              ))}
            </div>
            {(form.restrictions || form.allergies) && (
              <div className="pt-2 border-t border-outline-variant/30 space-y-1 text-sm">
                {form.restrictions && (
                  <div className="flex justify-between">
                    <span className="text-on-surface-variant">Restricciones</span>
                    <span className="text-on-surface font-medium text-right max-w-[60%] truncate">
                      {form.restrictions}
                    </span>
                  </div>
                )}
                {form.allergies && (
                  <div className="flex justify-between">
                    <span className="text-on-surface-variant">Alergias</span>
                    <span className="text-on-surface font-medium text-right max-w-[60%] truncate">
                      {form.allergies}
                    </span>
                  </div>
                )}
              </div>
            )}
            <button
              onClick={() => setEditing(true)}
              disabled={!profileLoaded}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 min-h-[48px] rounded-lg bg-surface-container-high border border-outline-variant/50 font-label-caps text-[10px] uppercase text-on-surface-variant hover:border-primary/50 transition-colors mt-2 disabled:opacity-60"
            >
              <SemanticIcon name="edit_square" size={16} ariaHidden />
              {profileLoaded ? 'Editar datos' : 'Cargando…'}
            </button>
          </div>
        )}
      </Section>

      {/* ═══ OBJETIVO ═══ */}
      <Section title="Objetivo" icon={<IconTarget className="w-5 h-5" />}>
        <div className="pt-3 space-y-2">
          <div className="grid grid-cols-1 gap-2">
            {Object.entries(GOAL_MAP).map(([key, g]) => (
              <button
                key={key}
                onClick={() => updateGoal(key)}
                aria-pressed={profile?.trainingGoal === key}
                className="flex items-center gap-3 p-3 rounded-xl border bg-surface-container/50 border-outline-variant/50 hover:border-outline-variant transition"
              >
                <span aria-hidden="true">{g.icon}</span>
                <span className="font-body-md text-[15px]">{g.label}</span>
              </button>
            ))}
          </div>
          {cycleMethod && (
            <div className="mt-3 p-3 rounded-xl bg-primary-container/10 border border-primary/20">
              <div className="font-label-caps text-[9px] uppercase text-primary tracking-wider">
                Método activo
              </div>
              <div className="font-body-md text-[15px] text-on-surface font-medium mt-0.5">
                {cycleMethod.nameEs || cycleMethodId}
              </div>
            </div>
          )}
        </div>
      </Section>

      {/* ═══ PREFERENCIAS DE ENTRENAMIENTO (editables sin repetir onboarding) ═══ */}
      <Section
        title="Entrenamiento"
        icon={<IconDumbbell className="w-5 h-5" />}
        defaultOpen={false}
      >
        <div className="pt-3 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="font-label-caps text-[9px] uppercase text-outline tracking-wider">
                Duración de sesión (min)
              </span>
              <input
                type="number"
                min={20}
                max={180}
                value={trainPrefs.duration}
                onChange={e => setTrainPrefs(p => ({ ...p, duration: Number(e.target.value) }))}
                className="w-full mt-1 bg-surface-container-high/50 border border-outline-variant rounded-lg p-3 font-body-md text-base text-on-surface"
              />
            </label>
            <div className="block">
              <span className="font-label-caps text-[9px] uppercase text-outline tracking-wider">
                Horario habitual
              </span>
              <AltheaTimePicker
                value={trainPrefs.time}
                onChange={value => setTrainPrefs(p => ({ ...p, time: value }))}
                ariaLabel="Horario habitual de entrenamiento"
                className="w-full"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="font-label-caps text-[9px] uppercase text-outline tracking-wider">
                Nivel
              </span>
              <select
                value={trainPrefs.level}
                onChange={e => setTrainPrefs(p => ({ ...p, level: e.target.value }))}
                className="w-full mt-1 bg-surface-container-high/50 border border-outline-variant rounded-lg p-3 font-body-md text-base text-on-surface"
              >
                <option value="beginner">Principiante</option>
                <option value="intermediate">Intermedio</option>
                <option value="advanced">Avanzado</option>
              </select>
            </label>
            <label className="block">
              <span className="font-label-caps text-[9px] uppercase text-outline tracking-wider">
                Modalidad
              </span>
              <select
                value={trainPrefs.modality}
                onChange={e => setTrainPrefs(p => ({ ...p, modality: e.target.value }))}
                className="w-full mt-1 bg-surface-container-high/50 border border-outline-variant rounded-lg p-3 font-body-md text-base text-on-surface"
              >
                <option value="gym">Gimnasio</option>
                <option value="crossfit">CrossFit</option>
                <option value="both">Gimnasio + CrossFit</option>
              </select>
            </label>
          </div>
          <div className="space-y-2">
            <span className="font-label-caps text-[9px] uppercase text-outline tracking-wider">
              Días disponibles para entrenar
            </span>
            <div className="grid grid-cols-4 gap-2">
              {['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'].map((day, index) => (
                <button
                  key={day}
                  type="button"
                  aria-pressed={trainPrefs.availableDays.includes(index)}
                  onClick={() =>
                    setTrainPrefs(p => ({
                      ...p,
                      availableDays: p.availableDays.includes(index)
                        ? p.availableDays.filter(d => d !== index)
                        : [...p.availableDays, index].sort((a, b) => a - b),
                    }))
                  }
                  className={`min-h-[44px] rounded-lg border text-xs font-medium ${trainPrefs.availableDays.includes(index) ? 'bg-primary/20 border-primary text-primary' : 'bg-surface-container/50 border-outline-variant text-on-surface-variant'}`}
                >
                  {day}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <span className="font-label-caps text-[9px] uppercase text-outline tracking-wider">
              Tipo de espacio y equipamiento
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PROFILE_EQUIPMENT_PRESETS.map(preset => {
                const selected =
                  preset.equipment.length === trainPrefs.equipment.length &&
                  preset.equipment.every(item => trainPrefs.equipment.includes(item));
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setTrainPrefs(p => ({ ...p, equipment: [...preset.equipment] }))}
                    className={`min-h-[44px] rounded-lg border p-2 text-left text-xs font-medium ${selected ? 'bg-primary/20 border-primary text-primary' : 'bg-surface-container/50 border-outline-variant text-on-surface-variant'}`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
            <details className="rounded-lg border border-outline-variant p-3">
              <summary className="min-h-[44px] flex items-center cursor-pointer text-xs font-semibold text-on-surface">
                Personalizar equipamiento
              </summary>
              <div className="grid grid-cols-2 gap-2">
                {[
                  ['barra', 'Barra'],
                  ['mancuernas', 'Mancuernas'],
                  ['maquina', 'Máquinas'],
                  ['polea', 'Poleas'],
                  ['peso_corporal', 'Peso corporal'],
                  ['banda', 'Bandas elásticas'],
                  ['kettlebell', 'Kettlebell'],
                  ['otro', 'Otro'],
                ].map(([value, label]) => (
                  <label
                    key={value}
                    className="flex items-center gap-2 rounded-lg border border-outline-variant p-2 text-xs text-on-surface"
                  >
                    <input
                      type="checkbox"
                      checked={trainPrefs.equipment.includes(value)}
                      onChange={() =>
                        setTrainPrefs(p => ({
                          ...p,
                          equipment: p.equipment.includes(value)
                            ? p.equipment.filter(x => x !== value)
                            : [...p.equipment, value],
                        }))
                      }
                    />
                    {label}
                  </label>
                ))}
              </div>
            </details>
          </div>
          <label className="block">
            <span className="font-label-caps text-[9px] uppercase text-outline tracking-wider">
              Disponibilidad variable
            </span>
            <input
              value={trainPrefs.availability}
              onChange={e => setTrainPrefs(p => ({ ...p, availability: e.target.value }))}
              placeholder="Ej.: turnos rotativos"
              className="w-full mt-1 bg-surface-container-high/50 border border-outline-variant rounded-lg p-3 font-body-md text-[15px] text-on-surface"
            />
          </label>
          <button
            onClick={() => saveTrainingPrefs().catch(() => {})}
            disabled={!profile}
            className={`w-full min-h-[48px] rounded-lg font-semibold disabled:opacity-60 transition-all duration-200 ${
              trainPrefsSaved
                ? 'bg-primary/85 text-on-primary scale-[0.99]'
                : 'bg-primary text-on-primary'
            }`}
          >
            {trainPrefsSaved ? '✓ Guardado' : 'Guardar preferencias de entrenamiento'}
          </button>
          <p className="font-body-md text-[11px] text-on-surface-variant">
            Cambiar estos valores no modifica rutinas pasadas ni el calendario vigente: se aplica a
            la próxima rutina que generes o elijas.
          </p>
        </div>
      </Section>

      {/* ═══ PREFERENCIAS DEL COACH ═══ */}
      <Section title="Coach" icon={<IconBody className="w-5 h-5" />}>
        <div className="pt-3 space-y-4">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="font-label-caps text-[10px] uppercase text-outline tracking-wider">
                Personalidad
              </span>
              <AltheaBadge variant="primary">
                {COACH_TONES.find(t => t.id === derivedTone)?.label ?? derivedTone}
              </AltheaBadge>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {COACH_TONES.map(t => (
                <button
                  key={t.id}
                  onClick={() => saveCoachTone(t.id)}
                  aria-pressed={coachTone === t.id}
                  className="min-h-[56px] p-3 rounded-lg border bg-surface-container/50 border-outline-variant/50 hover:border-outline-variant transition text-left"
                >
                  <div className="font-body-md text-sm text-on-surface font-medium">{t.label}</div>
                  <div className="font-body-md text-[11px] text-on-surface-variant mt-0.5">
                    {t.desc}
                  </div>
                </button>
              ))}
            </div>
            <p className="font-body-md text-[11px] text-on-surface-variant mt-2">
              Define el tono del Coach en el asistente. Si no elegís, se usa el tono de tu método de
              entrenamiento.
            </p>
          </div>
          <div>
            <div className="font-label-caps text-[10px] uppercase text-outline tracking-wider mb-2">
              Exigencia del tono del Coach (legacy) · {coachLevel} de {COACH_LEVELS.length}
            </div>
            <div className="grid grid-cols-5 gap-2">
              {COACH_LEVELS.map(n => (
                <button
                  key={n}
                  onClick={() => saveCoachLevel(n)}
                  aria-label={`Exigencia ${n} de 5`}
                  aria-pressed={coachLevel === n}
                  className="h-12 rounded-lg border font-headline-md font-bold bg-surface-container/50 border-outline-variant/50 transition"
                >
                  {n}
                </button>
              ))}
            </div>
            {cycleMethod && (
              <div className="mt-3 flex items-center gap-2 p-3 rounded-xl bg-primary-container/10 border border-primary/20">
                <SemanticIcon
                  name="fitness_center"
                  size={18}
                  className="text-[18px] text-primary shrink-0"
                />
                <div className="min-w-0">
                  <div className="font-label-caps text-[9px] uppercase text-primary tracking-wider">
                    Método activo
                  </div>
                  <div className="font-body-md text-sm text-on-surface font-medium truncate">
                    {cycleMethod.nameEs || cycleMethodId}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </Section>

      {/* ═══ NOTIFICACIONES ═══ */}
      <Section title="Notificaciones" icon={<IconLightning className="w-5 h-5" />}>
        <div className="pt-3 space-y-3">
          {notifPerm !== 'granted' && (
            <button
              onClick={async () => {
                const p = await requestPermission();
                setNotifPerm(p);
              }}
              className="btn-primary w-full min-h-[48px]"
            >
              Permitir notificaciones
            </button>
          )}

          <p className="text-[11px] text-on-surface-variant">
            {typeof Notification === 'undefined'
              ? 'Plataforma sin API de notificaciones: los recordatorios solo se muestran con la app abierta.'
              : `Permiso: ${notifPerm} · Las notificaciones disparan con la app abierta; en segundo plano dependen de la plataforma.`}
          </p>

          {/* DEAD-007 — control de activación de notificaciones push. */}
          <div className="rounded-xl bg-surface-container/50 border border-outline-variant/30 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-body-md text-[15px] text-on-surface font-medium">
                Notificaciones push
              </span>
              {pushState === 'done' ? (
                <AltheaBadge variant="success">Activadas</AltheaBadge>
              ) : (
                <AltheaBadge variant="outline">Sin activar</AltheaBadge>
              )}
            </div>
            <p className="font-body-sm text-[11px] text-on-surface-variant">
              Recibir avisos aunque la app esté cerrada. Requiere cuenta de Althea y que Firebase
              esté configurado en esta instalación.
            </p>
            <button
              onClick={async () => {
                setPushError(null);
                setPushState('working');
                try {
                  const { enablePush } = await import('@/services/firebase/messaging');
                  await enablePush();
                  setPushState('done');
                } catch (e) {
                  setPushError(
                    e instanceof Error
                      ? e.message
                      : 'No se pudieron activar las notificaciones push.'
                  );
                  setPushState('idle');
                }
              }}
              disabled={pushState === 'working'}
              className="w-full py-2.5 min-h-[48px] rounded-lg border border-primary/30 text-primary font-label-caps text-[10px] uppercase font-bold disabled:opacity-50"
            >
              {pushState === 'working'
                ? 'Activando…'
                : pushState === 'done'
                  ? 'Push activado'
                  : 'Activar notificaciones push'}
            </button>
            {pushError && (
              <p role="alert" className="font-label-caps text-[10px] text-error">
                {pushError}
              </p>
            )}
          </div>

          {notifCfgs.length === 0 && (
            <p className="text-center text-on-surface-variant text-sm py-4">
              Sin notificaciones configuradas
            </p>
          )}

          {notifCfgs.map(c => (
            <div
              key={c.id}
              className="rounded-xl bg-surface-container/50 border border-outline-variant/30 p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <div className="font-body-md text-[15px] text-on-surface font-medium truncate">
                    {c.title}
                  </div>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {c.times.map(t => (
                      <span
                        key={t}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-surface-container-high border border-outline-variant/50 font-mono text-[12px] text-on-surface-variant hover:border-primary/50 transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setEditTimeId(c.id);
                            setEditTimeIdx(c.times.indexOf(t));
                          }}
                          className="focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary rounded"
                        >
                          {t}
                        </button>
                        <button
                          type="button"
                          aria-label={`Quitar ${t}`}
                          onClick={() => removeTime(c.id, t)}
                          className="text-on-surface-variant/60 hover:text-error focus-visible:outline focus-visible:outline-2 focus-visible:outline-error rounded"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => removeNotif(c.id)}
                    className="p-1.5 rounded-lg text-on-surface-variant/60 hover:text-error hover:bg-error/10 transition-colors"
                  >
                    <BrandIcon name="delete" size={16} />
                  </button>
                  <button
                    onClick={() => toggleNotif(c.id)}
                    className={`w-10 h-6 rounded-full transition-colors relative ${c.enabled ? 'bg-primary' : 'bg-surface-container-high'}`}
                  >
                    <div
                      className={`absolute top-0.5 w-5 h-5 rounded-full bg-on-primary shadow transition-transform ${c.enabled ? 'left-[18px]' : 'left-0.5'}`}
                    />
                  </button>
                </div>
              </div>
              <div className="flex gap-0.5">
                {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((d, i) => (
                  <button
                    key={d}
                    onClick={() => {
                      const days = [...c.days];
                      days[i] = !days[i];
                      const nx = notifCfgs.map(x => (x.id === c.id ? { ...x, days } : x));
                      persistNotifs(nx);
                    }}
                    aria-pressed={c.days[i]}
                    className="no-check flex-1 py-1 rounded bg-surface-container-high text-[10px] font-bold"
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>
          ))}

          <button
            onClick={() => setShowAddNotif(true)}
            className="w-full py-2.5 min-h-[48px] rounded-xl border border-dashed border-outline-variant/50 font-label-caps text-[10px] uppercase text-on-surface-variant hover:border-primary/50 hover:text-primary transition-colors"
          >
            + Agregar notificación
          </button>
        </div>
      </Section>

      {/* ═══ PREFERENCIAS ═══ */}
      <Section title="Preferencias" icon={<IconShield className="w-5 h-5" />}>
        <div className="pt-3 space-y-3">
          <div>
            <div className="font-label-caps text-[10px] uppercase text-outline tracking-wider mb-2">
              Apariencia
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(['dark', 'light'] as const).map(t => (
                <button
                  key={t}
                  onClick={() => {
                    setTheme(t);
                    saveAppearance(t, textScale);
                    applyAppearance();
                  }}
                  aria-pressed={theme === t}
                  className="py-2.5 rounded-lg border font-body-md text-[15px] text-on-surface bg-surface-container/50 border-outline-variant/50 transition"
                >
                  {t === 'dark' ? '🌙 Oscuro' : '☀️ Claro'}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="font-label-caps text-[10px] uppercase text-outline tracking-wider mb-2">
              Tamaño del texto
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['s', 'Chico'],
                  ['m', 'Mediano'],
                  ['l', 'Grande'],
                ] as const
              ).map(([v, label]) => (
                <button
                  key={v}
                  onClick={() => {
                    setTextScale(v);
                    saveAppearance(theme, v);
                    applyAppearance();
                  }}
                  aria-pressed={textScale === v}
                  className="py-2.5 rounded-lg border font-body-md text-[15px] text-on-surface bg-surface-container/50 border-outline-variant/50 transition"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="font-label-caps text-[10px] uppercase text-outline tracking-wider mb-2">
              Secciones del menú
            </div>
            <p className="font-body-md text-xs text-on-surface-variant mb-2">
              Activa o desactiva las pestañas del menú para tener una vista más limpia. Inicio,
              Perfil y Más siempre quedan activos.
            </p>
            {TOGGLEABLE_SECTIONS.map(s => (
              <div key={s.icon} className="flex items-center justify-between gap-2 py-1.5">
                <span className="font-body-md text-[15px] text-on-surface font-medium">
                  {s.label}
                </span>
                <button
                  onClick={() => toggleSection(s.icon)}
                  className={`w-10 h-6 rounded-full transition-colors relative ${isSectionVisible(s.icon) ? 'bg-primary' : 'bg-surface-container-high'}`}
                  aria-pressed={isSectionVisible(s.icon)}
                >
                  <div
                    className={`absolute top-0.5 w-5 h-5 rounded-full bg-on-primary shadow transition-transform ${isSectionVisible(s.icon) ? 'left-[18px]' : 'left-0.5'}`}
                  />
                </button>
              </div>
            ))}
          </div>
          <div>
            <div className="font-label-caps text-[10px] uppercase text-outline tracking-wider mb-2">
              Ejercicios excluidos
            </div>
            <p className="font-body-md text-xs text-on-surface-variant mb-2">
              Se omiten de las recomendaciones y sustituciones del plan y del Coach.
            </p>
            {excluded.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mb-2">
                {excluded.map(id => (
                  <button
                    key={id}
                    onClick={() => toggleExcluded(id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[32px] rounded-full bg-surface-container-high border border-outline-variant font-body-md text-xs text-on-surface-variant hover:border-error/50 hover:text-error transition-colors"
                  >
                    <span className="capitalize">{prettyExId(id)}</span>
                    <SemanticIcon name="close" size={14} className="text-[14px]" />
                  </button>
                ))}
              </div>
            )}
            <AltheaButton
              variant="secondary"
              icon="library_add"
              fullWidth
              onClick={() => setShowBiblio(true)}
            >
              Seleccionar ejercicios
            </AltheaButton>
            {excluded.length === 0 && (
              <AltheaEmpty
                icon="block"
                title="Sin exclusiones"
                description="Usás todos los ejercicios de tu biblioteca en las recomendaciones."
                className="py-6"
              />
            )}
          </div>
        </div>
      </Section>

      {/* ═══ 3 ACCIONES (al fondo, debajo de Preferencias; mismos tamaños, alineados) ═══ */}
      <div role="group" aria-label="Acciones" className="grid grid-cols-3 gap-2 pt-2">
        {(() => {
          const ctaClass =
            'min-h-[48px] w-full rounded-lg border border-outline-variant bg-surface-container px-2 font-label-caps text-[10px] font-bold uppercase tracking-normal sm:tracking-widest text-on-surface truncate transition-colors hover:border-primary disabled:opacity-50';
          return (
            <>
              <button
                type="button"
                aria-label="Restaurar de fábrica: borrar todos los datos salvo los del onboarding"
                className={ctaClass}
                onClick={async () => {
                  const confirmed = window.confirm(
                    'RESTAURACIÓN DE FÁBRICA\n\nSe borrarán TODOS los datos de la app (rutinas, historial, progreso, preferencias, etc.), salvo lo generado en el onboarding. No se puede deshacer.\n\n¿Continuar?'
                  );
                  if (!confirmed) {
                    return;
                  }
                  try {
                    const { factoryResetKeepOnboarding } =
                      await import('@/services/storage/factoryReset');
                    await factoryResetKeepOnboarding();
                    window.location.assign('/rutina?first=1');
                  } catch (e) {
                    window.alert(
                      e instanceof Error ? e.message : 'No se pudo restaurar de fábrica.'
                    );
                  }
                }}
              >
                Borrar datos
              </button>
              <button
                type="button"
                aria-label="Activar notificaciones"
                className={ctaClass}
                disabled={notifPerm === 'granted'}
                onClick={async () => {
                  const permission = await requestPermission();
                  setNotifPerm(permission);
                }}
              >
                Notificaciones
              </button>
              <InstallAppButton
                className={`${ctaClass} inline-flex items-center justify-center gap-1`}
                label="Instalar app"
                ariaLabel="Instalar aplicación"
                hideWhenInstalled={false}
              />
            </>
          );
        })()}
      </div>
      {/* ═══ SINCRONIZACIÓN ═══ */}
      <SyncStatusCard />

      {/* ═══ PROPIEDAD DE LOS DATOS (DEAD-001) ═══ */}
      <Section title="Tus datos" icon={<IconUser className="w-5 h-5" />}>
        <DataOwnership />
      </Section>

      {/* Botonera fija debajo de sincronizar: notificaciones + instalación. */}
      <div
        role="region"
        aria-label="Notificaciones e instalación"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-outline-variant/60 bg-surface-container-low/95 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur-md"
      >
        <div className="mx-auto grid max-w-3xl grid-cols-2 gap-2">
          <button
            type="button"
            onClick={async () => {
              const permission = await requestPermission();
              setNotifPerm(permission);
            }}
            className="min-h-[48px] rounded-lg bg-primary px-3 font-label-caps text-[10px] font-bold uppercase tracking-widest text-on-primary disabled:opacity-50"
            disabled={notifPerm === 'granted'}
          >
            {notifPerm === 'granted' ? 'Notificaciones activas' : 'Activar notificaciones'}
          </button>
          <InstallAppButton />
        </div>
      </div>

      {/* ═══ CUENTA ═══ */}
      <div className="space-y-2">
        {firebaseReady && email && (
          <div className="rounded-xl bg-surface-container-low/80 border border-outline-variant/50 p-4">
            <div className="font-label-caps text-[9px] uppercase text-on-surface-variant tracking-wider">
              Sesión activa
            </div>
            <div className="font-body-md text-[15px] text-on-surface font-medium mt-0.5">
              {email}
            </div>
          </div>
        )}

        <button onClick={() => setShowLogout(true)} className="btn-secondary w-full min-h-[48px]">
          <SemanticIcon name="logout" size={18} ariaHidden />
          Cerrar sesión
        </button>

        <button onClick={() => setShowDelete(true)} className="btn-danger w-full min-h-[48px]">
          <SemanticIcon name="delete" size={18} ariaHidden />
          Eliminar cuenta
        </button>
      </div>

      {/* ═══ MODALS ═══ */}
      {showAddNotif && <AddNotifModal onAdd={addNotif} onClose={() => setShowAddNotif(false)} />}

      {showBiblio && (
        <div className="fixed inset-0 flex items-center justify-center z-50 p-4 althea-modal">
          <button
            type="button"
            aria-label="Cerrar ejercicios excluidos"
            className="absolute inset-0 w-full h-full bg-black/60"
            onClick={() => setShowBiblio(false)}
          />
          <div className="relative bg-surface-container/95 backdrop-blur-md border border-outline-variant rounded-2xl w-full max-w-lg max-h-[80vh] overflow-auto p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-headline-lg text-base font-semibold text-on-surface">
                Ejercicios excluidos
              </h3>
              <button
                onClick={() => setShowBiblio(false)}
                className="w-11 h-11 rounded-lg flex items-center justify-center text-on-surface-variant hover:bg-surface-container-high transition-colors"
                aria-label="Cerrar"
              >
                <SemanticIcon name="close" />
              </button>
            </div>
            <AltheaSelect
              label="Grupo muscular"
              value={biblioMuscle}
              options={BIBLIO_MUSCLES}
              onChange={e => setBiblioMuscle(e.target.value)}
            />
            {biblioItems.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {TRADITIONAL_GROUPS.map(g => {
                  const items = biblioItems.filter(e => e.group === g.id);
                  const n = items.filter(e => excluded.includes(e.id)).length;
                  const all = items.length > 0 && n === items.length;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => toggleExcludedGroup(g.id)}
                      aria-pressed={all}
                      className={`inline-flex items-center min-h-[36px] px-3 py-1.5 rounded-full border font-label-md text-[10px] font-semibold uppercase tracking-widest transition-colors ${all ? 'bg-error-container/60 border-error/50 text-error' : 'bg-surface-container-high border-outline-variant text-on-surface-variant hover:border-error/40'}`}
                    >
                      {g.label} {n}/{items.length}
                    </button>
                  );
                })}
              </div>
            )}
            {biblioLoading ? (
              <div className="space-y-2 py-2" aria-hidden="true">
                {[1, 2, 3].map(i => (
                  <div
                    key={i}
                    className="h-12 rounded-xl bg-surface-container-high animate-pulse"
                  />
                ))}
              </div>
            ) : biblioItems.length === 0 ? (
              <p className="font-body-md text-sm text-on-surface-variant py-4 text-center">
                No se pudieron cargar los ejercicios de la biblioteca.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-[50vh] overflow-auto">
                {biblioItems
                  .filter(e => biblioMuscle === '__all__' || e.group === biblioMuscle)
                  .map(ex => (
                    <label
                      key={ex.id}
                      className="flex items-center gap-3 p-2.5 rounded-xl bg-surface-container/60 border border-outline-variant/40 cursor-pointer transition hover:border-primary/40"
                    >
                      <input
                        type="checkbox"
                        aria-label={`Excluir ${ex.name}`}
                        className="w-6 h-6 accent-primary"
                        checked={excluded.includes(ex.id)}
                        onChange={() => toggleExcluded(ex.id)}
                      />
                      <div className="flex-1 min-w-0">
                        <div className="font-body-md text-sm text-on-surface truncate flex items-center gap-1.5">
                          {ex.name}{' '}
                          <span className="font-label-md text-[9px] uppercase tracking-widest text-primary border border-primary/40 rounded px-1 py-0.5 shrink-0">
                            Tradicional
                          </span>
                        </div>
                        <div className="font-label-md text-[10px] uppercase tracking-widest text-on-surface-variant capitalize">
                          {ex.muscle} · {ex.equipment}
                        </div>
                      </div>
                    </label>
                  ))}
              </div>
            )}
            <AltheaButton variant="primary" fullWidth onClick={() => setShowBiblio(false)}>
              Listo
            </AltheaButton>
          </div>
        </div>
      )}

      {editTimeId && (
        <TimePickerModal
          value={notifCfgs.find(c => c.id === editTimeId)?.times[editTimeIdx] || '08:00'}
          onChange={newTime => {
            const cfg = notifCfgs.find(c => c.id === editTimeId);
            if (cfg) {
              updateTime(editTimeId, cfg.times[editTimeIdx], newTime);
            }
          }}
          onClose={() => setEditTimeId(null)}
        />
      )}

      {showLogout && (
        <div className="fixed inset-0 flex items-center justify-center z-50 p-4 althea-modal">
          <button
            type="button"
            aria-label="Cerrar confirmación de cierre de sesión"
            className="absolute inset-0 w-full h-full bg-black/60"
            onClick={() => setShowLogout(false)}
          />
          <div className="relative bg-surface-container/95 backdrop-blur-md border border-outline-variant rounded-2xl w-full max-w-xs p-5 space-y-4">
            <h3 className="font-headline-lg text-base font-semibold text-on-surface text-center">
              ¿Cerrar sesión?
            </h3>
            <p className="text-sm text-on-surface-variant text-center">
              Tus datos locales se conservan.
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => setShowLogout(false)}
                className="btn-secondary flex-1 min-h-[48px]"
              >
                <SemanticIcon name="close" size={16} ariaHidden />
                Cancelar
              </button>
              <button onClick={handleLogout} className="btn-primary flex-1 min-h-[48px]">
                <SemanticIcon name="logout" size={16} ariaHidden />
                Cerrar sesión
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Prioridad 0-D: bloqueo de pantalla completa; no cerrar ignorando pendientes. */}
      {logoutBlocked && (
        <LogoutSyncBlockedModal
          result={logoutBlocked}
          busy={logoutBusy}
          onRetry={handleLogout}
          onCancel={() => setLogoutBlocked(null)}
        />
      )}

      {showDelete && (
        <div className="fixed inset-0 flex items-center justify-center z-50 p-4 althea-modal">
          <button
            type="button"
            aria-label="Cerrar confirmación de eliminación"
            className="absolute inset-0 w-full h-full bg-black/60"
            onClick={() => {
              setShowDelete(false);
              setDeleteConfirm('');
            }}
          />
          <div className="relative bg-surface-container/95 backdrop-blur-md border border-error/40 rounded-2xl w-full max-w-xs p-5 space-y-4">
            <h3 className="font-headline-lg text-base font-semibold text-error text-center">
              Eliminar cuenta
            </h3>
            <p className="text-sm text-on-surface-variant text-center">
              Esta acción eliminará tu cuenta y los datos asociados. No se puede deshacer.
            </p>
            <input
              value={deleteConfirm}
              onChange={e => setDeleteConfirm(e.target.value)}
              placeholder='Escribí "ELIMINAR"'
              className="w-full bg-surface-container-high/50 border border-error/40 rounded-xl p-3 font-body-md text-[15px] text-on-surface text-center"
            />
            <div className="flex gap-2">
              <button
                onClick={() => {
                  setShowDelete(false);
                  setDeleteConfirm('');
                }}
                className="btn-secondary flex-1 min-h-[48px]"
              >
                <SemanticIcon name="close" size={16} ariaHidden />
                Cancelar
              </button>
              {deleteError && (
                <p className="text-sm text-error text-center" role="alert">
                  {deleteError}
                </p>
              )}
              <button
                onClick={handleDeleteAccount}
                disabled={deleteConfirm !== 'ELIMINAR'}
                className="btn-danger flex-1 min-h-[48px]"
              >
                <SemanticIcon name="delete" size={16} ariaHidden />
                Eliminar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
