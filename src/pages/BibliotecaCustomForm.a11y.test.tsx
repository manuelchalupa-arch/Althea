import {
  CUSTOM_FORM_CATEGORIES,
  CUSTOM_FORM_EQUIPMENT,
  CUSTOM_FORM_MUSCLES,
} from '@/data/traditionalCatalog';
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import BibliotecaCustomForm from './BibliotecaCustomForm';

function Harness() {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Abrir form</button>
      {open && (
        <BibliotecaCustomForm
          initial={null}
          muscles={CUSTOM_FORM_MUSCLES}
          equipment={CUSTOM_FORM_EQUIPMENT}
          categories={CUSTOM_FORM_CATEGORIES}
          onSaved={() => {}}
          onClose={close}
        />
      )}
    </>
  );
}

describe('BibliotecaCustomForm — diálogo a11y', () => {
  it('abre como dialog con foco inicial en el cierre, foco real dentro y no cierra al pulsar dentro', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir form' }));

    const dialog = screen.getByRole('dialog', { name: 'Agregar ejercicio' });
    expect(dialog).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cerrar' }));
    expect(screen.getByLabelText(/Nombre/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Músculo principal/)).toBeInTheDocument();

    fireEvent.mouseDown(dialog);
    fireEvent.click(dialog);
    expect(screen.getByRole('dialog', { name: 'Agregar ejercicio' })).toBeInTheDocument();
  });

  it('cierra con Escape y devuelve el foco al botón que lo abrió', () => {
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Abrir form' });
    trigger.focus();
    fireEvent.click(trigger);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Agregar ejercicio' })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });

  it('cierra con clic fuera del diálogo', () => {
    const onClose = vi.fn();
    render(
      <BibliotecaCustomForm
        initial={null}
        muscles={CUSTOM_FORM_MUSCLES}
        equipment={CUSTOM_FORM_EQUIPMENT}
        categories={CUSTOM_FORM_CATEGORIES}
        onSaved={() => {}}
        onClose={onClose}
      />
    );

    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
