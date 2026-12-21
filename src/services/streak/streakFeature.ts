/**
 * Interruptor de emergencia de la racha v2. Encendido por defecto; con
 * `VITE_FEATURE_STREAK_V2=0` la app vuelve al cálculo y la UI anteriores sin
 * tocar los datos guardados.
 */
export function isStreakV2Enabled(): boolean {
  return import.meta.env.VITE_FEATURE_STREAK_V2 !== '0';
}
