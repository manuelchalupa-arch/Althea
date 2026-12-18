import { db } from '@/services/storage/db';
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import Nutricion from './Nutricion';

// Estructura de la pantalla tras la limpieza 023: objetivo + consumo + carga
// directa compacta; sin hidratación, sin comidas y sin plato circular. La celda
// derecha de la grilla queda vacía, reservada para el recetario de comidas.

describe('Nutrición — layout: objetivo, consumo y espacio reservado', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map(t => t.clear()));
    localStorage.clear();
  });

  it('la grilla tiene una sola columna ocupada: la celda derecha queda vacía', async () => {
    render(
      <MemoryRouter>
        <Nutricion />
      </MemoryRouter>
    );

    const contexto = await screen.findByTestId('nutricion-context', undefined, { timeout: 10000 });
    const fila = contexto.closest('[data-testid="nutricion-top-grid"]') as HTMLElement;

    expect(fila).not.toBeNull();
    expect(fila.className).toContain('grid-cols-1');
    expect(fila.className).toContain('lg:grid-cols-2');
    // Una sola tarjeta: la derecha no tiene contenido (espacio del recetario).
    expect(fila.children).toHaveLength(1);
    expect(within(fila).getByTestId('nutricion-context')).toBeInTheDocument();
    expect(fila.children[0].contains(contexto)).toBe(true);
  }, 30000);

  it('no muestra hidratación, lista de comidas ni plato circular', async () => {
    render(
      <MemoryRouter>
        <Nutricion />
      </MemoryRouter>
    );
    await screen.findByTestId('summary-table', undefined, { timeout: 10000 });

    expect(screen.queryByLabelText('Hidratación del día')).not.toBeInTheDocument();
    expect(screen.queryByTestId('bottle-config-editor')).not.toBeInTheDocument();
    expect(screen.queryByText(/Comidas del día/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId('day-meals')).not.toBeInTheDocument();
    expect(document.querySelector('.althea-plate')).toBeNull();
    expect(document.querySelector('.althea-bottle')).toBeNull();
  }, 30000);

  it('la carga directa sigue presente en formato compacto (3 campos)', async () => {
    render(
      <MemoryRouter>
        <Nutricion />
      </MemoryRouter>
    );

    const card = await screen.findByTestId('direct-macro', undefined, { timeout: 10000 });
    expect(within(card).getByLabelText('Proteínas en gramos')).toBeInTheDocument();
    expect(within(card).getByLabelText('Carbohidratos en gramos')).toBeInTheDocument();
    expect(within(card).getByLabelText('Grasas en gramos')).toBeInTheDocument();
    // Compacto: sin cabecera de sección ni párrafo de ayuda.
    expect(within(card).queryByText(/Se guarda al salir del campo/i)).not.toBeInTheDocument();
  }, 30000);
});
