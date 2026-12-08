import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HydrationBottle } from './HydrationBottle';

describe('HydrationBottle animation', () => {
  it('renderiza olas continuas, cristal y nivel sin alterar la geometría', () => {
    const { container } = render(<HydrationBottle current={500} goal={1000} />);

    expect(container.querySelector('svg[viewBox="0 0 100 200"]')).toBeTruthy();
    expect(container.querySelector('.althea-bottle__water')).toBeTruthy();
    expect(container.querySelector('.althea-bottle__water-group')).toBeTruthy();
    expect(container.querySelector('.althea-bottle__wave-back')).toBeTruthy();
    expect(container.querySelector('.althea-bottle__wave-front')).toBeTruthy();
    expect(container.querySelector('clipPath')).toBeTruthy();
    expect(container.querySelector('.althea-bottle__water-group')?.getAttribute('style')).toContain(
      'translateY(66px)'
    );
  });

  it('reinicia splash cuando splashTrigger incrementa', () => {
    const { container, rerender } = render(
      <HydrationBottle current={500} goal={1000} splashTrigger={0} />
    );
    expect(container.querySelector('.althea-bottle__splash-droplet')).toBeNull();

    rerender(<HydrationBottle current={550} goal={1000} splashTrigger={1} />);
    expect(container.querySelector('.althea-bottle__splash-ring')).toBeTruthy();
    expect(container.querySelectorAll('.althea-bottle__splash-droplet').length).toBe(3);
    const transform =
      container.querySelector('.althea-bottle__water-group')?.getAttribute('style') ?? '';
    const translatedY = Number(transform.match(/translateY\(([^p]+)px\)/)?.[1]);
    expect(translatedY).toBeCloseTo(59.4);

    rerender(<HydrationBottle current={550} goal={1000} splashTrigger={2} />);
    expect(container.querySelector('.althea-bottle__splash-ring')).toBeTruthy();
    expect(container.querySelectorAll('.althea-bottle__splash-droplet').length).toBe(3);
  });
});
