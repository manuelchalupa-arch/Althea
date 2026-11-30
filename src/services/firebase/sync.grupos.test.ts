import { describe, expect, it } from 'vitest'
import { applyDownloadPolicy } from './sync'

const grId = 'gr__g1__u1__2026-12-07__b-1-1000'
const uuidId = '1e8a6a1c-1111-4111-8111-111111111111'

const row = (revision: number, updatedAt: string) => ({
  id: grId, revision, updatedAt,
  scoreText: `r${revision}`,
})

describe('applyDownloadPolicy — espejos de resultados grupales', () => {
  it('adopta el remoto solo cuando su revisión es mayor', () => {
    const local = new Map([[grId, row(1, '2026-12-07T09:00:00.000Z')]])
    const { toPut, conflicts } = applyDownloadPolicy('cfResults', [row(2, '2026-12-07T08:00:00.000Z')], local)
    expect(toPut).toHaveLength(1)
    expect(conflicts).toHaveLength(0)
  })

  it('una edición local pendiente no se descarta aunque el remoto tenga hora posterior', () => {
    const local = new Map([[grId, row(2, '2026-12-07T08:00:00.000Z')]])
    const { toPut, conflicts } = applyDownloadPolicy('cfResults', [row(1, '2026-12-07T12:00:00.000Z')], local)
    expect(toPut).toHaveLength(0)
    expect(conflicts).toMatchObject([{ id: grId, reason: 'remote-older' }])
  })

  it('empate de revisión conserva la edición local', () => {
    const local = new Map([[grId, row(2, '2026-12-07T08:00:00.000Z')]])
    const { toPut, conflicts } = applyDownloadPolicy('cfResults', [row(2, '2026-12-07T12:00:00.000Z')], local)
    expect(toPut).toHaveLength(0)
    expect(conflicts).toMatchObject([{ reason: 'tie-keep-local' }])
  })

  it('el historial individual sigue append-only', () => {
    const local = new Map([[uuidId, { id: uuidId, updatedAt: '2026-12-07T08:00:00.000Z' }]])
    const { toPut, conflicts } = applyDownloadPolicy(
      'cfResults',
      [{ id: uuidId, updatedAt: '2026-12-07T12:00:00.000Z' }],
      local,
    )
    expect(toPut).toHaveLength(0)
    expect(conflicts).toMatchObject([{ reason: 'history-preserved' }])
  })

  it('un resultado grupal nuevo se guarda sin conflicto', () => {
    const { toPut, conflicts } = applyDownloadPolicy('cfResults', [row(1, '2026-12-07T08:00:00.000Z')], new Map())
    expect(toPut).toHaveLength(1)
    expect(conflicts).toHaveLength(0)
  })
})
