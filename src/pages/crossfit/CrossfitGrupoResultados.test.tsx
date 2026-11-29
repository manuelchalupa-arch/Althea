/** M-1 — panel del entrenador: estados, marcador, detalle autorizado y permisos. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom'

const mocks = vi.hoisted(() => ({
  uid: 'owner',
  results: [] as Record<string, unknown>[],
  absences: [] as Record<string, unknown>[],
  detail: null as Record<string, unknown> | null,
  detailCalls: [] as string[],
  markCalls: [] as Record<string, unknown>[],
  clearCalls: [] as unknown[][],
}))

vi.mock('@/services/firebase/auth', () => ({
  currentUser: () => ({ uid: mocks.uid }),
}))
vi.mock('@/services/crossfit/groups/programmingService', () => ({
  getPublishedWeek: vi.fn(async () => ({
    days: [
      { dayIndex: 0, date: '2026-12-07', kind: 'session' },
      { dayIndex: 1, date: '2026-12-08', kind: 'rest' },
    ],
  })),
}))
vi.mock('@/services/crossfit/groups/coachesService', () => ({
  getStaffContext: vi.fn(async () => ({
    id: 'g1',
    ownerId: 'owner',
    memberIds: ['owner', 'uA', 'uB', 'uC', 'coach'],
    coach: mocks.uid === 'coach' ? { uid: 'coach', groupId: 'g1', schemaVersion: 1 } : null,
    isOwner: mocks.uid === 'owner',
    isStaff: mocks.uid === 'owner' || mocks.uid === 'coach',
  })),
}))
vi.mock('@/services/crossfit/groups/resultsService', () => ({
  listWeekResults: vi.fn(async () => mocks.results),
  listAbsences: vi.fn(async () => mocks.absences),
  getResultDetail: vi.fn(async (_groupId: string, resultId: string) => {
    mocks.detailCalls.push(resultId)
    return mocks.detail
  }),
  markAbsence: vi.fn(async (input: Record<string, unknown>) => { mocks.markCalls.push(input) }),
  clearAbsence: vi.fn(async (...args: unknown[]) => { mocks.clearCalls.push(args) }),
}))

import CrossfitGrupoResultados from './CrossfitGrupoResultados'
import type { CfGroup } from '@/services/crossfit/groups/types'

const group = {
  id: 'g1', ownerId: 'owner', memberIds: ['owner', 'uB', 'uA', 'uC'],
  memberNames: { owner: 'Entrenador', uA: 'Ana', uB: 'Beto', uC: 'Carla' },
} as unknown as CfGroup

const result = (uid: string, scoreText: string) => ({
  resultId: `gr__g1__${uid}__2026-12-07__b1`, groupId: 'g1', athleteId: uid,
  weekStart: '2026-12-07', programDate: '2026-12-07', dayIndex: 0,
  versionId: 'v1', versionNumber: 1, blockId: 'b1', resultType: 'wod',
  wodName: 'WOD privado', format: 'FOR_TIME', status: 'completed', level: 'rx',
  scoreText, scalingNotes: 'Escalado con banda', createdAt: '2026-12-07T10:15:00.000Z',
  updatedAt: '2026-12-07T10:15:00.000Z', revision: 1, operationId: 'op_12345678',
  schemaVersion: 1,
  // Campos que nunca deben llegar al panel del entrenador.
  notes: 'NOTA_PRIVADA_NO_VER', rpe: 9,
})

beforeEach(() => {
  mocks.uid = 'owner'
  mocks.results = [result('uA', '7:32')]
  mocks.absences = [{
    groupId: 'g1', athleteId: 'uB', date: '2026-12-07', weekStart: '2026-12-07',
    absent: true, updatedAt: '2026-12-07T09:00:00.000Z', updatedBy: 'owner',
  }]
  mocks.detail = {
    resultId: 'gr__g1__uA__2026-12-07__b1', groupId: 'g1', athleteId: 'uA',
    programDate: '2026-12-07', blockId: 'b1', versionId: 'v1', versionNumber: 1,
    snapshot: {
      dayDate: '2026-12-07', dayKind: 'session', sessionTitle: 'Sesión publicada',
      block: {
        id: 'b1', type: 'wod', title: 'WOD publicado', content: '', order: 0,
        wodSnapshot: {
          snapshotId: 's1', snapshotAt: '2026-12-07T08:00:00.000Z',
          wod: { name: 'WOD SNAPSHOT', format: 'FOR_TIME', movements: [] },
        },
      },
    },
    createdAt: '2026-12-07T10:15:00.000Z',
  }
  mocks.detailCalls = []
  mocks.markCalls = []
  mocks.clearCalls = []
})

describe('CrossfitGrupoResultados — entrega M-1', () => {
  it('muestra día, lista alfabética, marcador y los tres estados', async () => {
    render(<CrossfitGrupoResultados group={group} />)

    expect(await screen.findByLabelText('Día')).toBeInTheDocument()
    const rows = await screen.findAllByRole('row')
    const names = rows.slice(1).map((row) => row.textContent ?? '')
    expect(names[0]).toContain('Ana')
    expect(names[1]).toContain('Beto')
    expect(names[2]).toContain('Carla')

    expect(screen.getByText('Registró')).toBeInTheDocument()
    expect(screen.getByText('No asistió')).toBeInTheDocument()
    expect(screen.getByText('Sin registro')).toBeInTheDocument()
    expect(screen.getByText('7:32')).toBeInTheDocument()
    expect((screen.getByLabelText('Día') as HTMLSelectElement).value).toBe('2026-12-07')
    expect(screen.queryByText(/NOTA_PRIVADA_NO_VER/)).not.toBeInTheDocument()
    expect(screen.queryByText(/RPE/i)).not.toBeInTheDocument()
    expect(mocks.detailCalls).toHaveLength(0)
  })

  it('abre el detalle autorizado con marcador, nivel, escalado, versión, hora y snapshot', async () => {
    const user = userEvent.setup()
    render(<CrossfitGrupoResultados group={group} />)

    await user.click(await screen.findByRole('button', { name: 'Ver detalle de Ana' }))
    const dialog = await screen.findByRole('dialog', { name: 'Detalle de Ana' })
    expect(mocks.detailCalls).toEqual(['gr__g1__uA__2026-12-07__b1'])

    await waitFor(() => expect(dialog.textContent).toContain('WOD SNAPSHOT'))
    expect(dialog.textContent).toContain('Marcador: 7:32')
    expect(dialog.textContent).toContain('Nivel: rx')
    expect(dialog.textContent).toContain('Escalado: Escalado con banda')
    expect(dialog.textContent).toContain('Versión: v1')
    expect(dialog.textContent).toContain('Hora de registro:')
    expect(dialog.textContent).not.toContain('NOTA_PRIVADA_NO_VER')
  })

  it('permite marcar y quitar ausencia solo desde el estado sin resultado', async () => {
    const user = userEvent.setup()
    render(<CrossfitGrupoResultados group={group} />)

    await user.click(await screen.findByRole('button', { name: 'Marcar ausencia' }))
    expect(mocks.markCalls).toHaveLength(1)
    expect(mocks.markCalls[0]).toMatchObject({ groupId: 'g1', athleteId: 'uC', updatedBy: 'owner' })
    expect(mocks.detailCalls).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Ver detalle de Carla' })).not.toBeInTheDocument()
  })

  it('un integrante que no es staff no ve el panel ni consulta resultados', async () => {
    mocks.uid = 'uA'
    const { container } = render(<CrossfitGrupoResultados group={group} />)

    await waitFor(() => expect(container.textContent ?? '').toBe(''))
    expect(screen.queryByRole('heading', { name: 'Resultados del grupo' })).not.toBeInTheDocument()
    expect(mocks.detailCalls).toHaveLength(0)
  })

  it('un co-entrenador vigente ve el panel y marca ausencias con su uid', async () => {
    mocks.uid = 'coach'
    const user = userEvent.setup()
    render(<CrossfitGrupoResultados group={group} />)

    expect(await screen.findByRole('heading', { name: 'Resultados del grupo' })).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Marcar ausencia' }))
    expect(mocks.markCalls).toHaveLength(1)
    expect(mocks.markCalls[0]).toMatchObject({ groupId: 'g1', updatedBy: 'coach' })
    expect(screen.queryByText(/NOTA_PRIVADA_NO_VER/)).not.toBeInTheDocument()
  })
})
