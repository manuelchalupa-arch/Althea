import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AltheaDatePicker } from './AltheaDatePicker';

describe('AltheaDatePicker — accesibilidad', () => {
  it('abre con el botón, no cierra al pulsar dentro, cierra fuera y con Escape', () => {
    render(<AltheaDatePicker value="" onChange={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: 'Seleccionar fecha' }));
    const dialog = screen.getByRole('dialog', { name: 'Seleccionar fecha' });
    expect(dialog).toBeInTheDocument();

    fireEvent.click(dialog);
    expect(screen.getByRole('dialog', { name: 'Seleccionar fecha' })).toBeInTheDocument();

    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    expect(screen.queryByRole('dialog', { name: 'Seleccionar fecha' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Seleccionar fecha' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Seleccionar fecha' })).not.toBeInTheDocument();
  });

  it('enfoca el primer control, atrapa Tab/Shift+Tab y devuelve el foco al cerrar', () => {
    render(<AltheaDatePicker value="" onChange={() => {}} />);
    const trigger = screen.getByRole('button', { name: 'Seleccionar fecha' });
    trigger.focus();
    fireEvent.click(trigger);

    const first = screen.getByRole('button', { name: 'Mes anterior' });
    const last = screen.getByRole('button', { name: 'Hoy' });
    expect(document.activeElement).toBe(first);

    last.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(first);

    first.focus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.activeElement).toBe(trigger);
  });

  it('seleccionar un día sigue llamando a onChange y cierra', () => {
    const onChange = vi.fn();
    render(<AltheaDatePicker value="" onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: 'Seleccionar fecha' }));
    fireEvent.click(screen.getByRole('button', { name: '15' }));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: 'Seleccionar fecha' })).not.toBeInTheDocument();
  });
});
