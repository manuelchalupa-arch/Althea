import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  AbandonModal,
  AddExtraModal,
  CancelModal,
  ModifyModal,
  SkipReasonModal,
  SwapModal,
  ViewerModal,
} from './SessionModals';

const baseProps = {
  exerciseName: 'Press',
  mod: { weight: 80, reps: 8, sets: 3 },
  setMod: () => {},
  onApply: () => {},
};

describe('ModifyModal — cierre accesible', () => {
  it('no cierra al pulsar dentro, cierra fuera y con Escape', () => {
    const onClose = vi.fn();
    render(<ModifyModal show onClose={onClose} {...baseProps} />);

    const dialog = screen.getByRole('dialog', { name: 'Modificar ejercicio' });
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('enfoca el primer control, atrapa Tab/Shift+Tab y devuelve el foco al cerrar', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <>
        <button>Origen</button>
        <ModifyModal show={false} onClose={onClose} {...baseProps} />
      </>
    );
    const trigger = screen.getByRole('button', { name: 'Origen' });
    trigger.focus();
    rerender(
      <>
        <button>Origen</button>
        <ModifyModal show onClose={onClose} {...baseProps} />
      </>
    );

    const first = screen.getByRole('spinbutton', { name: /Peso/i });
    const last = screen.getByRole('button', { name: 'Aplicar' });
    expect(document.activeElement).toBe(first);

    last.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(first);

    first.focus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);

    rerender(
      <>
        <button>Origen</button>
        <ModifyModal show={false} onClose={onClose} {...baseProps} />
      </>
    );
    expect(document.activeElement).toBe(trigger);
  });

  it('los controles nativos del formulario siguen presentes', () => {
    render(<ModifyModal show onClose={() => {}} {...baseProps} />);

    expect((screen.getByRole('spinbutton', { name: /Peso/i }) as HTMLInputElement).value).toBe(
      '80'
    );
    expect((screen.getByRole('spinbutton', { name: /Reps/i }) as HTMLInputElement).value).toBe('8');
    expect(screen.getByRole('button', { name: 'Aplicar' })).toBeInTheDocument();
  });
});

describe('ViewerModal — cierre accesible', () => {
  it('abre como dialogo nativo y no cierra al pulsar dentro', () => {
    const onClose = vi.fn();
    render(<ViewerModal viewer={{ name: 'Press de banca' }} onClose={onClose} />);

    const dialog = screen.getByRole('dialog', { name: 'Press de banca' });
    expect(dialog).toBeInTheDocument();
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('cierra con Escape', () => {
    const onClose = vi.fn();
    render(<ViewerModal viewer={{ name: 'Press de banca' }} onClose={onClose} />);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('SwapModal — cierre accesible', () => {
  const renderSwap = () => {
    const onClose = vi.fn();
    render(
      <SwapModal
        show
        onClose={onClose}
        muscleName="Pecho"
        swapLoading={false}
        swapOptions={[]}
        swapExplain={null}
        setSwapExplain={vi.fn()}
        onSwap={vi.fn()}
        swapReason=""
        setSwapReason={vi.fn()}
        swapComment=""
        setSwapComment={vi.fn()}
      />
    );
    return onClose;
  };

  it('abre como dialogo nativo y no cierra al pulsar dentro', () => {
    const onClose = renderSwap();

    const dialog = screen.getByRole('dialog', { name: 'Cambiar ejercicio' });
    expect(dialog).toBeInTheDocument();
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('cierra con Escape', () => {
    const onClose = renderSwap();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('gestiona foco inicial, Tab y Shift+Tab dentro del dialogo', () => {
    renderSwap();

    const dialog = screen.getByRole('dialog', { name: 'Cambiar ejercicio' });
    expect(dialog.contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(document, { key: 'Tab' });
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
  });
});

describe('SkipReasonModal — cierre accesible', () => {
  it('abre como dialogo nativo y no cierra al pulsar dentro', () => {
    const onClose = vi.fn();
    render(
      <SkipReasonModal
        show
        onClose={onClose}
        exerciseName="Press"
        skipReason=""
        setSkipReason={vi.fn()}
        onConfirm={vi.fn()}
      />
    );

    const dialog = screen.getByRole('dialog', { name: 'Saltar ejercicio' });
    expect(dialog).toBeInTheDocument();
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('cierra con Escape', () => {
    const onClose = vi.fn();
    render(
      <SkipReasonModal
        show
        onClose={onClose}
        exerciseName="Press"
        skipReason=""
        setSkipReason={vi.fn()}
        onConfirm={vi.fn()}
      />
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('CancelModal — cierre accesible', () => {
  it('abre como dialogo nativo y no cierra al pulsar dentro', () => {
    const onClose = vi.fn();
    render(
      <CancelModal
        show
        onClose={onClose}
        reason=""
        setReason={vi.fn()}
        comment=""
        setComment={vi.fn()}
        onConfirm={vi.fn()}
      />
    );

    const dialog = screen.getByRole('dialog', { name: 'Cancelar entrenamiento' });
    expect(dialog).toBeInTheDocument();
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('cierra con Escape', () => {
    const onClose = vi.fn();
    render(
      <CancelModal
        show
        onClose={onClose}
        reason=""
        setReason={vi.fn()}
        comment=""
        setComment={vi.fn()}
        onConfirm={vi.fn()}
      />
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('AbandonModal — cierre accesible', () => {
  it('abre como dialogo nativo y no cierra al pulsar dentro', () => {
    const onClose = vi.fn();
    render(
      <AbandonModal
        show
        onClose={onClose}
        reason=""
        setReason={vi.fn()}
        comment=""
        setComment={vi.fn()}
        onConfirm={vi.fn()}
      />
    );

    const dialog = screen.getByRole('dialog', { name: 'Abandonar entrenamiento' });
    expect(dialog).toBeInTheDocument();
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('cierra con Escape', () => {
    const onClose = vi.fn();
    render(
      <AbandonModal
        show
        onClose={onClose}
        reason=""
        setReason={vi.fn()}
        comment=""
        setComment={vi.fn()}
        onConfirm={vi.fn()}
      />
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('AddExtraModal — cierre accesible', () => {
  it('abre como dialogo nativo, no cierra al pulsar dentro y cierra con Escape', () => {
    const onClose = vi.fn();
    render(
      <AddExtraModal
        show
        onClose={onClose}
        options={[]}
        reason=""
        setReason={vi.fn()}
        comment=""
        setComment={vi.fn()}
        onAdd={vi.fn()}
      />
    );

    const dialog = screen.getByRole('dialog', { name: 'Agregar ejercicio extra' });
    expect(dialog).toBeInTheDocument();
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
