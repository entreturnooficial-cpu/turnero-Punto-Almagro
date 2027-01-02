import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ToastProvider } from './Toast.jsx';
import { useToast } from './useToast.js';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Un lugar donde mostrar avisos: devuelve toast, como el de la página. */
function open() {
  let toast;
  function Grab() {
    toast = useToast();
    return null;
  }
  render(
    <ToastProvider>
      <Grab />
    </ToastProvider>,
  );
  return (...args) => act(() => toast(...args));
}
const wait = (ms) => act(() => vi.advanceTimersByTime(ms));

it('un aviso con algo para leer queda más, como los errores', () => {
  const toast = open();
  toast('Corto');
  toast('Largo', { long: true });
  wait(5000);
  expect(screen.queryByText('Corto')).not.toBeInTheDocument();
  expect(screen.getByText('Largo')).toBeInTheDocument();
  wait(5000);
  expect(screen.queryByText('Largo')).not.toBeInTheDocument();
});

it('uno de varios renglones queda lo que se tarda en leerlo', () => {
  const toast = open();
  const text = 'La factura que había quedado en duda no salió: ARCA la rechazó. '.repeat(4).trim(); // 255 letras
  toast(text, { kind: 'error' });
  wait(14_000);
  expect(screen.getByText(text)).toBeInTheDocument();
  wait(3000);
  expect(screen.queryByText(text)).not.toBeInTheDocument();
});

it('al tocarlo se va; el que trae «Deshacer», solo con ese botón', () => {
  const toast = open();
  const undo = vi.fn();
  toast('La factura no salió.', { kind: 'error' });
  toast('Horario bloqueado.', { undo });
  for (const text of ['La factura no salió.', 'Horario bloqueado.']) fireEvent.click(screen.getByText(text));
  wait(500);
  expect(screen.queryByText('La factura no salió.')).not.toBeInTheDocument();
  expect(screen.getByText('Horario bloqueado.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }));
  expect(undo).toHaveBeenCalledTimes(1);
  wait(500);
  expect(screen.queryByText('Horario bloqueado.')).not.toBeInTheDocument();
});
