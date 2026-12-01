import { describe, it, expect } from 'vitest'
import { buildMacroSuggestions, MACRO_SUGGESTION_COLORS } from './nutritionEngine'

const goals = { protein: 150, carbs: 250, fat: 70 }

describe('buildMacroSuggestions — una sugerencia por macro', () => {
  it('devuelve exactamente proteínas, carbohidratos y grasas', () => {
    const out = buildMacroSuggestions({ goals, totals: { protein: 100, carbs: 250, fat: 70 }, hour: 12, tick: 0 })!
    expect(out.map(s => s.key)).toEqual(['protein', 'carbs', 'fat'])
    expect(out).toHaveLength(3)
  })

  it('usa los colores de los segmentos del gráfico de macros', () => {
    const out = buildMacroSuggestions({ goals, totals: { protein: 0, carbs: 0, fat: 0 }, hour: 12, tick: 0 })!
    expect(out.find(s => s.key === 'protein')!.color).toBe(MACRO_SUGGESTION_COLORS.protein)
    expect(out.find(s => s.key === 'carbs')!.color).toBe(MACRO_SUGGESTION_COLORS.carbs)
    expect(out.find(s => s.key === 'fat')!.color).toBe(MACRO_SUGGESTION_COLORS.fat)
    expect(MACRO_SUGGESTION_COLORS.carbs).toBe('var(--althea-primary)')
  })

  it('muestra solo el alimento, sin justificar la franja horaria', () => {
    const out = buildMacroSuggestions({ goals, totals: { protein: 0, carbs: 0, fat: 0 }, hour: 8, tick: 0 })!
    for (const s of out) {
      expect(s.detail.length).toBeGreaterThan(0)
      expect(s.detail).not.toMatch(/merienda|almuerzo|cena|desayuno|ideal|recomend/i)
      expect(s.detail).not.toMatch(/Faltan \d+ g/i)
    }
  })

  it('cambia la sugerencia al hacer refresh (tick) dentro de la misma franja', () => {
    const a = buildMacroSuggestions({ goals, totals: { protein: 0, carbs: 0, fat: 0 }, hour: 13, tick: 0 })!
    const b = buildMacroSuggestions({ goals, totals: { protein: 0, carbs: 0, fat: 0 }, hour: 13, tick: 1 })!
    expect(a.map(s => s.detail)).not.toEqual(b.map(s => s.detail))
  })

  it('la hora determina la franja internamente (mañana vs noche)', () => {
    const morning = buildMacroSuggestions({ goals, totals: { protein: 0, carbs: 0, fat: 0 }, hour: 8, tick: 0 })!
    const night = buildMacroSuggestions({ goals, totals: { protein: 0, carbs: 0, fat: 0 }, hour: 21, tick: 0 })!
    expect(morning.map(s => s.detail)).not.toEqual(night.map(s => s.detail))
  })

  it('sin metas personalizadas no inventa sugerencias', () => {
    expect(buildMacroSuggestions({ goals: null, totals: { protein: 0, carbs: 0, fat: 0 } })).toBeNull()
  })
})
