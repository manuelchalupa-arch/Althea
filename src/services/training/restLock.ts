/**
 * Bloqueo de navegación + acciones mientras el descanso está activo.
 * Entrenar publica `restLocked`; AppNav / router lo respetan. Sin persistir
 * nada; sólo evento en memoria.
 */
export const REST_LOCK_CHANGE_EVENT = 'restLockedChange';

let restLocked = false;

export function isRestLocked(): boolean {
  return restLocked;
}

export function setRestLocked(value: boolean): void {
  if (restLocked === value) {
    return;
  }
  restLocked = value;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(REST_LOCK_CHANGE_EVENT));
  }
}
