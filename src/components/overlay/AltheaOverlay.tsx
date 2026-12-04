import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';

interface OverlayProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  closeLabel?: string;
  primaryAction?: {
    label: string;
    onClick: () => void;
  };
  secondaryAction?: {
    label: string;
    onClick: () => void;
  };
  /** Contenido opcional en el body (formularios, etc.) */
  children?: React.ReactNode;
}

/**
 * Componente overlay global con portal, basado en la identidad visual de UpdateConfirmDialog.
 * Estructura: backdrop (fondo, cierra con clic) > sheet (role=dialog) > panel.
 * El sheet lleva h-[100dvh] para acompañar el viewport dinámico y centrar el panel.
 */
export default function AltheaOverlay({
  open,
  onClose,
  title,
  description,
  closeLabel = 'Cerrar',
  primaryAction,
  secondaryAction,
  children,
}: OverlayProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) {
      return;
    }
    // Bloqueo de scroll de fondo mientras el overlay está abierto
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const previousFocus = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    // No roba el foco si el contenido ya lo tomó (inputs con autoFocus).
    if (dialog && !dialog.contains(document.activeElement)) {
      dialog.focus();
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return;
      }
      // Un picker abierto en portal cierra primero: Escape no debe cerrar ambos.
      if (document.querySelector('[data-portal-layer]')) {
        return;
      }
      onCloseRef.current();
    };
    // Clic completo fuera (down+click). El mousedown solo marca el inicio para
    // no cerrarse con el clic que abrió el overlay ni activar el fondo.
    let downOutside = false;
    const onDocDown = (event: MouseEvent) => {
      const target = event.target as Element | null;
      downOutside = Boolean(target && dialogRef.current && !dialogRef.current.contains(target));
    };
    const onDocClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      const close = downOutside && target;
      downOutside = false;
      if (!close) {
        return;
      }
      if (dialogRef.current?.contains(target)) {
        return;
      }
      // Los pickers viven en un portal fuera del diálogo: no cierran el overlay.
      if (target.closest('[data-portal-layer]')) {
        return;
      }
      onCloseRef.current();
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('click', onDocClick);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('click', onDocClick);
      if (previousFocus && document.contains(previousFocus)) {
        previousFocus.focus();
      }
    };
  }, [open]);

  if (!open) {
    return null;
  }

  const hasActions = Boolean(primaryAction || secondaryAction);

  // Trap de foco: Tab y Shift+Tab ciclan dentro del diálogo (WCAG 2.4.3).
  const trapFocus = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') {
      return;
    }
    const root = dialogRef.current;
    if (!root) {
      return;
    }
    const focusable = root.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
    );
    if (!focusable.length) {
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === root)) {
      event.preventDefault();
      last.focus();
    } else if (
      !event.shiftKey &&
      (document.activeElement === last || document.activeElement === root)
    ) {
      event.preventDefault();
      first.focus();
    }
  };

  return createPortal(
    <div className="althea-overlay h-[100dvh]">
      <div
        className="h-[100dvh] max-h-full w-full flex items-center justify-center min-h-0"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={dialogRef}
        tabIndex={-1}
        onKeyDown={trapFocus}
      >
        <div className="althea-overlay__panel">
          <div className="althea-overlay__header">
            <h2 className="althea-overlay__title">{title}</h2>
            {description && <p className="althea-overlay__description">{description}</p>}
            <button
              type="button"
              className="althea-overlay__close absolute top-2 right-2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg border border-outline-variant bg-surface-container p-1.5 hover:bg-surface-container/50"
              aria-label={closeLabel}
              onClick={onClose}
            >
              <svg viewBox="0 0 24 24" className="w-5 h-5" role="presentation">
                <path
                  fill="currentColor"
                  d="M13.5 2.5l-5.5 5.5 5.5 5.5 1.4-1.4L12 10.7l-3.1-3.1L2.5 2.5z"
                />
              </svg>
            </button>
          </div>
          <div className="althea-overlay__body overflow-y-auto">{children}</div>
          {hasActions && (
            <div className="althea-overlay__actions">
              {primaryAction && (
                <button
                  type="button"
                  className="althea-overlay__action althea-overlay__action--primary"
                  onClick={primaryAction.onClick}
                >
                  {primaryAction.label}
                </button>
              )}
              {secondaryAction && (
                <button
                  type="button"
                  className="althea-overlay__action althea-overlay__action--secondary"
                  onClick={secondaryAction.onClick}
                >
                  {secondaryAction.label}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
