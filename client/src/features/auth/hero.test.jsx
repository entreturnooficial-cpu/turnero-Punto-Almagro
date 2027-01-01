import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Hero } from './components/Hero.jsx';

const photos = ['Recepción', 'Sala de espera', ''].map((title, i) => ({
  id: String(i),
  title,
  src: `/foto-${i}`,
  alt: title || 'Punto Almagro',
}));
const shown = () => document.querySelector('.place-stage .on').getAttribute('src');
const wait = (ms) => act(() => vi.advanceTimersByTime(ms));

describe('las fotos de la entrada', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('pasan solas, dicen qué se ve y vuelven a empezar', () => {
    render(<Hero photos={photos}>Presentación</Hero>);
    expect(shown()).toBe('/foto-0');
    expect(screen.getByText('Recepción')).toBeInTheDocument();
    wait(6000);
    expect(shown()).toBe('/foto-1');
    expect(screen.getByText('Sala de espera')).toBeInTheDocument();
    wait(6000);
    expect(document.querySelector('.place-title')).toBeNull(); // la tercera no dice nada
    wait(6000);
    expect(shown()).toBe('/foto-0');
  });

  it('se frenan con el mouse encima y, si se elige una, no se mueven más', () => {
    render(<Hero photos={photos}>Presentación</Hero>);
    const place = document.querySelector('.place');
    fireEvent.mouseEnter(place);
    wait(20_000);
    expect(shown()).toBe('/foto-0');
    fireEvent.mouseLeave(place);
    wait(6000);
    expect(shown()).toBe('/foto-1');
    fireEvent.click(screen.getByRole('button', { name: 'Foto 3' }));
    wait(20_000);
    expect(shown()).toBe('/foto-2');
    expect(screen.getByRole('button', { name: 'Foto 3' })).toHaveAttribute('aria-current', 'true');
  });

  it('en el celular se pasan con el dedo', () => {
    render(<Hero photos={photos}>Presentación</Hero>);
    const stage = document.querySelector('.place-stage');
    const swipe = (from, to) => {
      fireEvent.touchStart(stage, { touches: [{ clientX: from, clientY: 100 }] });
      fireEvent.touchEnd(stage, { changedTouches: [{ clientX: to, clientY: 105 }] });
    };
    swipe(300, 100);
    expect(shown()).toBe('/foto-1');
    swipe(100, 300);
    swipe(100, 300); // antes de la primera, la última
    expect(shown()).toBe('/foto-2');
  });

  it('si sacan la que se está mirando, pasa a la última que queda', () => {
    const { rerender } = render(<Hero photos={photos}>Presentación</Hero>);
    fireEvent.click(screen.getByRole('button', { name: 'Foto 3' }));
    rerender(<Hero photos={photos.slice(0, 2)}>Presentación</Hero>);
    expect(shown()).toBe('/foto-1');
  });

  it('no se mueven solas si la persona pidió menos movimiento, ni si hay una sola', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const { unmount } = render(<Hero photos={photos}>Presentación</Hero>);
    wait(20_000);
    expect(shown()).toBe('/foto-0');
    unmount();
    render(<Hero photos={photos.slice(0, 1)}>Presentación</Hero>);
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.getByText('Presentación')).toBeInTheDocument();
  });
});
