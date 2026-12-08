import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ExerciseSeriesTable from './ExerciseSeriesTable';

afterEach(() => {
  vi.useRealTimers();
});

describe('DURATION — cronómetro y lastre opcional', () => {
  it('muestra segundos, peso opcional y botón de inicio; no pide repeticiones', async () => {
    render(
      <ExerciseSeriesTable
        exerciseId="abs/front-lever"
        today="2026-12-08"
        sets={2}
        plannedReps={0}
        plannedWeight={null}
        targetDurationSec={30}
        measurementMode="DURATION"
        onComplete={vi.fn()}
        logs={[]}
      />
    );

    await screen.findByLabelText('segundos serie 1');
    expect(screen.queryByLabelText('repeticiones serie 1')).toBeNull();
    // Peso = lastre opcional, también en DURATION.
    expect(screen.getByLabelText('kilogramos serie 1')).toBeInTheDocument();
    expect(screen.getByLabelText('Iniciar cronómetro serie 1')).toBeInTheDocument();
    // Solo la próxima serie pendiente puede iniciar el cronómetro.
    expect(screen.getByLabelText('Iniciar cronómetro serie 2')).toBeDisabled();
  });

  it('REPS conserva el lastre opcional y no muestra cronómetro', async () => {
    render(
      <ExerciseSeriesTable
        exerciseId="pushup"
        today="2026-12-08"
        sets={1}
        plannedReps={12}
        plannedWeight={null}
        measurementMode="REPS"
        onComplete={vi.fn()}
        logs={[]}
      />
    );

    await screen.findByLabelText('repeticiones serie 1');
    expect(screen.getByLabelText('kilogramos serie 1')).toBeInTheDocument();
    expect(screen.queryByLabelText('Iniciar cronómetro serie 1')).toBeNull();
  });

  it('al alcanzar el objetivo confirma solo con los segundos reales y avisa', async () => {
    const onComplete = vi.fn();
    render(
      <ExerciseSeriesTable
        exerciseId="abs/front-lever"
        today="2026-12-08"
        sets={1}
        plannedReps={0}
        plannedWeight={null}
        targetDurationSec={2}
        measurementMode="DURATION"
        onComplete={onComplete}
        logs={[]}
      />
    );

    await screen.findByLabelText('Iniciar cronómetro serie 1');
    vi.useFakeTimers();
    fireEvent.click(screen.getByLabelText('Iniciar cronómetro serie 1'));
    await act(async () => {
      vi.advanceTimersByTime(2600);
    });
    await act(async () => {});

    expect(onComplete).toHaveBeenCalledTimes(1);
    const args = onComplete.mock.calls[0];
    expect(args[7]).toBe(2); // segundos reales medidos (objetivo alcanzado)
    expect(args[1]).toBeNull(); // sin lastre
    expect(args[2]).toBe(0); // DURATION no inventa repeticiones
    expect(screen.getByText(/¡Tiempo cumplido!/i)).toBeInTheDocument();
  });
});
