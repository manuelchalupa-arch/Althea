import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ExerciseSeriesTable from './ExerciseSeriesTable';

const renderTable = (over: Partial<React.ComponentProps<typeof ExerciseSeriesTable>> = {}) => {
  const onComplete = vi.fn();
  render(
    <ExerciseSeriesTable
      exerciseId="pectorals/barbell-bench-press"
      today="2026-12-07"
      sets={3}
      plannedReps={10}
      plannedWeight={50}
      plannedSets={[
        { order: 1, reps: 10, weight: 50 },
        { order: 2, reps: 10, weight: 50 },
        { order: 3, reps: 10, weight: 50 },
      ]}
      onComplete={onComplete}
      onAddSet={() => {}}
      logs={[]}
      measurementMode="WEIGHT_REPS"
      {...over}
    />
  );
  return { onComplete };
};

describe('ExerciseSeriesTable — descanso corriendo (restLocked)', () => {
  it('con descanso: sólo se editan reps/peso de la PRÓXIMA serie pendiente; no se confirma ni omite ni otra cosa', async () => {
    const { onComplete } = renderTable({
      restLocked: true,
      initialCompleted: { 0: { weight: 50, reps: 10 } }, // primera serie terminada
    });

    await screen.findByLabelText('repeticiones serie 1');

    // Confirmar bloqueado en TODAS las series.
    expect(screen.getByLabelText('Confirmar serie 1')).toBeDisabled();
    expect(screen.getByLabelText('Confirmar serie 2')).toBeDisabled();
    expect(screen.getByLabelText('Confirmar serie 3')).toBeDisabled();
    fireEvent.click(screen.getByLabelText('Confirmar serie 3'));
    expect(onComplete).not.toHaveBeenCalled();

    // Campos: sólo se editan reps/peso de la PRÓXIMA; la posterior no.
    expect(screen.getByLabelText('repeticiones serie 2')).toBeEnabled();
    expect(screen.getByLabelText('repeticiones serie 3')).toBeDisabled();
    expect(screen.getByLabelText('kilogramos serie 2')).toBeEnabled();
    expect(screen.getByLabelText('kilogramos serie 3')).toBeDisabled();

    // Puede modificar reps/peso de la próxima (no certificarla).
    fireEvent.change(screen.getByLabelText('repeticiones serie 2'), { target: { value: '12' } });
    fireEvent.change(screen.getByLabelText('kilogramos serie 2'), { target: { value: '55' } });
    expect(screen.getByLabelText('repeticiones serie 2')).toHaveValue(12);

    // Nada más: R, observación, agregar serie, otras filas.
    expect(screen.getByLabelText('modo R serie 2')).toBeDisabled();
    expect(screen.getByLabelText('modo R serie 3')).toBeDisabled();
    expect(screen.queryByText('Negativas')).toBeNull();
    const obs = document.querySelector('textarea'); // observación por serie
    expect(obs).toBeDisabled();
    expect(screen.getByRole('button', { name: '+ Agregar serie' })).toBeDisabled();
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('sin descanso todo vuelve a editarse/confirmarse como antes', async () => {
    const { onComplete } = renderTable({ restLocked: false });
    await screen.findByLabelText('repeticiones serie 1');
    expect(screen.getByLabelText('Confirmar serie 1')).toBeEnabled();
    expect(screen.getByLabelText('repeticiones serie 3')).toBeEnabled();
    expect(screen.getByLabelText('kilogramos serie 3')).toBeEnabled();
    expect(screen.getByRole('button', { name: '+ Agregar serie' })).toBeEnabled();
    fireEvent.click(screen.getByLabelText('Confirmar serie 1'));
    expect(onComplete).toHaveBeenCalled();
  });

  it('DURATION + restLocked: sólo segundos de la próxima serie editables', async () => {
    renderTable({ restLocked: true, measurementMode: 'DURATION', targetDurationSec: 45 });
    await screen.findByLabelText('segundos serie 1');
    expect(screen.getByLabelText('segundos serie 1')).toBeEnabled(); // nada hecho; próxima=1
    expect(screen.getByLabelText('segundos serie 2')).toBeDisabled();
    // Lastre opcional: sólo la próxima serie lo edita durante el descanso.
    expect(screen.getByLabelText('kilogramos serie 1')).toBeEnabled();
    expect(screen.getByLabelText('kilogramos serie 2')).toBeDisabled();
    expect(screen.getByLabelText('Iniciar cronómetro serie 1')).toBeDisabled();
    expect(screen.queryByLabelText('repeticiones serie 1')).toBeNull();
  });
});

describe('Serie negativa — retirada', () => {
  it('no renderiza "Negativas" ni campos de negativas; no envía neg', async () => {
    const { onComplete } = renderTable();
    await screen.findByLabelText('repeticiones serie 1');
    expect(screen.queryByText('Negativas')).toBeNull();
    expect(screen.queryByPlaceholderText('kilogramos')).toBeNull(); // hmm
    expect(screen.queryByText('repeticiones')).toBeNull(); // negativas label
    fireEvent.click(screen.getByLabelText('Confirmar serie 1'));
    await screen.findByLabelText('Confirmar serie 1');
    // 4º arg (neg) siempre undefined; reps/peso no reciben datos de negativa.
    const args = onComplete.mock.calls[0] ?? [];
    expect(args[3]).toBeUndefined();
  });
});
