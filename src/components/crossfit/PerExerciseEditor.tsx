import { AltheaButton } from '@/components/althea/AltheaButton';
import { AltheaInput, AltheaSelect } from '@/components/althea/AltheaInput';
import { perExerciseKey } from '@/services/crossfit/groups/perExercise';
import type {
  CfGroupPerExercise,
  CfGroupPerExerciseStatus,
} from '@/services/crossfit/groups/resultTypes';

const STATUS: { value: CfGroupPerExerciseStatus; label: string }[] = [
  { value: 'completed', label: 'Hecho' },
  { value: 'partial', label: 'Parcial' },
  { value: 'skipped', label: 'No hecho' },
];

function numOrUndef(value: string): number | undefined {
  if (!value.trim()) {
    return undefined;
  }
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

export function PerExerciseEditor({
  value,
  onChange,
}: {
  value: CfGroupPerExercise[];
  onChange: (next: CfGroupPerExercise[]) => void;
}) {
  const update = (index: number, patch: Partial<CfGroupPerExercise>) => {
    onChange(value.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  if (value.length === 0) {
    return null;
  }

  return (
    <div className="space-y-2 rounded-lg border border-outline-variant p-2">
      <p className="text-xs font-semibold uppercase text-on-surface-variant">
        OK por ejercicio · actual real
      </p>
      {value.map((ex, index) => (
        <div
          key={`${perExerciseKey(ex)}__${index}`}
          className="rounded-md bg-surface-container-low p-2 space-y-1"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold text-on-surface">{ex.name}</span>
            <label className="flex min-h-[44px] items-center gap-2 text-xs text-on-surface">
              <input
                type="checkbox"
                checked={ex.ok}
                onChange={e =>
                  update(index, {
                    ok: e.target.checked,
                    status: e.target.checked ? 'completed' : ex.status,
                  })
                }
              />
              OK
            </label>
          </div>
          <AltheaSelect
            label="Estado"
            value={ex.status}
            onChange={e =>
              update(index, {
                status: e.target.value as CfGroupPerExerciseStatus,
                ok: e.target.value === 'completed',
              })
            }
            options={STATUS}
          />
          <div className="grid grid-cols-2 gap-2">
            <AltheaInput
              label="Sets"
              type="number"
              value={ex.actualSets ?? ''}
              onChange={e => update(index, { actualSets: numOrUndef(e.target.value) })}
            />
            <AltheaInput
              label="Reps"
              type="number"
              value={ex.actualReps ?? ''}
              onChange={e => update(index, { actualReps: numOrUndef(e.target.value) })}
            />
            <AltheaInput
              label="Vueltas"
              type="number"
              value={ex.actualRounds ?? ''}
              onChange={e => update(index, { actualRounds: numOrUndef(e.target.value) })}
            />
            <AltheaInput
              label="Tiempo seg"
              type="number"
              value={ex.timeSec ?? ''}
              onChange={e => update(index, { timeSec: numOrUndef(e.target.value) })}
            />
            <AltheaInput
              label="Carga kg"
              type="number"
              value={ex.loadKg ?? ''}
              onChange={e => update(index, { loadKg: numOrUndef(e.target.value) })}
            />
            <AltheaInput
              label="Distancia m"
              type="number"
              value={ex.distanceM ?? ''}
              onChange={e => update(index, { distanceM: numOrUndef(e.target.value) })}
            />
          </div>
          <AltheaInput
            label="Carga texto"
            value={ex.loadText ?? ''}
            onChange={e => update(index, { loadText: e.target.value || undefined })}
          />
          <AltheaInput
            label="Escalado real"
            value={ex.scalingNotes ?? ''}
            onChange={e => update(index, { scalingNotes: e.target.value || undefined })}
          />
          {(ex.plannedReps !== undefined ||
            ex.plannedRounds !== undefined ||
            ex.plannedSets !== undefined) && (
            <p className="text-[11px] text-on-surface-variant">
              Planificado: sets {ex.plannedSets ?? '—'} · reps {ex.plannedReps ?? '—'} · vueltas{' '}
              {ex.plannedRounds ?? '—'}
            </p>
          )}
          <AltheaButton
            variant="secondary"
            className="min-h-[32px] px-2"
            onClick={() =>
              update(index, {
                ok: true,
                status: 'completed',
                actualSets: ex.plannedSets,
                actualReps: ex.plannedReps,
                actualRounds: ex.plannedRounds,
              })
            }
          >
            OK como planificado
          </AltheaButton>
        </div>
      ))}
    </div>
  );
}
