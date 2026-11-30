import type { CfMovement, CfWod } from '@/services/crossfit/types'

function fmtSec(sec?: number): string {
  if (!sec || sec <= 0) { return '' }
  const m = Math.floor(sec / 60)
  const s = sec % 60
  if (m && s) { return `${m}min ${s}s` }
  if (m) { return `${m}min` }
  return `${s}s`
}

/** Presentación de solo lectura de un CfWod (usado con snapshots publicados). */
export default function CfWodDetail({ wod, compact = false }: { wod: CfWod; compact?: boolean }) {
  const movements = Array.isArray(wod.movements) ? [...wod.movements].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)) : []
  return (
    <div className="space-y-1 text-xs text-on-surface-variant">
      <p className="font-semibold text-on-surface">{wod.name}</p>
      <p>Formato: {wod.format}{wod.level ? ` · Nivel: ${wod.level}` : ''}</p>
      {wod.objective && <p>Objetivo: {wod.objective}</p>}
      {wod.modalities?.length > 0 && <p>Modalidades: {wod.modalities.join(', ')}</p>}
      {wod.durationSec ? <p>Duración: {fmtSec(wod.durationSec)}</p> : null}
      {wod.timeCapSec ? <p>Time cap: {fmtSec(wod.timeCapSec)}</p> : null}
      {wod.rounds ? <p>Rondas: {wod.rounds}</p> : null}
      {wod.restSec ? <p>Descanso: {fmtSec(wod.restSec)}</p> : null}
      {wod.intervalWorkSec || wod.intervalRestSec ? <p>Intervalos: trabajo {fmtSec(wod.intervalWorkSec)} / descanso {fmtSec(wod.intervalRestSec)}</p> : null}
      {wod.benchmarkId && <p>Benchmark: {wod.benchmarkId}</p>}
      {movements.length > 0 && (
        <ul className="list-disc list-inside space-y-0.5 mt-1">
          {movements.map((m, i) => <li key={m.exerciseId || `${m.name}-${i}`}><Movement m={m} /></li>)}
        </ul>
      )}
      {!compact && wod.equipment?.length > 0 && <p>Equipamiento: {wod.equipment.join(', ')}</p>}
      {!compact && wod.instructions?.length > 0 && (
        <div>
          <p>Instrucciones:</p>
          <ul className="list-disc list-inside">{wod.instructions.map((ins, i) => <li key={i}>{ins}</li>)}</ul>
        </div>
      )}
    </div>
  )
}

function Movement({ m }: { m: CfMovement }) {
  const parts = [
    m.reps ? `${m.reps} reps` : '',
    m.rounds ? `${m.rounds} rondas` : '',
    m.distanceM ? `${m.distanceM} m` : '',
    m.loadKg ? `${m.loadKg} kg` : '',
    m.loadText ? m.loadText : '',
    m.minute !== null && m.minute !== undefined ? `min ${m.minute}` : '',
    m.modality ? `(${m.modality})` : '',
  ].filter(Boolean).join(' · ')
  return <span>{m.name}{parts ? ` — ${parts}` : ''}{m.notes ? ` · ${m.notes}` : ''}</span>
}
