import { pad2 } from '@/utils/dates';

// Franja horaria automática de una comida. El usuario nunca elige la comida:
// se deduce de la hora local del registro. Rangos acordados:
//   05:00–10:00 Desayuno · 10:00–12:00 Snack (media mañana) · 12:00–15:30 Almuerzo
//   15:30–19:30 Merienda · 19:30–05:00 Cena

export type MealSlotKey = 'desayuno' | 'snack_manana' | 'almuerzo' | 'merienda' | 'cena';

export interface MealSlot {
  key: MealSlotKey;
  label: string;
}

const DESAYUNO: MealSlot = { key: 'desayuno', label: 'Desayuno' };
const SNACK_MANANA: MealSlot = { key: 'snack_manana', label: 'Snack (media mañana)' };
const ALMUERZO: MealSlot = { key: 'almuerzo', label: 'Almuerzo' };
const MERIENDA: MealSlot = { key: 'merienda', label: 'Merienda' };
const CENA: MealSlot = { key: 'cena', label: 'Cena' };

/** Hora local actual en formato HH:MM. */
export function currentLocalTime(now: Date = new Date()): string {
  return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
}

function parseMinutes(time: string): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(time.trim());
  if (!m) {
    return null;
  }
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) {
    return null;
  }
  return h * 60 + min;
}

/** Devuelve la comida que corresponde a una hora "HH:MM" (o minutos del día). */
export function mealSlotForTime(time: string | Date): MealSlot {
  let minutes: number | null;
  if (time instanceof Date) {
    minutes = time.getHours() * 60 + time.getMinutes();
  } else {
    minutes = parseMinutes(time);
  }
  if (minutes === null) {
    // Hora inválida o ausente en un registro heredado: cena como caso general.
    return CENA;
  }
  if (minutes >= 5 * 60 && minutes < 10 * 60) {
    return DESAYUNO;
  }
  if (minutes >= 10 * 60 && minutes < 12 * 60) {
    return SNACK_MANANA;
  }
  if (minutes >= 12 * 60 && minutes < 15 * 60 + 30) {
    return ALMUERZO;
  }
  if (minutes >= 15 * 60 + 30 && minutes < 19 * 60 + 30) {
    return MERIENDA;
  }
  return CENA;
}
