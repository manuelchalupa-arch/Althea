// Tipos compartidos del módulo social: rankings y tarjetas.
// Sin feed ni seguidores: solo resúmenes que cada persona publica en su grupo.

/** Fila de ranking de gym (grupo informal de amigos). */
export interface SocialEntry {
  uid: string;
  name: string;
  initials: string;
  weekStart: string;
  sessions: number;
  weekVolumeKg: number;
  avgDensity: number;
  energyPoints: number;
  perfectDays: number;
  e1rmBest: number;
  /** Índice de Progreso 0-100 (mejora propia ajustada por peso). Null = calibrando. */
  progressIndex?: number | null;
  updatedAt: string;
}

/** Resumen CrossFit que publica el propio atleta; nunca expone resultados privados. */
export interface CfRankEntry {
  uid: string;
  name: string;
  initials: string;
  weekStart: string;
  /** Turno autodeclarado (mañana, tarde, etc.). Vacío = sin turno. */
  shift: string;
  programmedDays: number;
  attendanceDays: number;
  wodResults: number;
  updatedAt: string;
}

export interface SocialGroup {
  id: string;
  name: string;
  description: string;
  ownerId: string;
  ownerName: string;
  memberIds: string[];
  memberNames: Record<string, string>;
  inviteCode: string;
  createdAt: string;
  updatedAt: string;
}

/** Snapshot local del último ranking leído (offline-first). */
export interface SocialRankingSnapshot {
  id: string;
  groupId: string;
  kind: 'gym' | 'crossfit';
  rows: SocialEntry[] | CfRankEntry[];
  updatedAt: string;
}

export interface RankingResult<T> {
  rows: T[];
  updatedAt: string;
  offline: boolean;
}
