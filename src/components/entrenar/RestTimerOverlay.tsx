import { useEffect, useRef, useState, type ReactNode } from 'react';

export type NextSeriesInfo = {
  exerciseName: string;
  setLabel: string;
  detail: string;
};

interface Props {
  seconds: number;
  label: string;
  onAdjust: (delta: number) => void;
  onFinish: () => void;
  /** Pregunta de dolor: vive ARRIBA del reloj; el temporizador sigue corriendo. */
  question?: ReactNode;
  nextSeries?: NextSeriesInfo;
}

const ARM_MS = 3000;

export default function RestTimerOverlay({
  seconds,
  label,
  onAdjust,
  onFinish,
  question,
  nextSeries,
}: Props) {
  const minusRef = useRef<HTMLButtonElement>(null);
  const plusRef = useRef<HTMLButtonElement>(null);
  const finRef = useRef<HTMLButtonElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const [armed, setArmed] = useState(false);
  const armTimerRef = useRef<number | null>(null);

  // Sin bloqueo de scroll: la tabla queda visible para consultarla/editarla.
  useEffect(() => {
    minusRef.current?.focus();
  }, []);

  // Si cambia el tipo de descanso, el "Fin" vuelve a requerir doble toque.
  useEffect(() => {
    setArmed(false);
  }, [label]);

  useEffect(() => {
    return () => {
      if (armTimerRef.current !== null) {
        window.clearTimeout(armTimerRef.current);
      }
    };
  }, []);

  if (seconds <= 0) {
    return null;
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  const handleFin = () => {
    if (!armed) {
      setArmed(true);
      armTimerRef.current = window.setTimeout(() => setArmed(false), ARM_MS);
      return;
    }
    if (armTimerRef.current !== null) {
      window.clearTimeout(armTimerRef.current);
      armTimerRef.current = null;
    }
    setArmed(false);
    onFinish();
  };

  return (
    <div className="mx-3 mb-3" onKeyDown={onKeyDown}>
      <section
        ref={sectionRef}
        role="region"
        aria-label={label}
        className="w-full rounded-2xl border border-secondary/40 bg-surface-container-low p-4 sm:p-5 shadow-lg"
      >
        {question}
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-secondary text-center">
          {label}
        </p>

        <div
          className="my-3 font-mono text-6xl font-bold tabular-nums text-on-surface text-center"
          role="timer"
          aria-live="off"
        >
          {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
        </div>

        <div className="grid grid-cols-3 gap-2">
          <button
            ref={minusRef}
            type="button"
            onClick={() => onAdjust(-15)}
            className="min-h-12 rounded-xl border border-outline-variant bg-surface-container px-3 py-3 text-base font-semibold text-on-surface"
            aria-label="Restar 15 segundos"
          >
            -15 s
          </button>
          <button
            ref={finRef}
            type="button"
            onClick={handleFin}
            className="min-h-12 rounded-xl bg-primary px-3 py-3 text-sm font-bold uppercase tracking-widest text-on-primary"
            aria-label="Terminar descanso"
          >
            {armed ? '¿Seguro?' : 'Fin'}
          </button>
          <button
            ref={plusRef}
            type="button"
            onClick={() => onAdjust(15)}
            className="min-h-12 rounded-xl border border-outline-variant bg-surface-container px-3 py-3 text-base font-semibold text-on-surface"
            aria-label="Agregar 15 segundos"
          >
            +15 s
          </button>
        </div>

        <p className="mt-2 text-[11px] text-on-surface-variant text-center">
          {armed
            ? 'Tocá "Fin" otra vez para terminar.'
            : 'Podés revisar/editar la tabla mientras descansas.'}
        </p>

        {nextSeries && (
          <div className="mt-3 rounded-xl border border-outline-variant bg-surface-container-low p-3">
            <p className="text-[10px] font-semibold uppercase tracking-widest text-on-surface-variant">
              Sigue ahora
            </p>
            <p className="font-headline-md text-lg font-semibold text-on-surface mt-1">
              {nextSeries.exerciseName} — {nextSeries.setLabel}
            </p>
            <p className="text-sm text-on-surface-variant mt-1">Objetivo: {nextSeries.detail}</p>
            <p className="text-[11px] text-on-surface-variant/80 mt-2">
              Ajustá peso/reps en la tabla de abajo mientras corre el descanso.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
