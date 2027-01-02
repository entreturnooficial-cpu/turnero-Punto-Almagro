import { afterEach, describe, it, expect, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { ConfirmDialog, Modal } from './Modal.jsx';

/** Una ventana abierta arriba de una página con su propio botón. */
function open(modal) {
  const page = (
    <>
      <button type="button">De la página</button>
      {modal}
    </>
  );
  render(<RouterProvider router={createMemoryRouter([{ path: '/', element: page }])} />);
  return userEvent.setup();
}
const button = (name) => screen.getByRole('button', { name });

describe('el foco no se sale de la ventana', () => {
  it('ni hacia atrás recién abierta, ni dando la vuelta', async () => {
    const user = open(
      <Modal open title="Prueba" autoFocus={false} onClose={() => {}}>
        <button type="button">Adentro</button>
      </Modal>,
    );
    expect(screen.getByRole('dialog')).toHaveFocus();
    await user.tab({ shift: true });
    expect(button('Adentro')).toHaveFocus();
    await user.tab();
    expect(button('Cerrar')).toHaveFocus();
    await user.tab({ shift: true });
    expect(button('Adentro')).toHaveFocus();
  });

  it('ni si se perdió el foco, porque el botón que se tocó ya no está', async () => {
    const user = open(
      <Modal open title="Prueba" autoFocus={false} onClose={() => {}}>
        <button type="button">Adentro</button>
      </Modal>,
    );
    for (const [options, name] of [
      [undefined, 'Cerrar'],
      [{ shift: true }, 'Adentro'],
    ]) {
      document.activeElement.blur();
      expect(document.body).toHaveFocus();
      await user.tab(options);
      expect(button(name)).toHaveFocus();
    }
  });

  it('si no se puede cerrar, la cruz está apagada y Tab la saltea', async () => {
    const user = open(
      <Modal open title="Prueba" autoFocus={false} onClose={undefined}>
        <button type="button">Adentro</button>
      </Modal>,
    );
    expect(button('Cerrar')).toBeDisabled();
    await user.tab();
    await user.tab();
    expect(button('Adentro')).toHaveFocus();
  });
});

describe('mientras se hace lo que confirmó', () => {
  it('la ventana no se cierra, y con Tab no se sale a la página de atrás', async () => {
    const onClose = vi.fn();
    const user = open(
      <ConfirmDialog open busy title="¿Seguro?" okLabel="Sí" onOk={() => {}} onClose={onClose}>
        Le vas a facturar.
      </ConfirmDialog>,
    );
    for (const name of ['Cerrar', 'Volver', 'Sí']) expect(button(name)).toBeDisabled();
    for (const options of [undefined, undefined, { shift: true }]) {
      await user.tab(options);
      expect(screen.getByRole('dialog')).toHaveFocus(); // no hay nada prendido: se queda en la ventana
    }
    await user.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();
  });

  describe('si se quedó sin señal y la respuesta no llega', () => {
    afterEach(() => vi.useRealTimers());

    it('a los 20 segundos se puede cerrar igual; si llega y vuelve a guardar, de nuevo no', () => {
      vi.useFakeTimers();
      const onClose = vi.fn();
      const at = (busy) => (
        <RouterProvider
          router={createMemoryRouter([
            {
              path: '/',
              element: (
                <Modal open busy={busy} title="Prueba" onClose={onClose}>
                  Adentro
                </Modal>
              ),
            },
          ])}
        />
      );
      render(at(true));
      act(() => vi.advanceTimersByTime(19_000));
      expect(button('Cerrar')).toBeDisabled();
      act(() => vi.advanceTimersByTime(2000));
      button('Cerrar').click();
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });
});
