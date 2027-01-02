import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createBrowserRouter, createMemoryRouter, RouterProvider } from 'react-router';
import { ConfirmDialog, Modal } from './Modal.jsx';

afterEach(() => window.history.replaceState(null, '', '/'));

function Page() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Abrir
      </button>
      <Modal open={open} title="Ventana" onClose={() => setOpen(false)}>
        Adentro
      </Modal>
    </>
  );
}

it('recién abierta la página, «atrás» cierra la ventana y no se va', async () => {
  window.history.replaceState(null, '', '/pagos?dia=2026-12-15');
  const router = createBrowserRouter([{ path: '/pagos', element: <Page /> }]);
  render(<RouterProvider router={router} />);
  await userEvent.click(screen.getByRole('button', { name: 'Abrir' }));
  // Hay una pantalla nuestra a la que volver: si no, el navegador se iba sin avisarle a la página.
  await waitFor(() => expect(window.history.state.idx).toBe(1));
  expect(router.state.location.search).toBe('?dia=2026-12-15');
  window.history.back();
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(window.location.pathname + window.location.search).toBe('/pagos?dia=2026-12-15');
  router.dispose();
});

it('la pregunta no arranca parada en la acción: un Enter de más no confirma', async () => {
  const onOk = vi.fn();
  const ask = (
    <ConfirmDialog open title="¿Seguro?" okLabel="Sí, facturar" onOk={onOk} onClose={() => {}}>
      Le vas a facturar.
    </ConfirmDialog>
  );
  render(<RouterProvider router={createMemoryRouter([{ path: '/', element: ask }])} />);
  expect(screen.getByRole('dialog')).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  expect(onOk).not.toHaveBeenCalled();
});
