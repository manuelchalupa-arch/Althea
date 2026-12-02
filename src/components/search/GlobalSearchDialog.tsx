import AltheaOverlay from '@/components/overlay/AltheaOverlay';
import { searchFoodsLocal } from '@/services/nutrition/foodSearch';
import { db } from '@/services/storage/db';
import { addDiaryEntry, nowLocalTime } from '@/services/storage/diaryStore';
import { todayKey } from '@/utils/dates';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

type SearchKind = 'exercise' | 'food' | 'routine';
type SearchItem = {
  id: string;
  name: string;
  detail: string;
  kind: SearchKind;
  label?: string;
  unit?: string;
  per100?: {
    calories: number;
    proteins: number;
    carbs: number;
    fats: number;
  };
  standardGrams?: number;
};
type SearchResults = Record<SearchKind, SearchItem[]>;

const EMPTY_RESULTS: SearchResults = { exercise: [], food: [], routine: [] };
const KIND_LABEL: Record<SearchKind, string> = {
  exercise: 'Ejercicio',
  food: 'Alimento',
  routine: 'Rutina',
};

export default function GlobalSearchDialog({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResults>(EMPTY_RESULTS);
  const [foodRecords, setFoodRecords] = useState<SearchItem[]>([]);
  const [foodToLog, setFoodToLog] = useState<SearchItem | null>(null);
  const [foodAmount, setFoodAmount] = useState('100');
  const [foodSaving, setFoodSaving] = useState(false);
  const [foodError, setFoodError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const total = results.exercise.length + results.food.length + results.routine.length;
  const term = query.trim();
  const navigate = useNavigate();

  const close = () => {
    setQuery('');
    setResults(EMPTY_RESULTS);
    setFoodRecords([]);
    setFoodToLog(null);
    setFoodError(null);
    setLoading(false);
    onClose();
  };

  useEffect(() => {
    setFoodToLog(null);
    setFoodError(null);
    if (term.length < 2) {
      setResults(EMPTY_RESULTS);
      setFoodRecords([]);
      setLoading(false);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      void (async () => {
        setLoading(true);
        try {
          const [baseExercises, customExercises, sharedExercises, foods] = await Promise.all([
            db.exercises.toArray().catch(() => []),
            db.customExercises.toArray().catch(() => []),
            db.sharedExercises.toArray().catch(() => []),
            searchFoodsLocal(term, 6).catch(() => []),
          ]);
          const seen = new Set<string>();
          const exercises = [...baseExercises, ...customExercises, ...sharedExercises]
            .filter((exercise: any) => {
              if (!exercise?.id || seen.has(String(exercise.id))) {
                return false;
              }
              seen.add(String(exercise.id));
              return true;
            })
            .slice(0, 6)
            .map((exercise: any) => ({
              id: String(exercise.id),
              name: String(exercise.name || 'Ejercicio'),
              detail:
                [exercise.muscle, exercise.equipment].filter(Boolean).join(' · ') ||
                'Biblioteca de ejercicios',
              kind: 'exercise' as const,
            }));
          const foodItems = foods.slice(0, 6).map(food => ({
            id: food.id,
            name: food.label,
            detail: `${food.source === 'recipe' ? 'Receta' : 'Por 100 g'} · ${Math.round(food.per100.calories)} kcal · ${Math.round(food.per100.proteins)} g proteína`,
            kind: 'food' as const,
            per100: food.per100,
          }));
          if (active) {
            setResults({ exercise: exercises, food: foodItems, routine: [] });
            setFoodRecords(foods as SearchItem[]);
          }
        } catch {
          if (active) {
            setResults(EMPTY_RESULTS);
          }
        } finally {
          if (active) {
            setLoading(false);
          }
        }
      })();
      return () => {
        active = false;
        window.clearTimeout(timer);
      };
    }, 180);
  }, [term]);

  const sections = useMemo(
    () => [
      { kind: 'exercise' as const, title: 'Ejercicios', items: results.exercise },
      { kind: 'food' as const, title: 'Alimentos', items: results.food },
      { kind: 'routine' as const, title: 'Rutinas', items: results.routine },
    ],
    [results]
  );

  const openResult = (item: SearchItem) => {
    onClose();
    if (item.kind === 'exercise') {
      window.location.href = `/biblioteca?buscar=${encodeURIComponent(term)}`;
    }
  };

  const registerFood = async () => {
    if (!foodToLog) {
      return;
    }
    const amount = Number(foodAmount.replace(',', '.'));
    if (!Number.isFinite(amount) || amount <= 0 || amount > 10000) {
      setFoodError('Ingresá una cantidad entre 1 y 10.000 g/ml.');
      return;
    }
    setFoodSaving(true);
    setFoodError(null);
    try {
      const date = todayKey();
      const factor = amount / 100;
      const macros = {
        calories: (foodToLog.per100?.calories ?? 0) * factor,
        proteins: (foodToLog.per100?.proteins ?? 0) * factor,
        carbs: (foodToLog.per100?.carbs ?? 0) * factor,
        fats: (foodToLog.per100?.fats ?? 0) * factor,
      };
      await addDiaryEntry({
        id: `global-food-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        date,
        name: foodToLog.label ?? 'Alimento',
        mealType: 'Comida',
        servingLabel: `${amount} ${foodToLog.unit ?? 'g'}`,
        amount,
        unit: foodToLog.unit ?? 'g',
        time: nowLocalTime(),
        addedAt: todayKey(),
        macros,
      });
      navigate('/nutricion', { state: { globalSearchAddedFood: foodToLog.label } });
      close();
    } catch (error) {
      setFoodError(error instanceof Error ? error.message : 'No se pudo registrar el alimento.');
    } finally {
      setFoodSaving(false);
    }
  };

  return (
    <AltheaOverlay
      open={true}
      onClose={close}
      title="Búsqueda general de Althea"
      description="Buscá en un solo lugar los ejercicios de la biblioteca, alimentos del catálogo y tus rutinas guardadas."
      closeLabel="Cerrar búsqueda"
    >
      <div className="flex flex-col items-start gap-4">
        <div className="w-full">
          <div className="relative">
            <input
              type="search"
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="Ejercicio, alimento o rutina..."
              aria-label="Buscar ejercicios, alimentos o rutinas"
              autoFocus
              className="w-full min-h-14 rounded-lg border border-outline-variant bg-surface px-3 text-base text-on-surface placeholder:text-on-surface-variant outline-none"
            />
          </div>
          <div className="p-3 sm:p-4 space-y-4">
            {!term && (
              <p className="text-sm text-on-surface-variant">
                Buscá en un solo lugar los ejercicios de la biblioteca, alimentos del catálogo y tus
                rutinas guardadas.
              </p>
            )}
            {term.length === 1 && (
              <p className="text-sm text-on-surface-variant">Escribí al menos dos caracteres.</p>
            )}
            {loading && (
              <div
                className="flex items-center gap-2 py-5 text-sm text-on-surface-variant"
                role="status"
              >
                <svg viewBox="0 0 24 24" role="presentation">
                  <circle
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    stroke-width="2"
                    fill="none"
                  />
                  <circle
                    cx="12"
                    cy="12"
                    r="4"
                    stroke="currentColor"
                    stroke-width="2"
                    fill="none"
                  />
                </svg>
                Buscando en tus catálogos…
              </div>
            )}
            {!loading && term.length >= 2 && total === 0 && (
              <p className="py-5 text-center text-sm text-on-surface-variant">
                No se encontraron coincidencias locales para «{term}».
              </p>
            )}
            {foodToLog && (
              <section
                className="rounded-xl border border-outline-variant bg-surface-container p-3 sm:p-4 space-y-3"
                aria-label="Registrar alimento en nutrición"
              >
                <div className="min-w-0">
                  <p className="text-xs uppercase tracking-wide text-on-surface-variant">
                    Registrar en Nutrición
                  </p>
                  <h2 className="text-base font-semibold text-on-surface break-words">
                    {foodToLog.name}
                  </h2>
                  <p className="text-xs text-on-surface-variant">
                    Por 100 {foodToLog.unit ?? 'g'}: ${Math.round(foodToLog.per100?.calories ?? 0)}{' '}
                    kcal · P ${Math.round(foodToLog.per100?.proteins ?? 0)} g · C $
                    {Math.round(foodToLog.per100?.carbs ?? 0)} g · G $
                    {Math.round(foodToLog.per100?.fats ?? 0)} g
                  </p>
                </div>
                <label className="block text-sm text-on-surface" htmlFor="global-food-amount">
                  Cantidad ({foodToLog.unit})
                </label>
                <input
                  id="global-food-amount"
                  type="number"
                  min="1"
                  max="10000"
                  step="1"
                  value={foodAmount}
                  onChange={event => setFoodAmount(event.target.value)}
                  className="w-full min-h-12 rounded-lg border border-outline-variant bg-surface px-3 text-base text-on-surface"
                />
                {foodError && (
                  <p role="alert" className="text-sm text-error">
                    {foodError}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setFoodToLog(null)}
                    className="min-h-11 rounded-lg border border-outline-variant px-4 text-sm text-on-surface"
                  >
                    Volver a resultados
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void registerFood();
                    }}
                    disabled={foodSaving}
                    className="min-h-11 flex-1 rounded-lg bg-primary px-4 text-sm font-semibold text-on-primary disabled:opacity-50"
                  >
                    {foodSaving ? 'Registrando…' : 'Registrar alimento'}
                  </button>
                </div>
              </section>
            )}
            {!loading &&
              !foodToLog &&
              sections.map(
                section =>
                  section.items.length > 0 && (
                    <section key={section.kind} aria-label={section.title}>
                      <div className="flex items-center gap-2 mb-2">
                        <svg viewBox="0 0 24 24" role="presentation">
                          <path
                            fill="currentColor"
                            d="M18.7 13.7L15.1 10.3 12 15.8 8.6 10.3 5.1 13.7M12 3L2 12h3v9L12 21l9-3v-9H12V3zm-6 9 6 6L18 12L12 6l-6 6zm6-6v6h2V6h-2z"
                          />
                        </svg>
                        <h2 className="text-sm font-semibold text-on-surface">{section.title}</h2>
                        <span className="text-xs text-on-surface-variant">
                          {section.items.length}
                        </span>
                      </div>
                      <div className="space-y-1">
                        {section.items.map(item => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              if (item.kind === 'food') {
                                const food = foodRecords.find(result => result.id === item.id);
                                if (food) {
                                  setFoodToLog(food);
                                  setFoodAmount(String(food.standardGrams || 100));
                                  setFoodError(null);
                                }
                              } else {
                                openResult(item);
                              }
                            }}
                            className="w-full min-h-12 flex items-center gap-3 rounded-xl border border-transparent px-3 py-2 text-left hover:bg-surface-container hover:border-outline-variant/50 focus-visible:outline-2 focus-visible:outline-primary"
                          >
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm font-medium text-on-surface truncate">
                                {item.name}
                              </span>
                              <span className="block text-xs text-on-surface-variant truncate">
                                {item.detail}
                              </span>
                            </span>
                            <span className="text-xs text-primary shrink-0">
                              {KIND_LABEL[item.kind]}
                            </span>
                            <svg viewBox="0 0 24 24" role="presentation">
                              <path
                                fill="currentColor"
                                d="M18.7 13.7L15.1 10.3 12 15.8 8.6 10.3 5.1 13.7M12 3L2 12h3v9L12 21l9-3v-9H12V3zm-6 9 6 6L18 12L12 6l-6 6zm6-6v6h2V6h-2z"
                              />
                            </svg>
                          </button>
                        ))}
                      </div>
                    </section>
                  )
              )}
            <footer className="border-t border-outline-variant/50 px-3 py-2 text-[11px] text-on-surface-variant sm:px-4">
              Resultados locales · funciona sin conexión · Esc para cerrar
            </footer>
          </div>
        </div>
      </div>
    </AltheaOverlay>
  );
}
