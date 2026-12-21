/**
 * Racha individual en Inicio. Se recalcula desde el historial local, nunca
 * compara con otras personas y no usa hidratación ni nutrición.
 * El círculo central queda fijo en 80×80 px para la animación futura.
 */
import { useDialogA11y } from '@/hooks/useDialogA11y';
import {
  loadPercentile,
  revokePercentile,
  type PercentileResult,
} from '@/services/social/percentile';
import { loadProgressIndex } from '@/services/social/progressData';
import type { ProgressIndexResult } from '@/services/social/progressIndex';
import { publishPublicRanking } from '@/services/social/publicRanking';
import { db } from '@/services/storage/db';
import { MAX_CHIPS, VALID_DAYS_PER_CHIP, type StreakTodayStatus } from '@/services/streak/streak';
import {
  cancelPause,
  cancelRestToday,
  loadStreak,
  markRestToday,
  pauseCovers,
  savePause,
  type StreakRestQuota,
  type StreakView,
} from '@/services/streak/streakData';
import { SESSION_CHANGED_EVENT } from '@/services/training/sessionStore';
import { dayKeyOffset, parseLocalDateKey, todayKey } from '@/utils/dates';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

const TODAY_LABEL: Record<StreakTodayStatus, string> = {
  trained: 'Hoy entrenaste ✓',
  rest: 'Hoy es descanso planificado',
  pending: 'Hoy pendiente: todavía podés cumplir',
  missed: 'Hoy no se cumplió',
  paused: 'Hoy en pausa',
  none: 'Hoy sin plan',
};

function formatDay(key: string): string {
  return parseLocalDateKey(key).toLocaleDateString('es-AR', {
    day: 'numeric',
    month: 'long',
  });
}

function rangeFor(days: number): { label: string; ring: string; text: string } {
  if (days >= 150) {
    return { label: 'Rango 150+', ring: 'border-tertiary/70', text: 'text-tertiary' };
  }
  if (days >= 100) {
    return { label: 'Rango 100-149', ring: 'border-secondary/60', text: 'text-secondary' };
  }
  if (days >= 50) {
    return { label: 'Rango 50-99', ring: 'border-primary/60', text: 'text-primary' };
  }
  return { label: 'Rango 1-49', ring: 'border-outline-variant', text: 'text-on-surface' };
}

function PauseDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const min = dayKeyOffset(todayKey(), 1);
  const [start, setStart] = useState(min);
  const [end, setEnd] = useState(min);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const dialogRef = useDialogA11y<HTMLDivElement>(true, onClose, { lockScroll: true });

  async function handleSave() {
    setBusy(true);
    setError('');
    try {
      await savePause(start, end);
      onSaved();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo guardar la pausa.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
      role="presentation"
      onClick={event => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Pausar racha"
        className="bg-surface rounded-2xl border border-outline-variant/50 p-4 w-full max-w-sm"
      >
        <div className="flex items-center justify-between gap-2 mb-3">
          <p className="font-headline text-lg text-on-surface">Pausar racha</p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-surface-container"
          >
            ✕
          </button>
        </div>
        <p className="text-[12px] text-on-surface-variant leading-snug mb-3">
          La pausa congela tu racha. Podés entrenar igual: esos días no suman ni restan. No afecta
          tu Índice de Progreso.
        </p>
        <div className="space-y-2">
          <label className="block">
            <span className="font-label-caps text-[10px] uppercase tracking-wider text-outline block mb-1">
              Desde
            </span>
            <input
              type="date"
              min={min}
              value={start}
              onChange={event => {
                const value = event.target.value;
                setStart(value);
                if (end < value) {
                  setEnd(value);
                }
              }}
              className="input w-full"
            />
          </label>
          <label className="block">
            <span className="font-label-caps text-[10px] uppercase tracking-wider text-outline block mb-1">
              Hasta
            </span>
            <input
              type="date"
              min={start}
              value={end}
              onChange={event => setEnd(event.target.value)}
              className="input w-full"
            />
          </label>
        </div>
        {error && (
          <p role="alert" className="text-[12px] text-error mt-2">
            {error}
          </p>
        )}
        <div className="flex gap-2 mt-4">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[44px] rounded-xl border border-outline-variant text-sm font-semibold text-on-surface-variant"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={busy}
            className="flex-1 min-h-[44px] rounded-xl bg-primary text-on-primary text-sm font-semibold disabled:opacity-60"
          >
            {busy ? 'Guardando…' : 'Guardar pausa'}
          </button>
        </div>
      </div>
    </div>
  );
}

function RestConfirmDialog({
  quota,
  onClose,
  onConfirmed,
}: {
  quota: StreakRestQuota;
  onClose: () => void;
  onConfirmed: () => void;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const dialogRef = useDialogA11y<HTMLDivElement>(true, onClose, { lockScroll: true });

  async function handleConfirm() {
    setBusy(true);
    setError('');
    try {
      await markRestToday();
      onConfirmed();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo marcar el descanso.');
    } finally {
      setBusy(false);
    }
  }

  const remaining = Math.max(0, quota.limit - quota.used - 1);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
      role="presentation"
      onClick={event => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Marcar hoy como descanso"
        className="bg-surface rounded-2xl border border-outline-variant/50 p-4 w-full max-w-sm"
      >
        <div className="flex items-center justify-between gap-2 mb-3">
          <p className="font-headline text-lg text-on-surface">Hoy descanso</p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-surface-container"
          >
            ✕
          </button>
        </div>
        <p className="text-[12px] text-on-surface-variant leading-snug mb-3">
          ¿Marcar hoy como descanso? Usa 1 de tus {quota.limit} descansos de esta semana (te
          quedarían {remaining}). Solo vale para hoy y no resta tu racha.
        </p>
        {error && (
          <p role="alert" className="text-[12px] text-error mt-2">
            {error}
          </p>
        )}
        <div className="flex gap-2 mt-4">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[44px] rounded-xl border border-outline-variant text-sm font-semibold text-on-surface-variant"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={busy}
            className="flex-1 min-h-[44px] rounded-xl bg-primary text-on-primary text-sm font-semibold disabled:opacity-60"
          >
            {busy ? 'Marcando…' : 'Sí, marcar descanso'}
          </button>
        </div>
      </div>
    </div>
  );
}

function RestSection({
  quota,
  atRisk,
  onMark,
  onCancelMark,
}: {
  quota: StreakRestQuota;
  atRisk: boolean;
  onMark: () => void;
  onCancelMark: () => void;
}) {
  const exhausted = quota.used >= quota.limit;
  const quotaMessage =
    quota.limit === 0
      ? 'Tu rutina no tiene días de descanso esta semana.'
      : `Ya usaste tus ${quota.limit} descansos de esta semana.`;

  return (
    <div className="border-t border-surface-bright pt-2 space-y-1.5">
      <p className="text-[10px] text-on-surface-variant">
        Descansos esta semana: {quota.used} de {quota.limit}
      </p>

      {atRisk && (
        <p role="status" className="text-[11px] font-semibold text-tertiary leading-snug">
          Racha en riesgo: la próxima falta sin ficha te resta días.
        </p>
      )}

      {quota.todayMarked ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold text-primary">Hoy descanso marcado ✓</span>
          <button
            type="button"
            onClick={onCancelMark}
            className="min-h-[44px] text-[11px] font-semibold text-on-surface-variant underline"
          >
            Cancelar marca
          </button>
        </div>
      ) : quota.todayTrained ? (
        <p className="text-[10px] text-on-surface-variant">
          Hoy ya entrenaste: no hace falta marcar descanso.
        </p>
      ) : quota.todayPaused ? (
        <p className="text-[10px] text-on-surface-variant">Hoy en pausa: no se marca descanso.</p>
      ) : quota.todayPlannedRest ? (
        <p className="text-[10px] text-on-surface-variant">
          Hoy ya es un día de descanso de tu rutina.
        </p>
      ) : quota.canMarkToday ? (
        <button
          type="button"
          onClick={onMark}
          className="min-h-[44px] text-[11px] font-semibold text-primary underline"
        >
          Hoy descanso
        </button>
      ) : exhausted ? (
        <div className="space-y-0.5">
          <button
            type="button"
            disabled
            aria-describedby="rest-quota-exhausted"
            className="min-h-[44px] text-[11px] font-semibold text-on-surface-variant underline disabled:opacity-60"
          >
            Hoy descanso
          </button>
          <p id="rest-quota-exhausted" className="text-[10px] text-on-surface-variant">
            {quotaMessage}
          </p>
        </div>
      ) : null}
    </div>
  );
}

function PercentileSection({
  optIn,
  percentile,
  progress,
  busy,
  onConsent,
}: {
  optIn: boolean | undefined;
  percentile: PercentileResult | null;
  progress: ProgressIndexResult | null;
  busy: boolean;
  onConsent: (value: boolean) => void;
}) {
  return (
    <div className="border-t border-surface-bright pt-2 mt-2">
      <div className="flex items-center justify-between gap-2">
        <span className="font-label-caps text-[9px] uppercase tracking-wider text-on-surface-variant">
          Percentil global
        </span>
        {optIn === true && (
          <button
            type="button"
            onClick={() => onConsent(false)}
            disabled={busy}
            className="min-h-[32px] text-[10px] underline text-on-surface-variant disabled:opacity-60"
          >
            Desactivar
          </button>
        )}
      </div>

      {optIn === undefined && (
        <>
          <p className="text-[11px] text-on-surface-variant leading-snug mt-1">
            Compará tu IP con el resto de la app. Solo se envía el número, sin nombre ni datos
            personales.
          </p>
          <div className="flex gap-2 mt-2">
            <button
              type="button"
              onClick={() => onConsent(true)}
              disabled={busy}
              className="min-h-[44px] px-3 rounded-lg bg-primary text-on-primary text-[11px] font-semibold disabled:opacity-60"
            >
              Sí, comparar
            </button>
            <button
              type="button"
              onClick={() => onConsent(false)}
              disabled={busy}
              className="min-h-[44px] px-3 rounded-lg border border-outline-variant text-[11px] font-semibold text-on-surface-variant disabled:opacity-60"
            >
              Ahora no
            </button>
          </div>
        </>
      )}

      {optIn === false && (
        <p className="text-[11px] text-on-surface-variant leading-snug mt-1">
          Desactivado. No se envía nada.{' '}
          <button
            type="button"
            onClick={() => onConsent(true)}
            disabled={busy}
            className="underline text-primary disabled:opacity-60"
          >
            Activar
          </button>
        </p>
      )}

      {optIn === true && (
        <p className="text-[11px] text-on-surface leading-snug mt-1">
          {progress && progress.ip === null
            ? 'Se activa cuando tengas tu primer IP.'
            : percentile?.percentile !== null && percentile?.percentile !== undefined
              ? `Mejor que el ${percentile.percentile} % de la app.`
              : 'Se calcula al conectar.'}
          {percentile?.source === 'cache' ? ' (último cálculo guardado)' : ''}
        </p>
      )}
    </div>
  );
}

export function Racha() {
  const [view, setView] = useState<StreakView | null>(null);
  const [error, setError] = useState('');
  const [pauseOpen, setPauseOpen] = useState(false);
  const [restOpen, setRestOpen] = useState(false);
  const [optIn, setOptIn] = useState<boolean | undefined>(undefined);
  const [profileReady, setProfileReady] = useState(false);
  const [progress, setProgress] = useState<ProgressIndexResult | null>(null);
  const [percentile, setPercentile] = useState<PercentileResult | null>(null);
  const [percentileBusy, setPercentileBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void db.userProfile
      .get('me')
      .then(profile => {
        if (alive && profile) {
          setOptIn(profile.percentileOptIn);
          setProfileReady(true);
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const reload = useCallback(async () => {
    try {
      setView(await loadStreak());
      setError('');
    } catch {
      setError('No se pudo leer la racha local.');
      return;
    }
    const index = await loadProgressIndex().catch(() => null);
    setProgress(index);
    if (index?.ip !== null && index?.ip !== undefined) {
      void publishPublicRanking(index.ip).catch(() => undefined);
    }
    if (optIn !== true) {
      return;
    }
    setPercentile(await loadPercentile(index?.ip ?? null, true));
  }, [optIn]);

  useEffect(() => {
    void reload();
    const onChange = () => void reload();
    window.addEventListener(SESSION_CHANGED_EVENT, onChange);
    window.addEventListener('routineChange', onChange);
    window.addEventListener('focus', onChange);
    return () => {
      window.removeEventListener(SESSION_CHANGED_EVENT, onChange);
      window.removeEventListener('routineChange', onChange);
      window.removeEventListener('focus', onChange);
    };
  }, [reload]);

  function handleConsent(value: boolean) {
    setPercentileBusy(true);
    setError('');
    void db.userProfile
      .update('me', { percentileOptIn: value })
      .then(async updated => {
        if (!updated) {
          setError('No se encontró tu perfil.');
          return;
        }
        setOptIn(value);
        if (!value) {
          setPercentile(null);
          setProgress(null);
          await revokePercentile();
        }
      })
      .catch(() => setError('No se pudo guardar tu preferencia del percentil.'))
      .finally(() => setPercentileBusy(false));
  }

  async function resumeNow(createdAt: string) {
    try {
      await cancelPause(createdAt);
      await reload();
    } catch {
      setError('No se pudo reanudar la racha.');
    }
  }

  async function handleCancelRest() {
    try {
      await cancelRestToday();
      await reload();
    } catch {
      setError('No se pudo cancelar la marca de descanso.');
    }
  }

  return (
    <div data-testid="racha" className="space-y-2" aria-label="Racha individual">
      <div className="flex items-center justify-between gap-2">
        <span className="font-label-caps text-[9px] uppercase tracking-wider text-on-surface-variant">
          Racha individual
        </span>
        {view?.kind === 'active' && (
          <span className={`text-[10px] font-label-caps ${rangeFor(view.state.days).text}`}>
            {view.state.days > 0 ? rangeFor(view.state.days).label : 'Sin racha'}
          </span>
        )}
      </div>

      {view === null && !error && (
        <p className="text-[12px] text-on-surface-variant">Calculando racha…</p>
      )}

      {error && (
        <p role="alert" className="text-[12px] text-error">
          {error}
        </p>
      )}

      {view?.kind === 'no-routine' && (
        <div className="space-y-1">
          <p className="text-sm font-semibold text-on-surface">Sin rutina activa</p>
          <p className="text-[11px] text-on-surface-variant leading-snug">
            La racha empieza cuando tengas una rutina de entrenamiento activa.
          </p>
          <Link
            to="/rutina"
            className="inline-flex items-center min-h-[44px] text-[11px] text-primary font-semibold hover:underline"
          >
            Crear rutina →
          </Link>
        </div>
      )}

      {view?.kind === 'active' && (
        <div className="space-y-2">
          <div className="flex items-center gap-4">
            {/* Espacio fijo reservado para la animación futura (80×80). */}
            <div
              className={`w-20 h-20 shrink-0 rounded-full border-2 flex flex-col items-center justify-center ${rangeFor(view.state.days).ring} ${rangeFor(view.state.days).text}`}
              aria-label={`Racha actual: ${view.state.days} días`}
            >
              <span className="text-2xl font-semibold leading-none">{view.state.days}</span>
              <span className="text-[9px] uppercase tracking-wide mt-0.5">días</span>
            </div>

            <div className="min-w-0 flex-1 space-y-1.5">
              <p className="text-[11px] text-on-surface leading-snug">
                {view.pausedUntil
                  ? `Pausa hasta el ${formatDay(view.pausedUntil)}`
                  : TODAY_LABEL[view.state.todayStatus]}
              </p>

              <div
                className="flex items-center gap-1"
                aria-label={`Fichas disponibles: ${view.state.chips} de ${MAX_CHIPS}`}
                title={`${VALID_DAYS_PER_CHIP} días válidos = 1 ficha`}
              >
                <span className="text-[9px] uppercase text-on-surface-variant mr-1">Fichas</span>
                {Array.from({ length: MAX_CHIPS }, (_, i) => (
                  <span
                    key={i}
                    className={`w-2 h-2 rounded-full ${
                      i < view.state.chips ? 'bg-primary' : 'bg-outline-variant/50'
                    }`}
                  />
                ))}
              </div>

              {view.state.maxDays > view.state.days && (
                <p className="text-[10px] text-on-surface-variant">
                  Máximo histórico: {view.state.maxDays} días
                </p>
              )}

              {!view.pausedUntil && view.nextPause && (
                <p className="text-[10px] text-on-surface-variant">
                  Pausa programada: {formatDay(view.nextPause.start)} →{' '}
                  {formatDay(view.nextPause.end)}
                </p>
              )}

              {view.pausedUntil ? (
                <button
                  type="button"
                  onClick={() => {
                    const active = view.pauses.find(pause => pauseCovers(pause, todayKey()));
                    if (active) {
                      void resumeNow(active.createdAt);
                    }
                  }}
                  className="min-h-[44px] text-[11px] font-semibold text-primary underline"
                >
                  Reanudar ahora
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPauseOpen(true)}
                    className="min-h-[44px] text-[11px] font-semibold text-on-surface-variant underline"
                  >
                    Pausar racha
                  </button>
                  {view.nextPause && (
                    <button
                      type="button"
                      onClick={() => void resumeNow(view.nextPause?.createdAt ?? '')}
                      className="min-h-[44px] text-[11px] text-on-surface-variant underline"
                    >
                      Cancelar pausa programada
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {view.restQuota && (
            <RestSection
              quota={view.restQuota}
              atRisk={view.state.atRisk === true}
              onMark={() => setRestOpen(true)}
              onCancelMark={() => void handleCancelRest()}
            />
          )}
        </div>
      )}

      {view !== null && profileReady && (
        <PercentileSection
          optIn={optIn}
          percentile={percentile}
          progress={progress}
          busy={percentileBusy}
          onConsent={handleConsent}
        />
      )}

      {pauseOpen && (
        <PauseDialog onClose={() => setPauseOpen(false)} onSaved={() => void reload()} />
      )}

      {restOpen && view?.kind === 'active' && view.restQuota && (
        <RestConfirmDialog
          quota={view.restQuota}
          onClose={() => setRestOpen(false)}
          onConfirmed={() => void reload()}
        />
      )}
    </div>
  );
}
