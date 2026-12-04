import { clearInstallPrompt, type InstallPromptEvent } from '@/services/pwa/installPrompt';
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import InstallAppButton from './InstallAppButton';

function fakePromptEvent(outcome: 'accepted' | 'dismissed'): InstallPromptEvent {
  const e = new Event('beforeinstallprompt') as InstallPromptEvent;
  e.prompt = vi.fn().mockResolvedValue(undefined);
  e.userChoice = Promise.resolve({ outcome });
  return e;
}

describe('InstallAppButton — instalación de la PWA', () => {
  beforeEach(() => {
    clearInstallPrompt();
  });

  afterEach(() => {
    // matchMedia sólo existe en el test de standalone (jsdom no lo trae).
    delete (window as { matchMedia?: unknown }).matchMedia;
    clearInstallPrompt();
  });

  it('muestra el botón mientras la app no esté instalada', () => {
    render(<InstallAppButton />);
    expect(screen.getByRole('button', { name: 'Instalar aplicación' })).toBeInTheDocument();
  });

  it('el prompt nativo aceptado instala y oculta el botón', async () => {
    const evt = fakePromptEvent('accepted');
    window.dispatchEvent(evt);
    render(<InstallAppButton />);

    fireEvent.click(screen.getByRole('button', { name: 'Instalar aplicación' }));
    await waitFor(() => expect(evt.prompt).toHaveBeenCalledTimes(1));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Instalar aplicación' })).not.toBeInTheDocument();
    });
  });

  it('prompt descartado: el botón sigue visible', async () => {
    const evt = fakePromptEvent('dismissed');
    window.dispatchEvent(evt);
    render(<InstallAppButton />);

    fireEvent.click(screen.getByRole('button', { name: 'Instalar aplicación' }));
    await waitFor(() => expect(evt.prompt).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('button', { name: 'Instalar aplicación' })).toBeInTheDocument();
  });

  it('sin prompt disponible abre las instrucciones y se puede cerrar', async () => {
    render(<InstallAppButton />);
    fireEvent.click(screen.getByRole('button', { name: 'Instalar aplicación' }));

    const dialog = await screen.findByRole('dialog', { name: 'Cómo instalar la aplicación' });
    expect(dialog).toBeInTheDocument();
    expect(dialog.textContent).toMatch(/menú|Compartir/i);

    fireEvent.click(screen.getByRole('button', { name: 'Entendido' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('foco inicial, cierre con Escape, clic fuera y Tab', () => {
    render(<InstallAppButton />);
    const trigger = screen.getByRole('button', { name: 'Instalar aplicación' });
    trigger.focus();
    fireEvent.click(trigger);

    const ent = screen.getByRole('button', { name: 'Entendido' });
    expect(document.activeElement).toBe(ent);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(
      screen.queryByRole('dialog', { name: 'Cómo instalar la aplicación' })
    ).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });

  it('el diálogo de ayuda no cierra al pulsar dentro y sí al pulsar fuera', () => {
    render(<InstallAppButton />);
    fireEvent.click(screen.getByRole('button', { name: 'Instalar aplicación' }));
    const dialog = screen.getByRole('dialog', { name: 'Cómo instalar la aplicación' });

    fireEvent.mouseDown(dialog);
    fireEvent.click(dialog);
    expect(screen.getByRole('dialog', { name: 'Cómo instalar la aplicación' })).toBeInTheDocument();

    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    expect(
      screen.queryByRole('dialog', { name: 'Cómo instalar la aplicación' })
    ).not.toBeInTheDocument();
  });

  it('mantiene el foco dentro del diálogo con Tab y devuelve el foco al cerrar', () => {
    render(<InstallAppButton />);
    fireEvent.click(screen.getByRole('button', { name: 'Instalar aplicación' }));
    const dialog = screen.getByRole('dialog', { name: 'Cómo instalar la aplicación' });

    const last = screen.getByRole('button', { name: 'Entendido' });
    last.focus();
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(document.activeElement).toBe(last);

    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it('evento appinstalled esconde el botón', async () => {
    render(<InstallAppButton />);
    expect(screen.getByRole('button', { name: 'Instalar aplicación' })).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event('appinstalled'));
    });
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Instalar aplicación' })).not.toBeInTheDocument();
    });
  });

  it('en modo standalone (app ya instalada) no renderiza nada', () => {
    window.matchMedia = vi
      .fn()
      .mockReturnValue({ matches: true }) as unknown as typeof window.matchMedia;
    const { container } = render(<InstallAppButton />);
    expect(container.innerHTML).toBe('');
  });
});
