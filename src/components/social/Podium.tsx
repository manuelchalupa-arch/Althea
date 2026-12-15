import { Avatar } from './Avatar';

export interface PodiumEntry {
  id: string;
  name: string;
  initials: string;
  ip: number | null;
  mine: boolean;
}

const MEDALS = ['1º', '2º', '3º'];

/** Podio de hasta 3 personas con IP; el orden de entrada ya viene resuelto. */
export function Podium({ entries, empty }: { entries: PodiumEntry[]; empty: string }) {
  const top = entries.filter(entry => entry.ip !== null).slice(0, 3);
  if (!top.length) {
    return <p className="font-body-sm text-sm text-on-surface-variant">{empty}</p>;
  }
  return (
    <ol className="space-y-2" aria-label="Podio">
      {top.map((entry, index) => (
        <li
          key={entry.id}
          className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${
            entry.mine
              ? 'border-primary/60 bg-primary-container/10'
              : 'border-outline-variant/40 bg-surface-container/40'
          }`}
        >
          <span className="font-label-caps text-[10px] uppercase tracking-wider text-on-surface-variant w-6">
            {MEDALS[index]}
          </span>
          <Avatar initials={entry.initials} />
          <span className="flex-1 min-w-0 truncate font-body-md text-sm font-semibold text-on-surface">
            {entry.name}
            {entry.mine && <span className="text-primary"> · vos</span>}
          </span>
          <span className="font-headline text-lg text-on-surface tabular-nums">IP {entry.ip}</span>
        </li>
      ))}
    </ol>
  );
}
