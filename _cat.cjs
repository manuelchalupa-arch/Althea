// P1 — catálogo: asignar modalidades coherentes + compat. NO toca P0-F. NO borra datos.
// Aditivo sobre src/data/exercises.json; preserva campos originales.
const fs = require('fs');
const path = 'src/data/exercises.json';
const j = JSON.parse(fs.readFileSync(path, 'utf8'));
const list = Array.isArray(j) ? j : (j.exercises || []);

const DURATION_REPS = ['DURATION', 'REPS'];

function modesFor(e) {
  const name = (e.name || '').toLowerCase();
  if (name.includes('plancha') || name.includes('plank') || name === 'plancha abdominal') { return ['DURATION']; }
  if (name === 'press banca' || name === 'press militar' || name.startsWith('press militar')) { return ['WEIGHT_REPS']; }
  if (name === 'burpee' || name.startsWith('burpee') || name.includes('burpee')) { return DURATION_REPS; }
  if (name.includes('jumping') || name.includes('saltos tijera') || name.includes('tijera')) { return DURATION_REPS; }
  // ejercicios que ya tienen peso explícito o equipamiento no-peso-corporal → WEIGHT_REPS por defecto cuando no es claramente tiempo
  if (name.includes('plancha')) { return ['DURATION']; }
  return ['WEIGHT_REPS', 'REPS'].filter(() => true).slice(0, 1); // WEIGHT_REPS por defecto; no inventar
}

for (const e of list) {
  if (!e.measurementModes) {
    e.measurementModes = modesFor(e);
  }
  if (!e.defaultMeasurementMode) {
    e.defaultMeasurementMode = e.measurementModes.length === 1 ? e.measurementModes[0] : (e.measurementModes[0] || 'WEIGHT_REPS');
  }
}

// Jumping Jacks si no existe (saltos tijera; NO confundir con press militar)
if (!list.some(e => (e.name || '').toLowerCase().includes('jumping'))) {
  list.push({
    id: 'ex-jumping-jacks',
    name: 'Jumping Jacks',
    alias: 'Saltos tijera',
    groupMain: 'cardio',
    groupsSecondary: [],
    equipment: 'peso_corporal',
    level: 'principiante',
    pattern: 'cardio',
    description: 'Saltos tijera: abrir y cerrar piernas y brazos alternando.',
    instructions: ['De pie', 'Saltar separando piernas y brazos', 'Saltar volviendo a la posición inicial'],
    variantIds: [], muscles: ['core', 'cuádriceps'], restrictions: [], tags: ['cardio', 'peso_corporal'],
    measurementModes: DURATION_REPS, defaultMeasurementMode: 'REPS',
  });
}

fs.writeFileSync(path, JSON.stringify(j, null, 2));
console.log('ok catalog', list.length);
