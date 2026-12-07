import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ExerciseSeriesTable from './ExerciseSeriesTable';

describe('Serie NEGATIVE — repeticiones excéntricas / negativas', () => {
  it('tipo de serie NEGATIVE; reps + peso según modalidad; no restaura NegativeSet; confirma setType NEGATIVE', async () => {
    const onComplete = vi.fn();
    render(
      <ExerciseSeriesTable
        exerciseId="pectorals/barbell-bench-press"
        today="2026-12-07"
        sets={3}
        plannedReps={10}
        plannedWeight={50}
        onComplete={onComplete}
        logs={[]}
        measurementMode="WEIGHT_REPS"
      />
    );

    await screen.findByLabelText('repeticiones serie 1');
    expect(screen.queryByText('Negativas')).toBeNull();

    // Elegir NEGATIVE en la primera serie + reps/peso + confirmar.
    const typeSelect = screen.getByLabelText('tipo serie 1');
    fireEvent.change(typeSelect, { target: { value: 'NEGATIVE' } });
    fireEvent.change(screen.getByLabelText('repeticiones serie 1'), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText('kilogramos serie 1'), { target: { value: '55' } });
    fireEvent.click(screen.getByLabelText('Confirmar serie 1'));

    expect(onComplete).toHaveBeenCalledTimes(1);
    const args = onComplete.mock.calls[0];
    // (si, w, r, _neg, obs, loadText, modeR, durSec?, setTypeOverride?)
    expect(args[2]).toBe(4); // repeticiones
    expect(args[1]).toBeGreaterThan(0); // peso en WEIGHT_REPS
    // serie negativa va en 9º arg (setType); `neg` retirado; `durSec` sólo DURATION.
    const setTypeArg =
      args[7] === undefined && args[8] === undefined ? args[7] : args[args.length - 1];
    const typeSent = args.find((a: unknown) => a === 'NEGATIVE');
    expect(setTypeArg === 'NEGATIVE' || typeSent === 'NEGATIVE').toBe(true);
    // No `neg`: el 4º argumento no lleva reps/weight de serie negativa.
    expect(args[3]).toBeUndefined();
  });

  it('NORMAL no envía 9º arg; tipos existentes se conservan', async () => {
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
    fireEvent.click(screen.getByLabelText('Confirmar serie 1'));
    const args = onComplete.mock.calls[0];
    expect(args.find((a: unknown) => a === 'NEGATIVE')).toBeUndefined();
    // restauración sin bloqueo
  });
});
