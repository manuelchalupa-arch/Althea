import { getBottleConfigs, getBottleDailySummary } from '@/services/recovery/hydrationBottles';
import { db } from '@/services/storage/db';
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Inicio from './Inicio';

vi.mock('@/services/ai/aiService', () => ({
  aiService: { getChatCompletion: vi.fn().mockResolvedValue({ content: '' }) },
}));

// Inicio es la única vista de hidratación: registro rápido, ml manuales y
// edición de botellas (el editor vivía en Nutrición, que ya no la muestra).

describe('Inicio — hidratación: registro y edición de botellas', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await Promise.all(db.tables.map(t => t.clear()));
    localStorage.clear();
  });

  it('muestra la botella con botones de registro y el editor de configuración', async () => {
    render(
      <MemoryRouter>
        <Inicio />
      </MemoryRouter>
    );

    await waitFor(
      () => {
        expect(screen.getByText(/¡Hola!/)).toBeInTheDocument();
      },
      { timeout: 8000 }
    );

    const svg = await screen.findByTestId('water-bottle-svg', undefined, { timeout: 10000 });
    expect(svg).toBeInTheDocument();

    // Registro rápido: vaso estático + botellas activas.
    expect(screen.getByTestId('water-bottle-actions')).toBeInTheDocument();
    expect(
      await screen.findByTestId('water-bottle-add-static', undefined, { timeout: 10000 })
    ).toBeInTheDocument();

    // La edición de botellas vive en Inicio.
    expect(
      await screen.findByTestId('bottle-config-editor', undefined, { timeout: 10000 })
    ).toBeInTheDocument();
    expect(
      await screen.findByTestId('bottle-config-toggle', undefined, { timeout: 10000 })
    ).toBeInTheDocument();
  }, 40000);

  it('configurar y guardar las botellas persiste en Dexie y activa el acceso rápido', async () => {
    // Estado inicial: solo 2 activas (bottle-3 inactiva por defecto)
    expect((await getBottleConfigs()).filter(c => c.active).length).toBe(2);

    render(
      <MemoryRouter>
        <Inicio />
      </MemoryRouter>
    );

    // El editor carga las configs al montar: si se abre antes de que resuelvan,
    // el panel sale vacío. Se reintenta (cerrar/abrir) hasta tener las 3 filas.
    let chk: HTMLElement | null = null;
    for (let intento = 0; intento < 5 && !chk; intento++) {
      fireEvent.click(screen.getByTestId('bottle-config-toggle'));
      chk = await screen
        .findByRole('checkbox', { name: /Botella 3/ }, { timeout: 3000 })
        .catch(() => null);
      if (!chk) {
        fireEvent.click(screen.getByTestId('bottle-config-toggle'));
      }
    }
    expect(chk).not.toBeNull();
    fireEvent.click(chk!);
    fireEvent.click(await screen.findByTestId('bottle-config-save'));

    await waitFor(
      async () => {
        const cfgs = await getBottleConfigs();
        expect(cfgs.filter(c => c.active).length).toBe(3);
        expect(cfgs.find(c => c.id === 'bottle-3')?.active).toBe(true);
      },
      { timeout: 10000 }
    );

    // La botella activa la tercera en los accesos rápidos
    expect(
      await screen.findByRole('button', { name: /Botella 3/ }, { timeout: 10000 })
    ).toBeInTheDocument();

    // Persistencia real: la config vive en Dexie, no en memoria del componente
    const persisted = await getBottleConfigs();
    expect(persisted).toHaveLength(3);
    expect(persisted.every(c => c.capacityMl > 0)).toBe(true);
  }, 40000);

  it('al reabrir el editor muestra la última configuración guardada', async () => {
    const { saveBottleConfigs } = await import('@/services/recovery/hydrationBottles');
    const cfgs = await getBottleConfigs();
    await saveBottleConfigs(
      cfgs.map((c, i) => (i === 0 ? { ...c, name: 'Mi botella', capacityMl: 900 } : c))
    );

    render(
      <MemoryRouter>
        <Inicio />
      </MemoryRouter>
    );

    // Misma tolerancia de carga que en el test anterior: abrir hasta ver la fila.
    let nombre: HTMLElement | null = null;
    for (let intento = 0; intento < 5 && !nombre; intento++) {
      fireEvent.click(screen.getByTestId('bottle-config-toggle'));
      nombre = await screen
        .findByDisplayValue('Mi botella', {}, { timeout: 3000 })
        .catch(() => null);
      if (!nombre) {
        fireEvent.click(screen.getByTestId('bottle-config-toggle'));
      }
    }
    expect(nombre).not.toBeNull();
    const cap = screen.getByLabelText(/Capacidad.*botella 1/i) as HTMLInputElement;
    expect(Number(cap.value)).toBeCloseTo(0.9);

    // El botón rápido refleja la capacidad persistida
    expect(
      await screen.findByRole('button', { name: /Mi botella.*900/ }, { timeout: 10000 })
    ).toBeInTheDocument();
  }, 40000);

  it('la botella de Inicio refleja el consumo registrado', async () => {
    const { addHydrationMl } = await import('@/services/recovery/hydrationBottles');
    await addHydrationMl(250);

    render(
      <MemoryRouter>
        <Inicio />
      </MemoryRouter>
    );

    await waitFor(
      () => {
        const svg = screen.getByTestId('water-bottle-svg');
        expect(svg.getAttribute('data-consumed-ml')).toBe('250');
      },
      { timeout: 10000 }
    );

    const resumen = await getBottleDailySummary();
    expect(resumen.totalMl).toBe(250);
  }, 40000);
});
