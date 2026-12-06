import SemanticIcon from '@/components/ui/SemanticIcon';
import type { LogoutSyncResult } from '@/services/sync/protectedLogout';

// Prioridad 0-D — modal de pantalla completa que oculta el fondo.
// NO existe opción de cerrar sesión ignorando cambios pendientes.
// Ofrece reintentar la sincronización o cancelar el cierre.
export function LogoutSyncBlockedModal({
  result,
  busy,
  onRetry,
  onCancel,
}: {
  result: LogoutSyncResult;
  busy: boolean;
  onRetry: () => void;
  onCancel: () => void;
}) {
  const detail =
    result.reason === 'offline'
      ? 'Sin conexión. Conectate a internet para verificar que Firebase tenga todos tus datos.'
      : `No se pudo verificar la sincronización (pendientes: ${result.pending}` +
        (result.failedOps ? `, con error: ${result.failedOps}` : '') +
        (result.uploadFailed ? `, subida fallida: ${result.uploadFailed}` : '') +
        (result.downloadFailed ? `, bajada fallida: ${result.downloadFailed}` : '') +
        ').';

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="logout-block-title"
    >
      <div className="relative bg-surface-container border border-error/50 rounded-2xl w-full max-w-sm p-6 space-y-4 shadow-2xl">
        <div className="flex flex-col items-center gap-2 text-center">
          <SemanticIcon name="sync" size={28} className="text-error" ariaHidden />
          <h3
            id="logout-block-title"
            className="font-headline-lg text-lg font-semibold text-on-surface"
          >
            Tus datos todavía no están protegidos en Firebase
          </h3>
        </div>
        <p className="text-sm text-on-surface-variant text-center">
          No se puede cerrar sesión hasta verificar que se subieron todos los cambios pendientes.
          {result.message ? ` ${result.message}` : ''}
        </p>
        <p className="text-xs text-error text-center">{detail}</p>
        <p className="text-xs text-on-surface-variant text-center opacity-70">
          Tus datos locales se conservan. Reintentá o cancelá; no se cerrará la sesión ignorando
          cambios pendientes.
        </p>
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={onRetry}
            disabled={busy}
            className="btn-primary min-h-[48px] flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <SemanticIcon name="sync" size={16} ariaHidden />
            {busy ? 'Sincronizando…' : 'Reintentar sincronización'}
          </button>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="btn-secondary min-h-[48px] disabled:opacity-50"
          >
            Cancelar · permanecer en mi cuenta
          </button>
        </div>
      </div>
    </div>
  );
}
