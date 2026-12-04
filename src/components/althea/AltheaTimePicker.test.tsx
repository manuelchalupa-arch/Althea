import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AltheaTimePicker } from './AltheaTimePicker';

describe('AltheaTimePicker — accesibilidad', () => {
  it('abre con el botón, no cierra al pulsar dentro, cierra fuera y con Escape', () => {
    const onChange = vi.fn();
    render(<AltheaTimePicker value="08:00" onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: 'Seleccionar hora' }));
    const dialog = screen.getByRole('dialog', { name: 'Seleccionar hora' });
    expect(dialog).toBeInTheDocument();

    fireEvent.click(dialog);
    expect(screen.getByRole('dialog', { name: 'Seleccionar hora' })).toBeInTheDocument();

    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    expect(screen.queryByRole('dialog', { name: 'Seleccionar hora' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Seleccionar hora' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Seleccionar hora' })).not.toBeInTheDocument();
  });

  it('enfoca el primer control, atrapa Tab/Shift+Tab y devuelve el foco al cerrar', () => {
    render(<AltheaTimePicker value="08:00" onChange={() => {}} />);
    const trigger = screen.getByRole('button', { name: 'Seleccionar hora' });
    trigger.focus();
    fireEvent.click(trigger);

    const first = screen.getByRole('button', { name: 'Aumentar hora' });
    const last = screen.getByRole('button', { name: 'Guardar' });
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

  it('los controles nativos siguen guardando la hora', () => {
    const onChange = vi.fn();
    render(<AltheaTimePicker value="08:00" onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: 'Seleccionar hora' }));
    fireEvent.click(screen.getByRole('button', { name: 'Aumentar hora' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(onChange).toHaveBeenCalledWith('09:00');
    expect(screen.queryByRole('dialog', { name: 'Seleccionar hora' })).not.toBeInTheDocument();
  });
});
