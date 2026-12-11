/**
 * Logros deterministas a partir de datos locales. Sin gamificación infantil:
 * títulos sobrios, progreso visible y ningún logro que castigue.
 */
export interface AchievementStats {
  sessions: number;
  perfectDays: number;
  energyPoints: number;
  weighIns: number;
  bestSessionVolumeKg: number;
  e1rmBest: number;
}

export interface Achievement {
  id: string;
  title: string;
  description: string;
  icon: string;
  progress: number;
  target: number;
  unlocked: boolean;
  /** Texto corto para la tarjeta compartible. */
  shareLine: string;
}

interface Definition {
  id: string;
  title: string;
  description: string;
  icon: string;
  target: number;
  value: (stats: AchievementStats) => number;
  shareLine: (stats: AchievementStats) => string;
}

const DEFINITIONS: Definition[] = [
  {
    id: 'first-step',
    title: 'El primer paso',
    description: 'Completaste tu primera sesión registrada.',
    icon: 'electric_bolt',
    target: 1,
    value: stats => stats.sessions,
    shareLine: () => 'Empecé. Ese es el paso que cuenta.',
  },
  {
    id: 'constancy-10',
    title: 'Constancia',
    description: '10 sesiones entrenadas a tu ritmo.',
    icon: 'fitness_center',
    target: 10,
    value: stats => stats.sessions,
    shareLine: () => '10 sesiones sostenidas, sin apuro.',
  },
  {
    id: 'balanced-week',
    title: 'Semana en equilibrio',
    description: '7 días perfectos: entrenamiento, descanso, agua y registro.',
    icon: 'local_fire_department',
    target: 7,
    value: stats => stats.perfectDays,
    shareLine: () => 'Una semana de equilibrio real, no de perfección.',
  },
  {
    id: 'full-impulse',
    title: 'Impulso pleno',
    description: 'Tus 3 puntos de energía están completos.',
    icon: 'workspace_premium',
    target: 3,
    value: stats => stats.energyPoints,
    shareLine: () => 'Energía plena y ritmo sostenido.',
  },
  {
    id: 'measured',
    title: 'Pulso medido',
    description: '4 pesajes semanales registrados.',
    icon: 'monitor_weight',
    target: 4,
    value: stats => stats.weighIns,
    shareLine: () => 'Medir también es cuidar el proceso.',
  },
  {
    id: 'solid-load',
    title: 'Carga sólida',
    description: 'Una sesión de más de 5.000 kg de volumen.',
    icon: 'fitness_center',
    target: 5000,
    value: stats => stats.bestSessionVolumeKg,
    shareLine: () => '5.000 kg movidos en una sola sesión.',
  },
];

export function buildAchievements(stats: AchievementStats): Achievement[] {
  return DEFINITIONS.map(definition => {
    const value = Math.max(0, definition.value(stats));
    const progress = Math.min(1, value / definition.target);
    return {
      id: definition.id,
      title: definition.title,
      description: definition.description,
      icon: definition.icon,
      progress,
      target: definition.target,
      unlocked: value >= definition.target,
      shareLine: definition.shareLine(stats),
    };
  });
}
