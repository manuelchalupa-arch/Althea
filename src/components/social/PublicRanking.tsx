import { AltheaCard, AltheaCardHeader } from '@/components/althea';
import type { PublicRankingResult } from '@/services/social/publicRanking';

/**
 * Tarjeta del ranking general en Social. Muestra solo el puesto propio de la
 * persona (calculado contra todas, sin exponer la cantidad de participantes);
 * no lista a las demás personas ni muestra el podio ni la reserva de puestos.
 */
export function PublicRankingCard({
  result,
  loading,
  myIp,
}: {
  result: PublicRankingResult | null;
  loading: boolean;
  myIp: number | null;
}) {
  const myPosition =
    myIp !== null && result?.myPosition !== null && result?.myPosition !== undefined
      ? result.myPosition
      : null;

  return (
    <AltheaCard padding="md" level={1}>
      <AltheaCardHeader
        title="Ranking general"
        subtitle="Progreso y días de quienes cumplen su rutina"
        icon="leaderboard"
      />

      {myPosition !== null && (
        <p className="font-body-sm text-sm text-on-surface mt-2">
          Tu puesto: <strong>#{myPosition}</strong>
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

      {result && myIp !== null && myPosition === null && (
        <p className="font-body-sm text-sm text-on-surface-variant mt-2">
          Tu puesto en el ranking se construye cumpliendo tu rutina.
        </p>
      )}

      {result?.offline && result.updatedAt && (
        <p className="font-body-sm text-[11px] text-on-surface-variant mt-2">
          Sin conexión: última actualización{' '}
          {new Date(result.updatedAt).toLocaleDateString('es-AR')}.
        </p>
      )}
    </AltheaCard>
  );
}
