/**
 * Tarjeta de ranking general en Inicio. Muestra el puesto propio sin exponer
 * nunca la cantidad total de usuarios/participantes; la reserva de los primeros
 * puestos no se menciona ni se marca.
 */
import { loadProgressIndex } from '@/services/social/progressData';
import type { RankingEligibilityReason } from '@/services/social/rankingPolicy';
import { loadRankingCardStatus, type RankingCardStatus } from '@/services/social/rankingStatus';
import { SESSION_CHANGED_EVENT } from '@/services/training/sessionStore';
import { useEffect, useState } from 'react';

const REASON_COPY: Record<RankingEligibilityReason, string> = {
  'no-routine': 'Activá una rutina para empezar a cumplirla y entrar al ranking general.',
  misses:
    'Tuviste días sin cumplir en las últimas 4 semanas. Retomá tu rutina: en unos días vas a volver a calificar.',
  'weekly-sessions': 'Necesitás al menos una sesión por semana durante las últimas 4 semanas.',
  'paused-all':
    'Tu racha estuvo en pausa durante todo el período. Cuando la retomes, vas a poder calificar.',
};

export function RankingCard() {
  const [status, setStatus] = useState<RankingCardStatus | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;

    async function refresh() {
      try {
        const index = await loadProgressIndex().catch(() => null);
        const next = await loadRankingCardStatus(index?.ip ?? null);
        if (alive) {
          setStatus(next);
          setError('');
        }
      } catch {
        if (alive) {
          setError('No se pudo cargar tu ranking.');
        }
      }
    }

    void refresh();
    const onChange = () => void refresh();
    window.addEventListener('focus', onChange);
    window.addEventListener('routineChange', onChange);
    window.addEventListener(SESSION_CHANGED_EVENT, onChange);
    return () => {
      alive = false;
      window.removeEventListener('focus', onChange);
      window.removeEventListener('routineChange', onChange);
      window.removeEventListener(SESSION_CHANGED_EVENT, onChange);
    };
  }, []);

  return (
    <section data-testid="ranking-card" aria-labelledby="ranking-card-title" className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3
          id="ranking-card-title"
          className="font-label-caps text-[9px] uppercase tracking-wider text-on-surface-variant"
        >
          Ranking general
        </h3>
      </div>

      {status === null && !error && (
        <p role="status" className="text-[12px] text-on-surface-variant">
          Calculando tu puesto en el ranking…
        </p>
      )}

      {error && (
        <p role="alert" className="text-[12px] text-error">
          {error}
        </p>
      )}

      {status !== null && (
        <div className="space-y-2">
          {status.offline && (
            <p role="status" className="text-[11px] text-on-surface-variant leading-snug">
              {status.hasCache
                ? 'Sin conexión: mostrando tu último estado guardado.'
                : 'Sin conexión: no pudimos actualizar tu ranking. Lo vas a ver apenas vuelvas a estar en línea.'}
            </p>
          )}

          {status.eligible && status.position !== null && (
            <p className="text-sm text-on-surface" data-testid="ranking-position">
              Tu puesto: <strong>#{status.position}</strong>
            </p>
          )}

          {status.eligible && status.position === null && (
            <p className="text-[11px] text-on-surface-variant leading-snug">
              {status.offline
                ? 'Sin conexión: todavía no tenemos un puesto guardado para mostrarte.'
                : 'Tu Índice de Progreso se está calculando. En cuanto tengas IP vas a ver tu puesto.'}
            </p>
          )}

          {!status.eligible && (
            <div className="space-y-1">
              <p className="text-[12px] text-on-surface leading-snug">
                Tu puesto en el ranking se construye cumpliendo tu rutina.
              </p>
              {status.reasons.length > 0 ? (
                <ul
                  aria-label="Qué te falta para entrar al ranking"
                  className="space-y-1 text-[11px] text-on-surface-variant leading-snug"
                >
                  {status.reasons.map(reason => (
                    <li key={reason}>{REASON_COPY[reason]}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-[11px] text-on-surface-variant leading-snug">
                  Seguí cumpliendo tu rutina para entrar al ranking.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
