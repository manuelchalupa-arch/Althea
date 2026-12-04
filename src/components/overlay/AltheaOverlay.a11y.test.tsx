import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import AltheaOverlay from './AltheaOverlay';

function Harness({ portal = false }: { portal?: boolean }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Abrir overlay</button>
      {portal && (
        <div data-portal-layer>
          <button>Portal anidado</button>
        </div>
      )}
      <AltheaOverlay
        open={open}
        onClose={close}
        title="Overlay de prueba"
        primaryAction={{ label: 'Aceptar', onClick: close }}
        secondaryAction={{ label: 'Cancelar', onClick: close }}
      >
        <button>Acción interna</button>
      </AltheaOverlay>
    </>
  );
}

describe('AltheaOverlay — accesibilidad', () => {
  it('enfoca el diálogo, no cierra desde dentro ni desde un portal y devuelve el foco', () => {
    render(<Harness portal />);
    const trigger = screen.getByRole('button', { name: 'Abrir overlay' });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Overlay de prueba' });
    expect(document.activeElement).toBe(dialog);

    fireEvent.click(screen.getByRole('button', { name: 'Acción interna' }));
    expect(dialog).toBeInTheDocument();

    const portalBtn = screen.getByRole('button', { name: 'Portal anidado' });
    fireEvent.mouseDown(portalBtn);
    fireEvent.click(portalBtn);
    expect(dialog).toBeInTheDocument();

    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    expect(screen.queryByRole('dialog', { name: 'Overlay de prueba' })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });

  it('Escape cierra el overlay, pero no si hay un portal anidado abierto', () => {
    const { unmount } = render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Abrir overlay' });
    trigger.focus();
    fireEvent.click(trigger);
    expect(screen.getByRole('dialog', { name: 'Overlay de prueba' })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Overlay de prueba' })).not.toBeInTheDocument();
    unmount();

    render(<Harness portal />);
    const trigger2 = screen.getByRole('button', { name: 'Abrir overlay' });
    trigger2.focus();
    fireEvent.click(trigger2);
    expect(screen.getByRole('dialog', { name: 'Overlay de prueba' })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: 'Overlay de prueba' })).toBeInTheDocument();

    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    expect(screen.queryByRole('dialog', { name: 'Overlay de prueba' })).not.toBeInTheDocument();
  });

  it('atrapa Tab y Shift+Tab dentro del diálogo', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir overlay' }));
    const dialog = screen.getByRole('dialog', { name: 'Overlay de prueba' });
    const first = screen.getByRole('button', { name: 'Cerrar' });
    const last = screen.getByRole('button', { name: 'Cancelar' });

    last.focus();
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(document.activeElement).toBe(first);

    first.focus();
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);

    dialog.focus();
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it('no acumula listeners al abrir y cerrar varias veces', () => {
    const onClose = vi.fn();
    function CountHarness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Abrir repetido</button>
          <AltheaOverlay
            open={open}
            onClose={() => {
              onClose();
              setOpen(false);
            }}
            title="Overlay repetido"
          />
        </>
      );
    }

    render(<CountHarness />);
    for (let i = 0; i < 3; i++) {
      fireEvent.click(screen.getByRole('button', { name: 'Abrir repetido' }));
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('dialog', { name: 'Overlay repetido' })).not.toBeInTheDocument();
    }
    expect(onClose).toHaveBeenCalledTimes(3);
  });
});
