import {
  recipeDiaryEntryId,
  saveWeeklyPlan,
  type WeeklyPlan,
} from '@/services/nutrition/weeklyRecipes';
import { db } from '@/services/storage/db';
import { addDiaryEntry } from '@/services/storage/diaryStore';
import { addDaysToKey, todayKey, weekStartKey } from '@/utils/dates';
import '@testing-library/jest-dom';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Nutricion from './Nutricion';

const renderPage = () =>
  render(
    <MemoryRouter>
      <Nutricion />
    </MemoryRouter>
  );

const SLOT_LABELS = ['Desayuno', 'Snack (media mañana)', 'Almuerzo', 'Merienda', 'Cena'];

describe('Nutrición — recetario semanal integrado', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map(t => t.clear()));
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('crea un recetario local desde el formulario precargado y registra consumo con el checkbox', async () => {
    const user = userEvent.setup();
    await addDiaryEntry({
      id: 'previa-recetario',
      date: todayKey(),
      name: 'Comida previa',
      mealType: 'Almuerzo',
      servingLabel: 'plato',
      amount: 1,
      unit: 'plato',
      macros: { calories: 321, proteins: 21, carbs: 31, fats: 11 },
      addedAt: new Date().toISOString(),
    });
    renderPage();
    const card = await screen.findByTestId('weekly-recipes-card');

    await user.click(within(card).getByRole('button', { name: /Crear recetario semanal/i }));
    const dialog = await screen.findByRole('dialog', { name: 'Crear recetario semanal' });
    expect(within(dialog).getByLabelText('Calorías diarias (kcal)')).toHaveValue('2200');
    expect(within(dialog).getByLabelText('Proteínas diarias (g)')).toHaveValue('150');

    const calories = within(dialog).getByLabelText('Calorías diarias (kcal)');
    await user.clear(calories);
    await user.type(calories, '2000');
    await user.selectOptions(within(dialog).getByLabelText('Tipo de comida'), 'fria');
    await user.type(
      within(dialog).getByLabelText('Restricciones alimentarias y alergias'),
      'sin gluten'
    );
    await user.click(within(dialog).getByRole('button', { name: /Generar recetario/i }));

    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Crear recetario semanal' })
      ).not.toBeInTheDocument()
    );
    expect(await screen.findByTestId('weekly-recipes-dropdown')).toBeInTheDocument();
    // La lista de supermercado no se muestra dentro de la tarjeta: solo en el PDF.
    expect(within(card).queryByText(/Lista de supermercado/i)).not.toBeInTheDocument();

    const weekStart = weekStartKey(todayKey());
    const saved = await db.recipeConfig.get(`weeklyPlan:${weekStart}`);
    const plan = saved?.value as WeeklyPlan;
    expect(plan).toBeTruthy();
    expect(plan.source).toBe('local');
    expect(plan.goals.calories).toBe(2000);
    expect(plan.preferences.temperature).toBe('fria');
    expect(plan.preferences.restrictions).toBe('sin gluten');
    expect(plan.recipes.length).toBeGreaterThanOrEqual(3);
    expect(plan.recipes.every(r => r.temperature === 'fria')).toBe(true);

    // Desplegable semanal: nombres de todas las recetas.
    await user.click(
      within(card).getByText(new RegExp(`Recetas de la semana \\(${plan.recipes.length}\\)`))
    );
    const rows = within(card).getAllByTestId(/^recipe-row-/);
    expect(rows).toHaveLength(plan.recipes.length);
    expect(rows.map(r => r.textContent).join(' ')).toContain(plan.recipes[0].title);

    // Seleccionar una receta abre el modal con preparación, macros e ingredientes.
    await user.click(rows[0]);
    const recipeDialog = await screen.findByRole('dialog', { name: plan.recipes[0].title });
    expect(within(recipeDialog).getByTestId('recipe-macros')).toBeInTheDocument();
    expect(within(recipeDialog).getByText('Ingredientes (aproximados)')).toBeInTheDocument();
    expect(within(recipeDialog).getByText('Preparación')).toBeInTheDocument();

    // Único checkbox sin texto al pie del modal.
    const checkboxes = within(recipeDialog).getAllByRole('checkbox');
    expect(checkboxes).toHaveLength(1);
    const consumption = checkboxes[0];
    expect((consumption.parentElement?.textContent ?? '').trim()).toBe('');
    expect(consumption).not.toBeChecked();

    await user.click(consumption);
    const expectedId = recipeDiaryEntryId(plan.recipes[0].id, todayKey());
    await waitFor(async () => {
      const entry = await db.nutritionDiary.get(expectedId);
      expect(entry).toBeTruthy();
      expect(entry!.recipeId).toBe(plan.recipes[0].id);
      expect(entry!.date).toBe(todayKey());
      expect(SLOT_LABELS).toContain(entry!.mealType);
    });
    await waitFor(() => expect(consumption).toBeChecked());

    await user.click(consumption);
    await waitFor(async () => expect(await db.nutritionDiary.get(expectedId)).toBeUndefined());
    // El registro previo y el recetario siguen intactos (cero pérdida de datos).
    expect(await db.nutritionDiary.get('previa-recetario')).toBeTruthy();
    expect((await db.recipeConfig.get(`weeklyPlan:${weekStart}`))?.value).toEqual(plan);
  }, 40000);

  it('los "Cumplí" son calculados del diario y no editables manualmente', async () => {
    await addDiaryEntry({
      id: 'cumple-hoy',
      date: todayKey(),
      name: 'Comida completa',
      mealType: 'Almuerzo',
      servingLabel: 'plato',
      amount: 1,
      unit: 'plato',
      macros: { calories: 2200, proteins: 150, carbs: 250, fats: 70 },
      addedAt: new Date().toISOString(),
    });
    renderPage();
    const card = await screen.findByTestId('weekly-recipes-card');

    const todayCheck = await within(card).findByTestId(`cumpli-${todayKey()}`);
    await waitFor(() => {
      expect(todayCheck).toBeChecked();
      expect(todayCheck).toBeDisabled();
      expect(todayCheck).toHaveAttribute('data-compliance', 'cumplido');
    });

    const weekDays = Array.from({ length: 7 }, (_, i) => addDaysToKey(weekStartKey(todayKey()), i));
    const otherDay = weekDays.find(d => d !== todayKey())!;
    const otherCheck = within(card).getByTestId(`cumpli-${otherDay}`);
    expect(otherCheck).not.toBeChecked();
    expect(otherCheck).toBeDisabled();
    expect(otherCheck).toHaveAttribute('data-compliance', 'sin_registro');

    // Cuadrícula fija de 7 días (sin carrusel ni fechas por día) y sin resumen semanal duplicado.
    const grid = within(card).getByTestId('weekly-compliance-grid');
    expect(grid.querySelector('.grid-cols-7')).not.toBeNull();
    expect(within(card).getAllByTestId(/^cumpli-/)).toHaveLength(7);
    expect(within(card).queryByTestId('weekly-compliance')).not.toBeInTheDocument();
    expect(grid.textContent).not.toMatch(/\d{2}\/\d{2}/);
  }, 30000);

  it('"Cargar otra comida" guarda una comida estimada con macros y franja horaria', async () => {
    const user = userEvent.setup();
    renderPage();
    const card = await screen.findByTestId('weekly-recipes-card');

    await user.click(within(card).getByRole('button', { name: /Cargar otra comida/i }));
    const dialog = await screen.findByRole('dialog', { name: 'Cargar otra comida' });
    await user.type(within(dialog).getByLabelText('Qué vas a comer'), '100 g de pollo');
    await user.click(within(dialog).getByRole('button', { name: /Interpretar/i }));
    const save = await within(dialog).findByTestId('dish-save');
    await user.click(save);

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Cargar otra comida' })).not.toBeInTheDocument()
    );
    const entries = await db.nutritionDiary.toArray();
    expect(entries).toHaveLength(1);
    const entry = entries[0];
    expect(entry.estimated).toBe(true);
    expect(entry.date).toBe(todayKey());
    expect(SLOT_LABELS).toContain(entry.mealType);
    expect(entry.macros.proteins).toBeGreaterThan(20);
    expect(entry.macros.calories).toBeGreaterThan(100);
    expect(within(card).getByTestId('weekly-recipes-notice').textContent).toMatch(/estimada/i);
    // La estimación queda marcada en el diario que lee el calendario.
    expect(entry.estimated).toBe(true);
  }, 40000);

  it('acepta objetivos enteros o decimales y separador de miles al generar el recetario', async () => {
    const user = userEvent.setup();
    renderPage();
    const card = await screen.findByTestId('weekly-recipes-card');
    await user.click(within(card).getByRole('button', { name: /Crear recetario semanal/i }));
    const dialog = await screen.findByRole('dialog', { name: 'Crear recetario semanal' });

    const calories = within(dialog).getByLabelText('Calorías diarias (kcal)');
    expect(calories).toHaveAttribute('type', 'text');
    await user.clear(calories);
    await user.type(calories, '1.823,5');
    const protein = within(dialog).getByLabelText('Proteínas diarias (g)');
    await user.clear(protein);
    await user.type(protein, '162,5');
    await user.click(within(dialog).getByRole('button', { name: /Generar recetario/i }));

    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Crear recetario semanal' })
      ).not.toBeInTheDocument()
    );
    const saved = await db.recipeConfig.get(`weeklyPlan:${weekStartKey(todayKey())}`);
    const plan = saved?.value as WeeklyPlan;
    expect(plan).toBeTruthy();
    expect(plan.goals.calories).toBe(1823.5);
    expect(plan.goals.protein).toBe(162.5);
  }, 40000);

  it('el PDF semanal incluye recetas, proporciones, totales y lista de supermercado al final', async () => {
    const user = userEvent.setup();
    const weekStart = weekStartKey(todayKey());
    const plan: WeeklyPlan = {
      weekStart,
      createdAt: new Date().toISOString(),
      goals: { calories: 2000, protein: 150, carbs: 220, fat: 70 },
      preferences: { restrictions: '', likes: '', temperature: 'mixta' },
      recipes: [
        {
          id: 'pdf-receta-1',
          title: 'Pollo con arroz',
          temperature: 'caliente',
          calories: 600,
          protein: 45,
          carbs: 60,
          fat: 20,
          ingredients: [
            { name: 'Pechuga de pollo', grams: 180 },
            { name: 'Arroz', grams: 80 },
          ],
          steps: ['Cocinar el arroz', 'Cocinar el pollo'],
        },
      ],
      source: 'local',
    };
    await saveWeeklyPlan(plan);
    const printDoc = document.implementation.createHTMLDocument('print');
    const print = vi.fn();
    const fakeWin = {
      document: printDoc,
      focus: vi.fn(),
      print,
    } as unknown as Window;
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(fakeWin);

    renderPage();
    await screen.findByTestId('weekly-recipes-dropdown');
    await user.click(screen.getByRole('button', { name: /Descargar recetario semanal como PDF/i }));

    expect(openSpy).toHaveBeenCalled();
    expect(print).toHaveBeenCalled();
    const text = printDoc.body.textContent ?? '';
    expect(text).toContain('Recetario semanal');
    expect(text).toContain('Pollo con arroz');
    expect(text).toContain('Proporción de macros');
    expect(text).toContain('Total diario');
    expect(text).toContain('Total semanal');
    expect(text).toContain('Lista de supermercado (cantidades aproximadas)');
    expect(text).toContain('Pechuga de pollo: ~180 g');
    expect(text).toContain('Arroz: ~80 g');
    const headings = Array.from(printDoc.body.querySelectorAll('h2')).map(h => h.textContent);
    expect(headings[headings.length - 1]).toBe('Lista de supermercado (cantidades aproximadas)');
  }, 40000);
});
