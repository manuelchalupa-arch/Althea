import { AltheaCard, AltheaCardHeader } from '@/components/althea';
import type { PublicRankingResult } from '@/services/social/publicRanking';
import { isTopReserved, RESERVED_TOP_COUNT } from '@/services/social/rankingPolicy';
import { Avatar } from './Avatar';
import { Podium } from './Podium';

const MEDALS = ['1º', '2º', '3º'];

export function PublicRankingCard({
  result,
  loading,
  myUid,
  myIp,
  myName,
  myInitials,
}: {
  result: PublicRankingResult | null;
  loading: boolean;
  myUid: string | null;
  myIp: number | null;
  myName: string;
  myInitials: string;
}) {
  const rows = (result?.rows ?? []).filter(row => row.eligible);
  const reserved = result ? isTopReserved(result.total) : true;
  const offset = reserved ? RESERVED_TOP_COUNT : 0;
  const podiumRows = reserved ? [] : rows.slice(0, 3);
  const rest = reserved ? rows : rows.slice(3);
  const inTop = myUid !== null && rows.some(row => row.uid === myUid);
  const myPosition =
    myIp !== null && result?.myPosition !== null && result?.myPosition !== undefined
      ? result.myPosition
      : null;

  return (
    <AltheaCard padding="md" level={1}>
      <AltheaCardHeader
        title="Ranking general"
        subtitle="Índice de Progreso de quienes cumplen su rutina"
        icon="leaderboard"
      />

      {myPosition !== null && (
        <p className="font-body-sm text-sm text-on-surface mt-2">
          Tu puesto: <strong>#{myPosition}</strong> · IP {myIp}
        </p>
      )}

      {loading && !result && (
        <p className="font-body-sm text-sm text-on-surface-variant mt-3">Cargando ranking…</p>
      )}

      {!loading && myIp === null && (
        <p className="font-body-sm text-sm text-on-surface-variant mt-2">
          Entrená y abrí la app para entrar al ranking general.
        </p>
      )}

      {result && (
        <>
          {reserved && (
            <div className="mt-3 space-y-2">
              <p className="font-body-sm text-[11px] text-on-surface-variant leading-snug">
                Los puestos 1 a {RESERVED_TOP_COUNT} están reservados por ahora.
              </p>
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
            </div>
          )}

          {!reserved && (
            <div className="mt-3">
              {podiumRows.length >= 3 ? (
                <Podium
                  entries={podiumRows.map(row => ({
                    id: row.uid,
                    name: row.name,
                    initials: row.initials,
                    ip: row.progressIndex,
                    mine: row.uid === myUid,
                  }))}
                  empty="Podio en construcción: todavía no hay suficientes personas elegibles."
                />
              ) : (
                <p className="font-body-sm text-[11px] text-on-surface-variant leading-snug">
                  Podio en construcción: todavía no hay suficientes personas elegibles.
                </p>
              )}
            </div>
          )}

          {rest.length > 0 && (
            <ol className="mt-3 space-y-1.5" aria-label="Ranking general completo">
              {rest.map((row, index) => (
                <li
                  key={row.uid}
                  className={`flex items-center gap-3 rounded-lg px-3 py-2 border ${
                    row.uid === myUid
                      ? 'border-secondary/40 bg-secondary-container/10'
                      : 'border-outline-variant/30 bg-surface-container/30'
                  }`}
                >
                  <span className="font-headline text-outline w-5 text-right">
                    {index + 1 + offset + (reserved ? 0 : 3)}
                  </span>
                  <Avatar initials={row.initials} />
                  <span className="min-w-0 flex-1 truncate font-body-md text-sm text-on-surface">
                    {row.name}
                    {row.uid === myUid && <span className="text-primary"> · vos</span>}
                  </span>
                  <span className="font-body-md text-sm font-semibold text-secondary whitespace-nowrap">
                    IP {row.progressIndex}
                  </span>
                </li>
              ))}
            </ol>
          )}

          {myPosition !== null && !inTop && (
            <div className="flex items-center gap-3 rounded-lg px-3 py-2 border border-primary/60 bg-primary-container/10 mt-2">
              <span className="font-headline text-outline w-5 text-right">{myPosition}</span>
              <Avatar initials={myInitials} />
              <span className="min-w-0 flex-1 truncate font-body-md text-sm text-on-surface">
                {myName} <span className="text-primary">· vos</span>
              </span>
              <span className="font-body-md text-sm font-semibold text-secondary whitespace-nowrap">
                IP {myIp}
              </span>
            </div>
          )}

          {result.offline && result.updatedAt && (
            <p className="font-body-sm text-[11px] text-on-surface-variant mt-2">
              Sin conexión: última actualización{' '}
              {new Date(result.updatedAt).toLocaleDateString('es-AR')}.
            </p>
          )}
        </>
      )}
    </AltheaCard>
  );
}
