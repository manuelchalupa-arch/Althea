import { AltheaCard } from '@/components/althea';
import SemanticIcon from '@/components/ui/SemanticIcon';
import type { EnergyState, PillarStatus } from '@/services/social/energy';
import { Link } from 'react-router-dom';

interface EnergyCardProps {
  state: EnergyState | null;
  loading?: boolean;
}

const PILLARS = [
  { key: 'training', label: 'Entrenamiento', icon: 'fitness_center' },
  { key: 'rest', label: 'Descanso', icon: 'bedtime' },
  { key: 'hydration', label: 'Hidratación', icon: 'water_drop' },
  { key: 'weigh', label: 'Pesaje semanal', icon: 'monitor_weight' },
] as const;

function statusLabel(status: PillarStatus): string {
  if (status === 'met') {
    return 'Hecho';
  }
  if (status === 'rest') {
    return 'Descanso';
  }
  return status === 'missed' ? 'Sin registro' : 'Pendiente';
}

export function EnergyCard({ state, loading = false }: EnergyCardProps) {
  const points = state?.points ?? 0;
  const max = state?.maxPoints ?? 3;
  const pillars = state?.today?.pillars;

  return (
    <AltheaCard level={2} padding="md" className="border-secondary/25">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-label-caps text-[10px] uppercase tracking-widest text-outline">
            Energía
          </p>
          <h2 className="font-headline text-lg text-on-surface mt-0.5">Puntos de Impulso</h2>
        </div>
        <div
          role="img"
          aria-label={`${points} de ${max} puntos de energía`}
          className="flex items-center gap-1.5 shrink-0 pt-1"
        >
          {Array.from({ length: max }, (_, index) => (
            <span
              key={index}
              className={`w-3 h-6 rounded-full border transition-colors ${
                index < points
                  ? 'bg-primary border-primary'
                  : 'bg-surface-container border-outline-variant'
              }`}
            />
          ))}
        </div>
      </div>

      {loading ? (
        <p className="font-body-sm text-sm text-on-surface-variant mt-3">Calculando tu impulso…</p>
      ) : (
        <>
          <p className="font-body-sm text-sm text-on-surface-variant mt-2 leading-relaxed">
            {state?.message ?? 'Todavía no hay datos suficientes para calcular tu energía.'}
          </p>

          <div className="grid grid-cols-2 gap-2 mt-3">
            {PILLARS.map(pillar => {
              const status = pillars?.[pillar.key] ?? 'pending';
              return (
                <div
                  key={pillar.key}
                  className="flex items-center gap-2 rounded-lg bg-surface-container/60 border border-outline-variant/30 px-2.5 py-2"
                >
                  <SemanticIcon
                    name={pillar.icon}
                    size={15}
                    className={status === 'met' ? 'text-primary' : 'text-outline'}
                    ariaHidden
                  />
                  <div className="min-w-0">
                    <p className="font-body-sm text-[12px] text-on-surface truncate">
                      {pillar.label}
                    </p>
                    <p className="font-label-caps text-[9px] uppercase tracking-wider text-outline">
                      {statusLabel(status)}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-3 mt-3 flex-wrap">
            <p className="font-body-sm text-[12px] text-on-surface-variant">
              Racha perfecta:{' '}
              <strong className="text-on-surface">{state?.perfectDays ?? 0}/7</strong>
              {state?.freezesUsed ? ' · congelamiento usado' : ' · congelamiento disponible'}
            </p>
            <Link
              to="/social"
              className="font-label-caps text-[10px] uppercase tracking-widest text-primary font-semibold hover:underline"
            >
              Ver logros y grupos
            </Link>
          </div>
        </>
      )}
    </AltheaCard>
  );
}
