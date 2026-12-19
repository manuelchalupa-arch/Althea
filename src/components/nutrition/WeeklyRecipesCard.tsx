import { AltheaBadge, AltheaButton, AltheaCard } from '@/components/althea';
import { DishComposer, type DishSavePayload } from '@/components/nutrition/DishComposer';
import AltheaOverlay from '@/components/overlay/AltheaOverlay';
import SemanticIcon from '@/components/ui/SemanticIcon';
import type { MacroGoals } from '@/services/nutrition/macroService';
import { currentLocalTime, mealSlotForTime } from '@/services/nutrition/mealSlots';
import {
  buildFreeMealDiaryEntry,
  buildRecipeDiaryEntry,
  buildShoppingList,
  buildWeekSummary,
  generateWeeklyPlan,
  loadWeeklyPlan,
  macroPercentages,
  parseGoalNumber,
  recipeDiaryEntryId,
  temperatureLabel,
  type DayCompliance,
  type DayMacros,
  type RecipeTemperature,
  type WeeklyPlan,
  type WeeklyRecipe,
} from '@/services/nutrition/weeklyRecipes';
import { db } from '@/services/storage/db';
import { addDiaryEntry, removeDiaryEntry, type DiaryEntry } from '@/services/storage/diaryStore';
import { addDaysToKey, weekStartKey } from '@/utils/dates';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';

// Recetario semanal: pool de recetas sin días fijos, consumo por receta,
// cumplimiento derivado del diario (nunca un tilde manual) y comidas libres
// estimadas. Todo se guarda en Dexie (aditivo) y se refleja en el calendario.

interface WeeklyRecipesCardProps {
  goals: MacroGoals;
  goalsPersonalized: boolean;
  activeDate: string;
  profileRestrictions: string;
  onDiaryChanged: () => void;
}

function shortDate(key: string): string {
  const [, m, d] = key.split('-');
  return `${d}/${m}`;
}

function fullDate(key: string): string {
  const [y, m, d] = key.split('-');
  return `${d}/${m}/${y}`;
}

function complianceLabel(c: DayCompliance): string {
  if (c === 'cumplido') {
    return 'Cumplido';
  }
  if (c === 'parcial') {
    return 'Parcial';
  }
  return 'Sin registro';
}

const sectionTitleClass =
  'font-label-caps text-[11px] font-semibold uppercase tracking-[0.08em] text-on-surface-variant';
const labelClass =
  'mb-1.5 block font-label-caps text-[11px] font-semibold uppercase tracking-[0.08em] text-on-surface-variant';
const fieldClass =
  'w-full min-w-0 rounded-xl border border-outline-variant bg-surface px-3.5 py-2.5 text-base text-on-surface outline-none transition-colors placeholder:text-on-surface-variant/60 focus:border-primary focus:ring-2 focus:ring-primary/20';

function GoalField({
  id,
  label,
  unit,
  ariaLabel,
  value,
  onChange,
}: {
  id: string;
  label: string;
  unit: string;
  ariaLabel: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label htmlFor={id} className="block min-w-0">
      <span className={labelClass}>{label}</span>
      <span className="relative block">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          onChange={e => onChange(e.target.value)}
          aria-label={ariaLabel}
          className={`${fieldClass} min-h-[48px] pr-12 font-semibold tabular-nums`}
        />
        <span className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center font-label-caps text-[11px] font-medium text-on-surface-variant">
          {unit}
        </span>
      </span>
    </label>
  );
}

interface PlanFormInput {
  goals: MacroGoals;
  restrictions: string;
  likes: string;
  temperature: RecipeTemperature;
}

function PlanFormModal({
  initialGoals,
  initialRestrictions,
  initialLikes,
  initialTemperature,
  busy,
  error,
  onSubmit,
  onClose,
}: {
  initialGoals: MacroGoals;
  initialRestrictions: string;
  initialLikes: string;
  initialTemperature: RecipeTemperature;
  busy: boolean;
  error: string | null;
  onSubmit: (input: PlanFormInput) => void;
  onClose: () => void;
}) {
  const [calories, setCalories] = useState(String(initialGoals.calories ?? ''));
  const [protein, setProtein] = useState(String(initialGoals.protein ?? ''));
  const [carbs, setCarbs] = useState(String(initialGoals.carbs ?? ''));
  const [fat, setFat] = useState(String(initialGoals.fat ?? ''));
  const [restrictions, setRestrictions] = useState(initialRestrictions);
  const [likes, setLikes] = useState(initialLikes);
  const [temperature, setTemperature] = useState<RecipeTemperature>(initialTemperature);
  const [localError, setLocalError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const values = [calories, protein, carbs, fat].map(parseGoalNumber);
    if (values.some(v => !Number.isFinite(v) || v <= 0)) {
      setLocalError(
        'Ingresá valores numéricos mayores a 0 (enteros o decimales, por ejemplo 1.822 o 1822,5).'
      );
      return;
    }
    setLocalError(null);
    onSubmit({
      goals: {
        calories: values[0],
        protein: values[1],
        carbs: values[2],
        fat: values[3],
      },
      restrictions: restrictions.trim(),
      likes: likes.trim(),
      temperature,
    });
  };

  return (
    <AltheaOverlay
      open
      title="Crear recetario semanal"
      description="La IA arma un pool de recetas para la semana según tu objetivo. Sin días fijos: vos elegís cuándo comer cada una. Si la IA no está disponible, se genera un plan local."
      onClose={onClose}
    >
      <form onSubmit={submit} className="space-y-4" data-testid="weekly-plan-form">
        <section className="rounded-2xl border border-outline-variant/60 bg-surface-container-low/70 p-3">
          <div className="mb-2.5 flex items-baseline justify-between gap-2">
            <h3 className={sectionTitleClass}>Objetivo diario</h3>
            <span className="text-[11px] text-on-surface-variant">Precargado · editable</span>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <GoalField
              id="plan-calories"
              label="Calorías diarias"
              unit="kcal"
              ariaLabel="Calorías diarias (kcal)"
              value={calories}
              onChange={setCalories}
            />
            <GoalField
              id="plan-protein"
              label="Proteínas diarias"
              unit="g"
              ariaLabel="Proteínas diarias (g)"
              value={protein}
              onChange={setProtein}
            />
            <GoalField
              id="plan-carbs"
              label="Carbohidratos diarios"
              unit="g"
              ariaLabel="Carbohidratos diarios (g)"
              value={carbs}
              onChange={setCarbs}
            />
            <GoalField
              id="plan-fat"
              label="Grasas diarias"
              unit="g"
              ariaLabel="Grasas diarias (g)"
              value={fat}
              onChange={setFat}
            />
          </div>
        </section>

        <div className="space-y-3">
          <label htmlFor="plan-restrictions" className="block">
            <span className={labelClass}>Restricciones alimentarias y alergias</span>
            <textarea
              id="plan-restrictions"
              value={restrictions}
              onChange={e => setRestrictions(e.target.value)}
              rows={2}
              placeholder="celiaquía, sin lactosa, vegano, alergia a frutos secos…"
              className={`${fieldClass} min-h-[72px] resize-none leading-snug`}
              aria-label="Restricciones alimentarias y alergias"
            />
          </label>
          <label htmlFor="plan-likes" className="block">
            <span className={labelClass}>Gustos y preferencias</span>
            <textarea
              id="plan-likes"
              value={likes}
              onChange={e => setLikes(e.target.value)}
              rows={2}
              placeholder="me gusta el pollo, comidas rápidas, sin picante…"
              className={`${fieldClass} min-h-[72px] resize-none leading-snug`}
              aria-label="Gustos y preferencias"
            />
          </label>
        </div>

        <label htmlFor="plan-temperature" className="block">
          <span className={labelClass}>Tipo de comida</span>
          <span className="relative block">
            <select
              id="plan-temperature"
              value={temperature}
              onChange={e => setTemperature(e.target.value as RecipeTemperature)}
              className={`${fieldClass} min-h-[48px] cursor-pointer appearance-none pr-10 font-medium`}
              aria-label="Tipo de comida"
            >
              <option value="mixta">Mixta (fría y caliente)</option>
              <option value="fria">Fría</option>
              <option value="caliente">Caliente</option>
            </select>
            <span className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-on-surface-variant">
              <SemanticIcon name="expand_more" size={18} className="text-[18px]" />
            </span>
          </span>
        </label>

        {(localError || error) && (
          <p
            role="alert"
            className="rounded-xl border border-error/30 bg-error/10 px-3.5 py-2.5 text-sm leading-snug text-error"
          >
            {localError || error}
          </p>
        )}

        <div className="grid grid-cols-2 gap-2 pt-1">
          <AltheaButton
            variant="secondary"
            size="lg"
            fullWidth
            onClick={onClose}
            type="button"
            className="min-h-[48px]"
          >
            Cancelar
          </AltheaButton>
          <AltheaButton
            variant="primary"
            size="lg"
            fullWidth
            type="submit"
            icon="auto_awesome"
            loading={busy}
            disabled={busy}
            className="min-h-[48px]"
          >
            Generar recetario
          </AltheaButton>
        </div>
      </form>
    </AltheaOverlay>
  );
}

function RecipeModal({
  recipe,
  dateLabel,
  slotLabel,
  consumed,
  busy,
  error,
  onToggle,
  onClose,
}: {
  recipe: WeeklyRecipe;
  dateLabel: string;
  slotLabel: string;
  consumed: boolean;
  busy: boolean;
  error: string | null;
  onToggle: (checked: boolean) => void;
  onClose: () => void;
}) {
  const pct = macroPercentages({ protein: recipe.protein, carbs: recipe.carbs, fat: recipe.fat });
  const macros = [
    { label: 'Calorías', value: `${Math.round(recipe.calories)}`, unit: 'kcal' },
    { label: 'Proteínas', value: `${Math.round(recipe.protein)}`, unit: 'g' },
    { label: 'Carbohidratos', value: `${Math.round(recipe.carbs)}`, unit: 'g' },
    { label: 'Grasas', value: `${Math.round(recipe.fat)}`, unit: 'g' },
  ];
  const macroSegments = [
    { label: 'Proteínas', short: 'P', value: pct.protein, color: 'var(--althea-protein)' },
    { label: 'Carbohidratos', short: 'C', value: pct.carbs, color: 'var(--althea-carb)' },
    { label: 'Grasas', short: 'G', value: pct.fat, color: 'var(--althea-fat)' },
  ];
  return (
    <AltheaOverlay open title={recipe.title} onClose={onClose}>
      <div data-testid="recipe-detail" className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <AltheaBadge variant="secondary" size="sm">
            {temperatureLabel(recipe.temperature)}
          </AltheaBadge>
          <span className="text-xs text-on-surface-variant">Porción aproximada</span>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="recipe-macros">
          {macros.map(m => (
            <div
              key={m.label}
              className="rounded-xl border border-outline-variant/60 bg-surface-container-low px-2 py-2.5 text-center"
            >
              <div className="font-mono text-[17px] font-bold leading-none text-on-surface tabular-nums">
                {m.value}
                <span className="ml-0.5 font-body-sm text-[10px] font-normal text-on-surface-variant">
                  {m.unit}
                </span>
              </div>
              <div className="mt-1.5 font-label-caps text-[10px] font-semibold uppercase tracking-wider text-on-surface-variant">
                {m.label}
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span className={sectionTitleClass}>Proporción de macros</span>
            <div className="flex items-center gap-3 text-xs font-medium text-on-surface">
              {macroSegments.map(seg => (
                <span key={seg.short} className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: seg.color }} />
                  {seg.short} {seg.value}%
                </span>
              ))}
            </div>
          </div>
          <div
            className="flex h-2 w-full overflow-hidden rounded-full bg-surface-container"
            role="img"
            aria-label={`Proporción de macros: proteínas ${pct.protein}%, carbohidratos ${pct.carbs}%, grasas ${pct.fat}%`}
          >
            {macroSegments.map(seg => (
              <span
                key={seg.short}
                className="h-full"
                style={{ width: `${seg.value}%`, backgroundColor: seg.color }}
              />
            ))}
          </div>
        </div>

        <section aria-label="Ingredientes">
          <h3 className={`${sectionTitleClass} mb-2`}>Ingredientes (aproximados)</h3>
          {recipe.ingredients.length > 0 ? (
            <ul className="divide-y divide-outline-variant/50 overflow-hidden rounded-xl border border-outline-variant/60 bg-surface-container-low/60">
              {recipe.ingredients.map((ing, i) => (
                <li
                  key={`${ing.name}-${i}`}
                  className="flex items-baseline justify-between gap-3 px-3.5 py-2.5"
                >
                  <span className="min-w-0 text-sm leading-snug text-on-surface">{ing.name}</span>
                  <span className="shrink-0 font-mono text-xs tabular-nums text-on-surface-variant">
                    ~{Math.round(ing.grams)} g
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-on-surface-variant">Sin ingredientes detallados.</p>
          )}
        </section>

        <section aria-label="Preparación">
          <h3 className={`${sectionTitleClass} mb-2`}>Preparación</h3>
          {recipe.steps.length > 0 ? (
            <ol className="space-y-2">
              {recipe.steps.map((step, i) => (
                <li key={i} className="flex gap-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/10 font-mono text-[10px] font-bold text-primary">
                    {i + 1}
                  </span>
                  <span className="min-w-0 text-sm leading-relaxed text-on-surface">{step}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-on-surface-variant">Sin pasos detallados.</p>
          )}
        </section>

        <div className="flex items-center justify-between gap-3 rounded-2xl border border-primary/25 bg-primary/5 p-3">
          <div className="min-w-0">
            <p className="font-label-caps text-[11px] font-semibold uppercase tracking-[0.08em] text-primary">
              Registrar consumo
            </p>
            <p className="mt-0.5 text-xs text-on-surface-variant">
              Fecha y franja horaria automáticas.
            </p>
            <p className="mt-1 text-sm font-medium text-on-surface">
              {slotLabel} · {dateLabel}
            </p>
          </div>
          <label
            className={`flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-primary/30 bg-surface shadow-sm ${
              busy ? 'opacity-60' : ''
            }`}
          >
            <input
              type="checkbox"
              checked={consumed}
              disabled={busy}
              onChange={e => onToggle(e.target.checked)}
              aria-label={`Registrar consumo de ${recipe.title}`}
              className="h-5 w-5 cursor-pointer accent-primary disabled:cursor-wait"
            />
          </label>
        </div>
        {error && (
          <p
            role="alert"
            className="rounded-xl border border-error/30 bg-error/10 px-3.5 py-2.5 text-sm leading-snug text-error"
          >
            {error}
          </p>
        )}
      </div>
    </AltheaOverlay>
  );
}

function printWeeklyRecipes({
  weekStart,
  weekEnd,
  plan,
  goals,
  weekSummary,
  shoppingList,
}: {
  weekStart: string;
  weekEnd: string;
  plan: WeeklyPlan | null;
  goals: MacroGoals;
  weekSummary: ReturnType<typeof buildWeekSummary>;
  shoppingList: ReturnType<typeof buildShoppingList>;
}) {
  const win = window.open('', '_blank', 'width=900,height=1000');
  if (!win) {
    return;
  }
  const doc = win.document;
  doc.title = 'Recetario semanal';
  const style = doc.createElement('style');
  style.textContent = `
    body { font-family: system-ui, sans-serif; color: #111; padding: 24px; line-height: 1.4; }
    h1 { font-size: 20px; margin: 0 0 4px; }
    h2 { font-size: 15px; margin: 20px 0 6px; border-bottom: 1px solid #ccc; padding-bottom: 2px; }
    h3 { font-size: 13px; margin: 12px 0 2px; }
    p, li, td, th { font-size: 11px; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; }
    th, td { border: 1px solid #bbb; padding: 4px 6px; text-align: left; vertical-align: top; }
    th { background: #f1f1f1; }
    .muted { color: #555; font-size: 10px; }
    .recipe { break-inside: avoid; margin-bottom: 10px; }
    ul, ol { margin: 2px 0 4px; padding-left: 18px; }
  `;
  doc.head.appendChild(style);

  const make = (tag: string, text?: string) => {
    const node = doc.createElement(tag);
    if (text !== undefined) {
      node.textContent = text;
    }
    return node;
  };

  doc.body.appendChild(
    make('h1', `Recetario semanal · ${fullDate(weekStart)} al ${fullDate(weekEnd)}`)
  );
  doc.body.appendChild(
    make(
      'p',
      `Objetivo diario: ${goals.calories} kcal · P ${goals.protein} g · C ${goals.carbs} g · G ${goals.fat} g`
    )
  );
  doc.body.appendChild(
    make(
      'p',
      `Objetivo semanal: ${goals.calories * 7} kcal · P ${goals.protein * 7} g · C ${goals.carbs * 7} g · G ${goals.fat * 7} g`
    )
  );

  // Recetas + proporciones de macros por comida
  const recipes = plan?.recipes ?? [];
  doc.body.appendChild(make('h2', `Recetas de la semana (${recipes.length})`));
  if (recipes.length === 0) {
    doc.body.appendChild(make('p', 'Sin recetas cargadas esta semana.'));
  } else {
    recipes.forEach(recipe => {
      const block = make('div');
      block.className = 'recipe';
      block.appendChild(make('h3', recipe.title));
      const pct = macroPercentages({
        protein: recipe.protein,
        carbs: recipe.carbs,
        fat: recipe.fat,
      });
      block.appendChild(
        make(
          'p',
          `${temperatureLabel(recipe.temperature)} · ${Math.round(recipe.calories)} kcal · P ${Math.round(recipe.protein)} g · C ${Math.round(recipe.carbs)} g · G ${Math.round(recipe.fat)} g`
        )
      );
      block.appendChild(
        make('p', `Proporción de macros: P ${pct.protein}% · C ${pct.carbs}% · G ${pct.fat}%`)
      );
      if (recipe.ingredients.length > 0) {
        const ingTitle = make('p', 'Ingredientes (cantidades aproximadas):');
        ingTitle.className = 'muted';
        block.appendChild(ingTitle);
        const ul = make('ul');
        recipe.ingredients.forEach(ing =>
          ul.appendChild(make('li', `${ing.name}: ~${Math.round(ing.grams)} g`))
        );
        block.appendChild(ul);
      }
      if (recipe.steps.length > 0) {
        const stepTitle = make('p', 'Preparación:');
        stepTitle.className = 'muted';
        block.appendChild(stepTitle);
        const ol = make('ol');
        recipe.steps.forEach(step => ol.appendChild(make('li', step)));
        block.appendChild(ol);
      }
      doc.body.appendChild(block);
    });
  }

  // Total diario (por día de la semana)
  doc.body.appendChild(make('h2', 'Total diario'));
  const table = make('table');
  const thead = make('thead');
  const headRow = make('tr');
  ['Día', 'Estado', 'Consumido', 'Objetivo diario'].forEach(h =>
    headRow.appendChild(make('th', h))
  );
  thead.appendChild(headRow);
  table.appendChild(thead);
  const tbody = make('tbody');
  weekSummary.forEach(day => {
    const tr = make('tr');
    tr.appendChild(make('td', `${day.name} ${shortDate(day.date)}`));
    tr.appendChild(make('td', complianceLabel(day.compliance)));
    tr.appendChild(
      make(
        'td',
        day.hasEntries
          ? `${Math.round(day.totals.calories)} kcal · P ${Math.round(day.totals.protein)} g · C ${Math.round(day.totals.carbs)} g · G ${Math.round(day.totals.fat)} g`
          : 'Sin registro'
      )
    );
    tr.appendChild(
      make(
        'td',
        `${goals.calories} kcal · P ${goals.protein} g · C ${goals.carbs} g · G ${goals.fat} g`
      )
    );
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  doc.body.appendChild(table);

  // Total semanal
  const weekTotals = weekSummary.reduce<DayMacros>(
    (acc, d) => ({
      calories: acc.calories + d.totals.calories,
      protein: acc.protein + d.totals.protein,
      carbs: acc.carbs + d.totals.carbs,
      fat: acc.fat + d.totals.fat,
    }),
    { calories: 0, protein: 0, carbs: 0, fat: 0 }
  );
  const daysCumplidos = weekSummary.filter(d => d.compliance === 'cumplido').length;
  doc.body.appendChild(make('h2', 'Total semanal'));
  doc.body.appendChild(
    make('p', `Días cumplidos: ${daysCumplidos}/7 · Cumplí ${daysCumplidos} de 7 días`)
  );
  doc.body.appendChild(
    make(
      'p',
      `Consumido: ${Math.round(weekTotals.calories)} / ${goals.calories * 7} kcal · P ${Math.round(weekTotals.protein)} / ${goals.protein * 7} g · C ${Math.round(weekTotals.carbs)} / ${goals.carbs * 7} g · G ${Math.round(weekTotals.fat)} / ${goals.fat * 7} g`
    )
  );

  // Lista de supermercado al final, con cantidades aproximadas aclaradas
  doc.body.appendChild(make('h2', 'Lista de supermercado (cantidades aproximadas)'));
  const note = make(
    'p',
    'Las cantidades son aproximadas: se calculan sumando los ingredientes de todas las recetas de la semana.'
  );
  note.className = 'muted';
  doc.body.appendChild(note);
  if (shoppingList.length === 0) {
    doc.body.appendChild(make('p', 'Sin ingredientes para comprar esta semana.'));
  } else {
    const shop = make('ul');
    shoppingList.forEach(item => shop.appendChild(make('li', `${item.name}: ~${item.grams} g`)));
    doc.body.appendChild(shop);
  }

  win.focus();
  win.print();
}

export default function WeeklyRecipesCard({
  goals,
  goalsPersonalized,
  activeDate,
  profileRestrictions,
  onDiaryChanged,
}: WeeklyRecipesCardProps) {
  const weekStart = useMemo(() => weekStartKey(activeDate), [activeDate]);
  const weekEnd = useMemo(() => addDaysToKey(weekStart, 6), [weekStart]);
  const [plan, setPlan] = useState<WeeklyPlan | null>(null);
  const [weekEntries, setWeekEntries] = useState<DiaryEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    const [savedPlan, entries] = await Promise.all([
      loadWeeklyPlan(weekStart),
      db.nutritionDiary
        .where('date')
        .between(weekStart, weekEnd, true, true)
        .toArray()
        .catch(() => [] as DiaryEntry[]),
    ]);
    setPlan(savedPlan);
    setWeekEntries(entries as DiaryEntry[]);
    setLoading(false);
  }, [weekStart, weekEnd]);

  useEffect(() => {
    void reload();
  }, [reload, activeDate]);

  const [planFormOpen, setPlanFormOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [selectedRecipeId, setSelectedRecipeId] = useState<string | null>(null);
  const [recipeBusy, setRecipeBusy] = useState(false);
  const [recipeError, setRecipeError] = useState<string | null>(null);

  const [freeOpen, setFreeOpen] = useState(false);
  const [freeBusy, setFreeBusy] = useState(false);
  const [freeError, setFreeError] = useState<string | null>(null);

  const weekSummary = useMemo(
    () => buildWeekSummary(weekStart, weekEntries, goals),
    [weekStart, weekEntries, goals]
  );
  const shoppingList = useMemo(() => buildShoppingList(plan?.recipes ?? []), [plan]);
  const consumedRecipeIds = useMemo(
    () =>
      new Set(
        weekEntries.filter(e => e.date === activeDate && e.recipeId).map(e => e.recipeId as string)
      ),
    [weekEntries, activeDate]
  );
  const selectedRecipe = plan?.recipes.find(r => r.id === selectedRecipeId) ?? null;
  const slotPreview = mealSlotForTime(currentLocalTime());

  const handleGenerate = async (input: PlanFormInput) => {
    setGenerating(true);
    setGenError(null);
    try {
      const saved = await generateWeeklyPlan({
        weekStart,
        goals: input.goals,
        preferences: {
          restrictions: input.restrictions,
          likes: input.likes,
          temperature: input.temperature,
        },
      });
      setPlan(saved);
      setPlanFormOpen(false);
      setNotice(
        saved.source === 'ia'
          ? `Recetario generado con IA: ${saved.recipes.length} recetas para la semana.`
          : `Recetario generado en modo local (IA no disponible o sin sesión): ${saved.recipes.length} recetas.`
      );
    } catch (e) {
      setGenError(e instanceof Error ? e.message : 'No se pudo generar el recetario.');
    } finally {
      setGenerating(false);
    }
  };

  const handleToggleRecipe = async (recipe: WeeklyRecipe, checked: boolean) => {
    setRecipeBusy(true);
    setRecipeError(null);
    try {
      if (checked) {
        const entry = buildRecipeDiaryEntry(recipe, activeDate);
        await addDiaryEntry(entry);
        setNotice(`Consumo registrado: ${recipe.title} · ${entry.mealType}`);
      } else {
        await removeDiaryEntry(recipeDiaryEntryId(recipe.id, activeDate));
        setNotice(`Consumo quitado: ${recipe.title}`);
      }
      await reload();
      onDiaryChanged();
    } catch (e) {
      setRecipeError(e instanceof Error ? e.message : 'No se pudo guardar el consumo.');
    } finally {
      setRecipeBusy(false);
    }
  };

  const handleSaveFreeMeal = async (payload: DishSavePayload) => {
    setFreeBusy(true);
    setFreeError(null);
    try {
      const entry = buildFreeMealDiaryEntry({
        name: payload.name || payload.mealLabel,
        date: activeDate,
        macros: {
          calories: payload.totals.calories,
          proteins: payload.totals.proteins,
          carbs: payload.totals.carbs,
          fats: payload.totals.fats,
        },
        ingredients: payload.ingredients.map(ing => ({
          foodId: ing.foodId,
          label: ing.label,
          grams: ing.grams,
          calories: ing.macros.calories,
          proteins: ing.macros.proteins,
          carbs: ing.macros.carbs,
          fats: ing.macros.fats,
        })),
      });
      await addDiaryEntry(entry);
      await reload();
      onDiaryChanged();
      setFreeOpen(false);
      setNotice(
        `Comida estimada registrada · ${entry.mealType} · ${Math.round(entry.macros.calories)} kcal (aproximado)`
      );
    } catch (e) {
      setFreeError(e instanceof Error ? e.message : 'No se pudo guardar la comida.');
    } finally {
      setFreeBusy(false);
    }
  };

  const openPlanForm = () => {
    setGenError(null);
    setPlanFormOpen(true);
  };

  const openRecipe = (recipe: WeeklyRecipe) => {
    setRecipeError(null);
    setSelectedRecipeId(recipe.id);
  };

  const openFreeMeal = () => {
    setFreeError(null);
    setFreeOpen(true);
  };

  return (
    <AltheaCard level={2} className="weekly-recipes-card domain-nutrition overflow-hidden">
      <div className="space-y-3" data-testid="weekly-recipes-card">
        {/* Botón de creación: arriba de "Semana del…" */}
        <div className="flex flex-wrap items-center gap-2">
          <AltheaButton
            type="button"
            variant="primary"
            size="sm"
            icon="auto_awesome"
            onClick={openPlanForm}
            data-testid="open-plan-form"
            className="min-h-[44px]"
          >
            Crear recetario semanal
          </AltheaButton>
          {plan && (
            <AltheaBadge variant={plan.source === 'ia' ? 'primary' : 'secondary'} size="xs">
              {plan.source === 'ia' ? 'IA' : 'Plan local'} · {plan.recipes.length} recetas
            </AltheaBadge>
          )}
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-label-caps text-[9px] uppercase text-on-surface-variant tracking-wider">
              Semana del
            </span>
            <span className="font-body-sm font-medium" id="week-start-date">
              {fullDate(weekStart)}
            </span>
            <span className="font-body-sm text-[10px] text-on-surface-variant">al</span>
            <span className="font-body-sm font-medium" id="week-end-date">
              {fullDate(weekEnd)}
            </span>
          </div>
          {plan && (
            <span className="text-[10px] text-on-surface-variant">
              Objetivo: {plan.goals.calories} kcal · P {plan.goals.protein} g · C {plan.goals.carbs}{' '}
              g · G {plan.goals.fat} g{!goalsPersonalized ? ' (referencia)' : ''}
            </span>
          )}
        </div>

        {/* Desplegable semanal con los nombres de las recetas */}
        {plan && plan.recipes.length > 0 && (
          <details
            className="rounded-xl border border-outline-variant/40 bg-surface-container-low"
            data-testid="weekly-recipes-dropdown"
          >
            <summary className="cursor-pointer px-3 py-2 font-label-caps text-[10px] uppercase tracking-wider text-on-surface-variant select-none min-h-[44px] flex items-center">
              Recetas de la semana ({plan.recipes.length})
            </summary>
            <ul className="px-2 pb-2 space-y-1">
              {plan.recipes.map(recipe => {
                const eaten = consumedRecipeIds.has(recipe.id);
                return (
                  <li key={recipe.id}>
                    <button
                      type="button"
                      onClick={() => openRecipe(recipe)}
                      className="w-full text-left px-2 py-2 min-h-[44px] rounded-lg border border-outline-variant/30 bg-surface-container hover:border-primary/40 flex items-center justify-between gap-2"
                      data-testid={`recipe-row-${recipe.id}`}
                    >
                      <span className="min-w-0">
                        <span className="block text-sm text-on-surface truncate">
                          {recipe.title}
                        </span>
                        <span className="block text-[10px] text-on-surface-variant">
                          {temperatureLabel(recipe.temperature)} · {Math.round(recipe.calories)}{' '}
                          kcal · {Math.round(recipe.protein)} g proteína
                        </span>
                      </span>
                      <span className="flex items-center gap-1 shrink-0">
                        {eaten && (
                          <span className="font-label-caps text-[9px] uppercase text-primary">
                            Consumida
                          </span>
                        )}
                        <SemanticIcon
                          name="chevron_right"
                          size={18}
                          className="text-[18px] text-on-surface-variant"
                        />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </details>
        )}
        {!loading && (!plan || plan.recipes.length === 0) && (
          <p className="text-[11px] text-on-surface-variant">
            Todavía no hay recetas para esta semana. Creá el recetario con el botón de arriba.
          </p>
        )}

        {notice && (
          <p role="status" className="text-[11px] text-primary" data-testid="weekly-recipes-notice">
            {notice}
          </p>
        )}

        {/* Cumplimiento: cuadrícula fija de 7 días, derivada del diario (no manual).
            Sin fechas ni kcal por día: la fecha/hora las resuelve el calendario y
            el consumo de hoy se muestra una sola vez en su sección. */}
        <div className="space-y-1.5" data-testid="weekly-compliance-grid">
          <p className="font-label-caps text-[9px] uppercase tracking-wider text-on-surface-variant">
            Cumplimiento de la semana
          </p>
          <div className="grid grid-cols-7 gap-1">
            {weekSummary.map(day => {
              const checked = day.compliance === 'cumplido';
              const tone =
                day.compliance === 'cumplido'
                  ? 'border-primary/50 bg-primary/10'
                  : day.compliance === 'parcial'
                    ? 'border-secondary/40 bg-secondary/10'
                    : 'border-outline-variant/30 bg-surface-container';
              return (
                <div
                  key={day.date}
                  className={`rounded-xl border ${tone} px-0.5 py-2 flex flex-col items-center gap-1`}
                  title={`${day.name}: ${complianceLabel(day.compliance)}`}
                  data-testid={`week-day-${day.date}`}
                >
                  <span className="font-label-caps text-[8px] uppercase text-on-surface-variant">
                    {day.name}
                  </span>
                  <input
                    type="checkbox"
                    className="w-4 h-4 rounded border border-outline-variant/40 accent-primary"
                    id={`check-day-${day.date}`}
                    checked={checked}
                    disabled
                    readOnly
                    aria-label={`Cumplí ${day.name}: ${complianceLabel(day.compliance)}`}
                    data-testid={`cumpli-${day.date}`}
                    data-compliance={day.compliance}
                  />
                  <span
                    className={`font-label-caps text-[7px] uppercase leading-none ${
                      checked
                        ? 'text-primary'
                        : day.compliance === 'parcial'
                          ? 'text-secondary'
                          : 'text-on-surface-variant/60'
                    }`}
                  >
                    {checked ? 'Sí' : day.compliance === 'parcial' ? 'Parcial' : '—'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Acciones: PDF debajo de la semana (incluye la lista de supermercado) y comida libre */}
        <div className="flex flex-col sm:flex-row gap-2">
          <AltheaButton
            type="button"
            id="download-pdf-btn"
            variant="secondary"
            size="sm"
            icon="picture_as_pdf"
            aria-label="Descargar recetario semanal como PDF"
            onClick={() =>
              printWeeklyRecipes({ weekStart, weekEnd, plan, goals, weekSummary, shoppingList })
            }
            className="min-h-[44px]"
          >
            PDF Semanal
          </AltheaButton>
          <AltheaButton
            type="button"
            variant="secondary"
            size="sm"
            icon="add"
            onClick={openFreeMeal}
            data-testid="open-free-meal"
            className="min-h-[44px]"
          >
            Cargar otra comida
          </AltheaButton>
        </div>

        <p className="text-[10px] text-on-surface-variant">
          La fecha y la franja horaria se asignan solas al registrar; todo queda guardado en el
          Calendario.
        </p>
      </div>

      {planFormOpen && (
        <PlanFormModal
          initialGoals={goals}
          initialRestrictions={profileRestrictions}
          initialLikes=""
          initialTemperature="mixta"
          busy={generating}
          error={genError}
          onSubmit={handleGenerate}
          onClose={() => setPlanFormOpen(false)}
        />
      )}

      {selectedRecipe && (
        <RecipeModal
          recipe={selectedRecipe}
          dateLabel={fullDate(activeDate)}
          slotLabel={slotPreview.label}
          consumed={consumedRecipeIds.has(selectedRecipe.id)}
          busy={recipeBusy}
          error={recipeError}
          onToggle={checked => void handleToggleRecipe(selectedRecipe, checked)}
          onClose={() => setSelectedRecipeId(null)}
        />
      )}

      {freeOpen && (
        <AltheaOverlay
          open
          title="Cargar otra comida"
          description="Comida fuera del recetario (familia, snack, salida…). Describila de forma aproximada y obtené los macros estimados; queda marcada como estimación."
          onClose={() => setFreeOpen(false)}
        >
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-full border border-outline-variant bg-surface-container px-3 py-1 text-xs font-medium text-on-surface-variant">
              {fullDate(activeDate)} · {mealSlotForTime(currentLocalTime()).label}
            </span>
          </div>
          <DishComposer
            onSave={payload => void handleSaveFreeMeal(payload)}
            onCancel={() => setFreeOpen(false)}
            saving={freeBusy}
          />
          {freeError && (
            <p
              role="alert"
              className="mt-3 rounded-xl border border-error/30 bg-error/10 px-3.5 py-2.5 text-sm leading-snug text-error"
            >
              {freeError}
            </p>
          )}
        </AltheaOverlay>
      )}
    </AltheaCard>
  );
}
