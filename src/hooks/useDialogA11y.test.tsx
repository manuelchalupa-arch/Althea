import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { useDialogA11y } from './useDialogA11y';

function Dialog({ onClose }: { onClose: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useDialogA11y<HTMLDivElement>(open, () => {
    onClose();
    setOpen(false);
  });
  return (
    <>
      <button onClick={() => setOpen(true)}>Abrir</button>
      {open && (
        <div ref={ref} role="dialog" aria-label="Prueba" tabIndex={-1}>
          <button>Cerrar</button>
        </div>
      )}
    </>
  );
}

describe('useDialogA11y', () => {
  it('no acumula listeners al abrir y cerrar varias veces', () => {
    const onClose = vi.fn();
    render(<Dialog onClose={onClose} />);

    for (let i = 0; i < 3; i++) {
      fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('dialog', { name: 'Prueba' })).not.toBeInTheDocument();
    }
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('deja de escuchar al desmontar', () => {
    const onClose = vi.fn();
    const { unmount } = render(<Dialog onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));
    unmount();
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(document.body);

    expect(onClose).not.toHaveBeenCalled();
  });
});
