import { AltheaBadge } from '@/components/althea/AltheaBadge';
import { AltheaButton } from '@/components/althea/AltheaButton';
import { AltheaCard } from '@/components/althea/AltheaCard';
import { AltheaInput, AltheaSelect, AltheaTextarea } from '@/components/althea/AltheaInput';
import { getWod, listWods } from '@/services/crossfit/cfStore';
import { clearExecution, getExecution } from '@/services/crossfit/groups/executionPin';
import { flushGroupOutbox } from '@/services/crossfit/groups/groupResultFlow';
import { listMyGroups } from '@/services/crossfit/groups/groupsService';
import {
  addDaysToLocalDate,
  getLocalWeekStart,
  weekDays,
} from '@/services/crossfit/groups/programmingDates';
import {
  copyWeekToDraft,
  getPublishedWeek,
  getWeekDraft,
  publishWeekDraft,
  saveWeekDraft,
} from '@/services/crossfit/groups/programmingService';
import type {
  CfGroupDayKind,
  CfGroupProgramBlock,
  CfGroupProgramDay,
  CfGroupProgramExercise,
  CfGroupWeekDraft,
  CfGroupWeekVersion,
} from '@/services/crossfit/groups/programmingTypes';
import { createGroupWodSnapshot } from '@/services/crossfit/groups/programmingWod';
import { buildResultId } from '@/services/crossfit/groups/resultIds';
import { listEntries, type ResultOutboxEntry } from '@/services/crossfit/groups/resultOutbox';
import { listWeekResults } from '@/services/crossfit/groups/resultsService';
import type { CfGroupResult } from '@/services/crossfit/groups/resultTypes';
import type { CfGroup } from '@/services/crossfit/groups/types';
import { getWeekCache, saveWeekCache } from '@/services/crossfit/groups/weekCache';
import type { CfBlockType, CfWod } from '@/services/crossfit/types';
import { currentUser } from '@/services/firebase/auth';
import { LOAD_STATE_LABEL, type LoadState } from '@/utils/cycle';
import { useCallback, useEffect, useState } from 'react';
import CfWodDetail from './CfWodDetail';
import CrossfitConstructor from './CrossfitConstructor';
import CrossfitGrupoEjecucion from './CrossfitGrupoEjecucion';

const DAY_NAMES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const LOAD_STATE_OPTIONS = Object.entries(LOAD_STATE_LABEL).map(([value, label]) => ({
  value,
  label,
}));
const BLOCK_TYPES: { value: CfBlockType; label: string }[] = [
  { value: 'warmup', label: 'Entrada en calor' },
  { value: 'mobility', label: 'Movilidad' },
  { value: 'skill', label: 'Técnica' },
  { value: 'strength', label: 'Fuerza' },
  { value: 'wod', label: 'WOD' },
  { value: 'cooldown', label: 'Vuelta a la calma' },
];

function numOrUndef(value: string): number | undefined {
  if (!value.trim()) {
    return undefined;
  }
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function emptyWeek(
  groupId: string,
  ownerId: string,
  weekStart: string,
  updatedBy: string
): CfGroupWeekDraft {
  return {
    groupId,
    ownerId,
    weekStart,
    days: weekDays(weekStart).map((date, i) => ({
      dayIndex: i,
      date,
      kind: 'rest' as CfGroupDayKind,
    })),
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
}

function restoredExecuting(
  uid: string | undefined,
  groupId: string,
  weekStart: string
): { dayIndex: number; blockId: string | null } | null {
  const pin = uid ? getExecution(uid) : null;
  if (!pin || pin.groupId !== groupId || pin.weekStart !== weekStart) {
    return null;
  }
  return { dayIndex: pin.dayIndex, blockId: pin.blockId === 'session' ? null : pin.blockId };
}

function weekSummary(days: CfGroupProgramDay[]): string {
  const sessions = days.filter(d => d.kind === 'session').length;
  const rest = days.filter(d => d.kind === 'rest').length;
  const recovery = days.filter(d => d.kind === 'recovery').length;
  const blocks = days.reduce((n, d) => n + (d.session?.blocks.length ?? 0), 0);
  return `Sesiones: ${sessions} · Descanso: ${rest} · Recuperación: ${recovery} · Bloques: ${blocks}`;
}

let blockSeq = 0;
function newBlock(type: CfBlockType): CfGroupProgramBlock {
  blockSeq += 1;
  return { id: `b-${blockSeq}-${Date.now()}`, type, title: '', content: '', order: 0 };
}

let exerciseSeq = 0;
function newExercise(): CfGroupProgramExercise {
  exerciseSeq += 1;
  return { id: `e-${exerciseSeq}-${Date.now()}`, name: '', order: 0 };
}

export default function CrossfitGrupoProgramacion({
  groupId,
  ownerId,
  isStaff,
  isMember,
}: {
  groupId: string;
  ownerId: string;
  isStaff: boolean;
  isMember: boolean;
}) {
  const user = currentUser();
  const [weekStart, setWeekStart] = useState(getLocalWeekStart());
  const [draft, setDraft] = useState<CfGroupWeekDraft | null>(null);
  const [published, setPublished] = useState<CfGroupWeekDraft | null>(null);
  const [publishedVersion, setPublishedVersion] = useState<CfGroupWeekVersion | null>(null);
  const [offlinePlan, setOfflinePlan] = useState(false);
  const [myResults, setMyResults] = useState<CfGroupResult[]>([]);
  const [outbox, setOutbox] = useState<ResultOutboxEntry[]>([]);
  const [executing, setExecuting] = useState<{ dayIndex: number; blockId: string | null } | null>(
    () => restoredExecuting(user?.uid, groupId, weekStart)
  );
  const [wods, setWods] = useState<CfWod[]>([]);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [wodTarget, setWodTarget] = useState<{ dayIndex: number; blockIndex: number } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [otherGroups, setOtherGroups] = useState<CfGroup[]>([]);
  const [dupTargetGroup, setDupTargetGroup] = useState('');
  const [dupTargetWeek, setDupTargetWeek] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!user) {
      return;
    }
    setError('');
    try {
      const [d, pub, weeks, others] = await Promise.all([
        isStaff ? getWeekDraft(groupId, weekStart) : Promise.resolve(null),
        getPublishedWeek(groupId, weekStart).catch(() => null),
        isStaff ? listWods() : Promise.resolve([]),
        isStaff
          ? listMyGroups(user.uid)
              .then(gs => gs.filter(g => g.id !== groupId && g.ownerId === user.uid))
              .catch(() => [])
          : Promise.resolve([]),
      ]);
      let version = pub;
      let cached = false;
      if (pub) {
        try {
          saveWeekCache(
            user.uid,
            {
              weekStart,
              currentVersionId: pub.versionId,
              currentVersionNumber: pub.versionNumber,
              publishedAt: pub.publishedAt,
              publishedBy: pub.publishedBy,
            },
            pub
          );
        } catch {
          /* la caché es best-effort */
        }
      } else {
        const found = getWeekCache(user.uid, groupId, weekStart);
        if (found) {
          version = found.version;
          cached = true;
        }
      }
      setDraft(isStaff ? (d ?? emptyWeek(groupId, ownerId, weekStart, user.uid)) : null);
      setWods(weeks);
      setOtherGroups(others);
      setPublishedVersion(version);
      setOfflinePlan(cached);
      // `publishedBy` es el autor; el dueño del borrador pertenece al grupo.
      setPublished(
        version
          ? {
              groupId,
              ownerId,
              weekStart,
              days: version.days,
              updatedAt: version.publishedAt,
              updatedBy: version.publishedBy,
            }
          : null
      );
      if (isMember) {
        await flushGroupOutbox(user.uid).catch(() => {});
        const [results, entries] = await Promise.all([
          version
            ? listWeekResults(groupId, weekStart, user.uid).catch(() => [])
            : Promise.resolve([]),
          Promise.resolve(listEntries(user.uid).filter(e => e.groupId === groupId)),
        ]);
        setMyResults(results);
        setOutbox(entries);
      } else {
        setMyResults([]);
        setOutbox([]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar la programación.');
    }
  }, [groupId, ownerId, isStaff, isMember, user, weekStart]);

  useEffect(() => {
    void load();
  }, [load]);

  const currentDraft = isStaff ? draft : published;
  const days: CfGroupProgramDay[] =
    currentDraft?.days ??
    weekDays(weekStart).map((date, i) => ({ dayIndex: i, date, kind: 'rest' as CfGroupDayKind }));
  const today = todayKey();
  const displayDays = days;

  const resultIdFor = (date: string, blockId: string | null) => {
    try {
      return buildResultId({
        groupId,
        athleteId: user?.uid ?? '',
        programDate: date,
        blockId: blockId ?? 'session',
      });
    } catch {
      return '';
    }
  };
  const ctaLabel = (date: string, blockId: string | null): string => {
    const id = resultIdFor(date, blockId);
    const pending = outbox.find(e => e.resultId === id);
    if (pending) {
      if (pending.state === 'conflict') {
        return 'Resolver conflicto';
      }
      if (pending.state === 'blocked') {
        return 'Revisar envío';
      }
      return 'Pendiente de envío';
    }
    if (myResults.some(r => r.resultId === id)) {
      return 'Ver mi resultado';
    }
    return blockId ? 'Entrenar' : 'Registrar sesión';
  };
  const renderCta = (dayIndex: number, blockId: string | null) => {
    const date = days[dayIndex]?.date;
    if (!date || !isMember || !publishedVersion) {
      return null;
    }
    return (
      <AltheaButton
        variant="secondary"
        className="min-h-[44px]"
        onClick={() => setExecuting({ dayIndex, blockId })}
      >
        {ctaLabel(date, blockId)}
      </AltheaButton>
    );
  };

  const setDay = (index: number, patch: Partial<CfGroupProgramDay>) => {
    setDraft(prev =>
      prev
        ? { ...prev, days: prev.days.map((d, i) => (i === index ? { ...d, ...patch } : d)) }
        : prev
    );
  };

  const moveSession = (from: number, to: number) => {
    if (from === to) {
      return;
    }
    setDraft(prev => {
      if (!prev) {
        return prev;
      }
      const days = prev.days.map(d => ({ ...d }));
      const source = days[from];
      const target = days[to];
      if (!source?.session || !target) {
        return prev;
      }
      days[to] = {
        ...target,
        kind: source.kind,
        loadState: source.loadState,
        session: source.session,
      };
      days[from] = { ...source, kind: 'rest', session: undefined };
      return { ...prev, days };
    });
  };

  const copySession = (from: number, to: number) => {
    if (from === to) {
      return;
    }
    setDraft(prev => {
      if (!prev) {
        return prev;
      }
      const days = prev.days.map(d => ({ ...d }));
      const source = days[from];
      const target = days[to];
      if (!source?.session || !target) {
        return prev;
      }
      days[to] = {
        ...target,
        kind: source.kind,
        loadState: source.loadState,
        session: source.session,
      };
      return { ...prev, days };
    });
  };

  const setExercises = (dayIndex: number, exercises: CfGroupProgramExercise[]) => {
    setDraft(prev =>
      prev
        ? {
            ...prev,
            days: prev.days.map((d, i) =>
              i === dayIndex && d.session
                ? {
                    ...d,
                    session: {
                      ...d.session,
                      exercises: exercises.map((e, order) => ({ ...e, order })),
                    },
                  }
                : d
            ),
          }
        : prev
    );
  };

  const setBlocks = (dayIndex: number, blocks: CfGroupProgramBlock[]) => {
    setDraft(prev =>
      prev
        ? {
            ...prev,
            days: prev.days.map((d, i) =>
              i === dayIndex && d.session
                ? {
                    ...d,
                    session: { ...d.session, blocks: blocks.map((b, order) => ({ ...b, order })) },
                  }
                : d
            ),
          }
        : prev
    );
  };

  const updateBlock = (
    dayIndex: number,
    blockIndex: number,
    patch: Partial<CfGroupProgramBlock>
  ) => {
    setDraft(prev =>
      prev
        ? {
            ...prev,
            days: prev.days.map((d, i) => {
              if (i !== dayIndex || !d.session) {
                return d;
              }
              return {
                ...d,
                session: {
                  ...d.session,
                  blocks: d.session.blocks.map((b, j) =>
                    j === blockIndex ? { ...b, ...patch } : b
                  ),
                },
              };
            }),
          }
        : prev
    );
  };

  const attachWod = async (dayIndex: number, blockIndex: number, wodId: string) => {
    if (!wodId) {
      return;
    }
    try {
      const wod = await getWod(wodId);
      if (!wod) {
        setError('No se encontró el WOD.');
        return;
      }
      updateBlock(dayIndex, blockIndex, { wodSnapshot: createGroupWodSnapshot(wod) });
      setNotice('WOD incorporado como snapshot independiente.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo incorporar el WOD.');
    }
  };

  const saveDraft = async () => {
    if (!draft) {
      return;
    }
    setBusy('save');
    setError('');
    setNotice('');
    try {
      await saveWeekDraft({ ...draft, updatedAt: new Date().toISOString() });
      setNotice('Borrador guardado.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar.');
    } finally {
      setBusy('');
    }
  };

  const publish = async () => {
    const summary = weekSummary(draft?.days ?? []);
    if (
      !window.confirm(
        `¿Publicar esta semana completa?\n\n${summary}\n\nSe creará una nueva versión inmutable visible para los atletas.`
      )
    ) {
      return;
    }
    setBusy('publish');
    setError('');
    setNotice('');
    try {
      if (draft) {
        await saveWeekDraft({ ...draft, updatedAt: new Date().toISOString() });
      }
      const version = await publishWeekDraft(groupId, weekStart);
      setNotice(`Publicada versión ${version.versionNumber}.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo publicar.');
    } finally {
      setBusy('');
    }
  };

  const copyPrevious = async () => {
    setBusy('copy');
    setError('');
    setNotice('');
    try {
      await copyWeekToDraft({
        sourceGroupId: groupId,
        sourceWeekStart: addDaysToLocalDate(weekStart, -7),
        targetGroupId: groupId,
        targetWeekStart: weekStart,
      });
      await load();
      setNotice('Copiada la semana anterior.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No hay semana anterior para copiar.');
    } finally {
      setBusy('');
    }
  };

  const duplicateToGroup = async () => {
    if (!dupTargetGroup || !dupTargetWeek) {
      setError('Elegí grupo y semana de destino.');
      return;
    }
    setBusy('dup');
    setError('');
    setNotice('');
    try {
      await copyWeekToDraft({
        sourceGroupId: groupId,
        sourceWeekStart: weekStart,
        targetGroupId: dupTargetGroup,
        targetWeekStart: dupTargetWeek,
      });
      setNotice('Duplicada como borrador en el otro grupo (no publicado).');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo duplicar.');
    } finally {
      setBusy('');
    }
  };

  if (previewing && isStaff) {
    const previewDays = draft?.days ?? days;
    return (
      <AltheaCard>
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-headline text-lg font-semibold text-on-surface">
              Previsualización (atleta)
            </h3>
            <AltheaButton
              variant="secondary"
              className="min-h-[36px]"
              onClick={() => setPreviewing(false)}
            >
              Volver a editar
            </AltheaButton>
          </div>
          <p className="text-xs text-on-surface-variant">
            {weekStart} · {weekSummary(previewDays)}
          </p>
          <ReadOnlyWeek days={previewDays} today={today} />
          <AltheaButton
            className="min-h-[44px] w-full"
            loading={busy === 'publish'}
            onClick={() => {
              setPreviewing(false);
              void publish();
            }}
          >
            Confirmar y publicar
          </AltheaButton>
        </div>
      </AltheaCard>
    );
  }

  return (
    <>
      <AltheaCard>
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-headline text-lg font-semibold text-on-surface">
              Programación semanal
            </h3>
            <AltheaBadge variant={isStaff ? 'primary' : 'secondary'}>
              {isStaff ? 'Editar' : 'Solo lectura'}
            </AltheaBadge>
          </div>

          <span className="text-xs text-on-surface-variant" data-testid="cf-week-start">
            {weekStart}
          </span>
          {isStaff && (
            <div className="flex items-center justify-between gap-2">
              <AltheaButton
                variant="secondary"
                className="min-h-[44px]"
                onClick={() => setWeekStart(addDaysToLocalDate(weekStart, -7))}
              >
                ← Semana
              </AltheaButton>
              <AltheaButton
                variant="secondary"
                className="min-h-[44px]"
                onClick={() => setWeekStart(addDaysToLocalDate(weekStart, 7))}
              >
                Semana →
              </AltheaButton>
            </div>
          )}

          {error && (
            <p role="alert" className="text-sm text-error">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="text-sm text-secondary">
              {notice}
            </p>
          )}
          {offlinePlan && (
            <p className="text-xs text-on-surface-variant">Programación guardada · sin conexión</p>
          )}

          <ul className="space-y-2">
            {displayDays.map((day, i) => {
              const isToday = day.date === today;
              const ses = day.session;
              return (
                <li
                  key={day.date || i}
                  className={`rounded-lg border p-3 space-y-2 ${isToday ? 'border-primary bg-primary/5' : 'border-outline-variant'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-on-surface">
                      {DAY_NAMES[i]}{' '}
                      <span className="text-xs text-on-surface-variant">{day.date}</span>
                    </p>
                    <div className="flex flex-wrap items-center justify-end gap-1">
                      {isToday && (
                        <AltheaBadge variant="warning" className="shrink-0 whitespace-nowrap">
                          Hoy
                        </AltheaBadge>
                      )}
                      <AltheaBadge variant="outline">
                        {LOAD_STATE_LABEL[day.loadState ?? 'NORMAL']}
                      </AltheaBadge>
                    </div>
                  </div>

                  {isStaff ? (
                    <div className="space-y-2">
                      <AltheaSelect
                        label="Tipo"
                        value={day.kind}
                        onChange={e =>
                          setDay(i, {
                            kind: e.target.value as CfGroupDayKind,
                            session:
                              e.target.value === 'session'
                                ? (day.session ?? {
                                    title: '',
                                    objective: '',
                                    estimatedDurationMin: 60,
                                    equipment: [],
                                    instructions: [],
                                    blocks: [],
                                    exercises: [],
                                  })
                                : undefined,
                          })
                        }
                        options={[
                          { value: 'rest', label: 'Descanso' },
                          { value: 'recovery', label: 'Recuperación' },
                          { value: 'session', label: 'Sesión' },
                        ]}
                      />
                      <AltheaSelect
                        label="Carga del día"
                        value={day.loadState ?? 'NORMAL'}
                        onChange={e => setDay(i, { loadState: e.target.value as LoadState })}
                        options={LOAD_STATE_OPTIONS}
                      />
                      {day.kind === 'session' && ses && (
                        <div className="flex flex-wrap gap-1">
                          {days.map((_, target) =>
                            target !== i ? (
                              <span key={target} className="inline-flex gap-1">
                                <AltheaButton
                                  variant="secondary"
                                  className="min-h-[32px] px-2"
                                  onClick={() => moveSession(i, target)}
                                >
                                  Mover a {DAY_NAMES[target]}
                                </AltheaButton>
                                <AltheaButton
                                  variant="secondary"
                                  className="min-h-[32px] px-2"
                                  onClick={() => copySession(i, target)}
                                >
                                  Copiar a {DAY_NAMES[target]}
                                </AltheaButton>
                              </span>
                            ) : null
                          )}
                        </div>
                      )}
                      {day.kind === 'session' && ses && (
                        <div className="space-y-2 rounded-md bg-surface-container-low p-2">
                          <AltheaInput
                            label="Título"
                            value={ses.title}
                            onChange={e =>
                              setDay(i, { session: { ...ses, title: e.target.value } })
                            }
                          />
                          <AltheaInput
                            label="Objetivo"
                            value={ses.objective}
                            onChange={e =>
                              setDay(i, { session: { ...ses, objective: e.target.value } })
                            }
                          />
                          <AltheaInput
                            label="Duración (min)"
                            type="number"
                            value={ses.estimatedDurationMin}
                            onChange={e =>
                              setDay(i, {
                                session: {
                                  ...ses,
                                  estimatedDurationMin: Number(e.target.value) || 0,
                                },
                              })
                            }
                          />
                          <AltheaTextarea
                            label="Equipamiento (uno por línea)"
                            value={ses.equipment.join('\n')}
                            onChange={e =>
                              setDay(i, {
                                session: {
                                  ...ses,
                                  equipment: e.target.value
                                    .split('\n')
                                    .map(s => s.trim())
                                    .filter(Boolean),
                                },
                              })
                            }
                          />
                          <AltheaTextarea
                            label="Instrucciones (una por línea)"
                            value={ses.instructions.join('\n')}
                            onChange={e =>
                              setDay(i, {
                                session: {
                                  ...ses,
                                  instructions: e.target.value
                                    .split('\n')
                                    .map(s => s.trim())
                                    .filter(Boolean),
                                },
                              })
                            }
                          />

                          <div className="space-y-1 rounded border border-outline-variant p-2">
                            <p className="text-[11px] font-semibold uppercase text-on-surface-variant">
                              Ejercicios
                            </p>
                            {(ses.exercises ?? []).map((ex, ei) => (
                              <div key={ex.id} className="space-y-1 rounded-md bg-surface p-2">
                                <AltheaInput
                                  label="Nombre"
                                  value={ex.name}
                                  onChange={e =>
                                    setExercises(
                                      i,
                                      (ses.exercises ?? []).map((x, j) =>
                                        j === ei ? { ...x, name: e.target.value } : x
                                      )
                                    )
                                  }
                                />
                                <div className="grid grid-cols-2 gap-1">
                                  <AltheaInput
                                    label="Sets"
                                    type="number"
                                    value={ex.targetSets ?? ''}
                                    onChange={e =>
                                      setExercises(
                                        i,
                                        (ses.exercises ?? []).map((x, j) =>
                                          j === ei
                                            ? { ...x, targetSets: numOrUndef(e.target.value) }
                                            : x
                                        )
                                      )
                                    }
                                  />
                                  <AltheaInput
                                    label="Reps"
                                    type="number"
                                    value={ex.targetReps ?? ''}
                                    onChange={e =>
                                      setExercises(
                                        i,
                                        (ses.exercises ?? []).map((x, j) =>
                                          j === ei
                                            ? { ...x, targetReps: numOrUndef(e.target.value) }
                                            : x
                                        )
                                      )
                                    }
                                  />
                                  <AltheaInput
                                    label="Vueltas"
                                    type="number"
                                    value={ex.targetRounds ?? ''}
                                    onChange={e =>
                                      setExercises(
                                        i,
                                        (ses.exercises ?? []).map((x, j) =>
                                          j === ei
                                            ? { ...x, targetRounds: numOrUndef(e.target.value) }
                                            : x
                                        )
                                      )
                                    }
                                  />
                                  <AltheaInput
                                    label="Carga kg"
                                    type="number"
                                    value={ex.targetLoadKg ?? ''}
                                    onChange={e =>
                                      setExercises(
                                        i,
                                        (ses.exercises ?? []).map((x, j) =>
                                          j === ei
                                            ? { ...x, targetLoadKg: numOrUndef(e.target.value) }
                                            : x
                                        )
                                      )
                                    }
                                  />
                                </div>
                                <AltheaButton
                                  variant="danger"
                                  className="min-h-[32px] px-2"
                                  onClick={() =>
                                    setExercises(
                                      i,
                                      (ses.exercises ?? []).filter((_, j) => j !== ei)
                                    )
                                  }
                                >
                                  Quitar
                                </AltheaButton>
                              </div>
                            ))}
                            <AltheaButton
                              variant="secondary"
                              className="min-h-[32px] px-2"
                              onClick={() =>
                                setExercises(i, [...(ses.exercises ?? []), newExercise()])
                              }
                            >
                              + Ejercicio
                            </AltheaButton>
                          </div>

                          {ses.blocks.map((block, bi) => (
                            <div
                              key={block.id}
                              className="rounded border border-outline-variant p-2 space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-semibold uppercase text-on-surface-variant">
                                  {BLOCK_TYPES.find(t => t.value === block.type)?.label}
                                </span>
                                <div className="flex gap-1">
                                  <AltheaButton
                                    variant="secondary"
                                    className="min-h-[32px] px-2"
                                    disabled={bi === 0}
                                    onClick={() => {
                                      const arr = [...ses.blocks];
                                      [arr[bi - 1], arr[bi]] = [arr[bi], arr[bi - 1]];
                                      setBlocks(i, arr);
                                    }}
                                  >
                                    ↑
                                  </AltheaButton>
                                  <AltheaButton
                                    variant="secondary"
                                    className="min-h-[32px] px-2"
                                    disabled={bi === ses.blocks.length - 1}
                                    onClick={() => {
                                      const arr = [...ses.blocks];
                                      [arr[bi + 1], arr[bi]] = [arr[bi], arr[bi + 1]];
                                      setBlocks(i, arr);
                                    }}
                                  >
                                    ↓
                                  </AltheaButton>
                                  <AltheaButton
                                    variant="danger"
                                    className="min-h-[32px] px-2"
                                    onClick={() =>
                                      setBlocks(
                                        i,
                                        ses.blocks.filter((_x, j) => j !== bi)
                                      )
                                    }
                                  >
                                    ✕
                                  </AltheaButton>
                                </div>
                              </div>
                              <AltheaSelect
                                label="Tipo de bloque"
                                value={block.type}
                                onChange={e =>
                                  updateBlock(i, bi, { type: e.target.value as CfBlockType })
                                }
                                options={BLOCK_TYPES}
                              />
                              <AltheaInput
                                label="Título"
                                value={block.title}
                                onChange={e => updateBlock(i, bi, { title: e.target.value })}
                              />
                              <AltheaTextarea
                                label="Contenido"
                                value={block.content}
                                onChange={e => updateBlock(i, bi, { content: e.target.value })}
                              />
                              {block.type === 'wod' && (
                                <div className="space-y-1">
                                  <AltheaSelect
                                    label="WOD de mi biblioteca"
                                    value=""
                                    onChange={e => void attachWod(i, bi, e.target.value)}
                                    options={[
                                      { value: '', label: '— Elegir WOD —' },
                                      ...wods.map(w => ({ value: w.id, label: w.name })),
                                    ]}
                                  />
                                  <AltheaButton
                                    variant="secondary"
                                    className="min-h-[36px]"
                                    onClick={() => setWodTarget({ dayIndex: i, blockIndex: bi })}
                                  >
                                    + Crear WOD nuevo
                                  </AltheaButton>
                                </div>
                              )}
                              {block.wodSnapshot && (
                                <p className="text-[11px] text-on-surface-variant">
                                  WOD incorporado: {block.wodSnapshot.wod.name} (snapshot
                                  independiente)
                                </p>
                              )}
                            </div>
                          ))}
                          <div className="flex flex-wrap gap-1">
                            {BLOCK_TYPES.map(t => (
                              <AltheaButton
                                key={t.value}
                                variant="secondary"
                                className="min-h-[36px] px-2"
                                onClick={() => setBlocks(i, [...ses.blocks, newBlock(t.value)])}
                              >
                                + {t.label}
                              </AltheaButton>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-sm">
                      {day.kind === 'rest' && <p className="text-on-surface-variant">Descanso</p>}
                      {day.kind === 'recovery' && (
                        <p className="text-on-surface-variant">Recuperación</p>
                      )}
                      {day.kind === 'session' && ses && (
                        <div className="space-y-1">
                          <p className="font-semibold text-on-surface">{ses.title}</p>
                          {ses.objective && (
                            <p className="text-xs text-on-surface-variant">{ses.objective}</p>
                          )}
                          {ses.estimatedDurationMin > 0 && (
                            <p className="text-xs text-on-surface-variant">
                              🕒 {ses.estimatedDurationMin} min
                            </p>
                          )}
                          {ses.equipment.length > 0 && (
                            <p className="text-xs text-on-surface-variant">
                              Equipamiento: {ses.equipment.join(', ')}
                            </p>
                          )}
                          {ses.instructions.length > 0 && (
                            <ul className="text-xs list-disc list-inside text-on-surface-variant">
                              {ses.instructions.map((ins, k) => (
                                <li key={k}>{ins}</li>
                              ))}
                            </ul>
                          )}
                          {(ses.exercises ?? []).length > 0 && (
                            <ul className="space-y-1">
                              {(ses.exercises ?? []).map(ex => (
                                <li key={ex.id} className="text-xs text-on-surface">
                                  {ex.name}
                                  {ex.targetSets !== undefined ||
                                  ex.targetReps !== undefined ||
                                  ex.targetRounds !== undefined
                                    ? ` · ${ex.targetSets ?? '—'}x${ex.targetReps ?? '—'} · ${ex.targetRounds ?? '—'} vueltas`
                                    : ''}
                                </li>
                              ))}
                            </ul>
                          )}
                          <ul className="space-y-1 mt-1">
                            {ses.blocks.map(block => (
                              <li
                                key={block.id}
                                className="rounded border border-outline-variant p-2"
                              >
                                <p className="text-[11px] uppercase text-on-surface-variant">
                                  {BLOCK_TYPES.find(t => t.value === block.type)?.label}
                                </p>
                                <p className="text-xs font-semibold text-on-surface">
                                  {block.title || block.type}
                                </p>
                                {block.content && (
                                  <p className="text-xs text-on-surface-variant whitespace-pre-wrap">
                                    {block.content}
                                  </p>
                                )}
                                {block.wodSnapshot && (
                                  <div className="mt-1 rounded border border-outline-variant p-1.5">
                                    <CfWodDetail wod={block.wodSnapshot.wod} />
                                  </div>
                                )}
                                {isToday && block.wodSnapshot && renderCta(day.dayIndex, block.id)}
                              </li>
                            ))}
                          </ul>
                          {isToday &&
                            !ses.blocks.some(b => b.wodSnapshot) &&
                            renderCta(day.dayIndex, null)}
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          {!isStaff && !published && (
            <p className="text-sm text-on-surface-variant">
              Todavía no hay programación publicada para esta semana.
            </p>
          )}

          {isStaff && (
            <div className="flex flex-wrap gap-2">
              <AltheaButton
                variant="secondary"
                className="min-h-[44px]"
                disabled={busy === 'copy'}
                onClick={() => void copyPrevious()}
              >
                Copiar semana anterior
              </AltheaButton>
              <AltheaButton
                variant="secondary"
                className="min-h-[44px]"
                onClick={() => setPreviewing(true)}
              >
                Previsualizar semana
              </AltheaButton>
              {otherGroups.length > 0 && (
                <div className="w-full space-y-1 rounded-lg border border-outline-variant p-2">
                  <p className="text-[11px] font-semibold uppercase text-on-surface-variant">
                    Duplicar a otro grupo
                  </p>
                  <div className="grid grid-cols-2 gap-1">
                    <AltheaSelect
                      label="Grupo destino"
                      value={dupTargetGroup}
                      onChange={e => setDupTargetGroup(e.target.value)}
                      options={[
                        { value: '', label: '— Grupo —' },
                        ...otherGroups.map(g => ({ value: g.id, label: g.name })),
                      ]}
                    />
                    <AltheaInput
                      label="Semana destino (lunes)"
                      value={dupTargetWeek}
                      onChange={e => setDupTargetWeek(e.target.value)}
                      placeholder="2026-12-14"
                    />
                  </div>
                  <AltheaButton
                    variant="secondary"
                    className="min-h-[40px] w-full"
                    loading={busy === 'dup'}
                    onClick={() => void duplicateToGroup()}
                  >
                    Duplicar a otro grupo
                  </AltheaButton>
                </div>
              )}
              {wodTarget && (
                <div
                  className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 althea-modal"
                  role="dialog"
                  aria-modal="true"
                >
                  <div className="bg-surface-container-low border border-outline-variant rounded-xl w-full max-w-2xl max-h-[90vh] overflow-auto p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-headline text-lg font-semibold text-on-surface">
                        Crear WOD nuevo
                      </h3>
                      <AltheaButton
                        variant="secondary"
                        className="min-h-[36px]"
                        onClick={() => setWodTarget(null)}
                      >
                        Cerrar
                      </AltheaButton>
                    </div>
                    <CrossfitConstructor
                      onSaved={wod => {
                        updateBlock(wodTarget.dayIndex, wodTarget.blockIndex, {
                          wodSnapshot: createGroupWodSnapshot(wod),
                        });
                        setWodTarget(null);
                        setNotice('WOD nuevo incorporado como snapshot independiente.');
                        void listWods()
                          .then(setWods)
                          .catch(() => {});
                      }}
                    />
                  </div>
                </div>
              )}
              <AltheaButton
                variant="secondary"
                className="min-h-[44px]"
                loading={busy === 'save'}
                onClick={() => void saveDraft()}
              >
                Guardar borrador
              </AltheaButton>
              <AltheaButton
                className="min-h-[44px]"
                loading={busy === 'publish'}
                onClick={() => void publish()}
              >
                Publicar semana
              </AltheaButton>
            </div>
          )}
        </div>
      </AltheaCard>

      {executing && publishedVersion && (
        <div className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 althea-modal">
          <div className="bg-surface-container-low border border-outline-variant rounded-xl w-full max-w-2xl max-h-[90vh] overflow-auto p-4">
            <CrossfitGrupoEjecucion
              groupId={groupId}
              weekStart={weekStart}
              version={publishedVersion}
              dayIndex={executing.dayIndex}
              blockId={executing.blockId}
              onClose={() => {
                clearExecution(user?.uid ?? '');
                setExecuting(null);
                void load();
              }}
              onSaved={() => void load()}
            />
          </div>
        </div>
      )}
    </>
  );
}

function ReadOnlyWeek({ days, today }: { days: CfGroupProgramDay[]; today: string }) {
  return (
    <ul className="space-y-2">
      {days.map((day, i) => {
        const isToday = day.date === today;
        const ses = day.session;
        return (
          <li
            key={day.date || i}
            className={`rounded-lg border p-3 space-y-1 ${isToday ? 'border-primary bg-primary/5' : 'border-outline-variant'}`}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-on-surface">
                {DAY_NAMES[i]} <span className="text-xs text-on-surface-variant">{day.date}</span>
              </p>
              {isToday && (
                <AltheaBadge variant="warning" className="shrink-0 whitespace-nowrap">
                  Hoy
                </AltheaBadge>
              )}
            </div>
            {day.kind === 'rest' && <p className="text-xs text-on-surface-variant">Descanso</p>}
            {day.kind === 'recovery' && (
              <p className="text-xs text-on-surface-variant">Recuperación</p>
            )}
            {day.kind === 'session' && ses && (
              <div className="space-y-1">
                <p className="text-sm font-semibold text-on-surface">{ses.title}</p>
                {ses.objective && (
                  <p className="text-xs text-on-surface-variant">{ses.objective}</p>
                )}
                {ses.estimatedDurationMin > 0 && (
                  <p className="text-xs text-on-surface-variant">{ses.estimatedDurationMin} min</p>
                )}
                {ses.equipment.length > 0 && (
                  <p className="text-xs text-on-surface-variant">
                    Equipamiento: {ses.equipment.join(', ')}
                  </p>
                )}
                {ses.instructions.length > 0 && (
                  <ul className="text-xs list-disc list-inside text-on-surface-variant">
                    {ses.instructions.map((x, k) => (
                      <li key={k}>{x}</li>
                    ))}
                  </ul>
                )}
                <ul className="space-y-1 mt-1">
                  {ses.blocks.map(block => (
                    <li key={block.id} className="rounded border border-outline-variant p-1.5">
                      <p className="text-[11px] uppercase text-on-surface-variant">
                        {BLOCK_TYPES.find(t => t.value === block.type)?.label}
                      </p>
                      <p className="text-xs font-semibold text-on-surface">
                        {block.title || block.type}
                      </p>
                      {block.content && (
                        <p className="text-xs text-on-surface-variant whitespace-pre-wrap">
                          {block.content}
                        </p>
                      )}
                      {block.wodSnapshot && (
                        <div className="mt-1">
                          <CfWodDetail wod={block.wodSnapshot.wod} />
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
