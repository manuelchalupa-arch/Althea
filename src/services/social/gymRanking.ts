/**
 * Lectura y orden del ranking de gym. El IP manda; el volumen es secundario.
 * Las entradas viejas sin `progressIndex` se leen como `null` (calibrando) y
 * quedan después de las que ya tienen IP. Sin red y sin Dexie.
 */
import type { SocialEntry } from './types';

export function parseGymEntry(data: Record<string, unknown>): SocialEntry {
  const number = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) ? value : 0;
  const progress =
    typeof data.progressIndex === 'number' && Number.isFinite(data.progressIndex)
      ? Math.max(0, Math.min(100, data.progressIndex))
      : null;
  return {
    uid: typeof data.uid === 'string' ? data.uid : '',
    name: typeof data.name === 'string' ? data.name : 'Atleta',
    initials: typeof data.initials === 'string' ? data.initials : 'AL',
    weekStart: typeof data.weekStart === 'string' ? data.weekStart : '',
    sessions: number(data.sessions),
    weekVolumeKg: number(data.weekVolumeKg),
    avgDensity: number(data.avgDensity),
    energyPoints: number(data.energyPoints),
    perfectDays: number(data.perfectDays),
    e1rmBest: number(data.e1rmBest),
    progressIndex: progress,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
  };
}

/** IP descendente; sin IP al final; desempata por sesiones y nombre. */
export function sortGymEntries(entries: SocialEntry[]): SocialEntry[] {
  return [...entries].sort(
    (a, b) =>
      (b.progressIndex ?? -1) - (a.progressIndex ?? -1) ||
      b.sessions - a.sessions ||
      a.name.localeCompare(b.name)
  );
}
