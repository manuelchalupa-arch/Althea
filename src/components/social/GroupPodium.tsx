import { AltheaCard, AltheaCardHeader } from '@/components/althea';
import type { GroupPodiumRow } from '@/services/social/groupPodium';

const MEDALS = ['1º', '2º', '3º'];

export function GroupPodium({
  rows,
  loading,
  offline,
  updatedAt,
  myGroupIds,
}: {
  rows: GroupPodiumRow[];
  loading: boolean;
  offline: boolean;
  updatedAt: string;
  myGroupIds: string[];
}) {
  return (
    <AltheaCard padding="md" level={1}>
      <AltheaCardHeader
        title="Podio de la semana"
        subtitle="IP promedio de cada grupo"
        icon="emoji_events"
      />
      {loading && (
        <p className="font-body-sm text-sm text-on-surface-variant mt-3">Cargando podio…</p>
      )}
      {!loading && !rows.length && (
        <p className="font-body-sm text-sm text-on-surface-variant mt-3">
          Todavía no hay grupos en el podio esta semana. Abrí tu grupo para publicar su IP.
        </p>
      )}
      {!loading && rows.length > 0 && (
        <ol className="mt-3 space-y-2">
          {rows.map((row, index) => {
            const mine = myGroupIds.includes(row.groupId);
            return (
              <li
                key={row.groupId}
                className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${
                  mine
                    ? 'border-primary/60 bg-primary-container/10'
                    : 'border-outline-variant/40 bg-surface-container/40'
                }`}
              >
                <span className="font-label-caps text-[10px] uppercase tracking-wider text-on-surface-variant w-6">
                  {MEDALS[index] ?? `${index + 1}º`}
                </span>
                <span className="flex-1 min-w-0 truncate font-body-md text-sm font-semibold text-on-surface">
                  {row.name}
                  {mine && <span className="text-primary"> · tu grupo</span>}
                </span>
                <span className="font-headline text-lg text-on-surface tabular-nums">
                  {row.avgIp.toFixed(1)}
                </span>
                <span className="font-body-sm text-[11px] text-on-surface-variant whitespace-nowrap">
                  {row.ipCount} con IP
                </span>
              </li>
            );
          })}
        </ol>
      )}
      {offline && updatedAt && (
        <p className="font-body-sm text-[11px] text-on-surface-variant mt-2">
          Sin conexión: última actualización {new Date(updatedAt).toLocaleDateString('es-AR')}.
        </p>
      )}
    </AltheaCard>
  );
}
