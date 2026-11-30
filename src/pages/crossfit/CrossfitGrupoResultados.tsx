import { useCallback, useEffect, useState } from 'react'
import { AltheaBadge } from '@/components/althea/AltheaBadge'
import { AltheaButton } from '@/components/althea/AltheaButton'
import { AltheaCard } from '@/components/althea/AltheaCard'
import { currentUser } from '@/services/firebase/auth'
import { addDaysToLocalDate, getLocalWeekStart } from '@/services/crossfit/groups/programmingDates'
import { getPublishedWeek } from '@/services/crossfit/groups/programmingService'
import { listAbsences, listWeekResults, markAbsence, clearAbsence, getResultDetail } from '@/services/crossfit/groups/resultsService'
import { memberLabel } from '@/services/crossfit/groups/groupAccess'
import { getStaffContext } from '@/services/crossfit/groups/coachesService'
import CfWodDetail from './CfWodDetail'
import { buildAttendanceId } from '@/services/crossfit/groups/resultIds'
import {
  complianceSummary,
  isCountableDay,
  participationState,
  type CfGroupAttendance,
  type CfGroupParticipation,
  type CfGroupResult,
  type CfGroupResultDetail,
} from '@/services/crossfit/groups/resultTypes'
import type { CfGroupProgramDay } from '@/services/crossfit/groups/programmingTypes'
import type { CfGroup } from '@/services/crossfit/groups/types'

const DAY_NAMES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const LABEL: Record<CfGroupParticipation, string> = {
  registered: 'Registró',
  absent: 'No asistió',
  none: 'Sin registro',
}
const VARIANT: Record<CfGroupParticipation, 'success' | 'warning' | 'secondary'> = {
  registered: 'success',
  absent: 'warning',
  none: 'secondary',
}

export default function CrossfitGrupoResultados({ group }: { group: CfGroup }) {
  const user = currentUser()
  const uid = user?.uid
  const [weekStart, setWeekStart] = useState(getLocalWeekStart())
  const [days, setDays] = useState<CfGroupProgramDay[]>([])
  const [results, setResults] = useState<CfGroupResult[]>([])
  const [absences, setAbsences] = useState<CfGroupAttendance[]>([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')
  const [updatedAt, setUpdatedAt] = useState('')
  const [selectedDate, setSelectedDate] = useState('')
  const [detailFor, setDetailFor] = useState('')
  const [detailSnapshot, setDetailSnapshot] = useState<CfGroupResultDetail | null>(null)
  const [isStaff, setIsStaff] = useState(false)

  const load = useCallback(async () => {
    if (!uid) { return }
    setError('')
    setBusy('refresh')
    try {
      const ctx = await getStaffContext(group.id)
      if (!ctx?.isStaff) {
        setIsStaff(false)
        setDays([])
        setResults([])
        setAbsences([])
        return
      }
      setIsStaff(true)
      const [version, weekResults, weekAbsences] = await Promise.all([
        getPublishedWeek(group.id, weekStart),
        listWeekResults(group.id, weekStart),
        listAbsences(group.id, weekStart),
      ])
      setDays(version?.days ?? [])
      setResults(weekResults)
      setAbsences(weekAbsences)
      setUpdatedAt(new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar el panel de resultados.')
    } finally { setBusy('') }
  }, [group.id, weekStart, uid])

  useEffect(() => { void load() }, [load])

  const selectedDay = days.find((d) => d.date === selectedDate)
    ?? days.find((d) => isCountableDay(d.kind)) ?? days[0] ?? null
  // El snapshot se lee solo al abrir un detalle: una lectura bajo demanda,
  // sin listeners ni consultas por integrante.
  useEffect(() => {
    if (!detailFor) { setDetailSnapshot(null); return }
    let alive = true
    void getResultDetail(group.id, detailFor)
      .then((d) => { if (alive) { setDetailSnapshot(d) } })
      .catch(() => { if (alive) { setDetailSnapshot(null) } })
    return () => { alive = false }
  }, [detailFor, group.id])

  if (!isStaff) { return null }

  const athletes = [...group.memberIds]
    .filter((uid) => uid !== group.ownerId)
    .sort((a, b) => memberLabel(group, a).localeCompare(memberLabel(group, b), 'es'))
  const detailedResult = results.find((r) => r.resultId === detailFor) ?? null
  const summary = complianceSummary(days.map((day) => ({
    kind: day.kind,
    participation: athletes.some((uid) => results.some((r) => r.athleteId === uid && r.programDate === day.date))
      ? 'registered'
      : athletes.some((uid) => absences.some((a) => a.athleteId === uid && a.date === day.date))
        ? 'absent'
        : 'none',
  })))

  const participation = (uid: string, day: CfGroupProgramDay): CfGroupParticipation => {
    if (!isCountableDay(day.kind)) { return 'none' }
    const hasResult = results.some((r) => r.athleteId === uid && r.programDate === day.date)
    const isAbsent = absences.some((a) => a.athleteId === uid && a.date === day.date)
    return participationState(hasResult, isAbsent)
  }

  const toggleAbsence = async (uid: string, day: CfGroupProgramDay) => {
    if (!user) { return }
    const key = buildAttendanceId(uid, day.date)
    setBusy(key)
    setError('')
    setNotice('')
    try {
      if (absences.some((a) => a.athleteId === uid && a.date === day.date)) {
        await clearAbsence(group.id, uid, day.date)
        setNotice(`Ausencia quitada: ${memberLabel(group, uid)} · ${day.date}.`)
      } else {
        await markAbsence({
          groupId: group.id,
          athleteId: uid,
          date: day.date,
          weekStart,
          absent: true,
          updatedAt: new Date().toISOString(),
          updatedBy: user.uid,
        })
        setNotice(`Ausencia marcada: ${memberLabel(group, uid)} · ${day.date}.`)
      }
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo actualizar la ausencia.')
    } finally { setBusy('') }
  }

  return (
    <AltheaCard>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-headline text-lg font-semibold text-on-surface">Resultados del grupo</h3>
          <AltheaBadge variant="primary">{summary.registered}/{summary.countable} · {summary.percent}%</AltheaBadge>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <AltheaButton variant="secondary" className="min-h-[44px]" onClick={() => setWeekStart(addDaysToLocalDate(weekStart, -7))}>← Semana</AltheaButton>
          <span className="text-xs text-on-surface-variant">{weekStart}</span>
          <AltheaButton variant="secondary" className="min-h-[44px]" onClick={() => setWeekStart(addDaysToLocalDate(weekStart, 7))}>Semana →</AltheaButton>
          <AltheaButton className="min-h-[44px]" loading={busy === 'refresh'} onClick={() => void load()}>Actualizar</AltheaButton>
        </div>
        {updatedAt && <p className="text-xs text-on-surface-variant">Actualizado a las {updatedAt}</p>}

        {error && <p role="alert" className="text-sm text-error">{error}</p>}
        {notice && <p role="status" className="text-sm text-secondary">{notice}</p>}
        {days.length === 0 && <p className="text-sm text-on-surface-variant">Todavía no hay programación publicada para esta semana.</p>}

        {selectedDay && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="dia-resultados" className="text-xs font-semibold text-on-surface-variant">Día</label>
              <select
                id="dia-resultados"
                aria-label="Día"
                className="min-h-[44px] rounded-lg border border-outline-variant bg-surface p-2 text-xs text-on-surface"
                value={selectedDay.date}
                onChange={(e) => { setSelectedDate(e.target.value); setDetailFor('') }}
              >
                {days.map((day, i) => (
                  <option key={day.date} value={day.date}>
                    {DAY_NAMES[i]} {day.date} · {isCountableDay(day.kind) ? 'Sesión' : day.kind === 'rest' ? 'Descanso' : 'Recuperación'}
                  </option>
                ))}
              </select>
            </div>

            <div className="overflow-x-auto rounded-lg border border-outline-variant">
              <table className="w-full min-w-[560px] text-left text-xs">
                <thead className="bg-surface-container-low text-on-surface-variant">
                  <tr>
                    <th className="p-2 font-semibold">Integrante</th>
                    <th className="p-2 font-semibold">Estado</th>
                    <th className="p-2 font-semibold">Marcador</th>
                    <th className="p-2 font-semibold">Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {athletes.map((uid) => {
                    const state = participation(uid, selectedDay)
                    const result = results.find((r) => r.athleteId === uid && r.programDate === selectedDay.date) ?? null
                    const hasAbsence = absences.some((a) => a.athleteId === uid && a.date === selectedDay.date)
                    const key = buildAttendanceId(uid, selectedDay.date)
                    const name = memberLabel(group, uid)
                    return (
                      <tr key={uid} className="border-t border-outline-variant/40">
                        <td className="p-2 font-semibold text-on-surface">{name}</td>
                        <td className="p-2"><AltheaBadge variant={VARIANT[state]}>{LABEL[state]}</AltheaBadge></td>
                        <td className="p-2 text-on-surface">{state === 'registered' ? result?.scoreText : '—'}</td>
                        <td className="p-2">
                          {state === 'registered' && result ? (
                            <AltheaButton
                              variant="ghost"
                              className="min-h-[44px] px-1 text-[10px]"
                              aria-label={`Ver detalle de ${name}`}
                              onClick={() => setDetailFor(result.resultId)}
                            >
                              Ver detalle
                            </AltheaButton>
                          ) : isCountableDay(selectedDay.kind) ? (
                            <AltheaButton
                              variant="ghost"
                              className="min-h-[44px] px-1 text-[10px]"
                              loading={busy === key}
                              onClick={() => void toggleAbsence(uid, selectedDay)}
                            >
                              {hasAbsence ? 'Quitar ausencia' : 'Marcar ausencia'}
                            </AltheaButton>
                          ) : <span className="text-on-surface-variant">—</span>}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {detailedResult && (
              <div role="dialog" aria-label={`Detalle de ${memberLabel(group, detailedResult.athleteId)}`} className="rounded-lg border border-outline-variant bg-surface-container-low p-3 space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-headline font-semibold text-on-surface">{memberLabel(group, detailedResult.athleteId)}</p>
                  <AltheaButton variant="ghost" className="min-h-[44px] px-2 text-[10px]" onClick={() => setDetailFor('')}>Cerrar</AltheaButton>
                </div>
                <p><strong>Marcador:</strong> {detailedResult.scoreText}</p>
                <p><strong>Nivel:</strong> {detailedResult.level}</p>
                <p><strong>Escalado:</strong> {detailedResult.scalingNotes || 'Sin escalado'}</p>
                <p><strong>Versión:</strong> v{detailedResult.versionNumber} · {detailedResult.versionId}</p>
                <p><strong>Hora de registro:</strong> {new Date(detailedResult.createdAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}</p>
                {detailSnapshot?.snapshot.block?.wodSnapshot?.wod
                  ? <CfWodDetail wod={detailSnapshot.snapshot.block.wodSnapshot.wod} />
                  : <p><strong>WOD:</strong> {detailSnapshot?.snapshot.sessionTitle ?? detailedResult.wodName}</p>}
              </div>
            )}
          </>
        )}

        <p className="text-[11px] text-on-surface-variant">
          Los resultados pendientes de envío no aparecen: todavía no existen en el grupo. Descanso y recuperación no cuentan.
        </p>
      </div>
    </AltheaCard>
  )
}
