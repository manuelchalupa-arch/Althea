import { AltheaButton, AltheaCard, AltheaInput } from '@/components/althea';
import { AltheaDatePicker } from '@/components/althea/AltheaDatePicker';
import type { TrainingMethodId } from '@/services/ai/trainingMethods';
import {
  getActiveVersion,
  PROFILE_SCOPE,
  savePlanning,
  type CycleVersion,
} from '@/services/planning/cycleVersions';
import { db } from '@/services/storage/db';
import {
  buildCycleFromProfile,
  getCycleFromProfile,
  getTrainingDayForDate,
  type CycleConfig,
} from '@/utils/cycle';
import { addDaysToKey, parseLocalDateKey, todayKey } from '@/utils/dates';
import { AlertCircle, Brain, Calendar, CheckCircle, X, Zap } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

interface PeriodizationEditorProps {
  onClose?: () => void;
}

const METHOD_NAMES: Record<string, string> = {
  full_body: 'Cuerpo completo',
  upper_lower: 'Torso-Pierna',
  push_pull_legs: 'Empuje-Tirón-Pierna',
  body_part: 'Por grupo muscular',
};

const WEEKDAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

export function PeriodizationEditor({ onClose }: PeriodizationEditorProps) {
  const [cycle, setCycle] = useState<CycleConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'overview' | 'weeks' | 'methods'>('overview');
  const [weekDraft, setWeekDraft] = useState<{ days: number[]; startDate: string; weeks: number }>({
    days: [],
    startDate: todayKey(),
    weeks: 4,
  });
  const [error, setError] = useState<string | null>(null);
  const [activeVersion, setActiveVersion] = useState<CycleVersion | null>(null);
  const [versionNotice, setVersionNotice] = useState<string | null>(null);

  const loadCycle = useCallback(async () => {
    try {
      setLoading(true);
      const profile = await db.userProfile.get('me');
      // FASE 2 S3 — canónico-primero: el editor se siembra con la versión
      // activa de cycleVersions, no con el snapshot legacy profile.cycle
      // (que solo queda como fallback si no existe ninguna versión).
      const pv = await getActiveVersion(PROFILE_SCOPE).catch(() => null);
      setCycle(pv?.cycle ?? getCycleFromProfile(profile ?? null));
      setActiveVersion(pv);
      setError(null);
    } catch (e) {
      setError('Error al cargar la periodización');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCycle();
  }, [loadCycle]);

  const saveCycle = useCallback(async (newCycle: CycleConfig) => {
    try {
      setError(null);
      setVersionNotice(null);
      const profile = await db.userProfile.get('me');
      if (!profile) {
        throw new Error('Perfil no encontrado');
      }

      // Versionado (FASE 3): si la planificación ya fue utilizada por
      // sesiones, se congela como histórica y nace una nueva versión.
      // El historial de sesiones queda intacto.
      const { version, created } = await savePlanning({
        scope: PROFILE_SCOPE,
        cycle: newCycle,
        methodId: newCycle.methodId,
      });

      // FASE 1M-B — el ciclo ya se persiste canonicamente por savePlanning()
      // (cycleVersions). NO se escribe cycle en userProfile: profile.cycle queda
      // como snapshot legacy de SOLO LECTURA (fallback para lectores antiguos).
      await db.userProfile.update(profile.id, {
        updatedAt: new Date().toISOString(),
      });

      setCycle({ ...newCycle });
      setActiveVersion(version);
      setVersionNotice(
        created
          ? `Nueva versión v${version.version} (la anterior queda como histórica; tus sesiones no cambian).`
          : `Planificación actualizada (v${version.version}, aún sin sesiones asociadas).`
      );
      setError(null);
    } catch (e) {
      setError('Error al guardar la periodización');
    }
  }, []);

  const generateWeekSequence = useCallback(
    (startDate: string, weeks: number) => {
      const sequences: any[] = [];
      // Semanas vinculadas a la versión activa: ids deterministas por versión
      // (regenerar no duplica ni toca semanas de otras versiones).
      const versionTag = activeVersion ? activeVersion.id : cycle?.methodId || 'unknown';

      for (let w = 0; w < weeks; w++) {
        const weekStartStr = addDaysToKey(startDate, w * 7);

        const plannedDays: number[] = [];
        for (let d = 0; d < 7; d++) {
          const dayStr = addDaysToKey(weekStartStr, d);
          const dayInfo = getTrainingDayForDate(dayStr, cycle as CycleConfig);
          if (!dayInfo.isRest) {
            plannedDays.push(dayInfo.n!);
          }
        }

        sequences.push({
          id: `seq-${versionTag}-w${w + 1}`,
          cycleId: versionTag,
          weekNumber: w + 1,
          startDate: weekStartStr,
          plannedDays,
          completedDays: [],
          partialDays: [],
          createdAt: new Date().toISOString(),
        });
      }
      return sequences;
    },
    [cycle, activeVersion]
  );

  const saveWeekSequences = useCallback(async (sequences: any[]) => {
    try {
      await db.weeklySequences.bulkPut(sequences);
    } catch (e) {
      console.error('Error saving week sequences:', e);
    }
  }, []);

  const handleMethodSelect = useCallback(
    async (methodId: TrainingMethodId) => {
      const profile = await db.userProfile.get('me');
      if (!profile) {
        return;
      }

      const newCycle = buildCycleFromProfile(
        { ...profile, cycle: { methodId } as any },
        [1, 2, 3, 4, 5]
      );

      await saveCycle({ ...cycle!, ...newCycle, methodId });
    },
    [saveCycle, cycle]
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-2 border-primary border-t-transparent" />
        <span className="ml-3 font-body-md text-on-surface-variant">Cargando periodización...</span>
      </div>
    );
  }

  if (error) {
    return (
      <AltheaCard className="p-6 text-center border-error/30 bg-error/10">
        <AlertCircle className="text-error mx-auto mb-2" size={32} />
        <h3 className="font-body-lg font-semibold text-error mb-2">Error</h3>
        <p className="font-body-md text-on-surface-variant">{error}</p>
        <AltheaButton onClick={loadCycle} className="mt-4" size="sm">
          Reintentar
        </AltheaButton>
      </AltheaCard>
    );
  }

  if (!cycle) {
    return (
      <AltheaCard className="p-6 text-center">
        <AlertCircle className="text-tertiary mx-auto mb-2" size={32} />
        <h3 className="font-body-lg font-semibold text-tertiary mb-2">Sin periodización</h3>
        <p className="font-body-md text-on-surface-variant mb-4">
          No hay periodización configurada. Completa el onboarding o selecciona un método.
        </p>
        <AltheaButton
          onClick={() => handleMethodSelect(Object.keys(METHOD_NAMES)[0] as TrainingMethodId)}
          className="mt-2"
        >
          Seleccionar método
        </AltheaButton>
      </AltheaCard>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="font-headline-lg text-xl font-semibold text-on-surface">Periodización</h2>
          <p className="font-body-sm text-on-surface-variant mt-1">
            Planificación de ciclos, semanas y métodos de entrenamiento
          </p>
        </div>
        <div className="flex items-center gap-2">
          <AltheaButton variant="ghost" size="sm" onClick={onClose}>
            <X size={18} /> Cerrar
          </AltheaButton>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 mb-4 border-b border-outline-variant/30">
        {(['overview', 'weeks', 'methods'] as const).map(tab => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2 font-label-caps text-[10px] font-semibold uppercase tracking-widest border-b-2 transition-colors ${
              activeTab === tab
                ? 'border-primary text-primary'
                : 'border-transparent text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {tab === 'overview' && 'Visión general'}
            {tab === 'weeks' && 'Semanas'}
            {tab === 'methods' && 'Métodos'}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === 'overview' && (
        <div className="space-y-4">
          {/* Current Cycle Overview */}
          <AltheaCard className="p-4">
            <div className="flex items-center gap-2 mb-4">
              <Calendar className="text-primary" size={20} />
              <span className="font-label-caps text-[10px] font-semibold uppercase tracking-widest text-primary">
                Ciclo actual
              </span>
              {activeVersion && (
                <span className="ml-auto px-2 py-0.5 rounded bg-surface-container-highest border border-outline-variant font-label-caps text-[10px] text-on-surface-variant">
                  v{activeVersion.version} · vigente desde {activeVersion.effectiveFrom}
                </span>
              )}
            </div>
            {versionNotice && (
              <p className="font-body-sm text-[12px] text-on-surface-variant mb-3">
                {versionNotice}
              </p>
            )}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="p-3 bg-surface-container-highest/50 rounded-lg">
                <span className="font-label-caps text-[10px] text-on-surface-variant">Método</span>
                <p className="font-body-md font-medium text-on-surface mt-1">
                  {cycle?.methodId
                    ? METHOD_NAMES[cycle.methodId] || cycle.methodId
                    : 'No seleccionado'}
                </p>
              </div>
              <div className="p-3 bg-surface-container-highest/50 rounded-lg">
                <span className="font-label-caps text-[10px] text-on-surface-variant">Inicio</span>
                <p className="font-body-md font-medium text-on-surface mt-1">
                  {cycle?.startDate
                    ? parseLocalDateKey(cycle.startDate).toLocaleDateString('es-ES')
                    : '—'}
                </p>
              </div>
              <div className="p-3 bg-surface-container-highest/50 rounded-lg">
                <span className="font-label-caps text-[10px] text-on-surface-variant">
                  Días/semana
                </span>
                <p className="font-body-md font-medium text-on-surface mt-1">
                  {cycle?.trainingDays?.length || 0}
                </p>
              </div>
              <div className="p-3 bg-surface-container-highest/50 rounded-lg">
                <span className="font-label-caps text-[10px] text-on-surface-variant">
                  Justificación
                </span>
                <p className="font-body-md text-on-surface mt-1 line-clamp-2">
                  {cycle?.methodJustification || 'Sin justificación'}
                </p>
              </div>
            </div>
          </AltheaCard>

          {/* Training Days */}
          <AltheaCard className="p-4">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Calendar className="text-primary" size={20} />
                <span className="font-label-caps text-[10px] font-semibold uppercase tracking-widest text-primary">
                  Días de entrenamiento
                </span>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-2">
              {WEEKDAYS.map((day, i) => {
                const dayInfo = cycle?.trainingDays?.find(d => d.n === i + 1);
                const isTraining =
                  cycle?.weekMap?.[i] !== null && cycle?.weekMap?.[i] !== undefined;
                return (
                  <div
                    key={i}
                    className={`p-3 rounded-lg text-center transition-all ${isTraining ? 'bg-primary/10 border border-primary/30' : 'bg-surface-container-highest/50'}`}
                  >
                    <span className="font-label-caps text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
                      {day}
                    </span>
                    <p
                      className={`font-body-md font-medium mt-1 ${isTraining ? 'text-primary' : 'text-on-surface-variant'}`}
                    >
                      {isTraining ? dayInfo?.name || `Día ${cycle?.weekMap?.[i]}` : 'Descanso'}
                    </p>
                  </div>
                );
              })}
            </div>
          </AltheaCard>

          {/* Method Selector */}
          <AltheaCard className="p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Brain className="text-primary" size={20} />
                <span className="font-label-caps text-[10px] font-semibold uppercase tracking-widest text-primary">
                  Método de entrenamiento
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              {Object.entries(METHOD_NAMES).map(([id, name]) => (
                <button
                  key={id}
                  onClick={() => handleMethodSelect(id as TrainingMethodId)}
                  aria-pressed={cycle?.methodId === id}
                  className={`p-3 rounded-lg text-center transition-all ${
                    cycle?.methodId === id
                      ? 'bg-primary/10 border border-primary text-primary'
                      : 'bg-surface-container-highest/50 border border-outline-variant/60 hover:border-primary/30'
                  }`}
                >
                  <p className="font-body-sm font-medium text-on-surface">{name}</p>
                </button>
              ))}
            </div>
            <div className="mt-3 flex justify-end">
              <AltheaButton variant="secondary" size="sm" onClick={() => setActiveTab('methods')}>
                Cambiar método
              </AltheaButton>
            </div>
          </AltheaCard>

          {/* Generate Week Sequences */}
          <AltheaCard className="p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Calendar className="text-primary" size={20} />
                <span className="font-label-caps text-[10px] font-semibold uppercase tracking-widest text-primary">
                  Generar secuencia semanal
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
              <AltheaDatePicker
                label="Fecha inicio"
                value={weekDraft.startDate}
                onChange={value => setWeekDraft(d => ({ ...d, startDate: value }))}
                ariaLabel="Fecha de inicio de la secuencia"
              />
              <AltheaInput
                label="Semanas"
                type="number"
                value={String(weekDraft.weeks)}
                onChange={e =>
                  setWeekDraft(d => ({
                    ...d,
                    weeks: Math.max(1, Math.min(52, Number.parseInt(e.target.value) || 1)),
                  }))
                }
              />
            </div>
            <AltheaButton
              onClick={() => {
                const sequences = generateWeekSequence(
                  weekDraft.startDate || todayKey(),
                  weekDraft.weeks || 4
                );
                saveWeekSequences(sequences);
              }}
              className="w-full"
            >
              Generar {weekDraft.weeks} semanas
            </AltheaButton>
          </AltheaCard>
        </div>
      )}

      {activeTab === 'weeks' && (
        <AltheaCard className="p-4">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Calendar className="text-primary" size={20} />
              <span className="font-label-caps text-[10px] font-semibold uppercase tracking-widest text-primary">
                Semanas del ciclo
              </span>
            </div>
          </div>
          <div className="space-y-3">
            {Array.from({ length: 12 }, (_, i) => (
              <div
                key={i}
                className="flex items-center gap-3 p-3 rounded-lg bg-surface-container-highest/50 border border-outline-variant/30"
              >
                <span className="w-10 font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
                  Sem {i + 1}
                </span>
                <div className="flex-1 flex gap-1">
                  {WEEKDAYS.map(d => (
                    <div
                      key={d}
                      className="flex-1 p-1.5 rounded text-center text-[10px] bg-surface-container-highest border border-outline-variant/30 font-label-caps"
                    >
                      {d}
                    </div>
                  ))}
                </div>
                <div className="flex-1 text-right">
                  <span className="font-label-caps text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
                    3 días
                  </span>
                </div>
              </div>
            ))}
          </div>
        </AltheaCard>
      )}

      {activeTab === 'methods' && (
        <AltheaCard className="p-4">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Zap className="text-primary" size={20} />
              <span className="font-label-caps text-[10px] font-semibold uppercase tracking-widest text-primary">
                Métodos de entrenamiento
              </span>
            </div>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {Object.entries(METHOD_NAMES).map(([id, name]) => (
              <button
                key={id}
                onClick={() => handleMethodSelect(id as TrainingMethodId)}
                aria-pressed={cycle?.methodId === id}
                className={`p-4 rounded-xl text-center transition-all border-2 ${
                  cycle?.methodId === id
                    ? 'bg-primary/10 border-primary'
                    : 'bg-surface-container-highest/50 border-outline-variant/60 hover:border-primary/30'
                }`}
              >
                <p className="font-body-sm font-medium text-on-surface mb-1">{name}</p>
                <p className="font-label-caps text-[10px] text-on-surface-variant capitalize">
                  {id.replace('_', ' ')}
                </p>
                {cycle?.methodId === id && (
                  <span className="inline-block mt-2 px-2 py-0.5 bg-primary/20 text-[#F1F0EA] text-[9px] font-label-caps rounded">
                    Activo
                  </span>
                )}
              </button>
            ))}
          </div>
        </AltheaCard>
      )}

      {error && (
        <div className="p-3 rounded-lg bg-error/10 border border-error/30 text-error text-sm">
          {error}
        </div>
      )}

      <div className="flex justify-end gap-2 pt-4 border-t border-outline-variant/30">
        <AltheaButton variant="ghost" onClick={onClose}>
          Cerrar
        </AltheaButton>
        <AltheaButton onClick={loadCycle}>
          <CheckCircle className="mr-1" size={14} /> Guardar cambios
        </AltheaButton>
      </div>
    </div>
  );
}

export default PeriodizationEditor;
