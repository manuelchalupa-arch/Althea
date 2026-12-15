import { AltheaBadge, AltheaButton, AltheaCard, AltheaCardHeader } from '@/components/althea';
import { Avatar } from '@/components/social/Avatar';
import { EnergyCard } from '@/components/social/EnergyCard';
import { Podium } from '@/components/social/Podium';
import { PublicRankingCard } from '@/components/social/PublicRanking';
import { ShareCard, type ShareFormat } from '@/components/social/ShareCard';
import SemanticIcon from '@/components/ui/SemanticIcon';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import {
  groupsAvailable,
  listMyGroups as listCfGroups,
} from '@/services/crossfit/groups/groupsService';
import type { CfGroup } from '@/services/crossfit/groups/types';
import { currentUser } from '@/services/firebase/auth';
import type { Achievement } from '@/services/social/achievements';
import { buildAchievements } from '@/services/social/achievements';
import { publishAndLoadCfRanking } from '@/services/social/crossfitRanking';
import type { EnergyState } from '@/services/social/energy';
import { loadEnergyState, loadMetrics } from '@/services/social/energyData';
import {
  createGroup,
  displayNameOf,
  initialsOf,
  joinGroupByCode,
  leaveGroup,
  listMyGroups,
  loadGymRanking,
  publishEntry,
  socialGroupsAvailable,
} from '@/services/social/groups';
import type { MetricTotals } from '@/services/social/metrics';
import { loadProgressIndex } from '@/services/social/progressData';
import type { ProgressIndexResult } from '@/services/social/progressIndex';
import {
  loadPublicRanking,
  publishPublicRanking,
  type PublicRankingResult,
} from '@/services/social/publicRanking';
import { shareOrDownloadCard } from '@/services/social/shareCard';
import type { CfRankEntry, RankingResult, SocialEntry, SocialGroup } from '@/services/social/types';
import { db } from '@/services/storage/db';
import { dayKeyOffset, todayKey, weekStartKey } from '@/utils/dates';
import { useEffect, useRef, useState } from 'react';

type GymGroupView = SocialGroup & { kind: 'gym' };
type CfGroupView = CfGroup & { kind: 'crossfit' };

const PILLAR_LABELS: Record<keyof ProgressIndexResult['pillars'], string> = {
  strength: 'Fuerza',
  reps: 'Reps con peso',
  isometrics: 'Isométricos',
  consistency: 'Constancia',
  hydration: 'Hidratación',
};

function pillarSummary(progress: ProgressIndexResult): string {
  return progress.activePillars
    .map(pillar => `${PILLAR_LABELS[pillar]} ${Math.round(progress.pillars[pillar] ?? 0)}`)
    .join(' · ');
}

export default function Social() {
  const [energy, setEnergy] = useState<EnergyState | null>(null);
  const [metrics, setMetrics] = useState<MetricTotals | null>(null);
  const [achievements, setAchievements] = useState<Achievement[]>([]);
  const [localLoading, setLocalLoading] = useState(true);
  const [name, setName] = useState('Atleta');
  const [initials, setInitials] = useState('AL');

  const [gymGroups, setGymGroups] = useState<SocialGroup[]>([]);
  const [cfGroups, setCfGroups] = useState<CfGroup[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(false);
  const [groupMsg, setGroupMsg] = useState('');
  const [publicRanking, setPublicRanking] = useState<PublicRankingResult | null>(null);
  const [publicLoading, setPublicLoading] = useState(false);
  const [myIp, setMyIp] = useState<number | null>(null);
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState('');

  const [selected, setSelected] = useState<GymGroupView | CfGroupView | null>(null);
  const [gymRanking, setGymRanking] = useState<RankingResult<SocialEntry> | null>(null);
  const [cfRanking, setCfRanking] = useState<RankingResult<CfRankEntry> | null>(null);
  const [progressView, setProgressView] = useState<ProgressIndexResult | null>(null);
  const [rankingLoading, setRankingLoading] = useState(false);
  const [duelA, setDuelA] = useState('');
  const [duelB, setDuelB] = useState('');
  const [cfShift, setCfShift] = useState('');
  const [shiftFilter, setShiftFilter] = useState('');

  const [shareTarget, setShareTarget] = useState<Achievement | null>(null);
  const [shareFormat, setShareFormat] = useState<ShareFormat>('story');
  const [shareBusy, setShareBusy] = useState(false);
  const [shareMsg, setShareMsg] = useState('');
  const shareRef = useRef<HTMLDivElement>(null);
  const dialogRef = useDialogA11y<HTMLDivElement>(
    Boolean(shareTarget),
    () => setShareTarget(null),
    {
      lockScroll: true,
    }
  );

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [energyState, bundle] = await Promise.all([loadEnergyState(), loadMetrics()]);
        const weighIns = await db.bodyMeasurements
          .where('localDate')
          .aboveOrEqual(dayKeyOffset(todayKey(), -180))
          .count()
          .catch(() => 0);
        const profile = await db.userProfile.get('me').catch(() => null);
        const authName = currentUser() ? displayNameOf(currentUser()!) : '';
        const displayName = profile?.displayName?.trim() || authName || 'Atleta';
        const bestVolume = Math.max(0, ...bundle.perSession.map(session => session.volumeKg));
        if (!active) {
          return;
        }
        setEnergy(energyState);
        setMetrics(bundle.totals);
        setAchievements(
          buildAchievements({
            sessions: bundle.sessions.length,
            perfectDays: energyState.perfectDaysTotal,
            energyPoints: energyState.points,
            weighIns,
            bestSessionVolumeKg: bestVolume,
            e1rmBest: bundle.totals.e1rmBest,
          })
        );
        setName(displayName);
        setInitials(initialsOf(displayName));
      } catch {
        // Sin datos locales quedan los estados vacíos de la página.
      } finally {
        if (active) {
          setLocalLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  async function refreshGroups() {
    if (!socialGroupsAvailable() && !groupsAvailable()) {
      return;
    }
    setGroupsLoading(true);
    try {
      const [gym, cf] = await Promise.all([
        socialGroupsAvailable() ? listMyGroups() : Promise.resolve([]),
        groupsAvailable() ? listCfGroups(currentUser()!.uid) : Promise.resolve([]),
      ]);
      setGymGroups(gym);
      setCfGroups(cf);
    } catch {
      setGroupMsg('No se pudieron cargar los grupos. Revisá la conexión.');
    } finally {
      setGroupsLoading(false);
    }
  }

  async function refreshPublicRanking() {
    setPublicLoading(true);
    try {
      let ip: number | null = null;
      try {
        const progress = await loadProgressIndex();
        ip = progress.ip;
        setMyIp(ip);
        if (ip !== null) {
          await publishPublicRanking(ip).catch(() => undefined);
        }
      } catch {
        /* sin IP local: el ranking se lee igual */
      }
      setPublicRanking(await loadPublicRanking(ip));
    } catch {
      /* sin caché: queda el ranking que ya se veía */
    } finally {
      setPublicLoading(false);
    }
  }

  useEffect(() => {
    void refreshGroups();
    void refreshPublicRanking();
  }, []);

  async function openGymGroup(group: SocialGroup) {
    setSelected({ ...group, kind: 'gym' });
    setGymRanking(null);
    setCfRanking(null);
    setProgressView(null);
    setRankingLoading(true);
    setGroupMsg('');
    let progress: ProgressIndexResult | null = null;
    try {
      progress = await loadProgressIndex();
      setProgressView(progress);
    } catch {
      /* sin IP local: la entrada se publica sin IP */
    }
    if (progress && progress.ip !== null) {
      void publishPublicRanking(progress.ip).catch(() => undefined);
    }
    if (metrics && energy) {
      try {
        await publishEntry(group.id, {
          weekStart: weekStartKey(todayKey()),
          sessions: metrics.sessions7d,
          weekVolumeKg: metrics.weekVolumeKg,
          avgDensity: metrics.avgDensity,
          energyPoints: energy.points,
          perfectDays: energy.perfectDaysTotal,
          e1rmBest: metrics.e1rmBest,
          progressIndex: progress?.ip ?? null,
        });
      } catch {
        setGroupMsg('Sin conexión: se muestra el último ranking guardado.');
      }
    }
    try {
      const ranking = await loadGymRanking(group.id);
      setGymRanking(ranking);
    } catch {
      setGroupMsg('No hay un ranking guardado todavía para este grupo.');
    } finally {
      setRankingLoading(false);
    }
  }

  async function openCfGroup(group: CfGroup) {
    setSelected({ ...group, kind: 'crossfit' });
    setGymRanking(null);
    setCfRanking(null);
    setProgressView(null);
    setDuelA('');
    setDuelB('');
    setShiftFilter('');
    let storedShift = '';
    try {
      storedShift = localStorage.getItem(`althea:cf-shift:${group.id}`) ?? '';
    } catch {
      /* sin almacenamiento: turno vacío */
    }
    setCfShift(storedShift);
    setRankingLoading(true);
    setGroupMsg('');
    try {
      const result = await publishAndLoadCfRanking(group, storedShift);
      setCfRanking(result);
    } catch {
      setGroupMsg('No se pudo cargar el ranking del box.');
    } finally {
      setRankingLoading(false);
    }
  }

  async function handleSaveCfShift(group: CfGroup) {
    setRankingLoading(true);
    setGroupMsg('');
    try {
      try {
        localStorage.setItem(`althea:cf-shift:${group.id}`, cfShift.trim());
      } catch {
        /* sin almacenamiento: el turno igual se publica esta vez */
      }
      setCfRanking(await publishAndLoadCfRanking(group, cfShift));
      setShiftFilter('');
      setGroupMsg(cfShift.trim() ? 'Turno guardado en tu resumen.' : 'Turno borrado.');
    } catch {
      setGroupMsg('No se pudo guardar el turno. Se muestra el último ranking guardado.');
    } finally {
      setRankingLoading(false);
    }
  }

  async function handleCreateGroup() {
    setBusy(true);
    setGroupMsg('');
    try {
      const group = await createGroup({ name: newName, description: newDescription });
      setNewName('');
      setNewDescription('');
      setGroupMsg(`Grupo creado. Código de invitación: ${group.inviteCode}`);
      await refreshGroups();
    } catch (error) {
      setGroupMsg(error instanceof Error ? error.message : 'No se pudo crear el grupo.');
    } finally {
      setBusy(false);
    }
  }

  async function handleJoinGroup() {
    setBusy(true);
    setGroupMsg('');
    try {
      const group = await joinGroupByCode(joinCode);
      setJoinCode('');
      setGroupMsg(`Ya estás en ${group.name}.`);
      await refreshGroups();
      await openGymGroup(group);
    } catch (error) {
      setGroupMsg(error instanceof Error ? error.message : 'No se pudo entrar al grupo.');
    } finally {
      setBusy(false);
    }
  }

  async function handleLeaveGroup(group: SocialGroup) {
    setBusy(true);
    setGroupMsg('');
    try {
      await leaveGroup(group.id);
      if (selected?.id === group.id) {
        setSelected(null);
      }
      await refreshGroups();
    } catch (error) {
      setGroupMsg(error instanceof Error ? error.message : 'No se pudo salir del grupo.');
    } finally {
      setBusy(false);
    }
  }

  async function handleShare() {
    if (!shareRef.current || !shareTarget) {
      return;
    }
    setShareBusy(true);
    setShareMsg('');
    try {
      const result = await shareOrDownloadCard(shareRef.current, shareFormat);
      setShareMsg(result === 'shared' ? 'Tarjeta compartida.' : 'PNG descargado.');
    } catch {
      setShareMsg('No se pudo exportar la tarjeta. Probá de nuevo.');
    } finally {
      setShareBusy(false);
    }
  }

  const cfRows = cfRanking?.rows ?? [];
  const cfShifts = Array.from(new Set(cfRows.map(row => row.shift).filter(Boolean)));
  const visibleCfRows = shiftFilter ? cfRows.filter(row => row.shift === shiftFilter) : cfRows;
  const duelARow = visibleCfRows.find(row => row.uid === duelA);
  const duelBRow = visibleCfRows.find(row => row.uid === duelB);
  const offlineNotice = gymRanking?.offline ? gymRanking : cfRanking?.offline ? cfRanking : null;

  return (
    <div className="w-full max-w-5xl mx-auto space-y-4 pb-24">
      <header className="space-y-1">
        <p className="font-label-caps text-[10px] uppercase tracking-widest text-outline">
          Comunidad
        </p>
        <h1 className="font-headline text-2xl text-on-surface">Tu impulso, en compañía</h1>
        <p className="font-body-sm text-sm text-on-surface-variant max-w-2xl leading-relaxed">
          Energía personal, logros y el ranking general de la comunidad. Solo nombre, iniciales e
          IP: tu racha y tus datos de salud siguen privados.
        </p>
      </header>

      <EnergyCard state={energy} loading={localLoading} />

      {metrics && (
        <AltheaCard padding="md" level={1}>
          <AltheaCardHeader
            title="Tu semana"
            subtitle="Métricas propias; solo se comparte el resumen que eliges"
            icon="auto_graph"
          />
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Metric
              label="Volumen 7 días"
              value={`${metrics.weekVolumeKg.toLocaleString('es-AR')} kg`}
            />
            <Metric label="Sesiones" value={String(metrics.sessions7d)} />
            <Metric label="Densidad media" value={`${metrics.avgDensity} kg/min`} />
            <Metric
              label="Crecimiento"
              value={
                !metrics.calibrated
                  ? 'Calibrando'
                  : metrics.growthPct === null
                    ? 'Sin datos aún'
                    : `${metrics.growthPct > 0 ? '+' : ''}${metrics.growthPct}%`
              }
            />
          </div>
          <p className="font-body-sm text-[11px] text-outline mt-3">
            Calibración: 14 días o 6 sesiones. El crecimiento compara volumen y e1RM, con tope de
            ±50 %.
          </p>
        </AltheaCard>
      )}

      <AltheaCard padding="md" level={1}>
        <AltheaCardHeader
          title="Logros"
          subtitle="Tarjetas para compartir, listas para descargar"
          icon="workspace_premium"
        />
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {achievements.map(achievement => (
            <button
              key={achievement.id}
              type="button"
              onClick={() => {
                setShareTarget(achievement);
                setShareFormat('story');
                setShareMsg('');
              }}
              disabled={!achievement.unlocked}
              className={`text-left rounded-xl border p-3 transition-colors min-h-[120px] ${
                achievement.unlocked
                  ? 'border-secondary/40 bg-surface-container/60 hover:border-secondary cursor-pointer'
                  : 'border-outline-variant/30 bg-surface-container/20 opacity-60 cursor-not-allowed'
              }`}
            >
              <div className="flex items-center justify-between">
                <SemanticIcon
                  name={achievement.icon}
                  size={20}
                  className={achievement.unlocked ? 'text-secondary' : 'text-outline'}
                  ariaHidden
                />
                {achievement.unlocked && <AltheaBadge variant="success">Listo</AltheaBadge>}
              </div>
              <p className="font-body-md text-sm font-semibold text-on-surface mt-2">
                {achievement.title}
              </p>
              <p className="font-body-sm text-[11px] text-on-surface-variant mt-1 leading-snug">
                {achievement.description}
              </p>
              <div className="h-1.5 rounded-full bg-surface-container-highest mt-2 overflow-hidden">
                <div
                  className="h-full bg-secondary rounded-full"
                  style={{ width: `${Math.round(achievement.progress * 100)}%` }}
                />
              </div>
            </button>
          ))}
        </div>
      </AltheaCard>

      <PublicRankingCard
        result={publicRanking}
        loading={publicLoading}
        myUid={currentUser()?.uid ?? null}
        myIp={myIp}
        myName={name}
        myInitials={initials}
      />

      <AltheaCard padding="md" level={1}>
        <AltheaCardHeader
          title="Grupos cerrados"
          subtitle="Invitación por código; ranking solo entre integrantes"
          icon="groups"
        />

        {groupMsg && (
          <p className="font-body-sm text-sm text-secondary bg-secondary-container/20 border border-secondary/30 rounded-lg px-3 py-2 mb-3">
            {groupMsg}
          </p>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <p className="font-label-caps text-[10px] uppercase tracking-wider text-outline">
              Crear grupo de gym
            </p>
            <input
              value={newName}
              onChange={event => setNewName(event.target.value)}
              maxLength={40}
              placeholder="Nombre del grupo"
              aria-label="Nombre del grupo"
              className="input w-full"
            />
            <input
              value={newDescription}
              onChange={event => setNewDescription(event.target.value)}
              maxLength={120}
              placeholder="Descripción breve (opcional)"
              aria-label="Descripción del grupo"
              className="input w-full"
            />
            <AltheaButton onClick={handleCreateGroup} disabled={busy || newName.trim().length < 2}>
              Crear grupo
            </AltheaButton>
          </div>
          <div className="space-y-2">
            <p className="font-label-caps text-[10px] uppercase tracking-wider text-outline">
              Entrar con código
            </p>
            <input
              value={joinCode}
              onChange={event => setJoinCode(event.target.value)}
              maxLength={12}
              placeholder="Código de 8 caracteres"
              aria-label="Código de invitación"
              className="input w-full font-mono tracking-widest"
            />
            <AltheaButton
              variant="secondary"
              onClick={handleJoinGroup}
              disabled={busy || joinCode.trim().length < 6}
            >
              Entrar al grupo
            </AltheaButton>
          </div>
        </div>

        {groupsLoading && (
          <p className="font-body-sm text-sm text-on-surface-variant mt-4">Cargando grupos…</p>
        )}

        {!groupsLoading && !gymGroups.length && !cfGroups.length && (
          <p className="font-body-sm text-sm text-on-surface-variant mt-4">
            Todavía no perteneces a ningún grupo. Creá uno o pedí un código a tus amigos.
          </p>
        )}

        <div className="space-y-2 mt-4">
          {gymGroups.map(group => (
            <button
              key={`gym-${group.id}`}
              type="button"
              onClick={() => void openGymGroup(group)}
              className={`w-full text-left rounded-xl border px-3 py-2.5 transition-colors ${
                selected?.id === group.id && selected.kind === 'gym'
                  ? 'border-primary/60 bg-primary-container/10'
                  : 'border-outline-variant/40 bg-surface-container/40 hover:border-primary/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-body-md text-sm font-semibold text-on-surface">
                  {group.name}
                </span>
                <AltheaBadge>{group.memberIds.length} integrantes</AltheaBadge>
              </div>
              {group.description && (
                <p className="font-body-sm text-[11px] text-on-surface-variant mt-0.5">
                  {group.description}
                </p>
              )}
            </button>
          ))}
          {cfGroups.map(group => (
            <button
              key={`cf-${group.id}`}
              type="button"
              onClick={() => void openCfGroup(group)}
              className={`w-full text-left rounded-xl border px-3 py-2.5 transition-colors ${
                selected?.id === group.id && selected.kind === 'crossfit'
                  ? 'border-primary/60 bg-primary-container/10'
                  : 'border-outline-variant/40 bg-surface-container/40 hover:border-primary/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-body-md text-sm font-semibold text-on-surface">
                  {group.name}
                  <span className="font-body-sm text-[10px] uppercase tracking-wider text-outline ml-2">
                    CrossFit
                  </span>
                </span>
                <AltheaBadge>{group.memberIds.length} integrantes</AltheaBadge>
              </div>
            </button>
          ))}
        </div>

        {selected && (
          <div className="mt-5 border-t border-outline-variant/40 pt-4">
            <div className="flex items-start justify-between gap-2 flex-wrap">
              <div>
                <p className="font-headline text-lg text-on-surface">{selected.name}</p>
                <p className="font-body-sm text-[11px] text-outline">
                  {selected.kind === 'gym'
                    ? 'Ranking del grupo por Índice de Progreso'
                    : 'Ranking del box por asistencia y WOD'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {selected.kind === 'gym' && 'inviteCode' in selected && selected.inviteCode && (
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(selected.inviteCode);
                      setCopied(selected.id);
                      setTimeout(() => setCopied(''), 1500);
                    }}
                    className="font-label-caps text-[10px] uppercase tracking-wider text-primary border border-primary/40 rounded-lg px-2.5 py-1.5 hover:bg-primary/10"
                  >
                    {copied === selected.id ? 'Copiado' : `Código ${selected.inviteCode}`}
                  </button>
                )}
                {selected.kind === 'gym' && selected.ownerId !== currentUser()?.uid && (
                  <button
                    type="button"
                    onClick={() => void handleLeaveGroup(selected)}
                    disabled={busy}
                    className="font-label-caps text-[10px] uppercase tracking-wider text-outline hover:text-error px-1"
                  >
                    Salir
                  </button>
                )}
              </div>
            </div>

            {offlineNotice && (
              <p className="font-body-sm text-[11px] text-outline mt-1">
                Sin conexión · última actualización{' '}
                {new Date(offlineNotice.updatedAt).toLocaleString('es-AR')}
              </p>
            )}

            {rankingLoading && (
              <p className="font-body-sm text-sm text-on-surface-variant mt-3">Cargando ranking…</p>
            )}

            {selected.kind === 'crossfit' && (
              <div className="flex items-end gap-2 mt-3 flex-wrap">
                <label className="flex-1 min-w-[150px]">
                  <span className="font-label-caps text-[10px] uppercase tracking-wider text-outline block mb-1">
                    Tu turno (opcional)
                  </span>
                  <input
                    value={cfShift}
                    onChange={event => setCfShift(event.target.value)}
                    maxLength={20}
                    placeholder="Ej. Mañana"
                    className="input w-full"
                  />
                </label>
                <AltheaButton
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleSaveCfShift(selected)}
                  disabled={rankingLoading}
                >
                  Guardar turno
                </AltheaButton>
              </div>
            )}

            {selected.kind === 'gym' && gymRanking && (
              <div className="mt-3">
                <p className="font-label-caps text-[10px] uppercase tracking-wider text-outline mb-2">
                  Podio del grupo
                </p>
                <Podium
                  entries={gymRanking.rows.map(row => ({
                    id: row.uid,
                    name: row.name,
                    initials: row.initials,
                    ip: row.progressIndex ?? null,
                    mine: row.uid === currentUser()?.uid,
                  }))}
                  empty="Nadie tiene IP todavía en este grupo."
                />
              </div>
            )}

            {gymRanking && (
              <ol className="space-y-1.5 mt-3">
                {gymRanking.rows.map((row, index) => (
                  <li
                    key={row.uid}
                    className={`flex items-center gap-3 rounded-lg px-3 py-2 border ${
                      row.uid === currentUser()?.uid
                        ? 'border-secondary/40 bg-secondary-container/10'
                        : 'border-outline-variant/30 bg-surface-container/30'
                    }`}
                  >
                    <span className="font-headline text-outline w-5 text-right">{index + 1}</span>
                    <Avatar initials={row.initials} />
                    <div className="min-w-0 flex-1">
                      <p className="font-body-md text-sm text-on-surface truncate">{row.name}</p>
                      <p className="font-body-sm text-[11px] text-outline">
                        {row.weekVolumeKg.toLocaleString('es-AR')} kg · {row.sessions} sesiones
                      </p>
                    </div>
                    <span className="font-body-md text-sm font-semibold text-secondary whitespace-nowrap">
                      {row.progressIndex !== null && row.progressIndex !== undefined
                        ? `IP ${row.progressIndex}`
                        : 'Sin IP'}
                    </span>
                  </li>
                ))}
                {!gymRanking.rows.length && (
                  <p className="font-body-sm text-sm text-on-surface-variant">
                    Nadie publicó su resumen esta semana todavía. Al abrir el grupo, el tuyo se
                    publica.
                  </p>
                )}
              </ol>
            )}

            {selected?.kind === 'gym' && progressView && (
              <div className="mt-3 rounded-xl border border-outline-variant/40 bg-surface-container/30 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-label-caps text-[10px] uppercase tracking-wider text-outline">
                    Tu Índice de Progreso
                  </p>
                  <span className="font-body-md text-sm font-semibold text-secondary">
                    {progressView.ip !== null ? `IP ${progressView.ip}` : 'Sin sesiones'}
                  </span>
                </div>
                <p className="font-body-sm text-[11px] text-on-surface-variant mt-1">
                  {progressView.weightMode === 'relative'
                    ? `Peso ${progressView.weightBaseKg ?? '—'} → ${progressView.weightCurrentKg ?? '—'} kg: fuerza relativa.`
                    : 'Sin peso registrado: el IP usa valores absolutos.'}
                </p>
                {progressView.activePillars.length > 0 && (
                  <p className="font-body-sm text-[11px] text-on-surface mt-1">
                    {pillarSummary(progressView)}
                  </p>
                )}
                {progressView.ip !== null && progressView.sessionsCurrent === 0 && (
                  <p className="font-body-sm text-[11px] text-on-surface-variant mt-1">
                    IP base 50: se mueve desde tu segunda sesión.
                  </p>
                )}
              </div>
            )}

            {cfRanking && (
              <>
                {cfShifts.length > 1 && (
                  <label className="block mt-3">
                    <span className="font-label-caps text-[10px] uppercase tracking-wider text-outline block mb-1">
                      Filtrar por turno
                    </span>
                    <select
                      value={shiftFilter}
                      onChange={event => setShiftFilter(event.target.value)}
                      className="input w-full sm:w-56"
                    >
                      <option value="">Todos los turnos</option>
                      {cfShifts.map(shift => (
                        <option key={shift} value={shift}>
                          {shift}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <ol className="space-y-1.5 mt-3">
                  {visibleCfRows.map((row, index) => (
                    <li
                      key={row.uid}
                      className={`flex items-center gap-3 rounded-lg px-3 py-2 border ${
                        row.uid === currentUser()?.uid
                          ? 'border-secondary/40 bg-secondary-container/10'
                          : 'border-outline-variant/30 bg-surface-container/30'
                      }`}
                    >
                      <span className="font-headline text-outline w-5 text-right">{index + 1}</span>
                      <Avatar initials={row.initials} />
                      <div className="min-w-0 flex-1">
                        <p className="font-body-md text-sm text-on-surface truncate">{row.name}</p>
                        <p className="font-body-sm text-[11px] text-outline">
                          {row.wodResults} WOD enviados{row.shift ? ` · ${row.shift}` : ''}
                        </p>
                      </div>
                      <span className="font-body-md text-sm font-semibold text-secondary whitespace-nowrap">
                        {row.attendanceDays}/{row.programmedDays} días
                      </span>
                    </li>
                  ))}
                  {!visibleCfRows.length && (
                    <p className="font-body-sm text-sm text-on-surface-variant">
                      {cfRows.length
                        ? 'No hay resúmenes publicados en este turno.'
                        : 'Sin resúmenes publicados esta semana en este box.'}
                    </p>
                  )}
                </ol>

                {visibleCfRows.length >= 2 && (
                  <div className="mt-4 rounded-xl border border-outline-variant/40 p-3">
                    <p className="font-label-caps text-[10px] uppercase tracking-wider text-outline mb-2">
                      Duelo 1 vs 1
                    </p>
                    <div className="flex items-center gap-2 flex-wrap">
                      <select
                        aria-label="Primer integrante"
                        value={duelA}
                        onChange={event => setDuelA(event.target.value)}
                        className="input flex-1 min-w-[130px]"
                      >
                        <option value="">Elegí a la primera persona</option>
                        {visibleCfRows.map(row => (
                          <option key={row.uid} value={row.uid}>
                            {row.name}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label="Segundo integrante"
                        value={duelB}
                        onChange={event => setDuelB(event.target.value)}
                        className="input flex-1 min-w-[130px]"
                      >
                        <option value="">Elegí a la segunda persona</option>
                        {visibleCfRows.map(row => (
                          <option key={row.uid} value={row.uid}>
                            {row.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    {duelARow && duelBRow && duelARow.uid !== duelBRow.uid && (
                      <p className="font-body-sm text-sm text-on-surface mt-2">
                        <strong>{duelARow.name}</strong>: {duelARow.attendanceDays}/
                        {duelARow.programmedDays} días y {duelARow.wodResults} WOD ·{' '}
                        <strong>{duelBRow.name}</strong>: {duelBRow.attendanceDays}/
                        {duelBRow.programmedDays} días y {duelBRow.wodResults} WOD.
                      </p>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </AltheaCard>

      {shareTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto"
          role="presentation"
          onClick={event => {
            if (event.target === event.currentTarget) {
              setShareTarget(null);
            }
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={`Compartir logro ${shareTarget.title}`}
            data-testid="social-share-dialog"
            className="bg-surface rounded-2xl border border-outline-variant/50 p-4 w-full max-w-md max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-2 mb-3">
              <p className="font-headline text-lg text-on-surface">Compartir logro</p>
              <button
                type="button"
                onClick={() => setShareTarget(null)}
                aria-label="Cerrar"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-surface-container"
              >
                <SemanticIcon name="close" size={20} />
              </button>
            </div>

            <div className="flex justify-center overflow-x-auto">
              <ShareCard
                ref={shareRef}
                format={shareFormat}
                data={{
                  achievement: shareTarget,
                  name,
                  initials,
                  date: new Date().toLocaleDateString('es-AR', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                  }),
                }}
              />
            </div>

            <div className="flex gap-2 mt-3" role="group" aria-label="Formato de la tarjeta">
              {(['story', 'square'] as ShareFormat[]).map(format => (
                <button
                  key={format}
                  type="button"
                  aria-pressed={shareFormat === format}
                  onClick={() => setShareFormat(format)}
                  className={`flex-1 font-label-caps text-[10px] uppercase tracking-wider rounded-lg border px-2 py-2 ${
                    shareFormat === format
                      ? 'border-primary bg-primary text-on-primary'
                      : 'border-outline-variant text-on-surface-variant'
                  }`}
                >
                  {format === 'story' ? 'Historia 1080×1920' : 'Cuadrado 1080×1080'}
                </button>
              ))}
            </div>

            <AltheaButton className="w-full mt-2" onClick={handleShare} disabled={shareBusy}>
              {shareBusy ? 'Generando…' : 'Compartir o descargar PNG'}
            </AltheaButton>
            {shareMsg && (
              <p className="font-body-sm text-center text-[12px] text-on-surface-variant mt-2">
                {shareMsg}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-surface-container/50 border border-outline-variant/30 px-3 py-2">
      <p className="font-label-caps text-[9px] uppercase tracking-wider text-outline">{label}</p>
      <p className="font-body-md text-sm font-semibold text-on-surface mt-0.5">{value}</p>
    </div>
  );
}
