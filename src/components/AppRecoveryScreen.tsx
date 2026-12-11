import SemanticIcon from '@/components/ui/SemanticIcon';

// P0-E — pantalla completa de recuperación. No permite acceder al entrenamiento
// como si la cuenta estuviera vacía. Sin datos sensibles.
export type AppRecoveryState =
  | 'checking-auth'
  | 'restoring'
  | 'ready'
  | 'offline-with-local-data'
  | 'recovery-required'
  | 'unauthenticated';

export function AppRecoveryScreen({
  state,
  online,
  message,
  onRetry,
}: {
  state: AppRecoveryState;
  online: boolean;
  message?: string;
  onRetry?: () => void;
}) {
  const checking = state === 'checking-auth';
  const restoring = state === 'restoring';
  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-background p-6"
      role={checking ? 'status' : 'alertdialog'}
      aria-modal={checking ? undefined : true}
      aria-labelledby="recovery-title"
    >
      <div className="w-full max-w-sm rounded-2xl border border-outline-variant bg-surface-container p-6 space-y-4 text-center">
        <SemanticIcon name="sync" size={28} className="text-secondary" ariaHidden />
        <h1 id="recovery-title" className="font-headline-lg text-xl font-semibold text-on-surface">
          {checking
            ? 'Conectando…'
            : restoring
              ? 'Recuperando tus datos'
              : 'No pudimos recuperar tu información'}
        </h1>
        <p className="text-sm text-on-surface-variant">
          {checking
            ? 'Verificando tu sesión y la conexión con Firebase.'
            : restoring
              ? 'Estamos restaurando tu cuenta desde Firebase. No se ha perdido información.'
              : 'La recuperación no terminó. No se ha borrado nada. Revisá la conexión y reintentá.'}
        </p>
        <p className="text-xs text-on-surface-variant opacity-70">
          {online ? 'Conexión activa.' : 'Sin conexión.'}
          {message ? ` ${message}` : ''}
        </p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            disabled={restoring}
            className="btn-primary min-h-[48px] w-full disabled:opacity-50"
          >
            {restoring ? 'Restaurando…' : 'Reintentar'}
          </button>
        )}
      </div>
    </div>
  );
}
