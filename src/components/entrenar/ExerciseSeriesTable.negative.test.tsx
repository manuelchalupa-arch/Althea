import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ExerciseSeriesTable from './ExerciseSeriesTable';

// Regresión: el selector de tipo de serie se retiró (vuelve a etiqueta de solo
// lectura). No se envía setTypeOverride; `NEGATIVE` solo puede venir del plan.
describe('Tipo de serie — solo lectura', () => {
  it('no ofrece selector y muestra la etiqueta si el plan trae un tipo distinto de NORMAL', async () => {
    const onComplete = vi.fn();
    render(
      <ExerciseSeriesTable
        exerciseId="pectorals/barbell-bench-press"
        today="2026-12-07"
        sets={1}
        plannedReps={10}
        plannedWeight={50}
        plannedSets={[{ order: 1, reps: 10, weight: 50, setType: 'PYRAMID_ASCENDING' }]}
        onComplete={onComplete}
        logs={[]}
        measurementMode="WEIGHT_REPS"
      />
    );

    await screen.findByLabelText('repeticiones serie 1');
    expect(screen.queryByLabelText('tipo serie 1')).toBeNull();
    expect(screen.getByText(/PYRAMID ASCENDING/i)).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Confirmar serie 1'));
    const args = onComplete.mock.calls[0];
    expect(args[3]).toBeUndefined(); // sin serie negativa
    expect(args.find((a: unknown) => a === 'NEGATIVE')).toBeUndefined();
    expect(args).toHaveLength(7); // sin durSec ni setTypeOverride
  });

  it('NORMAL confirma sin etiqueta ni argumentos extra', async () => {
    const onComplete = vi.fn();
    render(
      <ExerciseSeriesTable
        exerciseId="x"
        today="2026-12-07"
        sets={1}
        plannedReps={10}
        plannedWeight={50}
        onComplete={onComplete}
        logs={[]}
      />
    );
    await screen.findByLabelText('repeticiones serie 1');
    expect(screen.queryByText(/NORMAL/i)).toBeNull();
    fireEvent.click(screen.getByLabelText('Confirmar serie 1'));
    const args = onComplete.mock.calls[0];
    expect(args.find((a: unknown) => a === 'NEGATIVE')).toBeUndefined();
    expect(args).toHaveLength(7);
  });
});
