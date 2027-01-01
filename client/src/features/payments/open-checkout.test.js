import { describe, it, expect, vi, afterEach } from 'vitest';
import { openCheckout } from './utils/openCheckout.js';

/** Como cuando el navegador vuelve a mostrar la página que tenía guardada. */
const comeBack = (persisted) => {
  const e = new Event('pageshow');
  Object.defineProperty(e, 'persisted', { value: persisted });
  window.dispatchEvent(e);
};

describe('ir a pagar y volver', () => {
  afterEach(() => vi.unstubAllGlobals());

  function leave(options) {
    const location = { assign: vi.fn(), replace: vi.fn(), reload: vi.fn(), origin: 'http://localhost' };
    vi.stubGlobal('location', location);
    const navigate = vi.fn();
    openCheckout({ provider: 'mercadopago', url: 'https://mp.test/pagar' }, navigate, options);
    expect(location.assign).toHaveBeenCalledWith('https://mp.test/pagar');
    expect(navigate).not.toHaveBeenCalled();
    return location;
  }

  it('si vuelve con «atrás» y el celular tenía guardada la página, va a Mis reservas', () => {
    const location = leave();
    comeBack(false); // la primera vez que se muestra no cuenta
    expect(location.replace).not.toHaveBeenCalled();
    comeBack(true);
    expect(location.replace).toHaveBeenCalledWith('/mis-reservas');
  });

  it('al alquilar un equipo, se abre de nuevo donde estaba', () => {
    const location = leave({ back: null });
    comeBack(true);
    expect(location.reload).toHaveBeenCalled();
    expect(location.replace).not.toHaveBeenCalled();
  });
});
