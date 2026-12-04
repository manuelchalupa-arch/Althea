import { AltheaBadge } from '@/components/althea/AltheaBadge';
import { AltheaButton } from '@/components/althea/AltheaButton';
import { AltheaCard } from '@/components/althea/AltheaCard';
import { AltheaInput, AltheaSelect, AltheaTextarea } from '@/components/althea/AltheaInput';
import { PerExerciseEditor } from '@/components/crossfit/PerExerciseEditor';
import { useWodTimer } from '@/hooks/useWodTimer';
import { listResults } from '@/services/crossfit/cfStore';
import {
  clearExecution,
  executionMatches,
  getExecution,
  pinExecution,
  type ExecutionPin,
} from '@/services/crossfit/groups/executionPin';
import {
  deliverEntry,
  queueGroupResult,
  resolveKeepMine,
  resolveKeepRemote,
  retryBlockedResult,
} from '@/services/crossfit/groups/groupResultFlow';
import { plannedPerExercise } from '@/services/crossfit/groups/perExercise';
import type {
  CfGroupProgramBlock,
  CfGroupWeekVersion,
} from '@/services/crossfit/groups/programmingTypes';
import {
  buildCorrection,
  buildNewResult,
  buildResultDetail,
  executionSnapshot,
} from '@/services/crossfit/groups/resultBuilder';
import { buildResultId, programDateFor } from '@/services/crossfit/groups/resultIds';
import { getEntry, type ResultOutboxEntry } from '@/services/crossfit/groups/resultOutbox';
import { getMyResult, getResultDetail } from '@/services/crossfit/groups/resultsService';
import type {
  CfGroupPerExercise,
  CfGroupResult,
  CfGroupResultDetail,
} from '@/services/crossfit/groups/resultTypes';
import {
  buildScoreText,
  EMPTY_FORM,
  formFromGroupResult,
  positiveInt as num,
  type ResultForm,
} from '@/services/crossfit/resultForm';
import type { CfLevel } from '@/services/crossfit/types';
import { formatClock } from '@/services/crossfit/wodTimer';
import { currentUser } from '@/services/firebase/auth';
import { useCallback, useEffect, useState } from 'react';
import CfWodDetail from './CfWodDetail';
import { parseTimeInput, wodToTimerConfig } from './CrossfitWod';

const LEVELS: { value: CfLevel; label: string }[] = [
  { value: 'rx', label: 'RX' },
  { value: 'scaled', label: 'Escalado' },
  { value: 'beginner', label: 'Principiante' },
  { value: 'adapted', label: 'Adaptado' },
];
const TIME_FORMATS = ['FOR_TIME', 'CHIPPER'];
type Stage = 'idle' | 'form' | 'view' | 'conflict' | 'status' | 'done';

interface Props {
  groupId: string;
  weekStart: string;
  version: CfGroupWeekVersion;
  dayIndex: number;
  /** `null` para una sesión sin bloques WOD. */
  blockId: string | null;
  onClose: () => void;
  onSaved?: () => void;
}

function statusLabel(entry: ResultOutboxEntry): string {
  if (entry.state === 'conflict') {
    return 'Hay otra versión de este resultado';
  }
  if (entry.lastError?.code === 'integrity-mismatch') {
    return 'Error de integridad: revisión manual';
  }
  if (entry.state === 'blocked') {
    return `No se pudo enviar: ${entry.lastError?.message ?? 'error'}`;
  }
  return 'Pendiente de envío';
}

export default function CrossfitGrupoEjecucion({
  groupId,
  weekStart,
  version,
  dayIndex,
  blockId,
  onClose,
  onSaved,
}: Props) {
  const user = currentUser();
  const timer = useWodTimer();
  const uid = user?.uid ?? '';
  const day = version.days[dayIndex];
  const programDate = day?.date ?? programDateFor(weekStart, dayIndex);
  const resultId = (() => {
    try {
      return buildResultId({ groupId, athleteId: uid, programDate, blockId: blockId ?? 'session' });
    } catch {
      return '';
    }
  })();

  const [initialPin, setInitialPin] = useState<ExecutionPin | null>(null);
  const [result, setResult] = useState<CfGroupResult | null>(null);
  const [detail, setDetail] = useState<CfGroupResultDetail | null>(null);
  const [entry, setEntry] = useState<ResultOutboxEntry | null>(null);
  const [stage, setStage] = useState<Stage>('idle');
  const [form, setForm] = useState<ResultForm>(EMPTY_FORM);
  const [status, setStatus] = useState<'completed' | 'partial'>('completed');
  const [perExercise, setPerExercise] = useState<CfGroupPerExercise[]>([]);
  const [loadText, setLoadText] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);

  const pinned =
    initialPin &&
    executionMatches(initialPin, {
      groupId,
      programDate,
      blockId: blockId ?? 'session',
      versionId: initialPin.versionId,
    })
      ? initialPin
      : null;
  const effectiveVersionId = pinned?.versionId ?? version.versionId;
  const effectiveVersionNumber = pinned?.versionNumber ?? version.versionNumber;
  const block: CfGroupProgramBlock | null =
    pinned?.snapshot.block ?? day?.session?.blocks.find(b => b.id === blockId) ?? null;
  const snapshot = pinned?.snapshot ?? (day ? executionSnapshot(day, block) : null);
  const wod = block?.wodSnapshot?.wod ?? null;
  const resultType: 'wod' | 'session' = wod ? 'wod' : 'session';
  const isTime = resultType === 'wod' && TIME_FORMATS.includes(wod?.format ?? '');
  const fallbackSec = timer.phase !== 'idle' ? Math.round(timer.elapsedMs / 1000) : null;

  const refresh = useCallback(async () => {
    if (!resultId || !uid) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [nextEntry, mirror] = await Promise.all([
        Promise.resolve(getEntry(uid, resultId)),
        listResults()
          .then(rows => rows.find(r => r.id === resultId) ?? null)
          .catch(() => null),
      ]);
      setEntry(nextEntry);
      setInitialPin(getExecution(uid));
      const remote = await getMyResult(groupId, resultId).catch(() => null);
      const remoteDetail = remote
        ? await getResultDetail(groupId, resultId).catch(() => null)
        : null;
      setResult(remote);
      setDetail(remoteDetail);
      if (nextEntry?.state === 'conflict') {
        setStage('conflict');
      } else if (nextEntry) {
        setStage('status');
      } else if (remote) {
        setStage('view');
      } else {
        setStage('idle');
      }
      setForm(
        formFromGroupResult(remote, mirror?.notes ?? '', mirror?.rpe ? String(mirror.rpe) : '')
      );
      setPerExercise(prev => remote?.perExercise ?? prev);
      setLoadText(remote?.loadText ?? '');
      setStatus(remote?.status ?? 'completed');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar el resultado.');
    } finally {
      setLoading(false);
    }
  }, [groupId, resultId, uid]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (timer.phase === 'running' && timer.display?.done) {
      timer.finish();
    }
  }, [timer]);

  useEffect(() => {
    if (timer.phase !== 'finished' || stage !== 'idle') {
      return;
    }
    setForm(prev => ({
      ...prev,
      time: isTime ? formatClock(timer.elapsedMs) : prev.time,
    }));
    setStage('form');
  }, [timer.phase, timer.elapsedMs, isTime, stage]);

  const startExecution = () => {
    if (!uid || !snapshot || !resultId) {
      return;
    }
    setError('');
    setNotice('');
    pinExecution({
      uid,
      groupId,
      weekStart,
      dayIndex,
      programDate,
      versionId: effectiveVersionId,
      versionNumber: effectiveVersionNumber,
      blockId: blockId ?? 'session',
      snapshot,
      startedAt: new Date().toISOString(),
    });
    setInitialPin(getExecution(uid));
    setForm({ ...EMPTY_FORM });
    setPerExercise(plannedPerExercise(day, block));
    setLoadText('');
    setStatus('completed');
    if (wod) {
      timer.start(wodToTimerConfig(wod), resultId);
    }
    setStage(wod ? 'idle' : 'form');
    if (!wod) {
      setNotice('Sesión sin WOD: se registra el cumplimiento, sin métricas.');
    }
  };

  const discard = () => {
    clearExecution(uid);
    timer.cancel();
    setInitialPin(null);
    setStage('idle');
    setForm(EMPTY_FORM);
    setError('');
    setNotice('Ejecución descartada. El día queda sin registro.');
  };

  const metrics = (): {
    patch: Parameters<typeof buildCorrection>[1];
    privateFields: { notes?: string; rpe?: number };
  } | null => {
    if (resultType === 'session') {
      return {
        patch: {
          status,
          level: 'rx',
          scoreText: status === 'completed' ? 'Sesión completada' : 'Sesión parcial',
          perExercise,
        },
        privateFields: {
          notes: form.notes.trim() || undefined,
          rpe: form.rpe ? Number(form.rpe) : undefined,
        },
      };
    }
    const parsedTime = form.time.trim() ? parseTimeInput(form.time) : null;
    if (form.time.trim() && parsedTime === null) {
      setError('Tiempo inválido: usá "7:42", "1:05:00" o segundos.');
      return null;
    }
    // El tiempo escrito gana al del cronómetro. Si cambiaron los datos de
    // origen, buildScoreText recalcula en vez de conservar el marcador viejo.
    const scoreText = buildScoreText(form, parsedTime ?? fallbackSec);
    if (!scoreText) {
      setError('Ingresá el resultado: tiempo, rondas o reps.');
      return null;
    }
    return {
      patch: {
        status,
        level: form.level,
        scoreText,
        timeSec: parsedTime ?? (isTime ? (fallbackSec ?? undefined) : undefined),
        rounds: num(form.rounds),
        reps: num(form.reps),
        loadText: loadText.trim() || undefined,
        scalingNotes: form.scalingNotes.trim() || undefined,
        perExercise,
        finishedAt: new Date().toISOString(),
      },
      privateFields: {
        notes: form.notes.trim() || undefined,
        rpe: form.rpe ? Number(form.rpe) : undefined,
      },
    };
  };

  const save = async () => {
    if (!snapshot || !uid || !resultId) {
      return;
    }
    const built = metrics();
    if (!built) {
      return;
    }
    setBusy('save');
    setError('');
    setNotice('');
    try {
      const now = new Date().toISOString();
      const correction = result && !entry;
      const payload = correction
        ? buildCorrection(result, built.patch, now)
        : buildNewResult({
            uid,
            groupId,
            weekStart,
            dayIndex,
            blockId: blockId ?? 'session',
            versionId: effectiveVersionId,
            versionNumber: effectiveVersionNumber,
            snapshot,
            resultType,
            wodName: wod?.name ?? '',
            format: resultType === 'session' ? 'none' : (wod?.format ?? 'FOR_TIME'),
            now,
            ...built.patch,
          } as Parameters<typeof buildNewResult>[0]);
      const resultDetail =
        correction && detail
          ? buildResultDetail({ result: payload, snapshot: detail.snapshot })
          : buildResultDetail({ result: payload, snapshot });
      await queueGroupResult({
        uid,
        payload,
        detail: resultDetail,
        privateFields: built.privateFields,
        baseRevision: correction ? result!.revision : 0,
      });
      const pending = getEntry(uid, resultId);
      setEntry(pending);
      timer.cancel();
      if (pending?.state === 'conflict') {
        setStage('conflict');
        setNotice('Otra versión ganó: elegí qué conservar.');
      } else if (pending) {
        setStage('status');
        setNotice('Resultado guardado en la cola. Se enviará cuando haya conexión.');
      } else {
        setStage('done');
        setNotice('Resultado guardado. Se enviará cuando haya conexión.');
      }
      onSaved?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar el resultado.');
    } finally {
      setBusy('');
    }
  };

  const resolve = async (keepMine: boolean) => {
    if (!uid || !resultId) {
      return;
    }
    setBusy(keepMine ? 'mine' : 'remote');
    setError('');
    try {
      if (keepMine) {
        await resolveKeepMine(uid, resultId);
      } else {
        await resolveKeepRemote(uid, resultId);
      }
      await refresh();
      setNotice(
        keepMine
          ? 'Tu versión quedó en cola para enviarse.'
          : 'Se conservó la versión del servidor.'
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo resolver el conflicto.');
    } finally {
      setBusy('');
    }
  };

  const retry = async () => {
    if (!uid || !resultId || !entry) {
      return;
    }
    setBusy('retry');
    setError('');
    try {
      const next =
        entry.state === 'blocked'
          ? await retryBlockedResult(uid, resultId)
          : await deliverEntry(entry);
      await refresh();
      setNotice(next ? 'Sigue pendiente: no se descartó ningún dato.' : 'Enviado y confirmado.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo reintentar.');
    } finally {
      setBusy('');
    }
  };

  if (!uid || !resultId || !snapshot) {
    return (
      <AltheaCard>
        <p role="alert" className="text-sm text-error">
          Iniciá sesión para registrar tu resultado.
        </p>
      </AltheaCard>
    );
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="execution-title" className="rounded-xl">
      <AltheaCard>
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-label-caps text-[10px] uppercase tracking-[0.16em] text-on-surface-variant">
                Ejecución grupal · v{effectiveVersionNumber}
              </p>
              <h3
                id="execution-title"
                className="font-headline text-lg font-semibold text-on-surface"
              >
                {snapshot.sessionTitle || (wod?.name ?? 'Sesión del día')}
              </h3>
              <p className="text-xs text-on-surface-variant">
                {programDate} · {resultId.slice(-18)}
              </p>
            </div>
            <AltheaButton variant="ghost" className="min-h-[44px] px-2" onClick={onClose}>
              Cerrar
            </AltheaButton>
          </div>

          <div
            role="timer"
            aria-label="Tiempo transcurrido"
            className="rounded-lg border border-outline-variant px-3 py-2 text-center font-headline text-3xl font-semibold tabular-nums text-on-surface"
          >
            {formatClock(timer.elapsedMs)}
          </div>

          {pinned && (
            <AltheaBadge variant="secondary">
              Ejecución fijada · se conserva aunque publiquen otra versión
            </AltheaBadge>
          )}
          {!pinned && <AltheaBadge variant="outline">Versión vigente</AltheaBadge>}
          {entry && (
            <AltheaBadge variant={entry.state === 'conflict' ? 'warning' : 'secondary'}>
              {statusLabel(entry)}
            </AltheaBadge>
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
          {loading && <p className="text-sm text-on-surface-variant">Cargando…</p>}

          {!loading && stage === 'conflict' && entry?.conflict && (
            <div className="space-y-2 rounded-lg border border-warning p-3" role="alert">
              <p className="text-sm font-semibold text-on-surface">
                Hay otra versión de este resultado
              </p>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded bg-surface-container-low p-2">
                  <p className="font-semibold">Tu versión</p>
                  <p>
                    {entry.payload.scoreText} · rev {entry.payload.revision}
                  </p>
                </div>
                <div className="rounded bg-surface-container-low p-2">
                  <p className="font-semibold">Servidor</p>
                  <p>
                    {entry.conflict.remotePayload.scoreText} · rev {entry.conflict.remoteRevision}
                  </p>
                  <p className="text-on-surface-variant">{entry.conflict.remoteUpdatedAt}</p>
                </div>
              </div>
              <p className="text-[11px] text-on-surface-variant">
                La edición está bloqueada hasta que elijas una opción.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <AltheaButton
                  className="min-h-[44px]"
                  loading={busy === 'mine'}
                  onClick={() => void resolve(true)}
                >
                  Conservar el mío
                </AltheaButton>
                <AltheaButton
                  variant="secondary"
                  className="min-h-[44px]"
                  loading={busy === 'remote'}
                  onClick={() => void resolve(false)}
                >
                  Conservar el remoto
                </AltheaButton>
              </div>
            </div>
          )}

          {!loading && stage === 'status' && entry && (
            <div className="space-y-2 rounded-lg border border-outline-variant p-3">
              <p className="text-sm text-on-surface">{statusLabel(entry)}</p>
              <p className="text-xs text-on-surface-variant">
                Guardado el {new Date(entry.createdAt).toLocaleString('es-AR')}. No se descarta
                aunque estés sin conexión.
              </p>
              {entry.state === 'blocked' && entry.lastError?.code !== 'integrity-mismatch' && (
                <AltheaButton
                  className="min-h-[44px]"
                  loading={busy === 'retry'}
                  onClick={() => void retry()}
                >
                  Reintentar envío
                </AltheaButton>
              )}
              {entry.state === 'pending' && (
                <AltheaButton
                  variant="secondary"
                  className="min-h-[44px]"
                  loading={busy === 'retry'}
                  onClick={() => void retry()}
                >
                  Reintentar ahora
                </AltheaButton>
              )}
            </div>
          )}

          {!loading && stage === 'done' && (
            <div className="space-y-2">
              <p className="text-sm font-semibold text-on-surface">Resultado registrado</p>
              <AltheaButton className="min-h-[44px] w-full" onClick={onClose}>
                Volver a la programación
              </AltheaButton>
            </div>
          )}

          {!loading && stage === 'view' && result && (
            <div className="space-y-2">
              <p className="text-sm text-on-surface">
                {result.resultType === 'session'
                  ? result.scoreText
                  : `${result.scoreText} · ${result.level}`}
              </p>
              <p className="text-xs text-on-surface-variant">
                Revisión {result.revision} · {new Date(result.updatedAt).toLocaleString('es-AR')}
              </p>
              {detail?.snapshot.block?.wodSnapshot?.wod && (
                <CfWodDetail wod={detail.snapshot.block.wodSnapshot.wod} />
              )}
              {detail && (
                <AltheaButton
                  className="min-h-[44px] w-full"
                  onClick={() => {
                    setStage('form');
                    setForm(formFromGroupResult(result, form.notes, form.rpe));
                    setPerExercise(result.perExercise ?? []);
                    setStatus(result.status);
                  }}
                >
                  Corregir marcador
                </AltheaButton>
              )}
              {!detail && (
                <p className="text-xs text-on-surface-variant">
                  Sin snapshot disponible: no se puede corregir.
                </p>
              )}
            </div>
          )}

          {!loading && stage === 'idle' && (
            <div className="space-y-3">
              {wod && <CfWodDetail wod={wod} />}
              {snapshot.sessionObjective && (
                <p className="text-sm text-on-surface-variant">{snapshot.sessionObjective}</p>
              )}
              {timer.phase === 'running' || timer.phase === 'paused' ? (
                <div className="space-y-2 text-center">
                  <p className="font-headline text-5xl font-semibold tabular-nums text-on-surface">
                    {formatClock(timer.elapsedMs)}
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    <AltheaButton
                      variant="secondary"
                      className="min-h-[44px]"
                      onClick={timer.pause}
                    >
                      Pausar
                    </AltheaButton>
                    <AltheaButton
                      type="button"
                      className="min-h-[44px]"
                      aria-label="Finalizar"
                      onClick={timer.finish}
                    >
                      Finalizar
                    </AltheaButton>
                    <AltheaButton variant="ghost" className="min-h-[44px]" onClick={discard}>
                      Descartar
                    </AltheaButton>
                  </div>
                </div>
              ) : (
                <AltheaButton className="min-h-[44px] w-full" onClick={startExecution}>
                  {resultType === 'wod' ? 'Empezar entrenamiento' : 'Registrar sesión'}
                </AltheaButton>
              )}
            </div>
          )}

          {!loading && stage === 'form' && (
            <div className="space-y-3">
              {resultType === 'wod' ? (
                <>
                  {wod && <CfWodDetail wod={wod} />}
                  <AltheaSelect
                    label="Estado"
                    value={status}
                    onChange={e => setStatus(e.target.value as 'completed' | 'partial')}
                    options={[
                      { value: 'completed', label: 'Completé lo programado' },
                      { value: 'partial', label: 'Parcial' },
                    ]}
                  />
                  <AltheaSelect
                    label="Nivel"
                    value={form.level}
                    onChange={e => setForm({ ...form, level: e.target.value as CfLevel })}
                    options={LEVELS}
                  />
                  <AltheaInput
                    label="Tiempo (7:42 o segundos)"
                    value={form.time}
                    onChange={e => setForm({ ...form, time: e.target.value })}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <AltheaInput
                      label="Rondas"
                      type="number"
                      value={form.rounds}
                      onChange={e => setForm({ ...form, rounds: e.target.value })}
                    />
                    <AltheaInput
                      label="Reps"
                      type="number"
                      value={form.reps}
                      onChange={e => setForm({ ...form, reps: e.target.value })}
                    />
                  </div>
                  <AltheaInput
                    label="Marcador (opcional)"
                    value={form.scoreText}
                    onChange={e =>
                      setForm({ ...form, scoreText: e.target.value, scoreIsCustom: true })
                    }
                  />
                  <AltheaInput
                    label="Carga"
                    value={loadText}
                    onChange={e => setLoadText(e.target.value)}
                  />
                </>
              ) : (
                <AltheaSelect
                  label="Estado"
                  value={status}
                  onChange={e => setStatus(e.target.value as 'completed' | 'partial')}
                  options={[
                    { value: 'completed', label: 'Completé la sesión' },
                    { value: 'partial', label: 'Parcial' },
                  ]}
                />
              )}
              <PerExerciseEditor value={perExercise} onChange={setPerExercise} />
              <AltheaTextarea
                label="Escalado (compartido)"
                value={form.scalingNotes}
                onChange={e => setForm({ ...form, scalingNotes: e.target.value })}
              />
              <AltheaTextarea
                label="Notas (solo tuyas)"
                value={form.notes}
                onChange={e => setForm({ ...form, notes: e.target.value })}
              />
              <AltheaSelect
                label="RPE (solo tuyo)"
                value={form.rpe}
                onChange={e => setForm({ ...form, rpe: e.target.value })}
                options={['', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'].map(v => ({
                  value: v,
                  label: v ? `RPE ${v}` : 'Sin RPE',
                }))}
              />
              <div className="grid grid-cols-2 gap-2">
                <AltheaButton
                  type="button"
                  className="min-h-[44px]"
                  loading={busy === 'save'}
                  aria-label="Guardar resultado"
                  onClick={() => void save()}
                >
                  Guardar resultado
                </AltheaButton>
                <AltheaButton
                  variant="secondary"
                  className="min-h-[44px]"
                  onClick={() => {
                    clearExecution(uid);
                    timer.cancel();
                    setStage('idle');
                  }}
                >
                  Descartar
                </AltheaButton>
              </div>
            </div>
          )}
        </div>
      </AltheaCard>
    </div>
  );
}
