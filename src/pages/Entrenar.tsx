import { useExerciseState } from '@/hooks/useExerciseState';
import { useIsMobile } from '@/hooks/useIsMobile';
import { usePainAlert } from '@/hooks/usePainAlert';
import { useRestTimer } from '@/hooks/useRestTimer';
import { useRestTimerBetweenExercises } from '@/hooks/useRestTimerBetweenExercises';
import { useTrainingSession } from '@/hooks/useTrainingSession';
import { db, ensureSeeded } from '@/services/storage/db';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import SemanticIcon from '../components/ui/SemanticIcon';

import RestTimerOverlay from '@/components/entrenar/RestTimerOverlay';
import { AlertTriangle, Check, RotateCcw } from 'lucide-react';

import { AltheaMetric, AltheaPanel } from '@/components/althea';
import ExercisePainPrompt from '@/components/entrenar/ExercisePainPrompt';
import ExerciseSeriesTable from '@/components/entrenar/ExerciseSeriesTable';
import ResultPanel from '@/components/entrenar/ResultPanel';
import {
  AbandonModal,
  AddExtraModal,
  CancelModal,
  EarlyFinishModal,
  FinishModal,
  ModifyModal,
  SkipReasonModal,
  SwapModal,
  ViewerModal,
} from '@/components/entrenar/SessionModals';
import SupersetPanel from '@/components/entrenar/SupersetPanel';
import { MOBILE_NAV_OFFSET } from '@/components/layout/AppNav';

import PainToggle from '@/features/training/components/PainToggle';
import { VariantPicker } from '@/features/training/components/VariantPicker';
import { saveDecision } from '@/services/ai/coachMemory';
import { buildTrainingContext } from '@/services/ai/contextBuilder';
import type { SubstitutionReason } from '@/services/ai/substitutionEngine';
import type { TrainingMethodId } from '@/services/ai/trainingMethods';
import { getMethod } from '@/services/ai/trainingMethodsDB';
import { type VariantContext, type VariantOption } from '@/services/ai/variantService';
import * as Gym from '@/services/exerciseGym';
import {
  getChangedData,
  migrateSessionOverridesFromLocalStorage,
} from '@/services/storage/sessionOverrideStore';
import type { SessionExercise, SessionStatus } from '@/services/training/domain';
import { transitionSession, type ActiveSession } from '@/services/training/sessionStore';
import { daysBetween, toDateKey, todayKey } from '@/utils/dates';
import { exercisePurpose } from '@/utils/stretching';

type SessionEx = {
  exId: string;
  name: string;
  sets: number;
  reps: number;
  weight: number | null;
  muscle?: string;
  gifUrl?: string;
  imageDataUrl?: string;
  swappedFrom?: string;
  replaced?: boolean;
  extra?: boolean;
  plannedSets?: number;
  plannedSetsDetail?: { order: number; reps: number; weight: number | null }[];
  plannedSetValues?: Array<{
    order: number;
    reps: number;
    weight: number | null;
    setType?: import('@/services/training/domain').SetType;
    targetDurationSec?: number;
  }>;
  /** P1: modalidad canónica. */
  measurementMode?: 'WEIGHT_REPS' | 'REPS' | 'DURATION';
  /** P1 DURATION: duración objetivo por serie (segundos). */
  targetDurationSec?: number;
  seriesType?: string;
  restSec?: number;
  restBetweenExercisesSec?: number;
  transitionRestSec?: number;
  tempo?: string;
  rir?: number;
  rpe?: number;
  notes?: string;
  seId?: string;
  supersetId?: string | null;
  supersetOrder?: number | null;
};

/**
 * Sesión sin ejercicios (atascada): no es un callejón sin salida.
 * Elige un día VÁLIDO de la rutina ACTUAL (no de la sesión vieja); prefiere el
 * día pedido si existe; si no, el día de hoy / primer día con ejercicios.
 */
export async function validTrainingDayN(
  staleDay: number | null,
  cycleAny?: { weekMap?: (number | null)[] } | null
): Promise<number | null> {
  let routines: Array<{ id: string; dayExercises?: Record<number, unknown[]> }> = [];
  let activeId: string | null = null;
  try {
    const { getAllRoutines, getActiveRoutineId } = await import('@/services/storage/routineStore');
    routines = (await getAllRoutines()) as typeof routines;
    activeId = await getActiveRoutineId().catch(() => null);
  } catch {
    return staleDay;
  }
  const activeR = routines.find(r => r.id === activeId) || routines[0];
  if (!activeR) {
    return staleDay;
  }
  const validDays = Object.entries(activeR.dayExercises || {})
    .filter(([, v]) => Array.isArray(v) && v.length > 0)
    .map(([k]) => Number(k))
    .filter(n => Number.isFinite(n));
  if (validDays.length === 0) {
    return staleDay;
  }
  if (staleDay !== null && validDays.includes(staleDay)) {
    return staleDay;
  }
  const dow = new Date().getDay();
  const weekPickRaw = cycleAny?.weekMap?.[dow];
  const weekPick =
    typeof weekPickRaw === 'number' && validDays.includes(weekPickRaw) ? weekPickRaw : null;
  return weekPick ?? validDays[0] ?? staleDay;
}

export default function Entrenar() {
  const today = todayKey();
  // Presentación mobile (Gym Mode). En jsdom no hay matchMedia → false → desktop.
  const isMobile = useIsMobile();
  const navigate = useNavigate();

  // Guarda anti reinicialización: la carga solo inicializa ante sesión
  // distinta o ejercicios vacíos. Navegar/editar NO resetea current.
  // Refs (no estado) para que los callbacks sean estables entre renders.
  const initSessionRef = useRef<string | null>(null);
  const exsRef = useRef<SessionEx[]>([]);
  const initializeExercisesRef = useRef<
    | ((
        exercises: SessionEx[],
        live?: import('@/services/training/domain').SessionExercise[]
      ) => Promise<void>)
    | null
  >(null);
  const setCurrentRef = useRef<React.Dispatch<React.SetStateAction<number>> | null>(null);

  const handleSessionLoaded = useCallback(
    async (storeS: { sessionId: string; currentExerciseIndex?: number | null }) => {
      if (initSessionRef.current === storeS.sessionId && exsRef.current.length > 0) {
        return;
      }
      const init = initializeExercisesRef.current;
      if (!init) {
        return;
      }
      const { getSessionExercises } = await import('@/services/training/sessionStore');
      let seList = await getSessionExercises(storeS.sessionId);
      if (seList.length === 0) {
        // Reconstrucción defensiva: si la sesión existe pero perdió sus ejercicios
        // (p. ej. migración incompleta/corrupción local), los rearmamos desde la
        // rutina para que el usuario nunca quede bloqueado teniendo rutina armada.
        try {
          const { db } = await import('@/services/storage/db');
          const session = await db.trainingSessions.get(storeS.sessionId);
          if (session) {
            const { getDayExercises } = await import('@/utils/routine');
            const { getActiveVersion, PROFILE_SCOPE } =
              await import('@/services/planning/cycleVersions');
            const pv = await getActiveVersion(PROFILE_SCOPE).catch(() => null);
            const cycle = (pv?.cycle ?? {
              weekMap: [null, null, null, null, null, null, null],
              trainingDays: [],
            }) as any;
            let dayN: number | null = await validTrainingDayN(
              session.actualDay ?? session.plannedDay ?? null,
              cycle
            );
            if (dayN !== null) {
              const dayExs = await getDayExercises(dayN, cycle);
              if (dayExs.length > 0) {
                const { v4: uuid } = await import('uuid');
                const { setRecordIdFor } = await import('@/services/training/domain');
                const { resolveSetType } = await import('@/services/training/setPlanner');
                const now = new Date().toISOString();
                for (let i = 0; i < dayExs.length; i++) {
                  const p: any = dayExs[i];
                  const plan =
                    p.series && p.series.length > 0
                      ? p.series.map((s: any, k: number) => ({
                          order: k + 1,
                          reps: s.reps,
                          weight: s.weight ?? null,
                          setType: resolveSetType(p.seriesType),
                        }))
                      : Array.from({ length: p.sets }, (_: unknown, k: number) => ({
                          order: k + 1,
                          reps: p.reps,
                          weight: p.weight ?? null,
                          setType: resolveSetType(p.seriesType),
                        }));
                  const se: any = {
                    sessionExerciseId: uuid(),
                    sessionId: storeS.sessionId,
                    exerciseId: p.exId || p.id,
                    exerciseName: p.name,
                    routineExerciseId: p.routineExerciseId,
                    order: i,
                    planned: true,
                    completed: false,
                    status: 'PENDING',
                    plannedSetCount: plan.length,
                    actualSetCount: 0,
                    plannedSets: plan,
                    restSec: p.restSec,
                    restBetweenExercisesSec: p.restBetweenExercisesSec,
                    transitionRestSec: p.transitionRestSec,
                    seriesType: resolveSetType(p.seriesType),
                    tempo: p.tempo,
                    targetRir: p.rir,
                    targetRpe: p.rpe,
                    notes: p.notes,
                    supersetId: p.supersetId ?? null,
                    supersetOrder: p.supersetOrder ?? null,
                    createdAt: now,
                    updatedAt: now,
                  };
                  await db.sessionExercises.put(se);
                  for (const ps of plan) {
                    await db.setRecords.put({
                      setRecordId: setRecordIdFor(se.sessionExerciseId, ps.order),
                      sessionId: storeS.sessionId,
                      sessionExerciseId: se.sessionExerciseId,
                      exerciseId: p.exId || p.id,
                      order: ps.order,
                      setType: ps.setType ?? 'NORMAL',
                      plannedReps: ps.reps,
                      plannedWeight: ps.weight ?? null,
                      actualReps: ps.reps,
                      actualWeight: null,
                      status: 'PENDING',
                      createdAt: now,
                      updatedAt: now,
                    });
                  }
                }
                seList = await getSessionExercises(storeS.sessionId);
              }
            }
          }
        } catch {
          /* si no se puede reconstruir, se conserva el comportamiento anterior */
        }
        if (seList.length === 0) {
          return;
        }
      }
      setSessionExercises(seList);
      // Se registra ANTES de inicializar ejercicios: la tabla no puede quedar
      // interactiva sin sessionExerciseId (OK se perdería en silencio).
      setSeIdByIndex(
        Object.fromEntries(seList.map((se, i) => [i, se.sessionExerciseId])) as Record<
          number,
          string
        >
      );
      const { db } = await import('@/services/storage/db');
      let meta: Record<
        string,
        { name: string; muscle?: string; gifUrl?: string; imageDataUrl?: string }
      > = {};
      try {
        const exIds = seList
          .map((e: { exId?: string; exerciseId?: string }) => e.exId || e.exerciseId)
          .filter((x): x is string => Boolean(x));
        if (exIds.length) {
          const [seedExs, customExs] = await Promise.all([
            db.exercises
              .where('id')
              .anyOf(exIds)
              .toArray()
              .catch(() => []),
            db.customExercises
              .where('id')
              .anyOf(exIds)
              .toArray()
              .catch(() => []),
          ]);
          for (const e of [...seedExs, ...customExs] as Array<{
            id: string;
            name: string;
            muscle?: string;
            muscleGroup?: string;
            gifUrl?: string;
            imageDataUrl?: string;
          }>) {
            meta[e.id] = {
              name: e.name,
              muscle: e.muscle || e.muscleGroup,
              gifUrl: e.gifUrl,
              imageDataUrl: e.imageDataUrl,
            };
          }
        }
      } catch {
        /* noop */
      }
      // Sesiones antiguas: si el id no está en el catálogo, se intenta resolver
      // por el nombre GUARDADO, con match exacto normalizado y candidato único.
      // Se indexa SIEMPRE por el id original de la sesión: el registro no cambia.
      try {
        const { resolveExerciseIdentity } = await import('@/services/training/exerciseIdentity');
        for (const se of seList) {
          const rawId = (se as { exId?: string; exerciseId?: string }).exId || se.exerciseId;
          if (!rawId || meta[rawId]) {
            continue;
          }
          const identity = await resolveExerciseIdentity(rawId, { legacyName: se.exerciseName });
          if (identity.resolved) {
            meta[rawId] = {
              name: identity.name,
              muscle: identity.muscle,
              gifUrl: identity.gifUrl,
              imageDataUrl: identity.imageDataUrl,
            };
          }
        }
      } catch {
        /* noop */
      }
      const exercises: SessionEx[] = seList.map(se => {
        const m = meta[se.exerciseId];
        // Plan completo por serie (sin reducir a plannedSets[0]; sin historial como reemplazo).
        // weight null se conserva null: es "sin peso informado", no 0.
        const plannedSetValues = (se.plannedSets ?? []).map(p => ({
          order: p.order,
          reps: Number(p.reps ?? 0),
          weight: p.weight === null || p.weight === undefined ? null : Number(p.weight),
          setType: p.setType,
          targetDurationSec: p.targetDurationSec,
        }));
        return {
          exId: se.exerciseId,
          name: m?.name || se.exerciseName || se.exerciseId,
          sets: Math.max(se.plannedSetCount, plannedSetValues.length, se.actualSetCount, 1),
          reps: plannedSetValues[0]?.reps ?? 0,
          weight: plannedSetValues[0]?.weight ?? null,
          muscle: m?.muscle,
          gifUrl: m?.gifUrl,
          imageDataUrl: m?.imageDataUrl,
          plannedSets: se.plannedSetCount,
          plannedSetValues,
          seId: se.sessionExerciseId,
          seriesType: se.seriesType,
          restSec: se.restSec,
          restBetweenExercisesSec: se.restBetweenExercisesSec,
          transitionRestSec: se.transitionRestSec,
          tempo: se.tempo,
          rir: se.targetRir,
          rpe: se.targetRpe,
          notes: se.notes,
          swappedFrom: se.replacement?.originalExerciseId,
          replaced: se.status === 'REPLACED',
          extra: se.status === 'EXTRA',
          supersetId: se.supersetId ?? null,
          supersetOrder: se.supersetOrder ?? null,
          // P1: modalidad + duración objetivo (sobrevive a recarga/reanudación vía sesión persistida).
          measurementMode: se.measurementMode,
          targetDurationSec: se.plannedSets?.find(p => p.targetDurationSec !== undefined)
            ?.targetDurationSec,
        };
      });
      await init(exercises, seList);
      initSessionRef.current = storeS.sessionId;
      // Recupera el último índice persistido (reload/offline) en vez de volver a 0.
      if (typeof storeS.currentExerciseIndex === 'number' && setCurrentRef.current) {
        setCurrentRef.current(storeS.currentExerciseIndex);
      }
    },
    []
  );

  const handleResumeBanner = useCallback(() => {
    /* resume banner callback */
  }, []);
  const handleSessionError = useCallback(
    (e: string) => console.error('Training session error:', e),
    []
  );

  // Training session lifecycle hook
  const {
    session,
    sessionStatus,
    isSaving,
    routineName: rutinaName,
    dayName,
    plannedDayN,
    actualDayN,
    plannedName,
    routineId,
    weekNumber,
    resumeBanner,
    volumeAlerts,
    progressLines,
    loadSession,
    setSession,
    setResumeBanner,
    setSessionStatus,
    setIsSaving,
    setVolumeAlerts,
    setProgressLines,
    setRoutineName: setRutinaName,
    setRoutineId,
    setWeekNumber,
    setPlannedDayN,
    setActualDayN,
    setPlannedName,
    setDayName,
  } = useTrainingSession({
    today,
    onSessionLoaded: handleSessionLoaded,
    onResumeBanner: handleResumeBanner,
    onError: handleSessionError,
  });

  // Exercise state hook
  const {
    exs,
    current,
    done,
    skipped,
    logs,
    pendingReasons,
    skipReasons,
    coach,
    showWhy,
    viewer,
    setExs,
    setCurrent,
    setDone,
    setSkipped,
    setLogs,
    setPendingReasons,
    setSkipReasons,
    setCoach,
    setShowWhy,
    setViewer,
    initializeExercises,
  } = useExerciseState({
    sessionId: '', // Will be updated when session loads
    sessionExercises: [],
    currentIndex: 0,
  });

  // Espejos estables para los callbacks de carga (evitan reinicializar).
  useEffect(() => {
    exsRef.current = exs;
  }, [exs]);
  useEffect(() => {
    initializeExercisesRef.current = initializeExercises;
    setCurrentRef.current = setCurrent;
  }, [initializeExercises, setCurrent]);

  const {
    restSec,
    restPaused,
    restFlash,
    startRest,
    pauseRest,
    resumeRest,
    adjustRest,
    skipRest,
    dismissFlash,
  } = useRestTimer();

  const {
    restSec: restBetweenExSec,
    restPaused: restBetweenExPaused,
    restFlash: restBetweenExFlash,
    startRest: startRestBetweenEx,
    pauseRest: pauseRestBetweenEx,
    resumeRest: resumeRestBetweenEx,
    adjustRest: adjustRestBetweenEx,
    skipRest: skipRestBetweenEx,
    dismissFlash: dismissFlashBetweenEx,
  } = useRestTimerBetweenExercises();

  // El overlay no ofrece pausa: si se hereda un descanso pausado (estado
  // persistido de una versión anterior), se reanuda para que el contador corra.
  useEffect(() => {
    if (restPaused && restSec > 0) {
      resumeRest();
    }
    if (restBetweenExPaused && restBetweenExSec > 0) {
      resumeRestBetweenEx();
    }
  }, [restPaused, restSec, resumeRest, restBetweenExPaused, restBetweenExSec, resumeRestBetweenEx]);

  // Sync sessionStatusRef with hook's sessionStatus
  useEffect(() => {
    sessionStatusRef.current = sessionStatus;
  }, [sessionStatus]);

  const [showModify, setShowModify] = useState(false);
  const [mod, setMod] = useState<{
    weight: number | '';
    reps: number | '';
    sets: number;
    seriesType?: string;
  }>({ weight: 0, reps: 0, sets: 0, seriesType: 'Normal' });
  const [lastExec, setLastExec] = useState<{
    date: string;
    sets: Array<{ setNumber: number; weight: number; reps: number }>;
  } | null>(null);
  const [showSwap, setShowSwap] = useState(false);
  const [swapOptions, setSwapOptions] = useState<
    import('@/services/training/similarity').SimilarityResult[]
  >([]);
  const [swapExplain, setSwapExplain] = useState<string | null>(null);
  const [swapLoading, setSwapLoading] = useState(false);
  const [showSkipReason, setShowSkipReason] = useState(false);
  const [skipReason, setSkipReason] = useState('');

  const [painAns, setPainAns] = useState('');
  const [safetyAlert, setSafetyAlert] = useState<{
    severity: 'info' | 'warning' | 'critical';
    message: string;
    referral?: string;
  } | null>(null);
  // Estados para FINALIZAR ENTRENAMIENTO + máquina de estados
  const [showFinishModal, setShowFinishModal] = useState(false);
  const [showEarlyFinish, setShowEarlyFinish] = useState(false);
  const [earlyFinishComment, setEarlyFinishComment] = useState('');

  const finishingAt = useRef(0);
  const [finishSurvey, setFinishSurvey] = useState<Record<string, any>>({
    sessionRating: 3,
    pain: 0,
    painZone: '',
    painDetail: '',
    comment: '',
    rpe: '',
  });
  const methodIdRef = useRef<TrainingMethodId | null>(null);
  const [sessionStartTime, setSessionStartTime] = useState<string>(new Date().toISOString());
  const [sessionId, setSessionId] = useState<string>('');
  const sessionStatusRef = useRef<SessionStatus>('PLANNED');
  sessionStatusRef.current = sessionStatus;
  const [musclePct, setMusclePct] = useState<Array<{ m: string; pct: number }>>([]);
  const [finishError, setFinishError] = useState<string>('');
  const loadedRef = useRef<string>('');
  const [, setSessionExercises] = useState<SessionExercise[]>([]);
  const [seIdByIndex, setSeIdByIndex] = useState<Record<number, string>>({});

  // (D) /entrenar NO crea sesiones: sin sesión activa se redirige a Inicio
  // (único punto de creación, §fuente de verdad TrainingSession).
  const [redirectHome, setRedirectHome] = useState(false);
  const [showCancel, setShowCancel] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelComment, setCancelComment] = useState('');
  const [showAbandon, setShowAbandon] = useState(false);
  const [abandonReason, setAbandonReason] = useState('');
  const [abandonComment, setAbandonComment] = useState('');
  const [showAddEx, setShowAddEx] = useState(false);
  const [addExOptions, setAddExOptions] = useState<Gym.Exercise[]>([]);
  const [addExReason, setAddExReason] = useState('');
  const [addExComment, setAddExComment] = useState('');
  const [swapReason, setSwapReason] = useState('');
  const [swapComment, setSwapComment] = useState('');

  // Variant picker state
  const [showVariantPicker, setShowVariantPicker] = useState(false);
  const [variantContext, setVariantContext] = useState<VariantContext | null>(null);

  // Simplificación: secundarios plegados tras un acceso discreto "Más".
  const [showMore, setShowMore] = useState(false);
  // Consulta de dolor POST-ejercicio: cola de índices pendientes (una sola
  // vez por ejercicio; en superserie, al cerrar el bloque completo).
  const [painQueue, setPainQueue] = useState<number[]>([]);
  const painAskedRef = useRef<Set<string>>(new Set());
  const pendingAdvanceRef = useRef<number | null>(null);
  // Tipo de descanso entre ejercicios: 'ex' habitual → 'ss' dentro de bloque → 'block' fin de ronda.
  const [restBetweenKind, setRestBetweenKind] = useState<'ex' | 'ss' | 'block'>('ex');

  // Pain toggle state

  const load = async () => {
    // `active` queda fuera del try: si algo revienta, el catch sabe si hay
    // sesión (nunca expulsar) o no (redirigir como siempre).
    let active: Awaited<
      ReturnType<typeof import('@/services/training/sessionStore').getActiveSession>
    > | null = null;
    try {
      const { getActiveSession, getSessionExercises: getSE } =
        await import('@/services/training/sessionStore');
      // PRIORIDAD 1: sesion activa por activeSessionId (nunca calendario por encima).
      active = await getActiveSession().catch(() => null);
      if (
        active &&
        active.calendarDate === today &&
        ['READY', 'IN_PROGRESS', 'PAUSED', 'COMPLETING'].includes(active.sessionStatus)
      ) {
        // Verificar que la sesion tenga ejercicios en la DB antes de usarla.
        let seCount = await getSE(active.sessionId)
          .then(l => l.length)
          .catch(() => 0);
        if (seCount === 0) {
          // Reconstrucción defensiva: si la sesión existe pero quedó sin ejercicios
          // (creación incompleta, sync, corrupción local), se rearma desde la rutina
          // para que el usuario nunca quede bloqueado teniendo rutina armada.
          try {
            const { getDayExercises } = await import('@/utils/routine');
            const { getActiveVersion, PROFILE_SCOPE } =
              await import('@/services/planning/cycleVersions');
            const pv = await getActiveVersion(PROFILE_SCOPE).catch(() => null);
            const cycle = (pv?.cycle ?? {
              weekMap: [null, null, null, null, null, null, null],
              trainingDays: [],
            }) as any;
            let dayN: number | null = await validTrainingDayN(
              active.actualDay ?? active.plannedDay ?? null,
              cycle
            );
            if (dayN !== null) {
              const dayExs = await getDayExercises(dayN, cycle);
              if (dayExs.length > 0) {
                const { v4: uuid } = await import('uuid');
                const { setRecordIdFor } = await import('@/services/training/domain');
                const { resolveSetType } = await import('@/services/training/setPlanner');
                const now = new Date().toISOString();
                for (let i = 0; i < dayExs.length; i++) {
                  const p: any = dayExs[i];
                  const plan =
                    p.series && p.series.length > 0
                      ? p.series.map((s: any, k: number) => ({
                          order: k + 1,
                          reps: s.reps,
                          weight: s.weight ?? null,
                          setType: resolveSetType(p.seriesType),
                        }))
                      : Array.from({ length: p.sets }, (_: unknown, k: number) => ({
                          order: k + 1,
                          reps: p.reps,
                          weight: p.weight ?? null,
                          setType: resolveSetType(p.seriesType),
                        }));
                  const se: any = {
                    sessionExerciseId: uuid(),
                    sessionId: active.sessionId,
                    exerciseId: p.exId || p.id,
                    exerciseName: p.name,
                    routineExerciseId: p.routineExerciseId,
                    order: i,
                    planned: true,
                    completed: false,
                    status: 'PENDING',
                    plannedSetCount: plan.length,
                    actualSetCount: 0,
                    plannedSets: plan,
                    restSec: p.restSec,
                    restBetweenExercisesSec: p.restBetweenExercisesSec,
                    transitionRestSec: p.transitionRestSec,
                    seriesType: resolveSetType(p.seriesType),
                    tempo: p.tempo,
                    targetRir: p.rir,
                    targetRpe: p.rpe,
                    notes: p.notes,
                    supersetId: p.supersetId ?? null,
                    supersetOrder: p.supersetOrder ?? null,
                    createdAt: now,
                    updatedAt: now,
                  };
                  await db.sessionExercises.put(se);
                  for (const ps of plan) {
                    await db.setRecords.put({
                      setRecordId: setRecordIdFor(se.sessionExerciseId, ps.order),
                      sessionId: active.sessionId,
                      sessionExerciseId: se.sessionExerciseId,
                      exerciseId: p.exId || p.id,
                      order: ps.order,
                      setType: ps.setType ?? 'NORMAL',
                      plannedReps: ps.reps,
                      plannedWeight: ps.weight ?? null,
                      actualReps: ps.reps,
                      actualWeight: null,
                      status: 'PENDING',
                      createdAt: now,
                      updatedAt: now,
                    });
                  }
                }
                seCount = await getSE(active.sessionId)
                  .then(l => l.length)
                  .catch(() => 0);
              }
            }
          } catch {
            /* si no se puede reconstruir, se conserva el comportamiento anterior */
          }
        }
        if (seCount > 0) {
          // Rutina cambiada antes de acumular datos reales en una sesión READY:
          // reiniciar sobre la rutina vigente (nunca bloquear; nada acumulado se pierde).
          if (active.sessionStatus === 'READY') {
            const accumulated = await sessionHasAccumulatedData(active.sessionId);
            if (!accumulated) {
              let currentRoutineId: string | null = null;
              try {
                const { getActiveRoutineId } = await import('@/services/storage/routineStore');
                currentRoutineId = await getActiveRoutineId().catch(() => null);
              } catch {
                /* noop */
              }
              if (currentRoutineId && active.routineId && currentRoutineId !== active.routineId) {
                await rescueRestart('CANCELLED', 'Rutina cambiada');
                return;
              }
            }
          }
          // La sesión activa de HOY es la fuente de verdad. Se adopta SIEMPRE,
          // aunque la planificación haya cambiado fuera (bug: limpiar + rebotar
          // a Inicio dejaba la pestaña inaccesible con la sesión en curso).

          setSession(active);
          setSessionStatus(active.sessionStatus);
          setRutinaName(active.routineName || 'Rutina');
          setRoutineId(active.routineId);
          setDayName(
            active.actualDayName ||
              (active.actualDay !== null && active.actualDay !== undefined
                ? `Día N°${active.actualDay}`
                : 'Descanso')
          );
          setPlannedDayN(active.plannedDay);
          setActualDayN(active.actualDay);
          setPlannedName(active.plannedDayName || '');
          setWeekNumber(active.weekNumber || 1);
          setSessionStartTime(active.startedAt || active.createdAt);
          setSessionId(active.sessionId);
          setSessionStatus(active.sessionStatus);
          await handleSessionLoaded(active as any);
          return;
        } else {
          // Sesión de HOY SIN ejercicios: se intenta cargar desde la rutina sin
          // depender de la sesión (último recurso antes de volver a Inicio).
          setRedirectHome(true);
          return;
        }
      }
      let hasCrossDateSession = false;
      if (
        active &&
        active.calendarDate !== today &&
        ['IN_PROGRESS', 'PAUSED', 'READY'].includes(active.sessionStatus)
      ) {
        // Banner por sessionId (no por fecha): continuar / finalizar / abandonar.
        hasCrossDateSession = true;
        const { getSessionExercises } = await import('@/services/training/sessionStore');
        const seList = await getSessionExercises(active.sessionId).catch(() => []);
        setResumeBanner({
          sessionId: active.sessionId,
          calendarDate: active.calendarDate,
          routineName: active.routineName || 'Rutina',
          dayName: active.actualDayName || '',
          status: active.sessionStatus,
          exerciseCount: seList.length,
        } as never);
      }
      // (D) Sin sesión activa /entrenar NO crea nada: se limpia el espejo legacy
      // (hoy solo vivo en localStorage) y se vuelve a Inicio, único punto de
      // creación de sesiones. Si hay sesión activa de otra fecha ya se seteó el
      // banner de reanudación arriba.
      try {
        localStorage.removeItem(`session:active:${today}`);
      } catch {
        /* noop */
      }
      if (hasCrossDateSession) {
        setExs([]);
        return;
      }
      // Sin sesión activa: buscar sesión abandonada/cancelada no finalizada para retomar.
      if (!active) {
        try {
          const all = await db.trainingSessions.toArray().catch(() => []);
          const resumable = all
            .filter(
              (s: any) =>
                s &&
                ['ABANDONED', 'CANCELLED'].includes(s.sessionStatus) &&
                s.sessionStatus !== 'COMPLETED' &&
                s.sessionStatus !== 'PARTIAL'
            )
            .sort(
              (a: any, b: any) =>
                new Date(b.updatedAt || b.createdAt || 0).getTime() -
                new Date(a.updatedAt || a.createdAt || 0).getTime()
            )[0];
          if (resumable) {
            const { getSessionExercises } = await import('@/services/training/sessionStore');
            const seList = await getSessionExercises(resumable.sessionId).catch(() => []);
            setResumeBanner({
              sessionId: resumable.sessionId,
              calendarDate: resumable.calendarDate,
              routineName: resumable.routineName || 'Rutina',
              dayName: resumable.actualDayName || resumable.plannedDayName || '',
              status: resumable.sessionStatus,
              exerciseCount: seList.length,
            } as never);
            setExs([]);
            return;
          }
        } catch {
          /* noop */
        }
        setRedirectHome(true);
      }
    } catch {
      // Error de carga (red, Dexie, catálogo): si hay sesión, se queda en la
      // pestaña y se muestra lo que haya (estado vacío navegable).
      if (!active) {
        setRedirectHome(true);
      }
    }
  };

  // carga inicial + escucha cambios de día desde Inicio
  // `load` se recrea en cada render: el efecto (y sus listeners) llaman siempre
  // a la versión más reciente vía ref, sin re-ejecutar el efecto por eso.
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    migrateSessionOverridesFromLocalStorage().catch(() => {});
    ensureSeeded()
      .then(() => loadRef.current())
      .catch(() => {});
    const onFocus = () => loadRef.current();
    const onCustom = () => {
      loadedRef.current = '';
      loadRef.current();
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (['IN_PROGRESS', 'PAUSED', 'COMPLETING'].includes(sessionStatusRef.current)) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('routineChange', onCustom as EventListener);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('routineChange', onCustom as EventListener);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [loadSession]);

  // Restaura painAskedRef desde painLogs para persistir el "ya respondió"
  // entre sesiones: si ya hay un registro de dolor para este ejercicio hoy,
  // no se volverá a preguntar al recuperar la sesión.
  useEffect(() => {
    let alive = true;
    (async () => {
      if (!alive || !sessionId) {
        return;
      }
      import('@/services/storage/db').then(async ({ db }) => {
        if (!alive) {
          return;
        }
        const today = todayKey();
        if (!exs || exs.length === 0) {
          return;
        }
        const promises = exs.map(async ex => {
          if (!alive) {
            return;
          }
          const existing = await db.painLogs
            .where({ exerciseId: ex.exId, localDate: today })
            .first()
            .catch(() => null);
          if (existing) {
            painAskedRef.current.add(ex.exId);
          }
        });
        await Promise.all(promises);
      });
    })();
    return () => {
      alive = false;
    };
  }, [sessionId, exs]);

  const cur = exs[current];
  const curExId = cur?.exId;

  // Última ejecución real del ejercicio actual (solo lectura del historial; sin duplicar estado).
  useEffect(() => {
    let alive = true;
    setLastExec(null);
    if (!curExId) {
      return;
    }
    import('@/services/history')
      .then(async ({ getLastExecutionByExercise }) => {
        const l = await getLastExecutionByExercise(curExId);
        if (alive && l) {
          setLastExec(l);
        }
      })
      .catch(() => {
        /* noop */
      });
    return () => {
      alive = false;
    };
  }, [curExId]);

  // Pain alert hook
  const { painAlert, dismissPainAlert } = usePainAlert({
    currentExercise: cur,
    enabled: true,
  });

  const tableInitial = useMemo(() => {
    const arr = logs[current] || [];
    const completed: Record<number, { weight: number | null; reps: number; durationSec?: number }> =
      {};
    const skipped: number[] = [];
    arr.forEach((v: unknown, i: number) => {
      if (!v) {
        return;
      }
      const s = v as {
        skipped?: boolean;
        weight?: number | null;
        reps?: number;
        actualWeight?: number | null;
        actualReps?: number;
        actualDurationSec?: number;
        status?: string;
      };
      // Solo las series realmente CONFIRMADAS cuentan como hechas. Las
      // PENDING sembradas por createSession nunca se marcan como completadas.
      if (s.status === 'SKIPPED' || s.skipped === true) {
        skipped.push(i);
        return;
      }
      if (s.status !== 'COMPLETED') {
        return;
      }
      const raw = s.actualWeight ?? s.weight ?? null;
      const weight = raw === null || raw === undefined ? null : Number(raw);
      const reps = Number(s.actualReps ?? s.reps ?? 0);
      completed[i] = {
        weight,
        reps,
        durationSec: typeof s.actualDurationSec === 'number' ? s.actualDurationSec : undefined,
      };
    });
    return { completed, skipped };
  }, [logs, current]);
  const progress = exs.length
    ? Math.round((Object.keys(done).filter(k => done[Number(k)]).length / exs.length) * 100)
    : 0;
  const completedSets = Object.keys(logs).reduce(
    (sum, k) =>
      sum +
      (logs[Number(k)] || []).filter(
        (s: unknown) => !!s && (s as { status?: string }).status === 'COMPLETED'
      ).length,
    0
  );
  const totalSets = exs.reduce((sum, ex) => sum + (ex.plannedSets ?? ex.sets), 0);
  const defaultRest = methodIdRef.current
    ? (getMethod(methodIdRef.current)?.defaults.restSeconds ?? 90)
    : 90;
  // Descanso REAL del ejercicio: si la rutina definió uno, manda sobre el default del método.
  const restForExercise = cur?.restSec && cur.restSec > 0 ? cur.restSec : defaultRest;
  const restBetweenMax =
    restBetweenKind === 'ss'
      ? (cur?.transitionRestSec ?? 15)
      : (cur?.restBetweenExercisesSec ?? cur?.restSec ?? 120);
  const doneInCur = (logs[current] || []).filter(
    (l: unknown) => !!l && (l as { status?: string }).status === 'COMPLETED'
  ).length;

  // Navegación entre ejercicios: solo cambia el índice visible, persiste la
  // posición en la sesión (reload/offline la recupera) y actualiza el coach.
  // Nunca reconstruye la sesión ni toca series.
  // BLOQUEO: no se puede avanzar hacia adelante si hay un descanso activo (entre series o entre ejercicios).
  const goToExercise = (nextIdx: number, force = false) => {
    if (nextIdx < 0 || nextIdx >= exs.length) {
      return;
    }
    // Con una consulta de dolor pendiente hay que responder antes de seguir.
    if (!force && painQueue.length > 0) {
      return;
    }
    if (!force && restLocked) {
      return; // mientras el rest corre no se mueve entre ejercicios; force sólo interno
    }
    setCurrent(nextIdx);
    nextCoach(nextIdx);
    const sid = sessionId;
    if (sid) {
      import('@/services/training/sessionStore')
        .then(({ updateSession }) =>
          updateSession(sid, { currentExerciseIndex: nextIdx }).catch(() => null)
        )
        .catch(() => {});
    }
  };

  // Indice del ejercicio de superserie al que pertenece i (null = suelto).
  const supersetBlock = (i: number): number[] | null => {
    const id = exs[i]?.supersetId;
    if (!id) {
      return null;
    }
    const blk = exs
      .map((e, j) => ({ e, j }))
      .filter(x => x.e.supersetId === id)
      .sort((a, b) => (a.e.supersetOrder ?? 0) - (b.e.supersetOrder ?? 0))
      .map(x => x.j);
    return blk.length >= 2 ? blk : null;
  };

  // Número de bloque en la sesión (1.º, 2.º…), derivado de los datos reales.
  const supersetNumber = (i: number): number => {
    const id = exs[i]?.supersetId;
    if (!id) {
      return 0;
    }
    const first = exs.findIndex(e => e.supersetId === id);
    const ids: string[] = [];
    for (const e of exs.slice(0, first)) {
      if (e.supersetId && e.supersetId !== id && !ids.includes(e.supersetId)) {
        ids.push(e.supersetId);
      }
    }
    return ids.length + 1;
  };

  // ¿El ejercicio j todavía tiene series pendientes? (registros = fuente de verdad)
  const hasPendingSets = async (j: number): Promise<boolean> => {
    if (done[j]) {
      return false;
    }
    const sid = seIdByIndex[j];
    if (!sid) {
      return !done[j];
    }
    const rs = await import('@/services/training/sessionStore')
      .then(({ getSetRecords }) => getSetRecords(sid))
      .catch(() => []);
    const doneN = rs.filter(x => x.status === 'COMPLETED' || x.status === 'SKIPPED').length;
    // El plan real es lo que dicen los registros (incluye series extra agregadas).
    const planned = Math.max(exs[j]?.plannedSets ?? exs[j]?.sets ?? 0, rs.length);
    return doneN < planned;
  };

  // Pide la(s) consulta(s) de dolor pendiente(s) y define a dónde seguir
  // cuando el usuario responda. Una sola vez por ejercicio.
  const queuePain = (idxs: number[]) => {
    const fresh = idxs.filter(i => !painAskedRef.current.has(exs[i]?.exId || ''));
    if (fresh.length === 0) {
      return;
    }
    fresh.forEach(i => painAskedRef.current.add(exs[i]?.exId || ''));
    const blk = supersetBlock(fresh[0]);
    let target: number | null = null;
    if (blk) {
      const after = Math.max(...blk) + 1;
      target = after < exs.length ? after : null;
    } else {
      target = fresh[0] + 1 < exs.length ? fresh[0] + 1 : null;
    }
    pendingAdvanceRef.current = target;
    // El descanso arranca YA al terminar el ejercicio: la pregunta de dolor se
    // muestra dentro del reloj (arriba) y el temporizador corre sin esperar la
    // respuesta. Mismo destino y duración que al responder.
    if (target !== null && restSec <= 0 && restBetweenExSec <= 0) {
      const nextEx = exs[target];
      const d =
        nextEx?.restBetweenExercisesSec && nextEx.restBetweenExercisesSec > 0
          ? nextEx.restBetweenExercisesSec
          : 120;
      setRestBetweenKind('ex');
      startRestBetweenEx(d);
    }
    setPainQueue(prev => [...prev, ...fresh.filter(i => !prev.includes(i))]);
    if (fresh[0] !== current) {
      setCurrent(fresh[0]);
    }
  };

  // Avance DENTRO de un bloque de superserie: alterna en orden A→B→C con
  // vuelta al primero que tenga pendientes (nueva ronda). Transición corta
  // dentro de la ronda, descanso principal al cerrarla y consulta de dolor
  // al completar el bloque. Usa los registros (fuente de verdad) para decidir.
  const advanceInBlock = async (isExDone: boolean): Promise<boolean> => {
    const blk = supersetBlock(current);
    if (!blk) {
      return false;
    }
    const pos = blk.indexOf(current);
    const forward: number[] = [];
    for (const j of blk.slice(pos + 1)) {
      if (await hasPendingSets(j)) {
        forward.push(j);
      }
    }
    if (forward.length > 0) {
      const d = exs[forward[0]]?.transitionRestSec ?? 15;
      if (d > 0) {
        setRestBetweenKind('ss');
        startRestBetweenEx(d);
      }
      goToExercise(forward[0], true);
      return true;
    }
    const before: number[] = [];
    for (const j of blk.slice(0, pos)) {
      if (await hasPendingSets(j)) {
        before.push(j);
      }
    }
    if (before.length > 0) {
      const first = exs[before[0]];
      const d = first?.restBetweenExercisesSec ?? first?.restSec ?? 120;
      setRestBetweenKind('block');
      startRestBetweenEx(d);
      goToExercise(before[0], true);
      return true;
    }
    if (!isExDone) {
      startRest(restForExercise);
      return true;
    }
    queuePain(blk);
    return true;
  };

  // Tras responder la última consulta: arrancar el descanso y pasar al siguiente.
  const handlePainAnswered = () => {
    const rest = painQueue[0] !== undefined ? painQueue : [];
    const next = rest.slice(1);
    if (next.length > 0) {
      setPainQueue(next);
      setCurrent(next[0]);
      const sid = sessionId;
      if (sid) {
        import('@/services/training/sessionStore')
          .then(({ updateSession }) =>
            updateSession(sid, { currentExerciseIndex: next[0] }).catch(() => null)
          )
          .catch(() => {});
      }
      return;
    }
    setPainQueue([]);
    const target = pendingAdvanceRef.current;
    pendingAdvanceRef.current = null;
    if (target !== null && target < exs.length) {
      const nextEx = exs[target];
      const d =
        nextEx?.restBetweenExercisesSec && nextEx.restBetweenExercisesSec > 0
          ? nextEx.restBetweenExercisesSec
          : 120;
      // El descanso suele estar corriendo ya (arrancó al terminar el ejercicio);
      // solo se arranca si terminó — o no hubo — antes de responder.
      if (restBetweenExSec <= 0 && restSec <= 0) {
        setRestBetweenKind('ex');
        startRestBetweenEx(d);
      }
      setCurrent(target);
      const sid = sessionId;
      if (sid) {
        import('@/services/training/sessionStore')
          .then(({ updateSession }) =>
            updateSession(sid, { currentExerciseIndex: target }).catch(() => null)
          )
          .catch(() => {});
      }
    }
  };

  // Overlay de descanso bloqueante (mobile y desktop): un único punto de montaje.
  // Con una consulta de dolor pendiente, la pregunta vive ARRIBA del reloj en el
  // mismo diálogo: el temporizador corre mientras se responde.
  const painForOverlay =
    painQueue.length > 0 && exs[painQueue[0]] ? (
      <ExercisePainPrompt
        key={exs[painQueue[0]].exId}
        exerciseId={exs[painQueue[0]].exId}
        exerciseName={exs[painQueue[0]].name}
        onAnswered={handlePainAnswered}
      />
    ) : null;
  const nextSeriesInfo = (() => {
    if (restSec > 0 && cur) {
      const doneCount = (logs[current] || []).length;
      const total = cur.plannedSetValues?.length || cur.sets || 1;
      const nextIdx = Math.min(doneCount, total - 1);
      const planned = cur.plannedSetValues?.[nextIdx];
      const w = planned?.weight ?? cur.weight;
      const r = planned?.reps ?? cur.reps;
      const dur = planned?.targetDurationSec ?? cur.targetDurationSec;
      // DURATION se mide en segundos; el lastre (si existe) acompaña, no reemplaza.
      const detail =
        cur.measurementMode === 'DURATION'
          ? `${dur ?? 0} s${w ? ` · ${w} kg` : ''}`
          : `${r ?? 0} reps${w ? ` · ${w} kg` : ''}`;
      return {
        exerciseName: cur.name,
        setLabel: `Serie ${Math.min(doneCount + 1, total)} de ${total}`,
        detail,
      };
    }
    return undefined;
  })();

  const restOverlay =
    restBetweenExSec > 0 || restSec > 0 ? (
      <RestTimerOverlay
        seconds={restBetweenExSec > 0 ? restBetweenExSec : restSec}
        label={restBetweenExSec > 0 ? 'Macrodescanso' : 'Microdescanso'}
        onAdjust={restBetweenExSec > 0 ? adjustRestBetweenEx : adjustRest}
        onFinish={restBetweenExSec > 0 ? skipRestBetweenEx : skipRest}
        question={painForOverlay ?? undefined}
        nextSeries={restSec > 0 ? nextSeriesInfo : undefined}
      />
    ) : null;

  const nextCoach = async (nextIdx: number) => {
    if (nextIdx >= exs.length) {
      return;
    }
    const nxt = exs[nextIdx];
    const { unifiedCompletedSets } = await import('@/services/history');
    const hist = (await unifiedCompletedSets(nxt.exId)).slice(-3);
    if (hist.length === 0) {
      setCoach({
        reason: `Primera vez con ${nxt.name}. Empezamos conservador con ${nxt.weight ?? 0}kg y vemos cómo respondés.`,
        suggested_weight: nxt.weight ?? undefined,
        isQuestion: false,
      });
    } else {
      const ctx: any = await buildTrainingContext(nxt.exId, nxt.name);
      // fatiga acumulada
      const totalDone = Object.keys(done).length;
      ctx.fatiga = totalDone >= 2 ? 'moderada' : ctx.fatiga;
      const { aiService } = await import('@/services/ai/aiService');
      const rec = await aiService.generateRecommendation(ctx).catch(() => ({
        reason: `Vamos con ${nxt.weight ?? 0}kg × ${nxt.reps}.`,
        suggested_weight: nxt.weight ?? undefined,
      }));
      setCoach(rec);
    }
  };

  const handleSetDone = async (
    setIdx: number,
    w: number | null,
    r: number,
    _neg?: { reps: number; weight: number }, // serie negativa retirada por el momento
    obs?: string,
    loadText?: string,
    modeR?: boolean,
    durSec?: number,
    setTypeOverride?: import('@/services/training/domain').SetType // p. ej. NEGATIVE
  ): Promise<boolean> => {
    if (!cur || !session) {
      return false;
    }
    // Descanso corriendo: no se confirma ninguna serie (ni OK ni omitir); sólo
    // se pueden editar reps/peso/duración de la próxima serie pendiente.
    if (restLocked) {
      return false;
    }
    const seId = seIdByIndex[current] || cur.seId;
    if (!seId) {
      setFinishError('Sin SessionExercise para este ejercicio: recargá la pestaña.');
      return false;
    }
    const { confirmSetRecord, saveExerciseObservation, updateSession, getSetRecords } =
      await import('@/services/training/sessionStore');
    const { resolveSetType } = await import('@/services/training/setPlanner');
    // Primera confirmación de la sesión: READY → IN_PROGRESS (la máquina de
    // estados exige pasar por IN_PROGRESS antes de cualquier avance).
    if (sessionStatusRef.current === 'READY') {
      try {
        const nx = await transitionSession(session.sessionId, 'IN_PROGRESS');
        setSession(nx);
        setSessionStatus('IN_PROGRESS');
      } catch {
        /* noop */
      }
    }
    // Tipo de serie de ESTA serie: el plan por serie es la fuente de verdad;
    // si no lo define, se usa el tipo planificado del ejercicio en la rutina.
    // Nunca se sobrescribe a NORMAL un plan de pirámide/descenso.
    const setType =
      setTypeOverride ?? cur.plannedSetValues?.[setIdx]?.setType ?? resolveSetType(cur.seriesType);
    // Peso vacío → null real. Nunca ""→0 ni Number("")→0.
    const weightOrNull = w === undefined ? null : w;
    // P1: modalidad canónica; históricos sin modalidad se tratan como WEIGHT_REPS.
    const mode = cur.measurementMode ?? 'WEIGHT_REPS';
    // upsert idempotente por setRecordId: recargar nunca duplica (§18)
    await confirmSetRecord({
      sessionId: session.sessionId,
      sessionExerciseId: seId,
      exerciseId: cur.exId,
      order: setIdx + 1,
      setType,
      observation: obs || undefined,
      // Valor + unidad originales tipeados (ej: "45 lb"): loadModel hace la
      // conversión y aquí se conserva la entrada tal cual.
      actualLoadText: loadText,
      modeR: !!modeR,
      ...(mode === 'DURATION'
        ? {
            // DURATION: segundos reales + por qué terminó; lastre opcional, sin reps.
            actualWeight: weightOrNull,
            actualDurationSec: Math.max(0, Math.round(durSec ?? 0)),
            finishReason:
              (durSec ?? 0) >=
              (cur.plannedSetValues?.[setIdx]?.targetDurationSec ?? cur.targetDurationSec ?? 0)
                ? ('target_reached' as const)
                : ('finished_early' as const),
          }
        : {
            actualReps: r,
            // WEIGHT_REPS y REPS admiten peso vacío (null); REPS puede llevar lastre.
            actualWeight: weightOrNull,
          }),
    });
    // Serie negativa retirada por el momento (no se registra; el campo `_neg`
    // se conserva en la firma por compatibilidad). Nada histórico se borra.
    if (obs) {
      await saveExerciseObservation({
        sessionId: session.sessionId,
        sessionExerciseId: seId,
        exerciseId: cur.exId,
        text: obs,
      }).catch(() => null);
    }
    // vista local
    const arr = [...(logs[current] || [])];
    const now = new Date().toISOString();
    const planForSet = cur.plannedSetValues?.[setIdx];
    arr[setIdx] = {
      weight: weightOrNull,
      reps: r,
      setType,
      modeR: !!modeR,
      obs,
      setRecordId: '',
      sessionId: session?.sessionId || '',
      sessionExerciseId: seId,
      exerciseId: cur?.exId || '',
      order: setIdx,
      plannedReps: planForSet?.reps ?? cur?.reps ?? 0,
      plannedWeight: planForSet?.weight ?? cur?.weight ?? null,
      actualReps: mode === 'DURATION' ? undefined : r,
      actualWeight: weightOrNull,
      actualDurationSec: mode === 'DURATION' ? Math.max(0, Math.round(durSec ?? 0)) : undefined,
      status: 'COMPLETED' as const,
      createdAt: now,
      updatedAt: now,
    };
    const nlogs = { ...logs, [current]: arr };
    setLogs(nlogs);
    await updateSession(session.sessionId, {
      currentExerciseId: cur.exId,
      currentExerciseIndex: current,
      currentSetIndex: setIdx + 1,
    }).catch(() => null);
    const recs = await getSetRecords(seId).catch(() => []);
    // Plan incluye series extra agregadas: los registros son la fuente de verdad.
    const plannedCount = Math.max(exs[current]?.plannedSets ?? cur.sets, recs.length);
    const doneCount = recs.filter(x => x.status === 'COMPLETED').length;
    const isExDone = doneCount >= plannedCount && plannedCount > 0;
    const blk = supersetBlock(current);
    if (blk) {
      // SUPERSSERIE: alterna los ejercicios del bloque en orden (A1→B1→C1),
      // descanso al fin de la ronda, y la consulta de dolor al cerrar el bloque.
      if (isExDone) {
        setDone({ ...done, [current]: true });
        saveDecision({
          date: today,
          type: 'accept',
          exercise: cur.name,
          reason: coach?.reason,
          contextSnapshot: { weight: weightOrNull, reps: r },
        });
        try {
          if (navigator.vibrate) {
            navigator.vibrate(12);
          }
        } catch {
          /* noop */
        }
      }
      await advanceInBlock(isExDone);
    } else if (isExDone) {
      setDone({ ...done, [current]: true });
      saveDecision({
        date: today,
        type: 'accept',
        exercise: cur.name,
        reason: coach?.reason,
        contextSnapshot: { weight: weightOrNull, reps: r },
      });
      try {
        if (navigator.vibrate) {
          navigator.vibrate(12);
        }
      } catch {
        /* noop */
      }
      // Ejercicio terminado: consultar dolor UNA vez, antes del siguiente.
      // El descanso y el avance se resuelven cuando el usuario responde.
      if (!painAskedRef.current.has(cur.exId)) {
        queuePain([current]);
      } else if (current < exs.length - 1) {
        const nextEx = exs[current + 1];
        const restBetweenEx =
          nextEx?.restBetweenExercisesSec && nextEx.restBetweenExercisesSec > 0
            ? nextEx.restBetweenExercisesSec
            : 120;
        setRestBetweenKind('ex');
        startRestBetweenEx(restBetweenEx);
      }
    } else if (setIdx < plannedCount - 1) {
      // Serie completada pero no es la última: iniciar descanso entre series
      startRest(restForExercise);
    }
    // true = el registro de la serie se guardó (el botón puede mostrar éxito).
    return true;
  };

  const runSafetyCheck = async (painValue?: number) => {
    try {
      const profile = await db.userProfile.get('me');
      const rec: any = (await db.recoveryChecks.get(today)) || null;
      const { check } = await import('@/services/ai/safetyLayer');
      const result = await check({
        recovery: rec
          ? { pain: rec.pain ?? 0, fatigue: rec.fatigue ?? 5, energy: rec.energy ?? 5 }
          : undefined,
        sessionPain: painValue,
        userProfile: profile || {},
        qaHistory: undefined,
      });
      if (result.severity !== 'info') {
        setSafetyAlert({
          severity: result.severity,
          message: result.message,
          referral: result.professionalReferral,
        });
      } else {
        setSafetyAlert(null);
      }
    } catch {
      /* noop */
    }
  };

  const openViewer = async () => {
    if (!cur) {
      return;
    }
    if (cur.exId.startsWith('custom/')) {
      try {
        const { getCustomExercise } = await import('@/services/training/customExercises');
        const c = await getCustomExercise(cur.exId);
        if (c) {
          setViewer({ ...c, gifUrl: c.gifUrl || c.imageDataUrl || '' } as unknown as Gym.Exercise);
          return;
        }
      } catch {
        /* noop */
      }
    }
    if (cur.exId.includes('/')) {
      try {
        const [mm, slug] = cur.exId.split('/');
        const direct = await Gym.fetchOne(mm, slug).catch(() => null);
        if (direct?.gifUrl) {
          setViewer(direct);
          return;
        }
      } catch {}
    }
    // Identidad por ID estable (§2). El nombre sólo sirve como fallback
    // EXACTO y controlado, y siempre queda etiquetado con su fuente.
    // Ver src/services/training/exerciseIdentity.ts
    const { resolveExerciseIdentity, apiMuscleFor, LEGACY_ID_ALIASES, scoreNameMatch } =
      await import('@/services/training/exerciseIdentity');
    const identity = await resolveExerciseIdentity(cur.exId, { legacyName: cur.name });
    const m = apiMuscleFor(identity.muscle || cur.muscle);
    try {
      const aliasId = LEGACY_ID_ALIASES[cur.exId] || LEGACY_ID_ALIASES[identity.exerciseId];
      if (aliasId) {
        const [mm, slug] = aliasId.split('/');
        const ex = await Gym.fetchOne(mm, slug).catch(() => null);
        if (ex?.gifUrl) {
          setViewer(ex);
          return;
        }
      }
      const res = await Gym.fetchByMuscle(m);
      // Pista SÓLO de visualización: elige qué GIF mostrar. Nunca cambia
      // cur.exId ni ningún registro de sesión.
      let best: Gym.Exercise | null = null,
        bestScore = -1;
      for (const ex of res.exercises) {
        const score = scoreNameMatch(cur.name, ex);
        if (score > bestScore) {
          bestScore = score;
          best = ex;
        }
      }
      if (best && bestScore > 0) {
        setViewer(best);
      } else {
        setViewer({
          id: cur.exId,
          slug: cur.exId,
          name: identity.name || cur.name,
          muscle: m,
          bodyPart: 'chest',
          equipment: 'barbell',
          category: 'strength',
          secondaryMuscles: [],
          instructions: [],
          file: '',
          gifUrl: cur.gifUrl || '',
        } as Gym.Exercise);
      }
    } catch {
      setViewer({
        id: cur.exId,
        slug: cur.exId,
        name: cur.name,
        muscle: m,
        bodyPart: 'chest',
        equipment: 'barbell',
        category: 'strength',
        secondaryMuscles: [],
        instructions: [],
        file: '',
        gifUrl: '',
      } as Gym.Exercise);
    }
  };

  const loadSwapOptions = useCallback(async () => {
    if (!cur) {
      return;
    }
    setSwapLoading(true);
    setSwapExplain(null);
    try {
      // Mapa ES→API consolidado (§2): antes estaba duplicado inline acá y en openViewer.
      const { apiMuscleFor, resolveExerciseIdentity } =
        await import('@/services/training/exerciseIdentity');
      const m = apiMuscleFor(cur.muscle);
      const res = await Gym.fetchByMuscle(m);
      // Identidad por ID estable: el nombre sólo como fallback exacto controlado.
      const identity = await resolveExerciseIdentity(cur.exId, { legacyName: cur.name });
      let original: Gym.Exercise | null = null;
      if (cur.exId.startsWith('custom/')) {
        try {
          const { getCustomExercise } = await import('@/services/training/customExercises');
          original = (await getCustomExercise(cur.exId)) as unknown as Gym.Exercise;
        } catch {
          /* noop */
        }
      } else if (identity.exerciseId.includes('/')) {
        try {
          const [mm, slug] = identity.exerciseId.split('/');
          original = (await Gym.fetchOne(mm, slug).catch(() => null)) as unknown as Gym.Exercise;
        } catch {
          /* noop */
        }
      }
      const orig: Gym.Exercise = original || {
        id: cur.exId,
        slug: cur.exId,
        name: identity.name || cur.name,
        muscle: identity.muscle || cur.muscle || m,
        bodyPart: '',
        equipment: '',
        category: '',
        secondaryMuscles: [],
        instructions: [],
        file: '',
        gifUrl: cur.gifUrl || '',
      };
      const ids = res.exercises.map(e => e.id);
      const [recs, logs] = await Promise.all([
        db.setRecords
          .where('exerciseId')
          .anyOf(ids)
          .toArray()
          .catch(() => []),
        db.setLogs
          .where('exerciseId')
          .anyOf(ids)
          .toArray()
          .catch(() => []),
      ]);
      const counts: Record<string, number> = {};
      for (const r of [...recs, ...logs]) {
        const k = (r as { exerciseId: string }).exerciseId;
        counts[k] = (counts[k] || 0) + 1;
      }
      const { listCustomExercises } = await import('@/services/training/customExercises');
      const customs = await listCustomExercises('muscle', orig.muscle).catch(() => []);
      const pool = [...res.exercises, ...(customs as unknown as Gym.Exercise[])];
      const { rankReplacements } = await import('@/services/training/similarity');
      let ranked = rankReplacements(orig, pool, id => counts[id] || 0).slice(0, 12);
      // Fallback: si similarity no da buenos resultados, usar substitutionEngine multi-factor
      if (ranked.length === 0 || ranked[0].score < 40) {
        try {
          const { findAlternatives } = await import('@/services/ai/substitutionEngine');
          const profile = await db.userProfile.get('me');
          const reason = (
            swapReason === 'Molestia / dolor'
              ? 'pain'
              : swapReason === 'Falta de equipamiento'
                ? 'equipment'
                : 'user_request'
          ) as SubstitutionReason;
          const subResult = await findAlternatives(cur.exId, pool, reason, profile || {});
          const mapped = subResult.alternatives.map(a => ({
            exercise: { ...a.exercise, gifUrl: a.exercise.gifUrl || '' } as Gym.Exercise,
            score: a.score,
            factors: [{ key: 'reason', label: 'Razón', detail: a.reason, state: 'match' as const }],
            sharedMuscles: 1,
            sameEquipment: true,
            historyCount: 0,
          }));
          if (mapped.length > ranked.length) {
            ranked = mapped;
          }
        } catch {
          /* noop */
        }
      }
      setSwapOptions(ranked);
      setShowSwap(true);
    } catch {
      /* noop */
    } finally {
      setSwapLoading(false);
    }
  }, [cur, swapReason]);

  const handleSwap = async (newEx: Gym.Exercise) => {
    if (!cur || !session) {
      return;
    }
    const seId = seIdByIndex[current];
    if (!seId) {
      return;
    }
    const reason = swapReason || 'Cambio durante la sesión';
    const { replaceSessionExercise } = await import('@/services/training/sessionStore');
    // historial separado: el original conserva el suyo; el nuevo muestra el propio (§23)
    await replaceSessionExercise(seId, newEx.id, reason, swapComment || undefined, newEx.name);
    saveDecision({
      date: today,
      type: 'swap',
      exercise: cur.name,
      reason: `Cambiado a ${newEx.name}: ${reason}`,
      contextSnapshot: { from: cur.exId, to: newEx.id },
    });
    setExs(prev =>
      prev.map((ex, i) =>
        i === current
          ? {
              ...ex,
              exId: newEx.id,
              name: newEx.name,
              muscle: newEx.muscle,
              gifUrl: newEx.gifUrl,
              swappedFrom: cur.exId,
              replaced: true,
              plannedSets: ex.plannedSets ?? ex.sets,
              seId,
            }
          : ex
      )
    );
    setLogs(p => {
      const n = { ...p };
      delete n[current];
      return n;
    });
    setDone(p => {
      const n = { ...p };
      delete n[current];
      return n;
    });
    setShowSwap(false);
    setSwapOptions([]);
    setSwapReason('');
    setSwapComment('');
    try {
      localStorage.removeItem(`exstate:${today}:${cur.exId}`);
    } catch {
      /* noop */
    }
    const ctx = await buildTrainingContext(newEx.id, newEx.name);
    const { aiService } = await import('@/services/ai/aiService');
    const rec = await aiService.generateRecommendation(ctx).catch(() => ({
      reason: `Vamos con ${cur.weight ?? 0}kg x ${cur.reps}.`,
      suggested_weight: cur.weight ?? undefined,
    }));
    setCoach(rec);
  };

  // Variant Picker Handlers
  const handleVariantSelect = useCallback(
    async (variant: VariantOption) => {
      if (!cur || !session) {
        return;
      }
      const seId = seIdByIndex[current];
      if (!seId) {
        return;
      }

      const reason =
        variantContext?.reason === 'pain' ? 'Molestia / dolor' : 'Cambio durante la sesión';
      const { replaceSessionExercise } = await import('@/services/training/sessionStore');
      await replaceSessionExercise(
        seIdByIndex[current],
        variant.exerciseId,
        reason,
        `Variante seleccionada: ${variant.name} (${variant.reason})`,
        variant.name
      );

      saveDecision({
        date: today,
        type: 'swap',
        exercise: cur.name,
        reason: `Variante por ${variantContext?.reason}: ${variant.name} (score: ${variant.score}%)`,
        contextSnapshot: {
          from: cur.exId,
          to: variant.exerciseId,
          variant: variant.name,
          score: variant.score,
        },
      });

      // Update local state
      const variantEx = exs.find(e => e.exId === variant.exerciseId);
      setExs(prev =>
        prev.map((ex, i) =>
          i === current
            ? {
                ...ex,
                exId: variant.exerciseId,
                name: variant.name,
                muscle: variantEx?.muscle || '',
                gifUrl: variantEx?.gifUrl,
                swappedFrom: cur.exId,
                replaced: true,
                plannedSets: ex.plannedSets ?? ex.sets,
                seId,
              }
            : ex
        )
      );
      setLogs(p => {
        const n = { ...p };
        delete n[current];
        return n;
      });
      setDone(p => {
        const n = { ...p };
        delete n[current];
        return n;
      });

      setShowVariantPicker(false);
      setVariantContext(null);

      // Refresh coach recommendation
      const ctx = await buildTrainingContext(variant.exerciseId, variant.name);
      const { aiService } = await import('@/services/ai/aiService');
      const rec = await aiService.generateRecommendation(ctx).catch(() => ({
        reason: `Vamos con ${cur.weight ?? 0}kg x ${cur.reps}.`,
        suggested_weight: cur.weight ?? undefined,
      }));
      setCoach(rec);
    },
    [
      cur,
      session,
      current,
      today,
      variantContext,
      exs,
      seIdByIndex,
      setCoach,
      setDone,
      setExs,
      setLogs,
    ]
  );

  const restLocked = restSec > 0 || restBetweenExSec > 0;
  // Publica el bloqueo al nav + router + acciones de sesión (rest lock).
  useEffect(() => {
    void import('@/services/training/restLock').then(({ setRestLocked }) => {
      setRestLocked(restLocked);
    });
    return () => {
      void import('@/services/training/restLock').then(({ setRestLocked }) => setRestLocked(false));
    };
  }, [restLocked]);
  const handleSkipWithReason = () => {
    if (restLocked) {
      return;
    }
    setShowSkipReason(true);
  };

  const confirmSkip = async () => {
    if (restLocked) {
      return;
    }
    if (!cur || !session) {
      return;
    }
    // Descanso corriendo: no se omite nada; sólo se edita la próxima serie.
    if (restLocked) {
      return;
    }
    const seId = seIdByIndex[current];
    const reason = skipReason.trim() || 'Decidí no realizarlo';
    if (seId) {
      const { skipSessionExercise } = await import('@/services/training/sessionStore');
      await skipSessionExercise(seId, reason, undefined).catch(() => null);
    }
    saveDecision({
      date: today,
      type: 'skip',
      exercise: cur.name,
      motive: reason,
      reason: coach?.reason,
      contextSnapshot: {},
    });
    setSkipReasons(p => ({ ...p, [current]: reason }));
    setSkipped(p => ({ ...p, [current]: true }));
    setDone({ ...done, [current]: true });
    try {
      localStorage.removeItem(`exstate:${today}:${cur.exId}`);
    } catch {
      /* noop */
    }
    setShowSkipReason(false);
    setSkipReason('');
    // En superserie, saltar un integrante sigue la secuencia del bloque
    // (con transición corta), nunca salta al siguiente suelto del día.
    const blk = supersetBlock(current);
    if (blk) {
      const pos = blk.indexOf(current);
      const forward: number[] = [];
      for (const j of blk.slice(pos + 1)) {
        if (await hasPendingSets(j)) {
          forward.push(j);
        }
      }
      if (forward.length > 0) {
        goToExercise(forward[0], true);
        return;
      }
      const before: number[] = [];
      for (const j of blk.slice(0, pos)) {
        if (await hasPendingSets(j)) {
          before.push(j);
        }
      }
      if (before.length > 0) {
        const d = exs[before[0]]?.transitionRestSec ?? 15;
        if (d > 0) {
          setRestBetweenKind('ss');
          startRestBetweenEx(d);
        }
        goToExercise(before[0], true);
        return;
      }
      const after = Math.max(...blk) + 1;
      if (after < exs.length) {
        goToExercise(after, true);
      }
      return;
    }
    if (current < exs.length - 1) {
      goToExercise(current + 1);
    }
    // si era el ultimo, el usuario finaliza con el boton FINALIZAR ENTRENAMIENTO
  };

  // Resumen calculado: ejercicios/series planificadas vs realizadas, reps, volumen, duracion
  const computeSummary = () => {
    const plannedEx = exs.length;
    const doneIdx: number[] = [];
    const pendingIdx: number[] = [];
    const skippedIdx: number[] = [];
    exs.forEach((_, i) => {
      if (skipped[i]) {
        skippedIdx.push(i);
      } else if (done[i]) {
        doneIdx.push(i);
      } else {
        pendingIdx.push(i);
      }
    });
    let plannedSets = 0,
      completedSets = 0,
      totalReps = 0,
      totalVol = 0;
    const perEx = exs.map((ex, i) => {
      const planned = ex.plannedSets ?? ex.sets;
      plannedSets += planned;
      const arr = logs[i] || [];
      // Solo CONFIRMADAS: createSession pre-crea todos los SetRecords en PENDING.
      const real = arr.filter(s => !!s && s.status === 'COMPLETED');
      completedSets += real.length;
      let r = 0,
        v = 0;
      for (const s of real) {
        const rr = Number(s?.reps ?? s?.actualReps ?? 0),
          ww = Number(s?.weight ?? s?.actualWeight ?? 0);
        r += rr;
        v += rr * ww;
      }
      totalReps += r;
      totalVol += v;
      return {
        i,
        exId: ex.exId,
        name: ex.name,
        plannedSets: planned,
        completedSets: real.length,
        reps: r,
        volume: Math.round(v * 10) / 10,
        done: !!done[i],
        replaced: !!ex.swappedFrom,
        swappedFrom: ex.swappedFrom,
        skipped: !!skipped[i],
        modified: (ex.plannedSets ?? ex.sets) !== ex.sets,
      };
    });
    const exPct = plannedEx ? Math.round((doneIdx.length / plannedEx) * 100) : 0;
    const setPct = plannedSets ? Math.round((completedSets / plannedSets) * 100) : 0;
    const durMin = Math.max(
      0,
      Math.round((Date.now() - new Date(sessionStartTime).getTime()) / 60000)
    );
    return {
      plannedEx,
      completedEx: doneIdx.length,
      pendingIdx,
      skippedIdx,
      perEx,
      plannedSets,
      completedSets,
      totalReps,
      totalVol: Math.round(totalVol * 10) / 10,
      exPct,
      setPct,
      durMin,
      replaced: exs.filter(e => e.swappedFrom).length,
      modified: exs.filter(e => (e.plannedSets ?? e.sets) !== e.sets).length,
    };
  };

  // IN_PROGRESS -> COMPLETING: calcula resumen, detecta pendientes, % muscular, alertas, progreso
  const openFinishModal = async () => {
    if (restLocked) {
      return;
    }
    if (exs.length === 0) {
      return;
    }
    if (Date.now() - finishingAt.current < 3000) {
      return;
    }
    finishingAt.current = Date.now();
    setFinishError('');
    const s = computeSummary();
    const skippedWithReason: Record<number, string> = {};
    for (const i of s.skippedIdx) {
      skippedWithReason[i] = skipReasons[i] || '';
    }
    const init: Record<number, { reason: string; comment: string }> = { ...pendingReasons };
    for (const i of s.pendingIdx) {
      if (!init[i]) {
        init[i] = { reason: '', comment: skipReasons[i] || '' };
      } else if (!init[i].comment && skipReasons[i]) {
        init[i] = { ...init[i], comment: skipReasons[i] };
      }
    }
    setPendingReasons(init);
    // % muscular real (volumen por musculo de series ejecutadas)
    try {
      const volByMuscle: Record<string, number> = {};
      exs.forEach((ex, i) => {
        const arr = (logs[i] || []).filter(s => !!s && s.status === 'COMPLETED');
        if (arr.length === 0) {
          return;
        }
        let v = 0;
        for (const st of arr) {
          v +=
            Number(st?.reps ?? st?.actualReps ?? 0) * Number(st?.weight ?? st?.actualWeight ?? 0);
        }
        const m = (ex.muscle || 'general').toLowerCase();
        volByMuscle[m] = (volByMuscle[m] || 0) + v;
      });
      const tot = Object.values(volByMuscle).reduce((a, b) => a + b, 0);
      setMusclePct(
        Object.entries(volByMuscle)
          .map(([m, v]) => ({ m, pct: tot ? Math.round((v / tot) * 100) : 0 }))
          .sort((a, b) => b.pct - a.pct)
      );
    } catch {}
    // Alertas volumen/frecuencia vs historial (ultimas 3 sesiones del mismo musculo)
    try {
      const alerts: string[] = [];
      const muscles = Array.from(new Set(exs.map(e => (e.muscle || 'general').toLowerCase())));
      for (const m of muscles) {
        const exIds = exs.filter(e => (e.muscle || 'general').toLowerCase() === m).map(e => e.exId);
        if (exIds.length === 0) {
          continue;
        }
        const legacyPast = await db.setLogs
          .where('exerciseId')
          .anyOf(exIds)
          .filter(l => l.completed && toDateKey(l.createdAt) !== today)
          .toArray()
          .catch(() => []);
        const officialPast = await db.setRecords
          .where('exerciseId')
          .anyOf(exIds)
          .toArray()
          .then(rows =>
            (rows as Array<{ status: string; completedAt?: string; createdAt: string }>)
              .filter(
                r => r.status === 'COMPLETED' && toDateKey(r.completedAt || r.createdAt) !== today
              )
              .map(r => ({ createdAt: r.completedAt || r.createdAt }))
          )
          .catch(() => []);
        const past = [...legacyPast, ...officialPast];
        const byDay: Record<string, number> = {};
        for (const l of past) {
          const d = toDateKey(l.createdAt);
          byDay[d] = (byDay[d] || 0) + 1;
        }
        const days = Object.keys(byDay)
          .sort((a, b) => a.localeCompare(b))
          .slice(-3);
        if (days.length >= 2) {
          const avg = days.reduce((a, d) => a + byDay[d], 0) / days.length;
          const todaySets = exs.reduce(
            (a, ex, i) =>
              a +
              ((ex.muscle || 'general').toLowerCase() === m
                ? (logs[i] || []).filter(
                    s => !!s && (s as { status?: string }).status === 'COMPLETED'
                  ).length
                : 0),
            0
          );
          if (todaySets > avg * 1.5) {
            alerts.push(
              `Volumen elevado en ${m}: ${todaySets} series hoy vs prom. ${avg.toFixed(1)} por sesión.`
            );
          }
          const lastDay = days[days.length - 1];
          const gapDays = daysBetween(lastDay, today);
          if (gapDays <= 1) {
            alerts.push(
              `Frecuencia alta en ${m}: última sesión ${lastDay} (hace ${gapDays} día(s)).`
            );
          }
        }
      }
      // progreso por ejercicio vs ultima ejecucion real (excluye hoy)
      const prog: Record<string, string> = {};
      for (const ex of exs) {
        try {
          const { getLastExecutionByExercise } = await import('@/services/history');
          const last: any = await getLastExecutionByExercise(ex.exId);
          if (last && last.date !== today && last.sets?.length) {
            const arr = (logs[exs.indexOf(ex)] || []).filter(
              s => !!s && (s as { status?: string }).status === 'COMPLETED'
            );
            if (arr.length > 0) {
              const lw = Number(last.sets[0]?.weight || 0),
                lr = Number(last.sets[0]?.reps || 0);
              const cw = Number(arr[0]?.weight ?? arr[0]?.actualWeight ?? 0),
                cr = Number(arr[0]?.reps ?? arr[0]?.actualReps ?? 0);
              const dw = Math.round((cw - lw) * 10) / 10,
                dr = cr - lr;
              prog[ex.exId] =
                `Última vez ${last.date}: ${lr}x${lw}kg → hoy ${cr}x${cw}kg (${dr >= 0 ? '+' : ''}${dr} reps, ${dw >= 0 ? '+' : ''}${dw} kg)`;
            } else {
              prog[ex.exId] =
                `Última vez ${last.date}: ${last.sets[0]?.reps}x${last.sets[0]?.weight}kg`;
            }
          } else if (!last) {
            prog[ex.exId] = 'Sin registros anteriores.';
          }
        } catch {}
      }
      setProgressLines(prog);
      setVolumeAlerts(alerts);
    } catch {}
    // transicion controlada a COMPLETING via store central (idempotente si ya esta)
    try {
      const store = await import('@/services/training/sessionStore');
      const targetId = session?.sessionId || sessionId;
      if (targetId) {
        const cur = await store.getSession(targetId).catch(() => null);
        if (
          cur &&
          (cur.sessionStatus === 'IN_PROGRESS' ||
            cur.sessionStatus === 'PAUSED' ||
            cur.sessionStatus === 'READY')
        ) {
          const nx = await store.transitionSession(targetId, 'COMPLETING');
          setSession(nx);
          setSessionStatus('COMPLETING');
          setSessionId(nx.sessionId);
        } else {
          setSessionStatus('COMPLETING');
        }
      } else {
        setSessionStatus('COMPLETING');
      }
    } catch (e: any) {
      setFinishError(e?.message || 'No se pudo pasar a COMPLETING');
    }
    setShowFinishModal(true);
  };

  // Cierre atomico COMPLETING -> COMPLETED/PARTIAL. Si falla el guardado NO finaliza.
  // Cierre atomico COMPLETING -> COMPLETED/PARTIAL (§17: si falla, queda COMPLETING y reintentable).
  // Guard anti doble finalización: el clic repetido (o dos confirmaciones en
  // paralelo) no re-ejecuta el guardado mientras está en vuelo.
  const finishingRef = useRef(false);
  // `opts` permite el cierre anticipado: motivo único para todos los pendientes
  // y sin cuestionario (los valores por defecto de la encuesta son válidos).
  const confirmFinish = async (opts?: {
    pendingReason?: string;
    pendingComment?: string;
    surveyComment?: string;
  }) => {
    if (restLocked) {
      return;
    }
    if (isSaving || finishingRef.current) {
      return;
    }
    finishingRef.current = true;
    setIsSaving(true);
    setFinishError('');
    try {
      const store = await import('@/services/training/sessionStore');
      // 0) Resolver sesion aunque el estado local se haya perdido (recarga, foco, etc.)
      let sess = session;
      const targetId = sess?.sessionId || sessionId;
      if (!sess && targetId) {
        sess = await store.getSession(targetId).catch(() => null);
        if (sess) {
          setSession(sess);
          setSessionId(sess.sessionId);
        }
      }
      if (!sess) {
        // Recuperacion: crea la sesion desde lo visible para no perder el trabajo
        if (!routineId || exs.length === 0) {
          throw new Error(
            'Sin sesión activa: recargá la pestaña Entrenamiento antes de finalizar.'
          );
        }
        const created = await store.createSession({
          routineId,
          routineName: rutinaName || 'Rutina',
          plannedDay: plannedDayN,
          plannedDayName: plannedName || null,
          actualDay: actualDayN,
          actualDayName: dayName || null,
          calendarDate: today,
          weekNumber,
          plannedExercises: exs.map(x => ({
            exId: x.exId,
            name: x.name,
            sets: x.plannedSets ?? x.sets,
            reps: x.reps,
            weight: x.weight,
            muscle: x.muscle,
            gifUrl: x.gifUrl,
            restSec: x.restSec,
            restBetweenExercisesSec: x.restBetweenExercisesSec,
            transitionRestSec: x.transitionRestSec,
            supersetId: x.supersetId ?? null,
            supersetOrder: x.supersetOrder ?? null,
            // P1: modalidad + duración objetivo.
            measurementMode: x.measurementMode,
            targetDurationSec: x.targetDurationSec,
            plannedSets: x.plannedSetValues?.map((p, k) => ({
              order: p.order ?? k + 1,
              reps: p.reps,
              weight: p.weight ?? null,
              targetDurationSec: p.targetDurationSec,
            })),
          })),
        });
        sess = await store.transitionSession(created.sessionId, 'IN_PROGRESS');
        setSession(sess);
        setSessionId(sess.sessionId);
      }
      // Asegurar COMPLETING de forma idempotente antes de cerrar
      const fresh0 = await store.getSession(sess.sessionId).catch(() => null);
      // Doble finalización: si la sesión ya está finalizada, no se repite el
      // guardado; se limpia el estado activo y se vuelve a Inicio.
      if (fresh0 && (store.FINAL_STATES as string[]).includes(fresh0.sessionStatus)) {
        try {
          await store.clearActiveSession();
        } catch {
          /* noop */
        }
        localStorage.removeItem(`session:active:${today}`);
        setSessionStatus(fresh0.sessionStatus);
        setShowFinishModal(false);
        setIsSaving(false);
        navigate('/', { replace: true });
        return;
      }
      if (
        fresh0 &&
        (fresh0.sessionStatus === 'IN_PROGRESS' ||
          fresh0.sessionStatus === 'PAUSED' ||
          fresh0.sessionStatus === 'READY')
      ) {
        sess = await store.transitionSession(sess.sessionId, 'COMPLETING');
        setSession(sess);
        setSessionStatus('COMPLETING');
      } else if (fresh0 && fresh0.sessionStatus !== 'COMPLETING') {
        throw new Error(
          `La sesión está en estado ${fresh0.sessionStatus}: no se puede finalizar desde ahí.`
        );
      }
      const seList = await store.getSessionExercises(sess.sessionId);
      const allSets: import('@/services/training/domain').SetRecord[] = [];
      for (const se of seList) {
        const rs = await store.getSetRecords(se.sessionExerciseId).catch(() => []);
        allSets.push(...rs);
      }
      const s = computeSummary();
      for (const i of s.pendingIdx) {
        const pr = pendingReasons[i];
        const reason = opts?.pendingReason ?? pr?.reason;
        if (!reason) {
          setFinishError(`Falta motivo para "${exs[i]?.name || 'ejercicio'}".`);
          setIsSaving(false);
          return;
        }
      }
      // pendientes declarados -> SKIPPED con motivo (conserva series hechas, §6)
      for (const i of s.pendingIdx) {
        const seId = seIdByIndex[i];
        const pr = pendingReasons[i];
        const reason = opts?.pendingReason ?? pr?.reason;
        const comment = opts?.pendingComment ?? pr?.comment;
        if (seId && reason) {
          await store.skipSessionExercise(seId, reason, comment || undefined).catch(() => null);
        }
      }
      const { validateSurvey } = await import('@/services/training/domain');
      const fs = finishSurvey || {};
      const surveyInput = {
        sessionId: sess.sessionId,
        userId: 'me',
        calendarDate: today,
        sessionRating: Number(fs.sessionRating ?? 3),
        pain: Number(fs.pain ?? 0),
        painZone: String(fs.painZone || ''),
        painDetail: String(fs.painDetail || ''),
        comment: String(opts?.surveyComment ?? fs.comment ?? ''),
        rpe: fs.rpe === '' || fs.rpe === null || fs.rpe === undefined ? undefined : Number(fs.rpe),
      };
      const surveyErrs = validateSurvey(surveyInput);
      if (surveyErrs.length > 0) {
        setFinishError('Encuesta incompleta: ' + surveyErrs.join(', '));
        setIsSaving(false);
        return;
      }
      const status =
        s.pendingIdx.length === 0 && s.skippedIdx.length === 0 ? 'COMPLETED' : 'PARTIAL';
      // 1) encuesta primero (fuente única PostWorkoutSurvey)
      const survey = await store.saveSurvey(surveyInput);
      // 2) contadores recalculados desde registros (no de la vista)
      const { completionOf, volumeOf } = await import('@/services/training/metrics');
      const freshSE = await store.getSessionExercises(sess.sessionId);
      const freshSets: import('@/services/training/domain').SetRecord[] = [];
      for (const se of freshSE) {
        freshSets.push(...(await store.getSetRecords(se.sessionExerciseId).catch(() => [])));
      }
      const comp = completionOf(freshSE, freshSets);
      const vol = volumeOf(freshSets);
      const changed = (await getChangedData(today)) as {
        changeReason?: string;
        changeComment?: string;
      } | null;
      await store.updateSession(sess.sessionId, {
        completedExerciseCount: comp.completedEx,
        skippedExerciseCount: freshSE.filter(e => e.status === 'SKIPPED').length,
        modifiedExerciseCount: s.modified,
        replacedExerciseCount: freshSE.filter(e => e.status === 'REPLACED').length,
        extraExerciseCount: freshSE.filter(e => e.status === 'EXTRA').length,
        plannedSets: comp.plannedSets,
        completedSets: comp.completedSets,
        totalReps: vol.reps,
        totalVolume: vol.volume,
        actualMuscleGroups: Array.from(new Set(exs.map(e => e.muscle || 'general'))),
        generalObservation: String(opts?.surveyComment ?? fs.comment ?? ''),
        surveyId: survey.surveyId,
        dayChange:
          changed?.changeReason || sess.dayChange?.reason
            ? {
                reason: changed?.changeReason || sess.dayChange?.reason || '',
                comment: changed?.changeComment ?? sess.dayChange?.comment,
                at: new Date().toISOString(),
              }
            : sess.dayChange,
      });
      // 3) Tanner: regla §12 antes de transicionar
      const { validateBeforeFinish } = await import('@/services/training/domain');
      const cur = await store.getSession(sess.sessionId);
      if (!cur) {
        throw new Error('La sesión desapareció del almacén.');
      }
      if (!cur.startedAt) {
        cur.startedAt = sess.startedAt || cur.createdAt || new Date().toISOString();
        await db.trainingSessions
          .update(cur.sessionId, { startedAt: cur.startedAt })
          .catch(() => {});
      }
      let finalStatus: SessionStatus = status as SessionStatus;
      const items = await store.getSessionExercises(sess.sessionId);
      if (
        finalStatus === 'PARTIAL' &&
        !items.some(e => e.status === 'SKIPPED' || e.status === 'PARTIAL' || e.status === 'PENDING')
      ) {
        const uncompleted = items.filter(e => e.status !== 'COMPLETED');
        if (uncompleted.length === 0) {
          finalStatus = 'COMPLETED';
        } else {
          for (const u of uncompleted) {
            u.status = 'PARTIAL';
            await db.sessionExercises
              .update(u.sessionExerciseId, { status: 'PARTIAL' })
              .catch(() => {});
          }
        }
      }
      const preErrs = validateBeforeFinish({ ...cur, sessionStatus: finalStatus }, items);
      if (preErrs.length > 0 && preErrs.some(err => err.includes('startedAt'))) {
        cur.startedAt = new Date().toISOString();
        await db.trainingSessions
          .update(cur.sessionId, { startedAt: cur.startedAt })
          .catch(() => {});
      }
      // 4) transicion final + semana + memoria (si algo falla acá, el catch mantiene COMPLETING)
      await store.transitionSession(sess.sessionId, finalStatus);
      try {
        const seqId = `seq-${routineId}-w${weekNumber}`;
        const prev: unknown = await db.weeklySequences.get(seqId).catch(() => null);
        const p = (prev || {}) as {
          completedDays?: number[];
          partialDays?: number[];
          plannedDays?: number[];
          createdAt?: string;
        };
        const done_days = Array.from(
          new Set([
            ...(p.completedDays || []),
            ...(actualDayN !== null && actualDayN !== undefined ? [actualDayN] : []),
          ])
        );
        await db.weeklySequences.put({
          id: seqId,
          cycleId: routineId,
          weekNumber,
          startDate: '',
          plannedDays: p.plannedDays || [],
          completedDays: done_days,
          partialDays:
            status === 'PARTIAL'
              ? [
                  ...(p.partialDays || []),
                  ...(actualDayN !== null && actualDayN !== undefined ? [actualDayN] : []),
                ]
              : p.partialDays || [],
          createdAt: p.createdAt || new Date().toISOString(),
        });
      } catch {
        /* noop */
      }
      try {
        await db.coachMemory.put({
          id: `obs-${today}`,
          type: 'observation',
          date: today,
          sessionId: sess.sessionId,
          sessionStatus: status,
          routineName: rutinaName,
        });
      } catch {
        /* noop */
      }
      for (const ex of exs) {
        try {
          localStorage.removeItem(`exstate:${today}:${ex.exId}`);
        } catch {
          /* noop */
        }
      }
      // Sin espejo althea:result — ResultPanel deriva todo desde Dexie.
      try {
        if (navigator.vibrate) {
          navigator.vibrate([20, 40, 20]);
        }
      } catch {
        /* noop */
      }
      localStorage.removeItem(`session:active:${today}`);
      try {
        const { clearActiveSession } = await import('@/services/training/sessionStore');
        clearActiveSession();
      } catch {
        /* noop */
      }
      setSessionStatus(status);
      setShowFinishModal(false);
      setIsSaving(false);
      saveDecision({
        date: today,
        type: status === 'COMPLETED' ? 'accept' : 'skip',
        exercise: `Sesión ${rutinaName}`,
        reason: `Finalizada ${status} — Ej ${s.completedEx}/${s.plannedEx} (${s.exPct}%), Series ${s.completedSets}/${s.plannedSets} (${s.setPct}%)`,
        contextSnapshot: {},
      });
      // Guardado local confirmado → regreso automático a Inicio (sin reload).
      navigate('/', { replace: true });
    } catch (e: unknown) {
      setFinishError(
        e instanceof Error ? e.message : 'Error al guardar. Reintentá sin perder datos.'
      );
      setIsSaving(false);
    } finally {
      finishingRef.current = false;
    }
  };

  // Cierre anticipado: guarda lo realizado, marca lo restante como no
  // realizado y deja la sesión PARTIAL. No muestra el cuestionario completo.
  const confirmEarlyFinish = async () => {
    if (restLocked) {
      return;
    }
    setShowEarlyFinish(false);
    setFinishSurvey(prev => ({ ...prev, comment: earlyFinishComment }));
    await confirmFinish({
      pendingReason: 'Finalización anticipada',
      pendingComment: earlyFinishComment,
      surveyComment: earlyFinishComment,
    });
    setEarlyFinishComment('');
  };

  const localAdoptResumeSession = async (sess: { sessionId: string }, andFinish: boolean) => {
    // Reanudación EXCLUSIVA por sessionId (§11). Misma sesión, sin duplicar.
    try {
      const store = await import('@/services/training/sessionStore');
      const full = await store.getSession(sess.sessionId);
      if (!full) {
        setFinishError('La sesión a retomar ya no existe.');
        return;
      }
      if (full.sessionStatus === 'PAUSED') {
        await store.transitionSession(full.sessionId, 'IN_PROGRESS');
      } else if (['ABANDONED', 'CANCELLED'].includes(full.sessionStatus)) {
        await store.resumeUnfinishedSession(full.sessionId);
      }
      setResumeBanner(null);
      const fresh = await store.getSession(sess.sessionId);
      if (fresh) {
        setSession(fresh);
        setSessionStatus(fresh.sessionStatus);
        setRutinaName(fresh.routineName || 'Rutina');
        setRoutineId(fresh.routineId);
        setDayName(
          fresh.actualDayName ||
            (fresh.actualDay !== null && fresh.actualDay !== undefined
              ? `Día N°${fresh.actualDay}`
              : 'Descanso')
        );
        setPlannedDayN(fresh.plannedDay);
        setActualDayN(fresh.actualDay);
        setPlannedName(fresh.plannedDayName || '');
        setWeekNumber(fresh.weekNumber || 1);
        setSessionStartTime(fresh.startedAt || fresh.createdAt);
        setSessionId(fresh.sessionId);
        setSessionStatus(fresh.sessionStatus);
        // Reanudar DEBE hidratar ejercicios/series/OK: sin esto exs queda vacía
        // y la pantalla adoptada no sería operativa (seIdByIndex vacío = OK perdido).
        await handleSessionLoaded(
          fresh as { sessionId: string; currentExerciseIndex?: number | null }
        );
      }
      try {
        const { saveActiveSession } = await import('@/services/training/sessionStore');
        const cur = await store.getSession(sess.sessionId);
        if (cur) {
          await saveActiveSession({
            sessionId: cur.sessionId,
            calendarDate: cur.calendarDate,
            routineId: cur.routineId,
            routineName: cur.routineName || '',
            plannedDay: cur.plannedDay,
            plannedDayName: cur.plannedDayName,
            actualDay: cur.actualDay,
            actualDayName: cur.actualDayName,
            plannedMuscleGroups: [],
            actualMuscleGroups: [],
            exercises: [],
            sessionStatus: cur.sessionStatus,
            statusHistory: [],
            createdAt: cur.createdAt,
            updatedAt: cur.updatedAt,
          } as ActiveSession);
        }
      } catch {
        /* noop */
      }
      if (andFinish) {
        setTimeout(() => openFinishModal(), 400);
      }
    } catch (e: unknown) {
      setFinishError(e instanceof Error ? e.message : 'No se pudo retomar la sesión.');
    }
  };

  const localAbandonResume = async () => {
    if (restLocked) {
      return;
    }
    setShowAbandon(true);
  };

  const confirmAbandon = async () => {
    if (restLocked) {
      return;
    }
    if (!abandonReason.trim()) {
      setFinishError('Indicá el motivo del abandono.');
      return;
    }
    try {
      // Cierra la sesión atascada + reabre con la rutina vigente; el motivo y
      // el comentario se guardan (abandonReason / abandonComment); nada acumulado se pierde.
      await rescueRestart('ABANDONED', abandonReason.trim(), abandonComment.trim() || undefined);
      setResumeBanner(null);
      setShowAbandon(false);
      setAbandonReason('');
      setAbandonComment('');
      setFinishError('');
    } catch (e: unknown) {
      if (typeof window === 'undefined') {
        return;
      }
      setFinishError(e instanceof Error ? e.message : 'No se pudo abandonar la sesión.');
    }
  };

  const openCancelModal = () => {
    if (restLocked) {
      return;
    }
    setCancelReason('');
    setCancelComment('');
    setShowCancel(true);
  };

  const confirmCancel = async () => {
    if (restLocked) {
      return;
    }
    if (!cancelReason.trim()) {
      setFinishError('Indicá el motivo de la cancelación.');
      return;
    }
    try {
      // Cierra la sesión atascada + reabre con la rutina vigente; el motivo y
      // el comentario se guardan (cancelReason / cancelComment); nada acumulado se pierde.
      await rescueRestart('CANCELLED', cancelReason.trim(), cancelComment.trim() || undefined);
      setShowCancel(false);
      setCancelReason('');
      setCancelComment('');
      setResumeBanner(null);
      setFinishError('');
    } catch (e: unknown) {
      if (typeof window === 'undefined') {
        return;
      }
      setFinishError(e instanceof Error ? e.message : 'No se pudo cancelar la sesión.');
    }
  };

  const togglePause = async () => {
    try {
      if (!session) {
        return;
      }
      const store = await import('@/services/training/sessionStore');
      const cur = await store.getSession(session.sessionId);
      if (!cur) {
        return;
      }
      if (cur.sessionStatus === 'IN_PROGRESS') {
        const nx = await store.transitionSession(cur.sessionId, 'PAUSED');
        setSession(nx);
        setSessionStatus('PAUSED');
      } else if (cur.sessionStatus === 'PAUSED') {
        const nx = await store.transitionSession(cur.sessionId, 'IN_PROGRESS');
        setSession(nx);
        setSessionStatus('IN_PROGRESS');
      }
    } catch (e: unknown) {
      setFinishError(e instanceof Error ? e.message : 'No se pudo pausar');
    }
  };

  // Serie individual omitida (SKIPPED) sin saltear todo el ejercicio.
  const skipSetRow = async (setIdx: number) => {
    if (!session) {
      return;
    }
    // Descanso corriendo: no se omite ninguna serie; sólo se edita la próxima.
    if (restLocked) {
      return;
    }
    const seId = seIdByIndex[current];
    if (!seId) {
      return;
    }
    const { skipSetRecord, getSetRecords } = await import('@/services/training/sessionStore');
    await skipSetRecord(seId, setIdx + 1).catch(() => null);
    const recs = await getSetRecords(seId).catch(() => []);
    const arr = [...(logs[current] || [])];
    const now = new Date().toISOString();
    arr[setIdx] = {
      skipped: true,
      setRecordId: '',
      sessionId: session?.sessionId || '',
      sessionExerciseId: seId,
      exerciseId: cur?.exId || '',
      order: setIdx,
      setType: 'NORMAL' as const,
      plannedReps: cur?.reps ?? 0,
      plannedWeight: cur?.weight ?? null,
      actualReps: 0,
      actualWeight: null,
      status: 'SKIPPED' as const,
      createdAt: now,
      updatedAt: now,
    };
    setLogs({ ...logs, [current]: arr });
    const plannedCount = Math.max(exs[current]?.plannedSets ?? cur.sets, recs.length);
    const resolvedCount =
      recs.filter(x => x.status === 'COMPLETED').length +
      recs.filter(x => x.status === 'SKIPPED').length;
    if (resolvedCount >= plannedCount && plannedCount > 0) {
      const allSkipped = recs.length > 0 && recs.every(x => x.status === 'SKIPPED');
      if (!allSkipped) {
        setDone({ ...done, [current]: true });
      }
      const blk = supersetBlock(current);
      if (blk) {
        // En superserie el salto de serie también alterna: sigue el bloque.
        await advanceInBlock(!allSkipped);
        return;
      }
      if (!allSkipped && !painAskedRef.current.has(exs[current]?.exId || '')) {
        queuePain([current]);
      }
    }
  };

  // Agregar serie extra a la sesión (la rutina no cambia, §24).
  const addSetRow = async () => {
    if (!session || !cur) {
      return;
    }
    // Descanso corriendo: no se agregan series ni se modifica nada extra.
    if (restLocked) {
      return;
    }
    const seId = seIdByIndex[current];
    if (!seId) {
      return;
    }
    const { addExtraSet } = await import('@/services/training/sessionStore');
    await addExtraSet(seId, cur.reps, cur.weight, 'NORMAL').catch(() => null);
    setExs(prev => prev.map((ex, i) => (i === current ? { ...ex, sets: ex.sets + 1 } : ex)));
    setDone(p => {
      const n = { ...p };
      delete n[current];
      return n;
    });
  };

  /** ¿La sesión acumuló datos reales (alguna serie COMPLETED)? */
  async function sessionHasAccumulatedData(sessionId: string): Promise<boolean> {
    try {
      const { getSessionExercises, getSetRecords } =
        await import('@/services/training/sessionStore');
      const seList = await getSessionExercises(sessionId).catch(() => []);
      for (const se of seList) {
        const recs = await getSetRecords(se.sessionExerciseId).catch(() => []);
        if (recs.some(r => r.status === 'COMPLETED')) {
          return true;
        }
      }
    } catch {
      /* noop */
    }
    return false;
  }

  /**
   * Cierra (si existe) la sesión atascada SIN borrar nada ya guardado, persiste
   * el motivo, y abre una sesión NUEVA con la rutina que hoy tenga asignada.
   * kind CANCELLED/ABANDONED/PARTIAL (finalizar anticipada). reason/comment =
   * motivos que el usuario escribe; no se inventan datos de series.
   */
  async function rescueRestart(
    kind: 'CANCELLED' | 'ABANDONED' | 'PARTIAL',
    reason: string,
    comment?: string
  ): Promise<void> {
    if (restLocked) {
      return;
    }
    const store = await import('@/services/training/sessionStore');
    let staleId: string | null = session?.sessionId || sessionId || null;
    if (!staleId) {
      const active = await store.getActiveSession().catch(() => null);
      staleId = active?.sessionId || null;
    }
    if (staleId) {
      const cur = await store.getSession(staleId).catch(() => null);
      if (cur && !(store.FINAL_STATES as string[]).includes(cur.sessionStatus)) {
        try {
          if (kind === 'CANCELLED') {
            await store.transitionSession(staleId, 'CANCELLED', { reason, comment });
          } else if (kind === 'ABANDONED') {
            await store.transitionSession(staleId, 'ABANDONED', { reason, comment });
          } else {
            // Finalizar anticipada sin exigir datos acumulados: PARTIAL + motivo.
            try {
              await store.updateSession(staleId, {
                generalObservation: comment ? `${reason}: ${comment}` : reason,
              });
            } catch {
              /* noop */
            }
            if (cur.sessionStatus === 'READY') {
              await store.transitionSession(staleId, 'IN_PROGRESS');
            }
            await store.transitionSession(staleId, 'PARTIAL', { reason, comment });
          }
        } catch {
          /* el rescate no puede bloquearse por una transición rara; se reinicia */
        }
      }
    }
    await store.clearActiveSession();
    // reset en memoria
    setSession(null);
    setSessionId('');
    setSessionStatus('PLANNED');
    setResumeBanner(null);
    setExs([]);
    setDone({});
    setSkipped({});
    setLogs({});
    setPendingReasons({});
    setSkipReasons({});
    setSeIdByIndex({});
    initSessionRef.current = null;
    exsRef.current = [];

    // ---- Reabrir con la rutina vigente para hoy ----
    try {
      const { getDayExercises } = await import('@/utils/routine');
      const { getAllRoutines, getActiveRoutineId } =
        await import('@/services/storage/routineStore');
      const { getActiveVersion, PROFILE_SCOPE } = await import('@/services/planning/cycleVersions');
      const routines = await getAllRoutines().catch(() => []);
      const activeId = await getActiveRoutineId().catch(() => null);
      const activeR =
        (routines as Array<{ id: string; name?: string; cycle?: unknown }>).find(
          r => r.id === activeId
        ) || (routines as Array<{ id: string; name?: string; cycle?: unknown }>)[0];
      if (!activeR) {
        return; // no hay rutina; el usuario puede volver a Inicio; NUNCA error de ejercicios
      }
      const pv = await getActiveVersion(PROFILE_SCOPE).catch(() => null);
      const cycle = (pv?.cycle ??
        (activeR as { cycle?: unknown }).cycle ?? {
          weekMap: [null, null, null, null, null, null, null],
          trainingDays: [],
        }) as {
        weekMap?: (number | null)[];
        trainingDays?: Array<{ n: number; name?: string }>;
      };
      const priorDay = actualDayN ?? plannedDayN ?? null;
      const n = await validTrainingDayN(priorDay, cycle);
      let list: Awaited<ReturnType<typeof getDayExercises>> = [];
      if (n !== null) {
        list = await getDayExercises(n, cycle as never).catch(() => []);
      }
      if (list.length === 0) {
        return; // sin ejercicios hoy en la rutina actual; no error; se puede crear rutina
      }
      const dayName =
        (n !== null ? cycle.trainingDays?.find(d => d.n === n)?.name : null) ||
        (n !== null ? `Día N°${n}` : null);
      const created = await store.createReadySession({
        calendarDate: today,
        routineId: (activeR as { id: string }).id || 'r1',
        routineName: (activeR as { name?: string }).name || 'Rutina',
        plannedDay: n,
        plannedDayName: dayName,
        actualDay: n,
        actualDayName: dayName,
        exercises: list.map(x => ({
          exId: x.exId || x.id,
          name: x.name,
          sets: x.sets,
          reps: x.reps,
          weight: x.weight,
          muscle: x.muscle,
          gifUrl: x.gifUrl,
          imageDataUrl: x.imageDataUrl,
          routineExerciseId: x.routineExerciseId,
          restSec: x.restSec,
          restBetweenExercisesSec: x.restBetweenExercisesSec,
          transitionRestSec: x.transitionRestSec,
          seriesType: x.seriesType,
          tempo: x.tempo,
          rir: x.rir,
          rpe: x.rpe,
          notes: x.notes,
          supersetId: x.supersetId ?? null,
          supersetOrder: x.supersetOrder ?? null,
          plannedSets: x.series?.length
            ? x.series.map((s, k: number) => ({
                order: k + 1,
                reps: s.reps,
                weight: s.weight ?? null,
                targetDurationSec: s.targetDurationSec,
              }))
            : undefined,
          // P1: modalidad + duración objetivo.
          measurementMode: x.measurementMode,
          targetDurationSec: x.targetDurationSec,
        })),
        plannedMuscleGroups: [...new Set(list.map(x => x.muscle).filter((m): m is string => !!m))],
        dayChangeReason: reason ?? undefined,
        weekNumber,
      });
      const createdTs = await store.getSession(created.sessionId).catch(() => null);
      if (createdTs) {
        setSession(createdTs);
      }
      setSessionId(created.sessionId);
      setSessionStatus(createdTs?.sessionStatus ?? created.sessionStatus);
      setRutinaName(created.routineName || 'Rutina');
      setRoutineId(created.routineId);
      setDayName(created.actualDayName || dayName || '');
      setPlannedName(created.plannedDayName || dayName || '');
      setActualDayN(created.actualDay ?? n);
      setPlannedDayN(created.plannedDay ?? n);
      setSessionStartTime(created.createdAt || new Date().toISOString());
      await handleSessionLoaded(
        created as { sessionId: string; currentExerciseIndex?: number | null }
      );
    } catch {
      /* si no se puede reabrir, NUNCA error de ejercicios; se puede reintentar */
    }
  }

  // Agregar ejercicio EXTRA (no planificado, §22): picker del mismo grupo + motivo.
  // Siempre abre el modal (aunque falle la red o no haya `cur`): las opciones
  // propias/compartidas se suman y en modo offline queda el botón de crear.
  const openAddExtra = async () => {
    if (restLocked) {
      return;
    }
    setAddExReason('');
    setAddExComment('');
    const muscleMap: Record<string, string> = {
      pecho: 'pectorals',
      espalda: 'lats',
      biceps: 'biceps',
      triceps: 'triceps',
      hombros: 'delts',
      piernas: 'quads',
      cuadriceps: 'quads',
      gluteos: 'glutes',
      isquios: 'hamstrings',
    };
    const m = cur ? muscleMap[(cur.muscle || '').toLowerCase()] || 'pectorals' : 'pectorals';
    setShowAddEx(true);
    const opts: Gym.Exercise[] = [];
    try {
      const res = await Gym.fetchByMuscle(m);
      opts.push(
        ...res.exercises.filter(
          (e: { id: string; category?: string }) => exercisePurpose(e) === 'conventional'
        )
      );
    } catch {
      /* offline: siguen las propias/compartidas */
    }
    try {
      const { listCustomExercises } = await import('@/services/training/customExercises');
      const { listSharedExercises } = await import('@/services/training/sharedExercises');
      const [own, shared] = await Promise.all([
        listCustomExercises().catch(() => []),
        listSharedExercises().catch(() => []),
      ]);
      opts.push(...(own as Gym.Exercise[]), ...(shared as Gym.Exercise[]));
    } catch {
      /* noop */
    }
    const existing = new Set(exs.map(e => e.exId));
    const seen = new Set<string>();
    setAddExOptions(
      opts
        .filter(e => {
          if (existing.has(e.id) || seen.has(e.id)) {
            return false;
          }
          seen.add(e.id);
          return true;
        })
        .slice(0, 24)
    );
  };

  const confirmAddExtra = async (opt: Gym.Exercise) => {
    if (restLocked) {
      return;
    }
    if (!session) {
      return;
    }
    // Con la sesión vacía no se pide motivo: es el primer ejercicio del día.
    if (!addExReason.trim() && exs.length > 0) {
      setFinishError('Indicá el motivo del ejercicio extra.');
      return;
    }
    const { addExtraExercise, logEvent } = await import('@/services/training/sessionStore');
    const methodDef = methodIdRef.current ? getMethod(methodIdRef.current)?.defaults : undefined;
    const exSets = methodDef?.setsPerExercise ?? 3;
    const exReps = methodDef?.repsRange?.[1] ?? 10;
    const created = await addExtraExercise(session.sessionId, {
      exId: opt.id,
      name: opt.name,
      sets: exSets,
      reps: exReps,
      weight: null,
      muscle: opt.muscle,
    });
    await logEvent(session.sessionId, 'EXERCISE_ADDED', {
      metadata: {
        reason: addExReason.trim() || 'Primer ejercicio del día',
        comment: addExComment.trim() || undefined,
      },
    }).catch(() => null);
    saveDecision({
      date: today,
      type: 'modify',
      exercise: opt.name,
      reason: `EXTRA: ${addExReason.trim() || 'Primer ejercicio del día'}`,
      contextSnapshot: {},
    });
    setExs(prev => [
      ...prev,
      {
        exId: opt.id,
        name: opt.name,
        sets: exSets,
        reps: exReps,
        weight: null,
        muscle: opt.muscle,
        gifUrl: opt.gifUrl,
        plannedSets: 0,
        seId: created.sessionExerciseId,
        extra: true,
      },
    ]);
    setSeIdByIndex(prev => ({ ...prev, [Object.keys(prev).length]: created.sessionExerciseId }));
    setShowAddEx(false);
    setAddExReason('');
    setAddExComment('');
  };

  // Crear ejercicio propio desde la sesión: va a la biblioteca (y a la
  // compartida vía createCustomExercise) y se agrega EXTRA a la sesión.
  const createCustomForSession = async (
    draft: { name: string; equipment: string; muscles: string[]; description: string },
    opts?: { confirmDuplicate?: boolean }
  ) => {
    if (!session) {
      return;
    }
    const bodyByMuscle: Record<string, string> = {
      quads: 'legs',
      hamstrings: 'legs',
      glutes: 'legs',
      calves: 'legs',
      pectorals: 'chest',
      lats: 'back',
      'upper-back': 'back',
      traps: 'back',
      spine: 'back',
      abs: 'core',
      delts: 'shoulders',
      biceps: 'arms',
      triceps: 'arms',
      cardio: 'cardio',
    };
    const primary = draft.muscles[0];
    const secs = draft.muscles.slice(1);
    const secPct = secs.length > 0 ? Math.floor(30 / secs.length) : 0;
    const { createCustomExercise } = await import('@/services/training/customExercises');
    const created = await createCustomExercise(
      {
        name: draft.name,
        description: draft.description,
        bodyPart: bodyByMuscle[primary] || 'core',
        muscle: primary,
        secondaryMuscles: secs,
        primaryPct: 100 - secPct * secs.length,
        secondaryPcts: secs.map(() => secPct),
        category: 'strength',
        equipment: draft.equipment,
      },
      opts
    );
    const { addExtraExercise, logEvent } = await import('@/services/training/sessionStore');
    const methodDef = methodIdRef.current ? getMethod(methodIdRef.current)?.defaults : undefined;
    const exSets = methodDef?.setsPerExercise ?? 3;
    const exReps = methodDef?.repsRange?.[1] ?? 10;
    const se = await addExtraExercise(session.sessionId, {
      exId: created.id,
      name: created.name,
      sets: exSets,
      reps: exReps,
      weight: null,
      muscle: created.muscle,
    });
    await logEvent(session.sessionId, 'EXERCISE_ADDED', {
      metadata: { reason: 'Ejercicio creado en sesión', comment: draft.description || undefined },
    }).catch(() => null);
    saveDecision({
      date: today,
      type: 'modify',
      exercise: created.name,
      reason: 'EXTRA: ejercicio creado en sesión',
      contextSnapshot: {},
    });
    setExs(prev => [
      ...prev,
      {
        exId: created.id,
        name: created.name,
        sets: exSets,
        reps: exReps,
        weight: null,
        muscle: created.muscle,
        gifUrl: created.gifUrl || undefined,
        imageDataUrl: created.imageDataUrl,
        plannedSets: 0,
        seId: se.sessionExerciseId,
        extra: true,
      },
    ]);
    setSeIdByIndex(prev => ({ ...prev, [Object.keys(prev).length]: se.sessionExerciseId }));
    setShowAddEx(false);
  };

  // (D) Fuente de verdad = sesión activa. Sin sesión activa, /entrenar no
  // ofrece creación (único punto: Inicio) y redirige a Inicio. Excepción: si ya
  // hay un resultado (COMPLETED/PARTIAL/CANCELLED) se conserva la pantalla.
  const showsResult = sessionStatus === 'COMPLETED' || sessionStatus === 'PARTIAL';
  if (redirectHome && !showsResult) {
    return <Navigate to="/" replace />;
  }

  // Reanudación: sesión ACTIVA de otra fecha (continuar / finalizar / abandonar).
  if (resumeBanner && !session) {
    return (
      <div className="min-h-screen bg-transparent pb-24">
        <div className="w-full p-4 md:p-6 lg:p-8 sm:px-5 xl:px-10 space-y-4">
          <div className="font-label-caps text-[10px] uppercase tracking-widest text-on-surface-variant">
            ENTRENAR · REANUDAR
          </div>
          <div className="rounded-xl bg-secondary-container/20 border border-secondary/30 p-4 space-y-2">
            <div className="font-body-md text-[15px] text-on-surface font-medium">
              {['ABANDONED', 'CANCELLED'].includes(resumeBanner.status)
                ? `Tenés un entrenamiento sin finalizar (${resumeBanner.calendarDate}).`
                : `Tenés un entrenamiento en progreso (${resumeBanner.calendarDate}).`}
            </div>
            <div className="font-label-caps text-[10px] uppercase text-on-surface-variant tracking-wider">
              {resumeBanner.routineName} — {resumeBanner.dayName} · estado {resumeBanner.status} ·{' '}
              {resumeBanner.exerciseCount} ejercicios
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => localAdoptResumeSession(resumeBanner, false)}
                className="flex-1 min-h-[48px] py-2 rounded bg-primary text-on-primary font-label-caps text-[10px] uppercase font-bold"
              >
                {['ABANDONED', 'CANCELLED'].includes(resumeBanner.status) ? 'Retomar' : 'Continuar'}
              </button>
              <button
                onClick={() => localAdoptResumeSession(resumeBanner, true)}
                className="flex-1 min-h-[48px] py-2 rounded bg-surface-container border border-outline-variant font-label-caps text-[10px] uppercase text-on-surface-variant"
              >
                Finalizar
              </button>
              {!['ABANDONED', 'CANCELLED'].includes(resumeBanner.status) && (
                <button
                  onClick={localAbandonResume}
                  disabled={restLocked}
                  className="flex-1 min-h-[48px] py-2 rounded bg-surface-container border border-outline-variant font-label-caps text-[10px] uppercase text-on-surface-variant"
                >
                  Abandonar
                </button>
              )}
            </div>
            {/* Salida rescate sin bloqueo (se cierra sin exigir datos acumulados + motivo
                guardado + reinicio con la rutina vigente): Cancelar / Abandonar / Finalizar anticipada. */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
              <button
                type="button"
                aria-label="Cancelar sesión"
                disabled={restLocked}
                onClick={openCancelModal}

                className="px-4 py-2 rounded bg-surface-container border border-outline-variant text-on-surface min-h-[48px] w-full font-label-caps text-[10px] uppercase font-bold"
              >
                Cancelar sesión
              </button>
              <button
                type="button"
                aria-label="Finalizar sesión anticipadamente"
                disabled={restLocked}
                onClick={() => {
                  setEarlyFinishComment('');
                  setShowEarlyFinish(true);
                }}
                className="px-4 py-2 rounded bg-surface-container border border-secondary/40 text-secondary min-h-[48px] w-full font-label-caps text-[10px] uppercase font-bold"
              >
                Finalizar sesión anticipada
              </button>
            </div>
          </div>
          <CancelModal
            show={showCancel}
            onClose={() => setShowCancel(false)}
            reason={cancelReason}
            setReason={setCancelReason}
            comment={cancelComment}
            setComment={setCancelComment}
            onConfirm={async () => {
              await confirmCancel();
            }}
          />
          <AbandonModal
            show={showAbandon}
            onClose={() => setShowAbandon(false)}
            reason={abandonReason}
            setReason={setAbandonReason}
            comment={abandonComment}
            setComment={setAbandonComment}
            onConfirm={confirmAbandon}
          />
          <EarlyFinishModal
            show={showEarlyFinish}
            onClose={() => setShowEarlyFinish(false)}
            comment={earlyFinishComment}
            setComment={setEarlyFinishComment}
            onConfirm={async () => {
              await rescueRestart(
                'PARTIAL',
                'Finalización anticipada',
                earlyFinishComment.trim() || undefined
              );
              setShowEarlyFinish(false);
              setEarlyFinishComment('');
            }}
            isSaving={isSaving}
          />
        </div>
      </div>
    );
  }

  if (exs.length === 0) {
    // Sesión atascada sin ejercicios (p. ej. no finalizada + rutina cambiada):
    // NUNCA callejón sin salida. Salida rescate con motivo + reinicio con la
    // rutina vigente; sin mostrar "No se pudieron cargar los ejercicios".
    return (
      <div className="min-h-screen bg-transparent p-4 md:p-6 lg:p-8 pb-24 w-full mx-auto sm:px-5 xl:px-6 2xl:px-8 space-y-4">
        <p className="font-body-md text-[15px] text-on-surface">
          Tenés una sesión anterior sin ejercicios. Elegí una opción con su motivo; se reabre con la
          rutina que tengas asignada hoy.
        </p>
        {finishError ? (
          <p role="alert" className="font-body-sm text-[12px] text-error">
            {finishError}
          </p>
        ) : null}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <button
            type="button"
            aria-label="Cancelar sesión"
            disabled={restLocked}
            onClick={openCancelModal}

            className="px-4 py-2 rounded bg-surface-container border border-outline-variant text-on-surface min-h-[48px] w-full font-label-caps text-[10px] uppercase font-bold"
          >
            Cancelar sesión
          </button>
          <button
            type="button"
            aria-label="Abandonar sesión"
            disabled={restLocked}
            onClick={() => {
              setAbandonReason('');
              setAbandonComment('');
              setShowAbandon(true);
            }}
            className="px-4 py-2 rounded bg-surface-container border border-outline-variant text-on-surface min-h-[48px] w-full font-label-caps text-[10px] uppercase font-bold"
          >
            Abandonar
          </button>
          <button
            type="button"
            aria-label="Finalizar sesión anticipadamente"
            disabled={restLocked}
            onClick={() => {
              setEarlyFinishComment('');
              setShowEarlyFinish(true);
            }}
            className="px-4 py-2 rounded bg-surface-container border border-secondary/40 text-secondary min-h-[48px] w-full font-label-caps text-[10px] uppercase font-bold"
          >
            Finalizar sesión anticipada
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setRedirectHome(true)}
            className="px-4 py-2 rounded bg-surface-container border border-outline-variant text-on-surface min-h-[48px]"
          >
            Volver a Inicio
          </button>
        </div>
        <CancelModal
          show={showCancel}
          onClose={() => setShowCancel(false)}
          reason={cancelReason}
          setReason={setCancelReason}
          comment={cancelComment}
          setComment={setCancelComment}
          onConfirm={confirmCancel}
        />
        <AbandonModal
          show={showAbandon}
          onClose={() => setShowAbandon(false)}
          reason={abandonReason}
          setReason={setAbandonReason}
          comment={abandonComment}
          setComment={setAbandonComment}
          onConfirm={confirmAbandon}
        />
        <EarlyFinishModal
          show={showEarlyFinish}
          onClose={() => setShowEarlyFinish(false)}
          comment={earlyFinishComment}
          setComment={setEarlyFinishComment}
          onConfirm={async () => {
            await rescueRestart(
              'PARTIAL',
              'Finalización anticipada',
              earlyFinishComment.trim() || undefined
            );
            setShowEarlyFinish(false);
            setEarlyFinishComment('');
            setFinishError('');
          }}
          isSaving={isSaving}
        />
        <AddExtraModal
          show={showAddEx}
          onClose={() => setShowAddEx(false)}
          options={addExOptions}
          reason={addExReason}
          setReason={setAddExReason}
          comment={addExComment}
          setComment={setAddExComment}
          onAdd={opt => {
            void confirmAddExtra(opt);
          }}
          onCreate={createCustomForSession}
        />
      </div>
    );
  }
  if (sessionStatus === 'COMPLETED' || sessionStatus === 'PARTIAL') {
    return (
      <div className="min-h-screen bg-transparent pb-24">
        <div className="w-full p-4 md:p-6 lg:p-8 sm:px-5 xl:px-10 space-y-4">
          <ResultPanel today={today} sessionStatus={sessionStatus} sessionId={sessionId} />
        </div>
      </div>
    );
  }

  // Modales compartidos por la presentación desktop y mobile (misma lógica).
  const sessionModals = (
    <>
      <ModifyModal
        show={showModify && !!cur}
        onClose={() => setShowModify(false)}
        exerciseName={cur?.name || ''}
        mod={mod}
        setMod={setMod}
        onApply={async () => {
          const { generatePlannedSets } = await import('@/services/training/setPlanner');
          // Empty string = sin peso/sin reps (null)
          const baseWeight = mod.weight === '' ? null : Number(mod.weight);
          const baseReps = mod.reps === '' ? 0 : Number(mod.reps);
          const newPlannedSets = generatePlannedSets({
            sets: mod.sets,
            baseWeight: baseWeight ?? 0,
            baseReps,
            seriesType: mod.seriesType || 'Normal',
          });
          setExs(prev =>
            prev.map((ex, i) =>
              i === current
                ? {
                    ...ex,
                    weight: baseWeight,
                    reps: baseReps,
                    sets: mod.sets,
                    plannedSets: mod.sets,
                    plannedSetValues: newPlannedSets,
                  }
                : ex
            )
          );
          const seId = seIdByIndex[current];
          if (seId) {
            const se = await db.sessionExercises.get(seId).catch(() => null);
            if (se) {
              const { resolveSetType } = await import('@/services/training/setPlanner');
              await db.sessionExercises.put({
                ...se,
                plannedSetCount: mod.sets,
                plannedSets: newPlannedSets,
                seriesType: resolveSetType(mod.seriesType),
                updatedAt: new Date().toISOString(),
              });
              // Actualizar solo SetRecords PENDING, no tocar COMPLETED.
              const records = await db.setRecords
                .where('sessionExerciseId')
                .equals(se.sessionExerciseId)
                .toArray()
                .catch(() => []);
              for (const ps of newPlannedSets) {
                const existing = records.find(r => r.order === ps.order);
                if (existing && existing.status === 'PENDING') {
                  await db.setRecords.put({
                    ...existing,
                    plannedReps: ps.reps,
                    plannedWeight: ps.weight,
                    actualWeight: null,
                    setType: ps.setType,
                    updatedAt: new Date().toISOString(),
                  });
                } else if (!existing) {
                  const { setRecordIdFor } = await import('@/services/training/domain');
                  const nid = setRecordIdFor(se.sessionExerciseId, ps.order);
                  await db.setRecords.put({
                    setRecordId: nid,
                    sessionId: se.sessionId,
                    sessionExerciseId: se.sessionExerciseId,
                    exerciseId: se.exerciseId,
                    order: ps.order,
                    setType: ps.setType,
                    plannedReps: ps.reps,
                    plannedWeight: ps.weight,
                    actualReps: ps.reps,
                    actualWeight: null,
                    status: 'PENDING',
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                  });
                }
              }
              const { prunePendingSetRecords } = await import('@/services/training/sessionStore');
              await prunePendingSetRecords(
                se.sessionExerciseId,
                newPlannedSets.map(ps => ps.order)
              );
            }
          }
          saveDecision({
            date: today,
            type: 'modify',
            exercise: cur!.name,
            reason: `Modificado a ${mod.weight}kg × ${mod.reps} × ${mod.sets}`,
            contextSnapshot: { mod },
          });
          setShowModify(false);
        }}
      />

      <ViewerModal viewer={viewer} onClose={() => setViewer(null)} />

      <SwapModal
        show={showSwap}
        onClose={() => {
          setShowSwap(false);
          setSwapOptions([]);
        }}
        muscleName={cur?.muscle}
        swapLoading={swapLoading}
        swapOptions={swapOptions}
        swapExplain={swapExplain}
        setSwapExplain={setSwapExplain}
        onSwap={handleSwap}
        swapReason={swapReason}
        setSwapReason={setSwapReason}
        swapComment={swapComment}
        setSwapComment={setSwapComment}
      />

      <SkipReasonModal
        show={showSkipReason}
        onClose={() => setShowSkipReason(false)}
        exerciseName={cur?.name}
        skipReason={skipReason}
        setSkipReason={setSkipReason}
        onConfirm={confirmSkip}
      />

      <CancelModal
        show={showCancel}
        onClose={() => setShowCancel(false)}
        reason={cancelReason}
        setReason={setCancelReason}
        comment={cancelComment}
        setComment={setCancelComment}
        onConfirm={confirmCancel}
      />

      <AbandonModal
        show={showAbandon}
        onClose={() => setShowAbandon(false)}
        reason={abandonReason}
        setReason={setAbandonReason}
        comment={abandonComment}
        setComment={setAbandonComment}
        onConfirm={confirmAbandon}
      />

      <EarlyFinishModal
        show={showEarlyFinish}
        onClose={() => setShowEarlyFinish(false)}
        comment={earlyFinishComment}
        setComment={setEarlyFinishComment}
        onConfirm={confirmEarlyFinish}
        isSaving={isSaving}
      />

      <AddExtraModal
        show={showAddEx}
        onClose={() => setShowAddEx(false)}
        options={addExOptions}
        reason={addExReason}
        setReason={setAddExReason}
        comment={addExComment}
        setComment={setAddExComment}
        onAdd={confirmAddExtra}
        onCreate={createCustomForSession}
      />
      <FinishModal
        show={showFinishModal}
        onClose={() => setShowFinishModal(false)}
        summary={computeSummary()}
        rutinaName={rutinaName}
        weekNumber={weekNumber}
        plannedDayN={plannedDayN}
        plannedName={plannedName}
        actualDayN={actualDayN}
        dayName={dayName}
        exs={exs}
        logs={logs}
        pendingReasons={pendingReasons}
        setPendingReasons={setPendingReasons}
        skipReasons={skipReasons}
        musclePct={musclePct}
        volumeAlerts={volumeAlerts}
        progressLines={progressLines}
        finishSurvey={finishSurvey}
        setFinishSurvey={setFinishSurvey}
        finishError={finishError}
        isSaving={isSaving}
        onConfirm={confirmFinish}
        session={session}
        sessionId={sessionId}
        setSession={setSession}
        setSessionStatus={setSessionStatus}
      />

      {/* Variant Picker Modal: solo ante sustitución explícita con contexto válido */}
      {showVariantPicker && variantContext && (
        <VariantPicker
          context={variantContext}
          userProfile={null}
          onSelectVariant={handleVariantSelect}
          onClose={() => {
            setShowVariantPicker(false);
            setVariantContext(null);
          }}
        />
      )}
    </>
  );

  // Presentación mobile "Gym Mode": mismo estado, mismos handlers, misma sesión.
  const curBlock = supersetBlock(current);
  const blockNumber = curBlock ? supersetNumber(curBlock[0]) : 0;
  if (isMobile) {
    return (
      <div className="space-y-2">
        {null /* restOverlay moved */}
        {resumeBanner && (
          <div className="rounded-xl bg-secondary-container/20 border border-secondary/30 p-3 space-y-2">
            <div className="text-[13px] text-on-surface font-medium">
              {['ABANDONED', 'CANCELLED'].includes(resumeBanner.status)
                ? `Tenés un entrenamiento sin finalizar (${resumeBanner.calendarDate}).`
                : `Tenés un entrenamiento en progreso (${resumeBanner.calendarDate}).`}
            </div>
            <div className="font-label-caps text-[11px] uppercase text-on-surface-variant tracking-wider">
              {resumeBanner.routineName} — {resumeBanner.dayName} · {resumeBanner.exerciseCount}{' '}
              ejercicios
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => localAdoptResumeSession(resumeBanner, false)}
                className="flex-1 min-h-[48px] rounded bg-primary text-on-primary font-label-caps text-[11px] uppercase font-bold"
              >
                {['ABANDONED', 'CANCELLED'].includes(resumeBanner.status) ? 'Retomar' : 'Continuar'}
              </button>
              <button
                onClick={() => localAdoptResumeSession(resumeBanner, true)}
                className="flex-1 min-h-[48px] rounded bg-surface-container border border-outline-variant font-label-caps text-[11px] uppercase text-on-surface-variant"
              >
                Finalizar
              </button>
              {!['ABANDONED', 'CANCELLED'].includes(resumeBanner.status) && (
                <button
                  onClick={localAbandonResume}
                  disabled={restLocked}
                  className="flex-1 min-h-[48px] rounded bg-surface-container border border-outline-variant font-label-caps text-[11px] uppercase text-on-surface-variant"
                >
                  Abandonar
                </button>
              )}
            </div>
          </div>
        )}

        <section className="domain-training rounded-xl border border-outline-variant/40 bg-surface-container/70 backdrop-blur-md p-3 space-y-2">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded-lg bg-accent/10 border border-accent/40 text-accent font-label-caps text-[10px] uppercase tracking-widest">
              ENTRENAR · {rutinaName}
            </span>
            <span className="font-metric-mobile text-[11px] text-outline">Sem {weekNumber}</span>
          </div>
          <h1 className="font-headline-lg text-2xl font-semibold text-on-surface tracking-tight">
            {dayName}
          </h1>
          <div className="flex items-center gap-2">
            <span className="font-metric-mobile text-[12px] text-on-surface-variant">
              {Object.keys(done).length}/{exs.length} ej · {completedSets}/{totalSets} series
            </span>
            {(sessionStatus === 'IN_PROGRESS' || sessionStatus === 'PAUSED') && (
              <button
                onClick={togglePause}
                className={`ml-auto min-h-[44px] px-3 rounded-full border font-label-caps text-[10px] uppercase ${sessionStatus === 'PAUSED' ? 'bg-secondary-container/20 border-secondary/30 text-secondary' : 'bg-primary-container/20 border-primary/30 text-primary'}`}
              >
                {sessionStatus === 'PAUSED' ? 'Reanudar' : 'Pausar'}
              </button>
            )}
          </div>
          <div className="w-full bg-surface-container-lowest h-2 rounded-full overflow-hidden flex gap-1 p-0.5 border border-outline-variant/40">
            {exs.map((_, i) => (
              <div
                key={i}
                className={`h-full rounded-full transition-all ${done[i] ? 'bg-primary' : i === current ? 'bg-secondary animate-pulse' : 'bg-surface-container-high'}`}
                style={{ flex: 1 }}
              />
            ))}
          </div>
        </section>

        {(restFlash && restSec === 0) || (restBetweenExFlash && restBetweenExSec === 0) ? (
          <button
            onClick={() => {
              if (restFlash) {
                dismissFlash();
              }
              if (restBetweenExFlash) {
                dismissFlashBetweenEx();
              }
            }}
            className="w-full flex items-center justify-center gap-2 text-[14px] text-on-surface border border-secondary/40 rounded p-2"
          >
            <Check size={14} />{' '}
            {restBetweenExFlash && restBetweenExSec === 0
              ? 'Macrodescanso terminado — a entrenar'
              : 'Microdescanso terminado — a entrenar'}
          </button>
        ) : null}

        {!restOverlay && painQueue.length > 0 && exs[painQueue[0]] && (
          <ExercisePainPrompt
            // key: cada ejercicio de la cola monta una instancia nueva (si no,
            // la anterior conserva answer='no' y no pinta los botones).
            key={exs[painQueue[0]].exId}
            exerciseId={exs[painQueue[0]].exId}
            exerciseName={exs[painQueue[0]].name}
            onAnswered={handlePainAnswered}
          />
        )}

        {cur && (
          <div className="domain-training rounded-xl border border-secondary/40 bg-surface-container-low/70 backdrop-blur-md overflow-hidden">
            <div className="p-3 border-b border-outline-variant/30 space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded bg-accent/10 border border-accent/40 font-label-caps text-[10px] text-accent uppercase font-semibold">
                  EJERCICIO {current + 1} DE {exs.length}
                </span>
                {curBlock && (
                  <span className="px-2 py-0.5 rounded bg-secondary/10 border border-secondary/40 font-label-caps text-[10px] text-secondary uppercase font-semibold">
                    SUPERSERIE {(cur.supersetOrder ?? 0) + 1}/{curBlock.length}
                  </span>
                )}
                <span className="text-outline text-[12px]">• {cur.sets} series</span>
                {done[current] && (
                  <span className="px-2 py-0.5 rounded bg-accent/15 border border-accent/40 font-label-caps text-[10px] text-accent uppercase font-semibold">
                    Completado
                  </span>
                )}
                {cur.replaced && (
                  <span className="px-2 py-0.5 rounded bg-tertiary/15 border border-tertiary/40 font-label-caps text-[10px] text-tertiary uppercase font-semibold">
                    Reemplazado
                  </span>
                )}
                {cur.extra && (
                  <span className="px-2 py-0.5 rounded bg-tertiary/15 border border-tertiary/40 font-label-caps text-[10px] text-tertiary uppercase font-semibold">
                    Extra
                  </span>
                )}
              </div>
              <h2 className="font-headline-md text-xl text-on-surface">{cur.name}</h2>
              <div className="flex items-center gap-2 flex-wrap">
                {cur.muscle && (
                  <span className="px-2 py-0.5 rounded-full bg-surface-container-high/50 border border-outline-variant/40 font-label-caps text-[10px] text-on-surface-variant uppercase">
                    {cur.muscle}
                  </span>
                )}
                {(cur.weight ?? 0) > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-surface-container-high/50 border border-outline-variant/40 font-label-caps text-[10px] text-on-surface-variant uppercase">
                    Plan {cur.weight}kg × {cur.reps}
                  </span>
                )}
                <span className="px-2 py-0.5 rounded-full bg-secondary-container/20 border border-secondary/30 font-label-caps text-[10px] text-secondary uppercase">
                  Serie {Math.min(doneInCur, cur.sets)}/{cur.sets}
                </span>
                {lastExec && lastExec.date && (
                  <span className="px-2 py-0.5 rounded-full bg-surface-container-high/50 border border-outline-variant/40 font-label-caps text-[10px] text-on-surface-variant uppercase">
                    Última {lastExec.date}
                  </span>
                )}
              </div>
              <div className="flex gap-2 pt-1 justify-end">
                <button
                  onClick={openViewer}
                  aria-label="Ver GIF del ejercicio"
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded bg-surface-container border border-outline-variant text-secondary font-label-caps text-[10px] uppercase"
                >
                  <SemanticIcon name="visibility" size={18} className="text-[18px]" />
                  Ver ejercicio
                </button>
              </div>
            </div>

            {curBlock && (
              <SupersetPanel
                blockNumber={blockNumber}
                block={curBlock}
                current={current}
                exercises={exs}
                logs={logs}
                done={done}
              />
            )}

            {safetyAlert && (
              <div
                className={`mx-3 mt-3 rounded border p-3 flex items-start gap-2 ${safetyAlert.severity === 'critical' ? 'bg-error/10 border-error' : 'bg-secondary-container/20 border-secondary/30'}`}
              >
                <AlertTriangle
                  size={14}
                  className={`mt-0.5 shrink-0 ${safetyAlert.severity === 'critical' ? 'text-error' : 'text-secondary'}`}
                />
                <div className="text-[13px] text-on-surface">
                  <span className="font-medium">{safetyAlert.message}</span>
                  {safetyAlert.referral && (
                    <span className="font-label-caps text-[10px] uppercase text-on-surface-variant">
                      {' '}
                      Consultá con {safetyAlert.referral}.
                    </span>
                  )}
                </div>
              </div>
            )}

            {showMore && (
              <>
                <div className="px-3 py-2.5 bg-surface-container border-b border-outline-variant/30 flex items-center gap-2.5">
                  <SemanticIcon name="lightbulb" className="text-secondary shrink-0" />
                  <p className="text-[12px] text-on-surface-variant min-w-0">
                    <strong className="text-secondary font-medium">Clave:</strong>{' '}
                    {coach
                      ? coach.suggested_weight
                        ? `${coach.suggested_weight}kg — ${coach.reason}`
                        : coach.reason
                      : `Vamos con ${cur.weight ?? 0}kg × ${cur.reps}.`}
                  </p>
                  <button
                    onClick={() => setShowWhy(s => !s)}
                    className="ml-auto shrink-0 min-h-[44px] min-w-[44px] px-2 font-label-caps text-[10px] text-secondary underline"
                  >
                    ¿Por qué?
                  </button>
                </div>
                {showWhy && (
                  <div className="px-3 py-2 bg-surface-container-high/30 border-b border-outline-variant/30">
                    <p className="text-[12px] text-on-surface-variant italic">
                      {coach?.factors?.join(' · ') || 'Volumen y técnica estables.'}
                    </p>
                  </div>
                )}

                {painAlert && (
                  <div className="mx-3 mt-3 rounded bg-secondary-container/20 border border-secondary/30 p-3 space-y-2">
                    <div className="text-[13px] text-on-surface font-medium">
                      La última vez registraste molestias en {painAlert.zone}. ¿Cómo está hoy?
                    </div>
                    <div className="flex gap-1">
                      <input
                        value={painAns}
                        onChange={e => setPainAns(e.target.value)}
                        placeholder="Bien / sigue molestando…"
                        maxLength={200}
                        className="flex-1 min-h-[44px] bg-surface-container border border-outline-variant rounded p-2 text-[13px] text-on-surface"
                      />
                      <button
                        onClick={async () => {
                          const v = painAns.trim();
                          if (!v) {
                            return;
                          }
                          const { saveAnswer } = await import('@/services/ai/coachMemory');
                          await saveAnswer(
                            `pain:${painAlert.zone.toLowerCase()}`,
                            `¿Cómo está hoy la molestia en ${painAlert.zone}?`,
                            v
                          );
                          dismissPainAlert();
                          setPainAns('');
                          runSafetyCheck();
                        }}
                        className="px-3 min-h-[44px] rounded bg-primary text-on-primary font-label-caps text-[10px] uppercase font-bold"
                      >
                        Guardar
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}

            {showMore && (
              <div className="px-3 py-2">
                <PainToggle
                  sessionId={sessionId}
                  exerciseId={cur.exId}
                  exerciseName={cur.name}
                  initialLevel="none"
                  onOpenVariants={(level, zone) => {
                    if (!cur) {
                      return;
                    }
                    const context: VariantContext = {
                      originalExerciseId: cur.exId,
                      reason: 'pain',
                      painZone: zone || cur.name,
                      painLevel: level === 'none' ? undefined : level,
                    };
                    setVariantContext(context);
                    setShowVariantPicker(true);
                  }}
                />
              </div>
            )}

            {restOverlay}
            <div className="p-3">
              <ExerciseSeriesTable
                key={cur.exId}
                exerciseId={cur.exId}
                today={today}
                sets={cur.sets}
                plannedReps={cur.reps}
                plannedWeight={cur.weight}
                plannedSets={cur.plannedSetValues}
                measurementMode={cur.measurementMode}
                targetDurationSec={cur.targetDurationSec}
                restLocked={restLocked}
                planMeta={{
                  restSec: cur.restSec,
                  tempo: cur.tempo,
                  rir: cur.rir,
                  rpe: cur.rpe,
                  notes: cur.notes,
                }}
                onComplete={(si, w, r, neg, obs, loadText, modeR, durSec, setType) =>
                  handleSetDone(si, w, r, neg, obs, loadText, modeR, durSec, setType)
                }
                onSkipSet={si => skipSetRow(si)}
                onAddSet={addSetRow}
                logs={logs[current] || []}
                initialCompleted={tableInitial.completed}
                initialSkipped={tableInitial.skipped}
              />
            </div>

            {!done[current] && showMore && (
              <div className="px-3 pb-3 flex gap-2">
                {/* Móvil: secundario; modificar vive en la tabla de series. */}
                <button
                  disabled={restLocked}
                  onClick={openAddExtra}
                  className="flex-1 min-h-[44px] rounded bg-surface-container border border-outline-variant font-label-caps text-[10px] uppercase text-on-surface-variant"
                >
                  Agregar ejercicio
                </button>
              </div>
            )}

            {(restSec > 0 || restFlash || restBetweenExSec > 0 || restBetweenExFlash) && (
              <div className="mx-3 mb-3 rounded-lg border border-secondary/40 bg-secondary-container/15 p-3 flex items-center gap-3">
                {restBetweenExSec > 0 || restBetweenExFlash ? (
                  <>
                    <button
                      onClick={() =>
                        restBetweenExPaused ? resumeRestBetweenEx() : pauseRestBetweenEx()
                      }
                      aria-label={restBetweenExPaused ? 'Reanudar descanso' : 'Pausar descanso'}
                      className="font-metric-mobile text-[32px] leading-none font-semibold text-on-surface tabular-nums"
                    >
                      {Math.floor(restBetweenExSec / 60)}:
                      {String(restBetweenExSec % 60).padStart(2, '0')}
                    </button>
                    <span className="font-label-caps text-[10px] text-secondary tracking-widest">
                      {restBetweenExPaused
                        ? 'PAUSADO'
                        : restBetweenKind === 'block'
                          ? 'DESCANSO DE BLOQUE'
                          : restBetweenKind === 'ss'
                            ? 'DESCANSO SUPERSERIE'
                            : 'DESCANSO ENTRE EJERCICIOS'}
                    </span>
                    <div className="ml-auto flex gap-1.5">
                      <button
                        onClick={() => adjustRestBetweenEx(-15)}
                        className="min-h-[44px] px-3 rounded bg-surface-container border border-outline-variant text-[13px] text-on-surface-variant"
                      >
                        -15s
                      </button>
                      <button
                        onClick={() => adjustRestBetweenEx(30)}
                        className="min-h-[44px] px-3 rounded bg-surface-container border border-outline-variant text-[13px] text-on-surface-variant"
                      >
                        +30s
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <button
                      onClick={() => (restPaused ? resumeRest() : pauseRest())}
                      aria-label={restPaused ? 'Reanudar descanso' : 'Pausar descanso'}
                      className="font-metric-mobile text-[32px] leading-none font-semibold text-on-surface tabular-nums"
                    >
                      {Math.floor(restSec / 60)}:{String(restSec % 60).padStart(2, '0')}
                    </button>
                    <span className="font-label-caps text-[10px] text-primary tracking-widest">
                      {restPaused ? 'PAUSADO' : 'RESPIRA HONDO'}
                    </span>
                    <div className="ml-auto flex gap-1.5">
                      <button
                        onClick={() => adjustRest(-15)}
                        className="min-h-[44px] px-3 rounded bg-surface-container border border-outline-variant text-[13px] text-on-surface-variant"
                      >
                        -15s
                      </button>
                      <button
                        onClick={() => adjustRest(30)}
                        className="min-h-[44px] px-3 rounded bg-surface-container border border-outline-variant text-[13px] text-on-surface-variant"
                      >
                        +30s
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            <div className="px-3 pb-3 flex flex-col gap-2">
              {!done[current] && (
                <button
                  onClick={handleSkipWithReason}
                  disabled={restLocked}
                  className="w-full min-h-[48px] rounded bg-surface-container border border-outline-variant font-label-caps text-[10px] uppercase text-on-surface-variant disabled:opacity-50"
                >
                  Saltar
                </button>
              )}
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    if (current > 0) {
                      goToExercise(current - 1);
                    }
                  }}
                  disabled={current === 0 || restLocked}
                  aria-label="Ejercicio anterior"
                  className="flex-1 min-h-[48px] rounded bg-surface-container border border-outline-variant font-label-caps text-[10px] uppercase font-bold disabled:opacity-50"
                >
                  ‹ Anterior
                </button>
                {current < exs.length - 1 && (
                  <button
                    onClick={() => {
                      goToExercise(current + 1);
                    }}
                    aria-label="Ejercicio siguiente"
                    className="flex-1 min-h-[48px] rounded bg-primary text-on-primary font-label-caps text-[10px] uppercase font-bold"
                  >
                    <span className="inline-flex items-center justify-center gap-2">
                      <Check size={14} /> Siguiente ›
                    </span>
                  </button>
                )}
                {/* Último ejercicio: finalizar vive SOLO en la barra inferior fija (pulgar). */}
              </div>
              {done[current] && showMore && (
                <button
                  onClick={() =>
                    setDone(p => {
                      const n = { ...p };
                      delete n[current];
                      return n;
                    })
                  }
                  className="w-full min-h-[44px] rounded border border-outline-variant/40 font-label-caps text-[10px] uppercase text-outline"
                >
                  <span className="inline-flex items-center justify-center gap-1.5">
                    <RotateCcw size={11} /> Desmarcar ejercicio
                  </span>
                </button>
              )}
            </div>

            {showMore && (
              <div className="mx-3 mb-3 rounded bg-secondary-container/20 border border-secondary/30 p-2 flex gap-2 text-[12px] text-on-surface-variant">
                <AlertTriangle size={14} className="text-secondary mt-0.5 shrink-0" /> Si hay dolor
                importante, detené y consultá profesional. Podés saltar el ejercicio.
              </div>
            )}
          </div>
        )}

        <button
          onClick={() => setShowMore(v => !v)}
          aria-expanded={showMore}
          aria-label="Más opciones de la sesión"
          className="w-full min-h-[44px] rounded border border-outline-variant/40 font-label-caps text-[10px] uppercase text-on-surface-variant"
        >
          {showMore ? '- Menos opciones' : '⋯ Más opciones'}
        </button>

        {showMore && (
          <>
            {coach && (
              <div className="rounded-xl border border-secondary/30 bg-surface-container-high/40 p-3">
                <span className="font-label-caps text-[10px] uppercase text-secondary font-semibold tracking-wider block">
                  Voz del Mentor
                </span>
                <p
                  className="text-[14px] leading-snug text-on-surface mt-1 italic"
                  style={{ fontFamily: 'Inter, sans-serif' }}
                >
                  "{coach.reason}"
                </p>
              </div>
            )}

            {exs.filter((_, i) => i > current && !done[i]).length > 0 && (
              <div className="rounded-xl border border-outline-variant/40 bg-surface-container p-3 space-y-1">
                <h3 className="font-label-caps text-[10px] uppercase text-outline tracking-wider">
                  Siguientes ejercicios
                </h3>
                {exs
                  .filter((_, i) => i > current && !done[i])
                  .map((ex, fi) => {
                    const origIdx = exs.indexOf(ex);
                    return (
                      <button
                        key={origIdx}
                        onClick={() => {
                          goToExercise(origIdx);
                        }}
                        className="w-full min-h-[44px] text-left flex items-center justify-between gap-2 py-1.5 border-b border-outline-variant/20 last:border-0"
                      >
                        <span className="min-w-0">
                          <span className="block text-[13px] text-on-surface">
                            SIGUIENTE · EJERCICIO {fi + 2} · {ex.name}
                          </span>
                          <span className="block font-label-caps text-[9px] text-outline">
                            {ex.sets}×{ex.reps} · {ex.weight ?? 0}kg
                          </span>
                        </span>
                        <SemanticIcon
                          name="arrow_forward"
                          size={18}
                          className="text-secondary text-[18px] shrink-0"
                        />
                      </button>
                    );
                  })}
              </div>
            )}

            {/* Progreso: vive en la cabecera (barra de segmentos) y en la barra
            inferior fija — sin repetirlo en una tarjeta aparte. */}

            <div className="flex gap-2">
              <button
                aria-label="Cancelar sesión"
                disabled={restLocked}
                onClick={openCancelModal}

                className="flex-1 min-h-[44px] rounded bg-surface-container border border-outline-variant text-on-surface-variant font-label-caps text-[10px] uppercase"
              >
                Cancelar sesión
              </button>
              <button
                aria-label="Abandonar sesión"
                disabled={restLocked}
                onClick={() => {
                  setAbandonReason('');
                  setAbandonComment('');
                  setShowAbandon(true);
                }}
                className="flex-1 min-h-[44px] rounded bg-surface-container border border-outline-variant text-on-surface-variant font-label-caps text-[10px] uppercase"
              >
                Abandonar
              </button>
            </div>
            <button
              aria-label="Finalizar sesión anticipadamente"
              disabled={restLocked}
              onClick={() => {
                setEarlyFinishComment('');
                setShowEarlyFinish(true);
              }}
              className="w-full min-h-[44px] rounded bg-surface-container border border-secondary/40 text-secondary font-label-caps text-[10px] uppercase"
            >
              Finalizar sesión anticipadamente
            </button>
          </>
        )}

        <div style={{ height: MOBILE_NAV_OFFSET }} aria-hidden="true"></div>

        {/* Barra fija inferior: FINALIZAR / descanso (Gym Mode) */}
        {(sessionStatus === 'READY' ||
          sessionStatus === 'IN_PROGRESS' ||
          sessionStatus === 'PAUSED' ||
          sessionStatus === 'COMPLETING') && (
          <div
            style={{ bottom: MOBILE_NAV_OFFSET }}
            className="fixed left-0 right-0 z-40 bg-surface-container/95 backdrop-blur-sm border-t border-outline-variant/50 pl-[14px] pr-20 py-3 flex items-center gap-2.5"
          >
            {restBetweenExSec > 0 ? (
              <>
                <button
                  onClick={() =>
                    restBetweenExPaused ? resumeRestBetweenEx() : pauseRestBetweenEx()
                  }
                  aria-label={restBetweenExPaused ? 'Reanudar descanso' : 'Pausar descanso'}
                  className="flex-1 min-w-0 text-left"
                >
                  <div className="font-label-caps text-[10px] uppercase text-secondary tracking-wider">
                    {restBetweenKind === 'block'
                      ? 'Macrodescanso de bloque'
                      : restBetweenKind === 'ss'
                        ? 'Macrodescanso de superserie'
                        : 'Macrodescanso'}
                  </div>
                  <div className="font-metric-mobile text-[24px] text-on-surface font-semibold tabular-nums leading-tight">
                    {Math.floor(restBetweenExSec / 60)}:
                    {String(restBetweenExSec % 60).padStart(2, '0')}
                  </div>
                </button>
                <button
                  disabled={restLocked}
                  onClick={openFinishModal}
                  aria-label="Finalizar entrenamiento"
                  className="flex items-center gap-1.5 px-4 py-2.5 min-h-[48px] rounded bg-primary text-on-primary font-label-caps text-[10px] uppercase font-bold tracking-widest shrink-0"
                >
                  <Check size={14} /> FIN
                </button>
              </>
            ) : restSec > 0 ? (
              <>
                <button
                  onClick={() => (restPaused ? resumeRest() : pauseRest())}
                  aria-label={restPaused ? 'Reanudar descanso' : 'Pausar descanso'}
                  className="flex-1 min-w-0 text-left"
                >
                  <div className="font-label-caps text-[10px] uppercase text-secondary tracking-wider">
                    {restPaused ? 'Microdescanso pausado' : 'Microdescanso en curso'}
                  </div>
                  <div className="font-metric-mobile text-[24px] text-on-surface font-semibold tabular-nums leading-tight">
                    {Math.floor(restSec / 60)}:{String(restSec % 60).padStart(2, '0')}
                  </div>
                </button>
                <button
                  disabled={restLocked}
                  onClick={openFinishModal}
                  aria-label="Finalizar entrenamiento"
                  className="flex items-center gap-1.5 px-4 py-2.5 min-h-[48px] rounded bg-primary text-on-primary font-label-caps text-[10px] uppercase font-bold tracking-widest shrink-0"
                >
                  <Check size={14} /> FIN
                </button>
              </>
            ) : (
              <>
                <div className="flex-1 min-w-0">
                  <div className="font-label-caps text-[10px] uppercase text-on-surface-variant tracking-wider">
                    Progreso
                  </div>
                  <div className="text-[15px] text-on-surface font-medium font-metric-mobile">
                    {progress}% — {Object.keys(done).filter(k => done[Number(k)]).length}/
                    {exs.length}
                  </div>
                </div>
                <button
                  disabled={restLocked}
                  onClick={openFinishModal}
                  aria-label="Finalizar entrenamiento"
                  className="flex items-center gap-1.5 px-5 py-2.5 min-h-[48px] rounded bg-primary text-on-primary font-label-caps text-[10px] uppercase font-bold tracking-widest shrink-0"
                >
                  <Check size={14} /> FINALIZAR
                </button>
              </>
            )}
          </div>
        )}

        {sessionModals}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-transparent pb-24">
      {restOverlay}
      <div className="w-full p-4 md:p-6 lg:p-8 sm:px-5 xl:px-10 space-y-4">
        {/* Resume Banner */}
        {resumeBanner && (
          <div className="rounded-xl bg-secondary-container/20 border border-secondary/30 p-4 space-y-2">
            <div className="font-body-md text-[15px] text-on-surface font-medium">
              {['ABANDONED', 'CANCELLED'].includes(resumeBanner.status)
                ? `Tenés un entrenamiento sin finalizar (${resumeBanner.calendarDate}).`
                : `Tenés un entrenamiento en progreso (${resumeBanner.calendarDate}).`}
            </div>
            <div className="font-label-caps text-[10px] uppercase text-on-surface-variant tracking-wider">
              {resumeBanner.routineName} — {resumeBanner.dayName} · estado {resumeBanner.status} ·{' '}
              {resumeBanner.exerciseCount} ejercicios
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => localAdoptResumeSession(resumeBanner, false)}
                className="flex-1 min-h-[48px] py-2 rounded bg-primary text-on-primary font-label-caps text-[10px] uppercase font-bold"
              >
                {['ABANDONED', 'CANCELLED'].includes(resumeBanner.status) ? 'Retomar' : 'Continuar'}
              </button>
              <button
                onClick={() => localAdoptResumeSession(resumeBanner, true)}
                className="flex-1 min-h-[48px] py-2 rounded bg-surface-container border border-outline-variant font-label-caps text-[10px] uppercase text-on-surface-variant"
              >
                Finalizar
              </button>
              {!['ABANDONED', 'CANCELLED'].includes(resumeBanner.status) && (
                <button
                  onClick={localAbandonResume}
                  disabled={restLocked}
                  className="flex-1 min-h-[48px] py-2 rounded bg-surface-container border border-outline-variant font-label-caps text-[10px] uppercase text-on-surface-variant"
                >
                  Abandonar
                </button>
              )}
            </div>
          </div>
        )}
        {/* Session Hero Header */}
        <AltheaPanel className="domain-training relative overflow-hidden">
          <div className="absolute -right-20 -top-20 w-80 h-80 bg-primary-container/10 rounded-full blur-3xl pointer-events-none" />
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 relative z-10">
            <div>
              <div className="flex items-center gap-3 mb-1">
                <span className="px-2.5 py-0.5 rounded-lg bg-accent/10 border border-accent/40 text-accent font-label-caps text-[10px] uppercase tracking-widest">
                  ENTRENAR · {rutinaName}
                </span>
                <span className="font-body-sm text-[13px] text-outline">Semana {weekNumber}</span>
              </div>
              <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">
                {dayName}
              </h1>
            </div>
            {showMore && (
              <div className="flex items-center gap-2.5">
                <button
                  aria-label="Cancelar sesión"
                  disabled={restLocked}
                  onClick={openCancelModal}

                  className="flex items-center gap-1.5 min-h-[48px] px-3 py-1.5 rounded bg-surface-container border border-outline-variant text-on-surface-variant hover:text-secondary hover:border-secondary/40 font-label-md text-[14px] transition-colors"
                >
                  <SemanticIcon name="swap_horiz" size={18} className="text-[18px]" />
                  <span className="hidden sm:inline">Cancelar sesión</span>
                </button>
                <button
                  aria-label="Abandonar sesión"
                  disabled={restLocked}
                  onClick={() => {
                    setAbandonReason('');
                    setAbandonComment('');
                    setShowAbandon(true);
                  }}
                  className="flex items-center gap-1.5 min-h-[48px] px-3 py-1.5 rounded bg-surface-container border border-outline-variant text-on-surface-variant hover:text-secondary hover:border-secondary/40 font-label-md text-[14px] transition-colors"
                >
                  <SemanticIcon name="reorder" size={18} className="text-[18px]" />
                  <span className="hidden sm:inline">Abandonar</span>
                </button>
                <button
                  aria-label="Finalizar sesión anticipadamente"
                  disabled={restLocked}
                  onClick={() => {
                    setEarlyFinishComment('');
                    setShowEarlyFinish(true);
                  }}
                  className="flex items-center gap-1.5 min-h-[48px] px-3 py-1.5 rounded bg-surface-container border border-secondary/40 text-secondary hover:border-secondary/60 font-label-md text-[14px] transition-colors"
                >
                  <SemanticIcon name="check_circle" size={18} className="text-[18px]" />
                  <span className="hidden sm:inline">Finalizar anticipadamente</span>
                </button>
                {/* Finalizar: SIN duplicar en la cabecera — vive en el resumen
                  lateral (CONFIRMAR Y GUARDAR). */}
              </div>
            )}
          </div>
          {/* Metrics row + progress bar */}
          <div className="mt-6 pt-5 border-t border-outline-variant/30 grid grid-cols-1 md:grid-cols-4 gap-4 items-center relative z-10">
            <AltheaMetric value={`${Object.keys(done).length}/${exs.length}`} label="Ejercicios" />
            <AltheaMetric value={`${completedSets}/${totalSets}`} label="Series hechas" />
            {(sessionStatus === 'IN_PROGRESS' || sessionStatus === 'PAUSED') && (
              <div className="flex items-center gap-2">
                <span
                  className={`px-3 py-1 rounded-full border font-label-caps text-[10px] uppercase ${sessionStatus === 'PAUSED' ? 'bg-secondary-container/20 border-secondary/30 text-secondary' : 'bg-primary-container/20 border-primary/30 text-primary'}`}
                >
                  Estado: {sessionStatus}
                </span>
                <button
                  onClick={togglePause}
                  className="min-h-[48px] px-3 py-1 rounded-full bg-surface-container border border-outline-variant font-label-caps text-[10px] uppercase text-on-surface-variant hover:border-secondary/40 transition-colors"
                >
                  {sessionStatus === 'PAUSED' ? 'Continuar' : 'Pausar'}
                </button>
              </div>
            )}
          </div>
          <div className="mt-5 w-full bg-surface-container-lowest h-2.5 rounded-full overflow-hidden flex gap-1 p-0.5 border border-outline-variant/40 relative z-10">
            {exs.map((_, i) => (
              <div
                key={i}
                className={`h-full rounded-full transition-all ${done[i] ? 'bg-primary' : i === current ? 'bg-secondary animate-pulse' : 'bg-surface-container-high'}`}
                style={{ flex: 1 }}
              />
            ))}
          </div>
        </AltheaPanel>

        {!restOverlay && painQueue.length > 0 && exs[painQueue[0]] && (
          <ExercisePainPrompt
            key={exs[painQueue[0]].exId}
            exerciseId={exs[painQueue[0]].exId}
            exerciseName={exs[painQueue[0]].name}
            onAnswered={handlePainAnswered}
          />
        )}

        {(restFlash && restSec === 0) || (restBetweenExFlash && restBetweenExSec === 0) ? (
          <button
            onClick={() => {
              if (restFlash) {
                dismissFlash();
              }
              if (restBetweenExFlash) {
                dismissFlashBetweenEx();
              }
            }}
            className="w-full flex items-center justify-center gap-2 font-body-md text-[15px] text-on-surface st-completed border rounded p-2 fade-in"
          >
            <Check size={14} />{' '}
            {restBetweenExFlash && restBetweenExSec === 0
              ? 'Macrodescanso terminado — a entrenar'
              : 'Microdescanso terminado — a entrenar'}
          </button>
        ) : null}

        {/* Main Grid: 8-col exercise + 4-col sidebar */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* 8-col: Active Exercise + Upcoming */}
          <div className="lg:col-span-8 space-y-6">
            {/* Active Exercise Card */}
            {cur && (
              <div className="bg-surface-container-low/70 backdrop-blur-md border border-secondary/40 rounded-xl overflow-hidden">
                {/* Exercise Header Strip */}
                <div className="p-6 pb-4 border-b border-outline-variant/30 flex flex-col sm:flex-row sm:items-start justify-between gap-4 bg-surface-container-low/80">
                  <div className="flex items-start gap-4 min-w-0">
                    {(cur.gifUrl || cur.imageDataUrl) && (
                      <button
                        onClick={openViewer}
                        aria-label="Ver detalle del ejercicio"
                        className="hidden sm:block w-20 h-20 shrink-0 rounded-lg overflow-hidden bg-surface-container border border-outline-variant/40 hover:border-secondary/60 transition-colors focus:outline-none cursor-zoom-in"
                      >
                        <img
                          src={(cur.gifUrl || cur.imageDataUrl) as string}
                          alt={`${cur.name} — abrir detalle`}
                          loading="lazy"
                          className="w-full h-full object-contain"
                        />
                      </button>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <span className="px-2 py-0.5 rounded bg-primary-container/20 border border-primary/40 font-label-caps text-[10px] text-primary uppercase font-semibold">
                          EJERCICIO {current + 1} DE {exs.length}
                        </span>
                        {curBlock && (
                          <span className="px-2 py-0.5 rounded bg-secondary/10 border border-secondary/40 font-label-caps text-[10px] text-secondary uppercase font-semibold">
                            SUPERSERIE {(cur.supersetOrder ?? 0) + 1}/{curBlock.length}
                          </span>
                        )}
                        <span className="text-outline text-[13px]">• {cur.sets} series</span>
                        {done[current] && (
                          <span className="px-2 py-0.5 rounded bg-primary/15 border border-primary/40 font-label-caps text-[10px] text-primary uppercase font-semibold">
                            Completado
                          </span>
                        )}
                        {cur.replaced && (
                          <span className="px-2 py-0.5 rounded bg-tertiary/15 border border-tertiary/40 font-label-caps text-[10px] text-tertiary uppercase font-semibold">
                            Reemplazado
                          </span>
                        )}
                        {cur.extra && (
                          <span className="px-2 py-0.5 rounded bg-tertiary/15 border border-tertiary/40 font-label-caps text-[10px] text-tertiary uppercase font-semibold">
                            Extra
                          </span>
                        )}
                      </div>
                      <h2 className="font-headline-md text-[24px] text-on-surface">{cur.name}</h2>
                      <div className="flex items-center gap-2 flex-wrap mt-2">
                        {cur.muscle && (
                          <span className="px-2 py-0.5 rounded-full bg-surface-container-high/50 border border-outline-variant/40 font-label-caps text-[10px] text-on-surface-variant uppercase">
                            {cur.muscle}
                          </span>
                        )}
                        {(cur.weight ?? 0) > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-surface-container-high/50 border border-outline-variant/40 font-label-caps text-[10px] text-on-surface-variant uppercase">
                            Plan {cur.weight}kg × {cur.reps}
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-full bg-secondary-container/20 border border-secondary/30 font-label-caps text-[10px] text-secondary uppercase">
                          Serie {Math.min(doneInCur, cur.sets)}/{cur.sets} hechas
                        </span>
                        {lastExec && lastExec.date && (
                          <span className="px-2 py-0.5 rounded-full bg-surface-container-high/50 border border-outline-variant/40 font-label-caps text-[10px] text-on-surface-variant uppercase">
                            Última vez {lastExec.date}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={openViewer}
                      className="inline-flex items-center gap-1.5 min-h-[48px] px-3 py-1.5 rounded bg-surface-container border border-outline-variant hover:border-secondary/60 text-secondary font-label-md text-[14px] transition-colors whitespace-nowrap"
                    >
                      <SemanticIcon name="visibility" size={18} className="text-[18px]" />
                      <span>Ver</span>
                    </button>
                    <button
                      onClick={loadSwapOptions}
                      className="inline-flex items-center gap-1.5 min-h-[48px] px-3 py-1.5 rounded bg-surface-container border border-outline-variant hover:border-secondary/60 text-secondary font-label-md text-[14px] transition-colors whitespace-nowrap"
                    >
                      <SemanticIcon name="swap_horiz" size={18} className="text-[18px]" />
                      <span>Cambiar</span>
                    </button>
                  </div>
                </div>

                {curBlock && (
                  <SupersetPanel
                    blockNumber={blockNumber}
                    block={curBlock}
                    current={current}
                    exercises={exs}
                    logs={logs}
                    done={done}
                  />
                )}

                {/* Safety Alert */}
                {safetyAlert && (
                  <div
                    className={`mx-6 mt-4 rounded border p-3 flex items-start gap-2 ${
                      safetyAlert.severity === 'critical'
                        ? 'bg-error/10 border-error'
                        : 'bg-secondary-container/20 border-secondary/30'
                    }`}
                  >
                    <AlertTriangle
                      size={14}
                      className={`mt-0.5 ${safetyAlert.severity === 'critical' ? 'text-error' : 'text-secondary'}`}
                    />
                    <div className="font-body-md text-[15px] text-on-surface">
                      <span className="font-medium">{safetyAlert.message}</span>
                      {safetyAlert.referral && (
                        <span className="font-label-caps text-[10px] uppercase text-on-surface-variant">
                          {' '}
                          Consultá con {safetyAlert.referral}.
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {showMore && (
                  <>
                    {/* Architectural Cue — Coach */}
                    <div className="px-6 py-3 bg-surface-container border-b border-outline-variant/30 flex items-center gap-3">
                      <SemanticIcon name="lightbulb" className="text-secondary" />
                      <p className="font-body-sm text-[13px] text-on-surface-variant">
                        <strong className="text-secondary font-medium">Clave de Virtud:</strong>{' '}
                        {coach
                          ? coach.suggested_weight
                            ? `${coach.suggested_weight}kg — ${coach.reason}`
                            : coach.reason
                          : `Vamos con ${cur.weight ?? 0}kg × ${cur.reps}.`}
                      </p>
                      <button
                        onClick={() => setShowWhy(s => !s)}
                        className="ml-auto inline-flex items-center justify-center min-h-[48px] min-w-[44px] px-2 font-label-caps text-[10px] text-secondary underline"
                      >
                        ¿Por qué?
                      </button>
                    </div>
                    {showWhy && (
                      <div className="px-6 py-2 bg-surface-container-high/30 border-b border-outline-variant/30">
                        <p className="font-body-sm text-[13px] text-on-surface-variant italic">
                          {coach?.factors?.join(' · ') || 'Volumen y técnica estables.'}
                        </p>
                      </div>
                    )}

                    {/* Pain Alert */}
                    {painAlert && (
                      <div className="mx-6 mt-4 rounded bg-secondary-container/20 border border-secondary/30 p-3 space-y-2">
                        <div className="font-body-md text-[15px] text-on-surface font-medium">
                          La última vez registraste molestias en {painAlert.zone}. ¿Cómo está hoy?
                        </div>
                        <div className="flex gap-1">
                          <input
                            value={painAns}
                            onChange={e => setPainAns(e.target.value)}
                            placeholder="Bien / sigue molestando…"
                            maxLength={200}
                            className="flex-1 bg-surface-container border border-outline-variant rounded p-2 font-body-md text-[15px] text-on-surface"
                          />
                          <button
                            onClick={async () => {
                              const v = painAns.trim();
                              if (!v) {
                                return;
                              }
                              const { saveAnswer } = await import('@/services/ai/coachMemory');
                              await saveAnswer(
                                `pain:${painAlert.zone.toLowerCase()}`,
                                `¿Cómo está hoy la molestia en ${painAlert.zone}?`,
                                v
                              );
                              dismissPainAlert();
                              setPainAns('');
                              runSafetyCheck();
                            }}
                            className="px-3 rounded bg-primary text-on-primary font-label-caps text-[10px] uppercase font-bold"
                          >
                            Guardar
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Pain Toggle — registrar dolor/molestia para este ejercicio */}
                    {cur && (
                      <PainToggle
                        sessionId={sessionId}
                        exerciseId={cur.exId}
                        exerciseName={cur.name}
                        initialLevel="none"
                        onOpenVariants={(level, zone) => {
                          if (!cur) {
                            return;
                          }
                          const context: VariantContext = {
                            originalExerciseId: cur.exId,
                            reason: 'pain',
                            painZone: zone || cur.name,
                            painLevel: level === 'none' ? undefined : level,
                          };
                          setVariantContext(context);
                          setShowVariantPicker(true);
                        }}
                      />
                    )}
                  </>
                )}

                {/* Series Data Table */}
                <div className="p-6">
                  <ExerciseSeriesTable
                    key={cur.exId}
                    exerciseId={cur.exId}
                    today={today}
                    sets={cur.sets}
                    plannedReps={cur.reps}
                    plannedWeight={cur.weight}
                    plannedSets={cur.plannedSetValues}
                    measurementMode={cur.measurementMode}
                    targetDurationSec={cur.targetDurationSec}
                    restLocked={restLocked}
                    planMeta={{
                      restSec: cur.restSec,
                      tempo: cur.tempo,
                      rir: cur.rir,
                      rpe: cur.rpe,
                      notes: cur.notes,
                    }}
                    onComplete={(si, w, r, neg, obs, loadText, modeR, durSec, setType) =>
                      handleSetDone(si, w, r, neg, obs, loadText, modeR, durSec, setType)
                    }
                    onSkipSet={si => skipSetRow(si)}
                    onAddSet={addSetRow}
                    logs={logs[current] || []}
                    initialCompleted={tableInitial.completed}
                    initialSkipped={tableInitial.skipped}
                  />
                </div>

                {/* Modify + Skip buttons: Saltar siempre visible; Modificar/Extra
                    viven en el acceso discreto (Más opciones). */}
                {!done[current] && (
                  <div className="px-6 pb-4 flex gap-2">
                    <button
                      onClick={handleSkipWithReason}
                      disabled={restLocked}
                      className="flex-1 py-2 min-h-[48px] rounded bg-surface-container border border-outline-variant font-label-caps text-[10px] uppercase text-on-surface-variant transition-colors hover:border-secondary/40 disabled:opacity-50"
                    >
                      Saltar
                    </button>
                    {showMore && (
                      <>
                        <button
                          disabled={restLocked}
                          onClick={() => {
                            setMod({
                              weight: cur.weight ?? 0,
                              reps: cur.reps,
                              sets: cur.sets,
                              seriesType: 'Normal',
                            });
                            setShowModify(true);
                          }}
                          className="flex-1 py-2 min-h-[48px] rounded bg-surface-container border border-outline-variant font-label-caps text-[10px] uppercase text-on-surface-variant transition-colors hover:border-secondary/40"
                        >
                          Modificar
                        </button>
                        <button
                          disabled={restLocked}
                          onClick={openAddExtra}
                          className="flex-1 py-2 min-h-[48px] rounded bg-surface-container border border-outline-variant font-label-caps text-[10px] uppercase text-on-surface-variant transition-colors hover:border-secondary/40"
                        >
                          Extra
                        </button>
                      </>
                    )}
                  </div>
                )}

                {/* Navegación entre ejercicios: SIEMPRE operativa. El descanso se
                    indica en su panel propio y nunca reemplaza SIGUIENTE. */}
                <div className="px-6 pb-4 flex flex-col gap-2">
                  <div className="flex gap-2">
                    <button
                      onClick={() => {
                        if (current > 0) {
                          goToExercise(current - 1);
                        }
                      }}
                      disabled={current === 0 || restLocked}
                      aria-label="Ejercicio anterior"
                      className="flex-1 py-3 min-h-[48px] rounded bg-surface-container border border-outline-variant font-label-caps text-[10px] uppercase font-bold tracking-widest transition-all active:scale-[0.98] disabled:opacity-50"
                    >
                      <span className="flex items-center justify-center gap-2">‹ Anterior</span>
                    </button>
                    {current < exs.length - 1 && (
                      <button
                        onClick={() => {
                          goToExercise(current + 1);
                        }}
                        aria-label="Ejercicio siguiente"
                        className="flex-1 py-3 min-h-[48px] rounded bg-primary text-on-primary font-label-caps text-[10px] uppercase font-bold tracking-widest transition-all active:scale-[0.98] shadow-sm"
                      >
                        <span className="flex items-center justify-center gap-2">
                          <Check size={14} /> Siguiente ›
                        </span>
                      </button>
                    )}
                    {/* Último ejercicio: finalizar vive SOLO en el resumen
                        lateral (CONFIRMAR Y GUARDAR) — sin duplicar acá. */}
                  </div>
                  {(restSec > 0 || restBetweenExSec > 0) && (
                    <div className="w-full flex items-center justify-center gap-2 rounded border border-secondary/40 bg-secondary-container/20 px-3 py-2 font-label-caps text-[10px] uppercase text-on-surface-variant">
                      <span>
                        {restBetweenExSec > 0 ? 'Macrodescanso' : 'Microdescanso en curso'}{' '}
                        {Math.floor((restBetweenExSec > 0 ? restBetweenExSec : restSec) / 60)}:
                        {String((restBetweenExSec > 0 ? restBetweenExSec : restSec) % 60).padStart(
                          2,
                          '0'
                        )}
                      </span>
                    </div>
                  )}
                  {done[current] && showMore && (
                    <button
                      onClick={() =>
                        setDone(p => {
                          const n = { ...p };
                          delete n[current];
                          return n;
                        })
                      }
                      className="w-full py-1.5 min-h-[48px] rounded border border-outline-variant/40 font-label-caps text-[10px] uppercase text-outline hover:text-on-surface-variant hover:border-outline-variant transition-colors"
                    >
                      <span className="flex items-center justify-center gap-1.5">
                        <RotateCcw size={11} /> Desmarcar ejercicio
                      </span>
                    </button>
                  )}
                </div>

                {showMore && (
                  <div className="mx-6 mb-6 rounded bg-secondary-container/20 border border-secondary/30 p-2 flex gap-2 font-body-sm text-[13px] text-on-surface-variant">
                    <AlertTriangle size={14} className="text-secondary mt-0.5 shrink-0" /> Si hay
                    dolor importante, detené y consultá profesional. Podés saltar el ejercicio.
                  </div>
                )}
              </div>
            )}

            <button
              onClick={() => setShowMore(v => !v)}
              aria-expanded={showMore}
              aria-label="Más opciones de la sesión"
              className="w-full min-h-[44px] rounded border border-outline-variant/40 font-label-caps text-[10px] uppercase text-on-surface-variant hover:border-secondary/40"
            >
              {showMore ? '- Menos opciones' : '⋯ Más opciones'}
            </button>

            {/* Upcoming Exercises */}
            {showMore && exs.filter((_, i) => i > current && !done[i]).length > 0 && (
              <div>
                <h3 className="font-label-caps text-[10px] uppercase text-outline tracking-wider mb-3">
                  SIGUIENTES EJERCICIOS
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {exs
                    .filter((_, i) => i > current && !done[i])
                    .map((ex, fi) => {
                      const origIdx = exs.indexOf(ex);
                      return (
                        <button
                          key={origIdx}
                          type="button"
                          className="w-full text-left bg-surface-container-low border border-outline-variant/50 rounded-xl p-5  hover:border-secondary/40 transition-colors group cursor-pointer"
                          onClick={() => {
                            goToExercise(origIdx);
                          }}
                        >
                          <div className="flex items-center justify-between mb-2">
                            <span className="px-2 py-0.5 rounded bg-surface-container-high border border-outline-variant font-label-caps text-[10px] text-secondary uppercase">
                              SIGUIENTE · EJERCICIO {fi + 2}
                            </span>
                            <span className="font-label-caps text-[10px] text-outline">
                              {ex.sets} Series × {ex.reps} reps
                            </span>
                          </div>
                          <h3 className="font-headline-sm text-[20px] text-on-surface group-hover:text-primary transition-colors">
                            {ex.name}
                          </h3>
                          <p className="font-body-sm text-[13px] text-outline mt-1.5">
                            {ex.weight ?? 0}kg · {ex.muscle || ''}
                          </p>
                          <div className="mt-4 flex items-center justify-between pt-3 border-t border-outline-variant/30">
                            <span className="font-label-caps text-[10px] text-on-surface-variant">
                              Microdescanso:{' '}
                              {ex.restSec && ex.restSec > 0 ? ex.restSec : restForExercise}s
                            </span>
                            {ex.restBetweenExercisesSec && ex.restBetweenExercisesSec > 0 && (
                              <span className="font-label-caps text-[10px] text-secondary">
                                Macrodescanso: {ex.restBetweenExercisesSec}s
                              </span>
                            )}
                            <SemanticIcon
                              name="arrow_forward"
                              size={20}
                              className="text-secondary text-[20px]"
                            />
                          </div>
                        </button>
                      );
                    })}
                </div>
              </div>
            )}
          </div>

          {/* 4-col: Sidebar */}
          <div className="lg:col-span-4 space-y-5 lg:sticky lg:top-6 lg:self-start">
            {/* Rest Timer Widget - shows active rest (between-exercises takes priority) */}
            {(restSec > 0 || restFlash || restBetweenExSec > 0 || restBetweenExFlash) && (
              <div className="bg-surface-container-low border border-outline-variant rounded-xl p-6  flex flex-col items-center text-center relative overflow-hidden">
                <div className="w-full flex items-center justify-between pb-3 border-b border-outline-variant/30 mb-5">
                  <span className="font-label-caps text-[10px] uppercase text-secondary font-semibold tracking-wider flex items-center gap-1.5">
                    <SemanticIcon name="hourglass_top" size={16} className="text-[16px]" />
                    {restBetweenExSec > 0 || restBetweenExFlash
                      ? restBetweenKind === 'block'
                        ? 'DESCANSO DE BLOQUE'
                        : restBetweenKind === 'ss'
                          ? 'DESCANSO SUPERSERIE'
                          : 'DESCANSO ENTRE EJERCICIOS'
                      : 'RELOJ DE RECUPERACIÓN'}
                  </span>
                </div>
                {/* Circular Timer SVG */}
                <div className="relative w-44 h-44 flex items-center justify-center my-2">
                  <svg className="w-full h-full -rotate-90" viewBox="0 0 160 160">
                    <circle
                      className="text-surface-container-highest"
                      cx="80"
                      cy="80"
                      fill="transparent"
                      r="70"
                      stroke="currentColor"
                      strokeWidth="6"
                    />
                    {restBetweenExSec > 0 || restBetweenExFlash ? (
                      <>
                        <circle
                          className="text-secondary transition-all duration-1000"
                          cx="80"
                          cy="80"
                          fill="transparent"
                          r="70"
                          stroke="currentColor"
                          strokeDasharray={440}
                          strokeDashoffset={
                            440 - (440 * restBetweenExSec) / Math.max(restBetweenMax, 1)
                          }
                          strokeLinecap="round"
                          strokeWidth="6"
                        />
                      </>
                    ) : (
                      <>
                        <circle
                          className="text-secondary transition-all duration-1000"
                          cx="80"
                          cy="80"
                          fill="transparent"
                          r="70"
                          stroke="currentColor"
                          strokeDasharray={440}
                          strokeDashoffset={440 - (440 * restSec) / Math.max(restForExercise, 1)}
                          strokeLinecap="round"
                          strokeWidth="6"
                        />
                      </>
                    )}
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    {restBetweenExSec > 0 || restBetweenExFlash ? (
                      <>
                        <button
                          onClick={() =>
                            restBetweenExPaused ? resumeRestBetweenEx() : pauseRestBetweenEx()
                          }
                          aria-label={restBetweenExPaused ? 'Reanudar descanso' : 'Pausar descanso'}
                          className="text-[44px] leading-none font-semibold text-on-surface font-mono tracking-tight bg-transparent border-none cursor-pointer hover:text-secondary transition-colors"
                        >
                          {Math.floor(restBetweenExSec / 60)}:
                          {String(restBetweenExSec % 60).padStart(2, '0')}
                        </button>
                        <span className="font-label-caps text-[10px] text-secondary tracking-widest mt-1">
                          {restBetweenExPaused
                            ? 'PAUSADO'
                            : restBetweenKind === 'block'
                              ? 'DESCANSO DE BLOQUE'
                              : restBetweenKind === 'ss'
                                ? 'DESCANSO SUPERSERIE'
                                : 'DESCANSO ENTRE EJERCICIOS'}
                        </span>
                      </>
                    ) : (
                      <>
                        <button
                          onClick={() => (restPaused ? resumeRest() : pauseRest())}
                          aria-label={restPaused ? 'Reanudar descanso' : 'Pausar descanso'}
                          className="text-[44px] leading-none font-semibold text-on-surface font-mono tracking-tight bg-transparent border-none cursor-pointer hover:text-secondary transition-colors"
                        >
                          {Math.floor(restSec / 60)}:{String(restSec % 60).padStart(2, '0')}
                        </button>
                        <span className="font-label-caps text-[10px] text-primary tracking-widest mt-1">
                          {restPaused ? 'PAUSADO' : 'RESPIRA HONDO'}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                {/* Timer adjust buttons */}
                <div className="grid grid-cols-2 gap-2 w-full mt-4">
                  {restBetweenExSec > 0 || restBetweenExFlash ? (
                    <>
                      <button
                        onClick={() => adjustRestBetweenEx(-15)}
                        className="px-2 py-1.5 rounded bg-surface-container border border-outline-variant hover:border-secondary text-on-surface-variant hover:text-on-surface font-label-md text-[14px] transition-all active:scale-95"
                      >
                        -15s
                      </button>
                      <button
                        onClick={() => adjustRestBetweenEx(30)}
                        className="px-2 py-1.5 rounded bg-surface-container border border-outline-variant hover:border-secondary text-on-surface-variant hover:text-on-surface font-label-md text-[14px] transition-all active:scale-95"
                      >
                        +30s
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        onClick={() => adjustRest(-15)}
                        className="px-2 py-1.5 rounded bg-surface-container border border-outline-variant hover:border-secondary text-on-surface-variant hover:text-on-surface font-label-md text-[14px] transition-all active:scale-95"
                      >
                        -15s
                      </button>
                      <button
                        onClick={() => adjustRest(30)}
                        className="px-2 py-1.5 rounded bg-surface-container border border-outline-variant hover:border-secondary text-on-surface-variant hover:text-on-surface font-label-md text-[14px] transition-all active:scale-95"
                      >
                        +30s
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Oracular Coach */}
            {showMore && coach && (
              <div className="bg-surface-container-high/40 border border-secondary/30 rounded-xl p-5 relative overflow-hidden">
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-full bg-secondary-container/60 border border-secondary/40 flex items-center justify-center text-secondary shrink-0 mt-0.5">
                    <SemanticIcon name="auto_awesome" size={18} className="text-[18px]" />
                  </div>
                  <div>
                    <span className="font-label-caps text-[10px] uppercase text-secondary font-semibold tracking-wider block">
                      Voz del Mentor
                    </span>
                    <p
                      className="font-headline-sm text-[16px] leading-snug text-on-surface mt-1 italic"
                      style={{ fontFamily: 'Noto Serif, serif' }}
                    >
                      "{coach.reason}"
                    </p>
                    <div className="mt-3 flex items-center gap-3">
                      <span className="font-body-sm text-[12px] text-outline">
                        {coach.suggested_weight
                          ? `Peso sugerido: ${coach.suggested_weight}kg`
                          : 'Basado en tu técnica actual'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Mini Summary */}
            <div className="bg-surface-container-low border border-primary/30 rounded-xl p-5  mt-auto">
              <div className="flex items-center justify-between mb-2">
                <span className="font-label-caps text-[10px] uppercase text-primary tracking-wider font-semibold flex items-center gap-1.5">
                  <SemanticIcon name="workspace_premium" size={16} className="text-[16px]" />
                  RESUMEN DE VIRTUD
                </span>
                <span className="px-2 py-0.5 rounded bg-primary-container/30 text-primary font-label-caps text-[10px]">
                  HOY
                </span>
              </div>
              <div className="space-y-2 my-3 text-[15px]">
                <div className="flex justify-between text-on-surface-variant font-body-md">
                  <span>Ejercicios Concluidos</span>
                  <strong className="text-on-surface">
                    {Object.keys(done).filter(k => done[Number(k)]).length} de {exs.length}
                  </strong>
                </div>
                <div className="flex justify-between text-on-surface-variant font-body-md">
                  <span>Progreso</span>
                  <strong className="text-on-surface">{progress}%</strong>
                </div>
              </div>
              <button
                disabled={restLocked}
                onClick={openFinishModal}
                aria-label="Finalizar entrenamiento"
                className="w-full min-h-[48px] py-2 px-3 rounded bg-primary hover:bg-primary-fixed text-on-primary font-label-caps text-[10px] uppercase font-bold tracking-widest transition-all active:scale-[0.98] shadow-sm"
              >
                CONFIRMAR Y GUARDAR EN EL TEMPLO
              </button>
            </div>
          </div>
        </div>
        {/* fin grid desktop */}

        {sessionModals}
      </div>
    </div>
  );
}
