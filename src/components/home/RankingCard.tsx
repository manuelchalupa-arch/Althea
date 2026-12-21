/**
 * Tarjeta de ranking general en Inicio. Muestra el puesto propio sin exponer
 * nunca la cantidad total de usuarios/participantes; los puestos reservados
 * se muestran como "Reservado", nunca como personas.
 */
import { Podium } from '@/components/social/Podium';
import { loadProgressIndex } from '@/services/social/progressData';
import type { RankingEligibilityReason } from '@/services/social/rankingPolicy';
import {
  loadRankingCardStatus,
  type RankingCardStatus,
  type RankingPodiumState,
} from '@/services/social/rankingStatus';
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

const MEDALS = ['1º', '2º', '3º'];

function ReservedPodium() {
  return (
    <ol className="space-y-2" aria-label="Podio reservado">
      {MEDALS.map(medal => (
        <li
          key={medal}
          className="flex items-center gap-3 rounded-xl border border-outline-variant/40 bg-surface-container/40 px-3 py-2.5"
        >
          <span className="font-label-caps text-[10px] uppercase tracking-wider text-on-surface-variant w-6">
            {medal}
          </span>
          <span className="font-body-md text-sm text-on-surface-variant">Reservado</span>
        </li>
      ))}
    </ol>
  );
}

function PodiumSection({
  podium,
  entries,
  eligible,
}: {
  podium: RankingPodiumState;
  entries: RankingCardStatus['podiumEntries'];
  eligible: boolean;
}) {
  if (podium === 'reserved') {
    return <ReservedPodium />;
  }
  if (podium === 'building') {
    return (
      <p className="text-[11px] text-on-surface-variant leading-snug">
        Podio en construcción: todavía no hay suficientes personas elegibles.
      </p>
    );
  }
  if (!eligible) {
    return null;
  }
  return (
    <Podium
      entries={entries.map(row => ({
        id: row.uid,
        name: row.name,
        initials: row.initials,
        ip: row.progressIndex,
        mine: false,
      }))}
      empty="Podio en construcción: todavía no hay suficientes personas elegibles."
    />
  );
}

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

          {status.reserved && (
            <p className="text-[11px] text-on-surface-variant leading-snug">
              Los puestos 1 a {status.reservedCount} están reservados por ahora.
            </p>
          )}

          <div className="pt-1">
            <PodiumSection
              podium={status.podium}
              entries={status.podiumEntries}
              eligible={status.eligible}
            />
          </div>
        </div>
      )}
    </section>
  );
}
