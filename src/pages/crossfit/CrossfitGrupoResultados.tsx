import { useCallback, useEffect, useState } from 'react'
import { AltheaBadge } from '@/components/althea/AltheaBadge'
import { AltheaButton } from '@/components/althea/AltheaButton'
import { AltheaCard } from '@/components/althea/AltheaCard'
import { currentUser } from '@/services/firebase/auth'
import { addDaysToLocalDate, getLocalWeekStart } from '@/services/crossfit/groups/programmingDates'
import { getPublishedWeek } from '@/services/crossfit/groups/programmingService'
import { listAbsences, listWeekResults, markAbsence, clearAbsence } from '@/services/crossfit/groups/resultsService'
import { memberLabel } from '@/services/crossfit/groups/groupAccess'
import { buildAttendanceId } from '@/services/crossfit/groups/resultIds'
import {
  complianceSummary,
  isCountableDay,
  participationState,
  type CfGroupAttendance,
  type CfGroupParticipation,
  type CfGroupResult,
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
  const [weekStart, setWeekStart] = useState(getLocalWeekStart())
  const [days, setDays] = useState<CfGroupProgramDay[]>([])
  const [results, setResults] = useState<CfGroupResult[]>([])
  const [absences, setAbsences] = useState<CfGroupAttendance[]>([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')
  const [updatedAt, setUpdatedAt] = useState('')

  const load = useCallback(async () => {
    setError('')
    setBusy('refresh')
    try {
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
  }, [group.id, weekStart])

  useEffect(() => { void load() }, [load])

  const athletes = group.memberIds.filter((uid) => uid !== group.ownerId)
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

        {days.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-outline-variant">
            <table className="w-full min-w-[560px] text-left text-xs">
              <thead className="bg-surface-container-low text-on-surface-variant">
                <tr>
                  <th className="p-2 font-semibold">Integrante</th>
                  {days.map((day, i) => (
                    <th key={day.date} className="p-2 text-center font-semibold">
                      {DAY_NAMES[i]}<br /><span className="font-normal">{day.date.slice(5)}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {athletes.map((uid) => (
                  <tr key={uid} className="border-t border-outline-variant/40">
                    <td className="p-2 font-semibold text-on-surface">{memberLabel(group, uid)}</td>
                    {days.map((day) => {
                      const state = participation(uid, day)
                      if (!isCountableDay(day.kind)) {
                        return <td key={`${uid}-${day.date}`} className="p-2 text-center text-on-surface-variant">—</td>
                      }
                      const hasAbsence = absences.some((a) => a.athleteId === uid && a.date === day.date)
                      const key = buildAttendanceId(uid, day.date)
                      return (
                        <td key={`${uid}-${day.date}`} className="p-2 text-center">
                          <div className="flex flex-col items-center gap-1">
                            <AltheaBadge variant={VARIANT[state]}>{LABEL[state]}</AltheaBadge>
                            {(state !== 'registered' || hasAbsence) && (
                              <AltheaButton
                                variant="ghost"
                                className="min-h-[44px] px-1 text-[10px]"
                                loading={busy === key}
                                onClick={() => void toggleAbsence(uid, day)}
                              >
                                {hasAbsence ? 'Quitar ausencia' : state === 'absent' ? 'Quitar' : 'Marcar ausencia'}
                              </AltheaButton>
                            )}
                          </div>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <p className="text-[11px] text-on-surface-variant">
          Los resultados pendientes de envío no aparecen: todavía no existen en el grupo. Descanso y recuperación no cuentan.
        </p>
      </div>
    </AltheaCard>
  )
}
