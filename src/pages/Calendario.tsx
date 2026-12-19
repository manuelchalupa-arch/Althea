import {
  AltheaBadge,
  AltheaButton,
  AltheaCard,
  AltheaCardHeader,
  AltheaPanel,
  AltheaStatRow,
} from '@/components/althea';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import { useIsMobile } from '@/hooks/useIsMobile';
import { getActiveVersion, PROFILE_SCOPE } from '@/services/planning/cycleVersions';
import { db } from '@/services/storage/db';
import {
  getOverrideDay,
  migrateSessionOverridesFromLocalStorage,
} from '@/services/storage/sessionOverrideStore';
import {
  energyInsufficientReason,
  loadWeightRows,
  sessionEnergy,
  weightForDate,
  type EnergySession,
  type WeightRow,
} from '@/services/training/exerciseEnergy';
import type { CycleConfig, LoadState } from '@/utils/cycle';
import { getLoadForDate, LOAD_STATE_COLOR, LOAD_STATE_LABEL } from '@/utils/cycle';
import { todayKey, weekdayOfKey } from '@/utils/dates';
import { prettyExId } from '@/utils/format';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import SemanticIcon from '../components/ui/SemanticIcon';

type DaySession = EnergySession & {
  id: string;
  localDate: string;
  status: string;
  routineName?: string;
};

function daysInMonth(y: number, m: number) {
  return new Date(y, m + 1, 0).getDate();
}

const LOAD_LABEL_COLOR: Record<LoadState, string> = {
  NORMAL: 'text-primary/60',
  SOBRECARGA: 'text-error',
  CARGA_REDUCIDA: 'text-tertiary',
  CARGA_CERO: 'text-on-surface-variant/60',
};

const statusBadgeVariant = (st: string): 'success' | 'warning' | 'danger' | 'outline' => {
  if (st === 'COMPLETED') {
    return 'success';
  }
  if (st === 'PARTIAL') {
    return 'warning';
  }
  if (st === 'ABANDONED') {
    return 'danger';
  }
  return 'outline';
};

export default function Calendario() {
  const now = new Date();
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [view, setView] = useState<{ y: number; m: number }>(() => ({
    y: now.getFullYear(),
    m: now.getMonth(),
  }));
  const { y, m } = view;
  const [map, setMap] = useState<Record<string, number>>({});
  const [mealMap, setMealMap] = useState<Record<string, number>>({});
  const [detail, setDetail] = useState<{
    date: string;
    scheduled: string;
    actual: string;
    changed: boolean;
    sessions: any[];
    hydration: number;
    recovery: any;
    meals?: number;
    calories?: number;
    macros?: { proteins: number; carbs: number; fats: number };
    mealsList?: Array<{
      id: string;
      name: string;
      mealType: string;
      time?: string;
      estimated?: boolean;
      proteins: number;
      carbs: number;
      fats: number;
    }>;
    cf?: { id: string; wodName: string; scoreText: string; isBenchmark: boolean }[];
  } | null>(null);
  const [cycle, setCycle] = useState<CycleConfig | null>(null);
  const [monthOverrides, setMonthOverrides] = useState<Record<string, boolean>>({});
  const [todayScore, setTodayScore] = useState<number | null>(null);
  const [, setTodaySleep] = useState<number | null>(null);
  const [todayHydration, setTodayHydration] = useState(0);

  const isMobile = useIsMobile();
  const navigate = useNavigate();

  const todayStr = selectedDate ?? todayKey();

  useEffect(() => {
    migrateSessionOverridesFromLocalStorage().catch(() => {});
    Promise.all([
      db.sessions.toArray().catch(() => []),
      db.trainingSessions.toArray().catch(() => []),
    ])
      .then(([legacy, official]) => {
        const c: Record<string, number> = {};
        const seen = new Set<string>();
        // Unión oficial + legacy: misma fecha+id cuenta una vez (migración copia sin borrar).
        for (const x of [
          ...legacy.map(s => ({ date: s.localDate, id: s.id })),
          ...official.map(s => ({ date: s.calendarDate, id: s.sessionId || s.id })),
        ]) {
          const k = `${x.date}|${x.id}`;
          if (seen.has(k) || !x.date) {
            continue;
          }
          seen.add(k);
          c[x.date] = (c[x.date] || 0) + 1;
        }
        setMap(c);
      })
      .catch(() => {});
    import('@/services/storage/routineStore')
      .then(({ getAllRoutines, getActiveRoutineId }) =>
        Promise.all([getAllRoutines(), getActiveRoutineId()]).then(async ([raw, activeId]) => {
          const active = raw?.find(r => r.id === activeId) || raw?.[0];
          const pv = await getActiveVersion(PROFILE_SCOPE);
          if (pv?.cycle) {
            setCycle(pv.cycle as CycleConfig);
          } else if (active) {
            setCycle(active.cycle as CycleConfig);
          } else {
            return db.userProfile.get('me').then(p => setCycle((p?.cycle as CycleConfig) || null));
          }
        })
      )
      .catch(() => {});
  }, [selectedDate]);

  useEffect(() => {
    const loadRecovery = async () => {
      const targetDate = selectedDate ?? todayStr;
      const r = await db.recoveryChecks.get(targetDate).catch(() => null);
      setTodayScore(typeof r?.score === 'number' ? r.score : null);
      setTodaySleep(
        typeof (r as { sleepHours?: number } | null)?.sleepHours === 'number'
          ? (r as { sleepHours: number }).sleepHours
          : null
      );
      const hyd = await db.hydrationLogs
        .where('localDate')
        .equals(targetDate)
        .toArray()
        .then(a =>
          a
            .filter(h => (h as { isDemo?: boolean }).isDemo !== true)
            .reduce((s, b) => s + Number(b.amountMl || 0), 0)
        )
        .catch(() => 0);
      setTodayHydration(hyd);
    };
    void loadRecovery();
    const onRec = () => void loadRecovery();
    window.addEventListener('recoveryChange', onRec);
    return () => window.removeEventListener('recoveryChange', onRec);
  }, [selectedDate, todayStr]);

  useEffect(() => {
    const daysInM = new Date(y, m + 1, 0).getDate();
    const keys = Array.from({ length: daysInM }, (_, i) => {
      const d = i + 1;
      return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    });
    Promise.all(keys.map(k => getOverrideDay(k)))
      .then(results => {
        const ov: Record<string, boolean> = {};
        results.forEach((r, i) => {
          if (r !== null && r !== undefined) {
            ov[keys[i]] = true;
          }
        });
        setMonthOverrides(ov);
      })
      .catch(() => {});
  }, [y, m]);

  // Comidas registradas por día del mes visible (solo lectura, para el marcador).
  useEffect(() => {
    const prefix = `${y}-${String(m + 1).padStart(2, '0')}`;
    db.nutritionDiary
      .where('date')
      .startsWith(prefix)
      .toArray()
      .then(rows => {
        const c: Record<string, number> = {};
        for (const r of rows) {
          const key = String((r as { date?: string }).date || '');
          if (key) {
            c[key] = (c[key] || 0) + 1;
          }
        }
        setMealMap(c);
      })
      .catch(() => {});
  }, [y, m]);

  const changeMonth = (delta: number) => {
    setView(v => {
      const d = new Date(v.y, v.m + delta, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });
    setDetail(null);
    setSelectedDate(null);
  };

  const openDay = async (key: string) => {
    const dow = weekdayOfKey(key);
    const scheduledN = cycle?.weekMap?.[dow];
    const scheduled = scheduledN
      ? cycle.trainingDays.find(x => x.n === scheduledN)?.name || `Día N°${scheduledN}`
      : 'Descanso';
    const load = cycle ? getLoadForDate(key, cycle) : ('NORMAL' as const);
    const overrideVal = await getOverrideDay(key);
    const actualN = overrideVal !== null && overrideVal !== undefined ? overrideVal : scheduledN;
    const actual = actualN
      ? cycle?.trainingDays.find(x => x.n === actualN)?.name || `Día N°${actualN}`
      : 'Descanso';
    const changed = overrideVal !== null && overrideVal !== undefined && overrideVal !== scheduledN;
    const [legacySessions, officialSessions] = await Promise.all([
      db.sessions
        .where('localDate')
        .equals(key)
        .toArray()
        .catch(() => []),
      db.trainingSessions
        .where('calendarDate')
        .equals(key)
        .toArray()
        .catch(() => []),
    ]);
    const sessions: DaySession[] = [
      ...legacySessions.map(s => {
        const id = String(s.id);
        const date = String(s.localDate);
        const status = s.finishedAt ? 'COMPLETED' : 'ABANDONED';
        return {
          id,
          localDate: date,
          status,
          sessionId: id,
          calendarDate: date,
          sessionStatus: status,
        };
      }),
      ...officialSessions.map(s => ({
        id: s.sessionId || s.id,
        localDate: s.calendarDate,
        status: s.sessionStatus,
        routineName: s.routineName,
        sessionId: s.sessionId || s.id,
        calendarDate: s.calendarDate,
        sessionStatus: s.sessionStatus,
        startedAt: s.startedAt,
        completedAt: s.completedAt,
        endedAt: s.endedAt,
        completingAt: s.completingAt,
        pausedAt: s.pausedAt,
        resumedAt: s.resumedAt,
        totalPausedDurationSec: s.totalPausedDurationSec,
        isDemo: s.isDemo,
      })),
    ];
    // Gasto calórico del ejercicio del día: mismo motor que Inicio y los informes PDF.
    const weightRows: WeightRow[] = await loadWeightRows();
    // Detalle por sesión: ejercicios, series, volumen y cumplimiento (solo lectura).
    const detailed = await Promise.all(
      sessions.map(async s => {
        const [ses, recs, logs] = await Promise.all([
          db.sessionExercises
            .where('sessionId')
            .equals(s.id)
            .toArray()
            .catch(() => []),
          db.setRecords
            .where('sessionId')
            .equals(s.id)
            .toArray()
            .catch(() => []),
          db.setLogs
            .where('sessionId')
            .equals(s.id)
            .toArray()
            .catch(() => []),
        ]);
        const done = recs.filter(r => (r as { status?: string }).status === 'COMPLETED');
        const vol =
          done.reduce(
            (a, r) =>
              a +
              Number((r as { actualWeight?: number }).actualWeight || 0) *
                Number((r as { actualReps?: number }).actualReps || 0),
            0
          ) +
          logs
            .filter(l => (l as { completed?: boolean }).completed)
            .reduce(
              (a, l) =>
                a +
                Number((l as { weight?: number }).weight || 0) *
                  Number((l as { reps?: number }).reps || 0),
              0
            );
        const exNames =
          ses.length > 0
            ? ses.map(e => prettyExId(String((e as { exerciseId?: string }).exerciseId || '')))
            : [
                ...new Set(
                  logs.map(l => prettyExId(String((l as { exerciseId?: string }).exerciseId || '')))
                ),
              ];
        const planned = ses.reduce(
          (a, e) => a + Number((e as { plannedSetCount?: number }).plannedSetCount || 0),
          0
        );
        const doneCount =
          done.length + logs.filter(l => (l as { completed?: boolean }).completed).length;
        // Gasto calórico de ESTA sesión con el motor central (nunca inventado).
        const weight = weightForDate(weightRows, s.localDate);
        const energy = sessionEnergy(s, weight);
        const motivo = energyInsufficientReason(s, weight);
        return {
          ...s,
          exercises: exNames.filter(Boolean),
          volume: Math.round(vol * 10) / 10,
          setsDone: doneCount,
          setsPlanned: planned || undefined,
          compliance: planned > 0 ? Math.round((doneCount / planned) * 100) : undefined,
          kcal: energy?.kcal ?? null,
          durationMinutes: energy?.durationMinutes ?? null,
          gastoSinDatos: motivo === 'SIN_PESO' || motivo === 'SIN_DURACION',
        };
      })
    );
    const hyd = await db.hydrationLogs
      .where('localDate')
      .equals(key)
      .toArray()
      .then(a => a.reduce((s, b) => s + b.amountMl, 0))
      .catch(() => 0);
    // CrossFit: consulta read-only sobre cfResults (append-only). Sin copias ni
    // movimientos de datos: el histórico vive solo en su tabla original.
    const cf = await db.cfResults
      .where('date')
      .equals(key)
      .toArray()
      .then(a =>
        a.map(r => ({
          id: String(r.id),
          wodName: String(r.wodName || 'WOD'),
          scoreText: String(r.scoreText || ''),
          isBenchmark: !!r.isBenchmark,
        }))
      )
      .catch(() => []);
    // Solo Dexie: sin dato → Sin datos (sin fallback a localStorage).
    const rec = await db.recoveryChecks.get(key).catch(() => null);
    const diary = await db.nutritionDiary
      .where('date')
      .equals(key)
      .toArray()
      .catch(() => []);
    const dayCalories = diary.reduce(
      (a, e) => a + Number((e as { macros?: { calories?: number } }).macros?.calories || 0),
      0
    );
    // Macros reales del día (suma de comidas registradas; sin dato = 0, sin inventar).
    let proteins = 0,
      carbs = 0,
      fats = 0;
    for (const e of diary) {
      const mc = (e as { macros?: { proteins?: number; carbs?: number; fats?: number } }).macros;
      proteins += Number(mc?.proteins || 0);
      carbs += Number(mc?.carbs || 0);
      fats += Number(mc?.fats || 0);
    }
    const mealsList = diary.map(e => {
      const entry = e as {
        id?: string;
        name?: string;
        mealType?: string;
        time?: string;
        estimated?: boolean;
        macros?: { calories?: number; proteins?: number; carbs?: number; fats?: number };
      };
      return {
        id: String(entry.id ?? ''),
        name: String(entry.name ?? 'Comida'),
        mealType: String(entry.mealType ?? ''),
        time: typeof entry.time === 'string' ? entry.time : '',
        estimated: entry.estimated === true,
        proteins: Math.round(Number(entry.macros?.proteins) || 0),
        carbs: Math.round(Number(entry.macros?.carbs) || 0),
        fats: Math.round(Number(entry.macros?.fats) || 0),
      };
    });
    setDetail({
      date: key,
      scheduled,
      actual,
      changed,
      sessions: detailed,
      hydration: hyd,
      recovery: rec,
      meals: diary.length,
      calories: Math.round(dayCalories),
      load,
      cf,
      macros: { proteins: Math.round(proteins), carbs: Math.round(carbs), fats: Math.round(fats) },
      mealsList,
    } as never);
  };

  // Gasto del día (historial): misma suma que muestra Inicio para la misma fecha.
  const sesionesGasto = detail
    ? (detail.sessions as Array<{ kcal?: number | null; gastoSinDatos?: boolean }>)
    : [];
  const gastoDia = sesionesGasto.reduce((a, s) => a + (typeof s.kcal === 'number' ? s.kcal : 0), 0);
  const hayGasto = sesionesGasto.some(s => typeof s.kcal === 'number');
  const gastoSinDatosDelDia = !hayGasto && sesionesGasto.some(s => s.gastoSinDatos);

  const dim = daysInMonth(y, m);
  const first = new Date(y, m, 1).getDay();
  const monthPrefix = `${y}-${String(m + 1).padStart(2, '0')}`;
  const monthSessions = Object.keys(map).filter(k => k.startsWith(monthPrefix)).length;
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const monthHeader = cap(
    new Date(y, m, 1).toLocaleDateString('es', { month: 'long', year: 'numeric' })
  );

  const headerCard = (
    <AltheaCard padding="md" className="space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          <SemanticIcon name="favorite" size={22} className="text-accent text-[22px] shrink-0" />
          <h1 className="font-headline-lg text-lg font-semibold text-on-surface">
            Calendario y recuperación
          </h1>
        </div>
        {todayScore !== null ? (
          <AltheaBadge variant="primary" icon="monitor_heart" size="sm">
            Score: {todayScore}/100
          </AltheaBadge>
        ) : (
          <AltheaBadge variant="outline" icon="timelapse" size="sm">
            Sin check-in
          </AltheaBadge>
        )}
      </div>
      <div className="font-body-sm text-[13px] text-on-surface-variant flex items-center gap-1.5">
        <SemanticIcon name="water_drop" size={16} className="text-[16px]" />
        {todayHydration > 0 ? `Agua: ${(todayHydration / 1000).toFixed(1)} L` : 'Agua: Sin datos'}
      </div>
      <AltheaButton
        icon="favorite"
        fullWidth
        onClick={() => navigate('/recuperacion')}
        className="sm:w-auto sm:min-w-[280px] min-h-[52px]"
      >
        Recuperación
      </AltheaButton>
    </AltheaCard>
  );

  const monthCard = (
    <AltheaCard className="space-y-3">
      <AltheaCardHeader
        icon="calendar_month"
        title={monthHeader}
        action={
          <div className="flex items-center gap-1.5">
            <AltheaButton
              variant="ghost"
              size="md"
              icon="chevron_left"
              aria-label="Mes anterior"
              onClick={() => changeMonth(-1)}
              className="w-12 h-12 shrink-0"
            >
              <span className="sr-only">Mes anterior</span>
            </AltheaButton>
            <AltheaButton
              variant="ghost"
              size="md"
              icon="chevron_right"
              aria-label="Mes siguiente"
              onClick={() => changeMonth(1)}
              className="w-12 h-12 shrink-0"
            >
              <span className="sr-only">Mes siguiente</span>
            </AltheaButton>
          </div>
        }
      />
      <div className="overflow-x-auto pb-1">
        <div className="grid grid-cols-7 gap-0.5 font-label-md text-[8px] font-medium uppercase tracking-wider text-on-surface-variant text-center min-w-[308px]">
          {['D', 'L', 'M', 'M', 'J', 'V', 'S'].map((d, i) => (
            <div key={'wd' + i} className="text-on-surface-variant py-1">
              {d}
            </div>
          ))}
          {Array.from({ length: first }).map((_, i) => (
            <div key={'e' + i} />
          ))}
          {Array.from({ length: dim }).map((_, i) => {
            const d = i + 1;
            const key = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            const has = map[key];
            const override = monthOverrides[key];
            const isToday = key === todayStr;
            const load = cycle ? getLoadForDate(key, cycle) : 'NORMAL';
            const highlight =
              isToday || override ? `ring-2 ${override ? 'ring-tertiary' : 'ring-on-surface'}` : '';
            const loadLabelCls = has
              ? 'text-on-primary/70'
              : (LOAD_LABEL_COLOR[load] ?? 'text-primary/60');
            return (
              <button
                key={d}
                data-date={key}
                aria-label={key}
                onClick={() => openDay(key)}
                className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[48px] rounded-lg font-label-md text-[10px] font-semibold tracking-widest border transition-colors ${highlight} ${has ? 'bg-primary text-on-surface border-primary' : 'bg-surface-container-low/90 backdrop-blur-sm border-outline-variant text-on-surface'}`}
              >
                <span>{d}</span>
                <span
                  className={`block text-[7px] font-label-caps uppercase tracking-wider leading-none ${loadLabelCls}`}
                >
                  {LOAD_STATE_LABEL[load].slice(0, 3)}
                </span>
                {has ? (
                  <span className="block text-[8px] leading-none">✓${override ? '↻' : ''}</span>
                ) : null}
                {mealMap[key] ? (
                  <span
                    className="block w-1.5 h-1.5 rounded-full bg-accent"
                    data-testid={`calendar-meals-${key}`}
                    title={`${mealMap[key]} comida(s) registrada(s)`}
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
      <div className="font-label-md text-[9px] font-semibold uppercase tracking-widest text-on-surface-variant flex items-center gap-1 mt-1">
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 bg-primary rounded-full inline-block"></span> completado
        </span>
        <span className="flex items-center gap-1.5 ml-3">
          <span className="w-2 h-2 bg-tertiary rounded-full inline-block"></span> cambiado
        </span>
        <span className="flex items-center gap-1.5 ml-3">
          <span className="w-2 h-2 bg-accent rounded-full inline-block"></span> con comidas
        </span>
      </div>
      {monthSessions === 0 && (
        <p className="font-label-caps text-[9px] uppercase tracking-widest text-on-surface-variant text-center py-2">
          Sin sesiones registradas este mes
        </p>
      )}
    </AltheaCard>
  );

  const sideCards = (
    <>
      <AltheaPanel>
        <AltheaCardHeader icon="summarize" title="Resumen del mes" />
        <AltheaStatRow
          items={[
            { icon: 'calendario', value: monthSessions, label: 'Días con sesión' },
            {
              icon: 'rutinas',
              value: Object.values(map).reduce((a, b) => a + b, 0),
              label: 'Total sesiones',
            },
          ]}
        />
      </AltheaPanel>
      {/* Sin "Tips" ni lista de días de la rutina: el calendario solo
            organiza en el tiempo; la rutina se consulta en /rutina. */}
    </>
  );

  const detailDialogRef = useDialogA11y<HTMLDivElement>(Boolean(detail), () => setDetail(null));

  const detailSheet = detail && (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4 althea-modal">
      <div
        ref={detailDialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={detail.date}
        tabIndex={-1}
        className="bg-surface/95 backdrop-blur-md border-t border-outline-variant rounded-t-2xl w-full max-w-lg lg:max-w-2xl max-h-[75vh] overflow-auto p-4 space-y-3 pb-safe"
      >
        <h3 className="font-headline-lg text-base font-semibold text-on-surface">
          {detail.date} — {detail.actual}
        </h3>
        <p className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
          Programado: {detail.scheduled}{' '}
          {detail.changed && `→ Realizado: ${detail.actual} (cambiado)`}
        </p>
        <p className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant flex items-center gap-2">
          Carga:{' '}
          <span
            className={`px-2 py-0.5 rounded-full border text-[9px] font-semibold ${LOAD_STATE_COLOR[(detail as { load?: string }).load as LoadState] ?? LOAD_STATE_COLOR.NORMAL}`}
          >
            {LOAD_STATE_LABEL[(detail as { load?: string }).load as LoadState] ??
              (detail as { load?: string }).load}
          </span>
        </p>
        <p className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
          Sesiones: {detail.sessions.length}
          {detail.sessions.length === 0 && detail.actual !== 'Descanso'
            ? ' · Sesión pendiente de registrar'
            : ''}{' '}
          · Hidratación: {detail.hydration > 0 ? `${detail.hydration} ml` : 'Sin datos'} ·
          Recuperación:{' '}
          {typeof detail.recovery?.score === 'number'
            ? `${detail.recovery.score}/100`
            : 'Sin datos'}
        </p>
        <p className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
          Gasto calórico del ejercicio:{' '}
          {hayGasto ? (
            <span data-testid="dia-gasto-total" className="text-primary font-semibold">
              {Math.round(gastoDia)} kcal
            </span>
          ) : gastoSinDatosDelDia ? (
            <span data-testid="dia-gasto-sin-datos" className="italic">
              Sin datos suficientes para estimar
            </span>
          ) : (
            <span data-testid="dia-gasto-vacio" className="italic">
              Sin sesiones registradas
            </span>
          )}
        </p>
        <p className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
          Comidas: {detail.meals ?? 0}
          {detail.calories ? ` · ${detail.calories} kcal` : ' · Sin comidas registradas'}
          {detail.macros
            ? ` · P ${detail.macros.proteins}g · C ${detail.macros.carbs}g · G ${detail.macros.fats}g`
            : ''}{' '}
          · Sueño:{' '}
          {typeof detail.recovery?.sleepHours === 'number'
            ? `${detail.recovery.sleepHours}h (calidad ${detail.recovery.sleepQuality ?? '—'}/10)`
            : 'Sin datos'}
        </p>
        {(detail.mealsList?.length ?? 0) > 0 && (
          <div className="space-y-1" data-testid="calendar-meal-list">
            <p className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
              Comidas registradas
            </p>
            <ul className="space-y-1">
              {detail.mealsList!.map(m => (
                <li
                  key={m.id}
                  className="font-body-sm text-[12px] text-on-surface-variant flex items-center justify-between gap-2 rounded-lg border border-outline-variant/30 bg-surface-container/50 px-2 py-1.5"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-on-surface">{m.name}</span>
                    <span className="block text-[10px]">
                      {m.mealType}
                      {m.time ? ` · ${m.time}` : ''} · P {m.proteins} g · C {m.carbs} g · G {m.fats}{' '}
                      g
                      {m.estimated && (
                        <span className="ml-1.5 font-label-caps text-[8px] uppercase text-tertiary">
                          estimación
                        </span>
                      )}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {detail.sessions.length > 0 && (
          <AltheaCard className="space-y-2">
            <p className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
              Ejercicios registrados
            </p>
            {detail.sessions.map((s: any) => {
              const st = String(s.status || '');
              return (
                <div key={s.id} className="space-y-1">
                  <div className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant flex items-center gap-2 flex-wrap">
                    <AltheaBadge variant={statusBadgeVariant(st)} size="xs">
                      {st || '—'}
                    </AltheaBadge>
                    <span>
                      {s.localDate}
                      {s.routineName ? ` · ${s.routineName}` : ''}
                    </span>
                  </div>
                  <p className="font-body-sm text-[12px] text-on-surface-variant pl-1">
                    {(s.exercises || []).join(' · ') || 'Sin detalle de ejercicios'}
                    {s.volume > 0 && <span> · {s.volume} kg</span>}
                    {s.setsDone > 0 && (
                      <span>
                        {' '}
                        · {s.setsDone}
                        {s.setsPlanned ? `/${s.setsPlanned}` : ''} series
                      </span>
                    )}
                    {typeof s.compliance === 'number' && <span> · {s.compliance}%</span>}
                    {s.kcal !== null && (
                      <span data-testid="sesion-gasto">
                        {' '}
                        · {Math.round(s.kcal)} kcal
                        {s.durationMinutes ? ` · ${Math.round(s.durationMinutes)} min` : ''}
                      </span>
                    )}
                  </p>
                  {s.kcal === null && s.gastoSinDatos && (
                    <p
                      data-testid="sesion-gasto-sin-datos"
                      className="font-body-sm text-[12px] text-on-surface-variant italic pl-1"
                    >
                      Sin datos suficientes para estimar el gasto de esta sesión.
                    </p>
                  )}
                </div>
              );
            })}
          </AltheaCard>
        )}
        {detail.sessions.length === 0 && (
          <div className="rounded-lg border border-outline-variant/40 bg-surface-container/60 p-3">
            <p className="font-label-caps text-[10px] uppercase tracking-widest text-on-surface-variant">
              Sin sesiones registradas este día
            </p>
            <p className="font-body-sm text-[12px] text-on-surface-variant mt-1">
              {detail.actual !== 'Descanso'
                ? `Programado como «${detail.actual}»: todavía no se registró.`
                : 'Día de descanso.'}
            </p>
          </div>
        )}
        {(detail.cf?.length ?? 0) > 0 && (
          <AltheaCard className="space-y-2">
            <p className="font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
              CrossFit del día
            </p>
            {detail.cf!.map(r => (
              <div
                key={r.id}
                className="flex items-center justify-between gap-2 font-body-sm text-[12px] text-on-surface"
              >
                <span className="truncate">
                  {r.wodName}
                  {r.isBenchmark ? ' · Benchmark' : ''}
                </span>
                <span className="text-primary font-semibold shrink-0">{r.scoreText}</span>
              </div>
            ))}
            <Link
              to="/crossfit"
              onClick={() => setDetail(null)}
              className="min-h-[44px] inline-flex items-center px-3 rounded-lg border border-outline-variant/60 bg-surface-container/60 font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface hover:text-primary"
            >
              Ver CrossFit
            </Link>
          </AltheaCard>
        )}
        {/* Accesos a las secciones dueñas de cada registro (solo lectura aquí) */}
        <div className="flex flex-wrap gap-2 pt-1">
          <Link
            to="/nutricion"
            onClick={() => setDetail(null)}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-outline-variant/60 bg-surface-container/60 font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface hover:text-primary"
          >
            <SemanticIcon name="water_drop" size={16} className="text-[16px]" /> Hidratación y
            comidas
          </Link>
          <Link
            to="/recuperacion"
            onClick={() => setDetail(null)}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-outline-variant/60 bg-surface-container/60 font-label-md text-[10px] font-semibold uppercase tracking-widest text-on-surface hover:text-primary"
          >
            <SemanticIcon name="favorite" size={16} className="text-[16px]" /> Recuperación
          </Link>
        </div>
        <AltheaButton fullWidth size="lg" onClick={() => setDetail(null)} className="min-h-[48px]">
          Cerrar
        </AltheaButton>
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <div className="space-y-2">
        {headerCard}
        {monthCard}
        {sideCards}
        {detailSheet}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-transparent p-4 md:p-6 lg:p-8 sm:px-5 xl:px-6 2xl:px-8 pb-24 w-full mx-auto space-y-4">
      {headerCard}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 space-y-3 min-w-0">{monthCard}</div>
        <div className="lg:col-span-4 space-y-3 min-w-0">{sideCards}</div>
      </div>
      {detailSheet}
    </div>
  );
}
