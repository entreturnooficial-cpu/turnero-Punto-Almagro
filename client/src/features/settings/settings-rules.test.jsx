import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, settings } from '../../test/fixtures.js';
import { adminApi } from '../../test/admin-fixtures.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Ajustes, con lo que quedó guardado (`saved()`) y lo que se mandó (`patches`). */
async function open(initial = {}, routes = {}) {
  let saved = { ...settings, ...initial };
  const patches = [];
  mockApi(
    adminApi({
      'GET /settings': () => [200, { settings: saved }],
      'PATCH /settings': (b) => {
        patches.push(b);
        return [200, { settings: (saved = { ...saved, ...b }) }];
      },
      ...routes,
    }),
  );
  renderApp('/admin/ajustes');
  const user = userEvent.setup();
  await screen.findByLabelText('¿Cuándo se puede dejar seña?');
  const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const save = () => user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  return { patches, user, type, save };
}

describe('ajustes: lo que se guarda y lo que hay que saber', () => {
  it('arriba dice qué se guarda solo y qué necesita el botón', async () => {
    await open();
    expect(
      screen.getByText(
        'Los consultorios se guardan solos. El contacto, los horarios, la seña y las reglas, cuando tocás «Guardar cambios».',
      ),
    ).toBeInTheDocument();
  });

  describe('la seña', () => {
    const LIMIT = 'La seña va de 1 a 99 %. Si no querés que dejen seña, elegí «Nunca: se paga el total».';

    it.each(['0', '100', '', '150'])('«%s» no se guarda, y dice qué elegir', async (value) => {
      const { patches, type, save } = await open();
      type('Seña (%)', value);
      await save();
      expect(screen.getByRole('alert')).toHaveTextContent(LIMIT);
      expect(patches).toEqual([]);
    });

    it.each([0, 100])('si ya estaba guardada en %i deja cambiar lo demás', async (depositPct) => {
      const { patches, type, save } = await open({ depositPct });
      type('Cambiar de día hasta (días antes)', '2');
      await save();
      await waitFor(() => expect(patches).toEqual([{ rescheduleDaysBefore: 2 }]));
    });

    it('al volver a pedir seña, el porcentaje que había también tiene que servir', async () => {
      const { patches, user, type, save } = await open({ depositFrom: null, depositPct: 0 });
      await user.selectOptions(screen.getByLabelText('¿Cuándo se puede dejar seña?'), '4');
      await save();
      expect(screen.getByRole('alert')).toHaveTextContent(LIMIT);
      type('Seña (%)', '30');
      await save();
      await waitFor(() => expect(patches).toEqual([{ depositFrom: 4, depositPct: 30 }]));
    });
  });

  it.each([
    ['Anticipación para devolución total (días)', '90', 'de 0 a 60'],
    ['Cambiar de día hasta (días antes)', '61', 'de 0 a 60'],
    ['Cambiar de día hasta (días antes)', '', 'de 0 a 60'],
    ['Se puede reservar hasta (semanas)', '0', 'de 1 a 52'],
    ['Punto de venta (web services)', '0', 'de 1 a 99998'],
  ])('«%s» en «%s»: lo dice con el nombre del campo, al lado del botón', async (label, value, limits) => {
    const { patches, type, save } = await open();
    type(label, value);
    await save();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(`${label}: ingresá un número entero ${limits}.`);
    // La barra de «Guardar cambios» queda fija abajo: el error va ahí, para que se vea desde cualquier parte.
    expect(alert.parentElement).toContainElement(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(patches).toEqual([]);
    type(label, '3'); // al corregirlo, se va
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  describe('los términos', () => {
    const ask = () => screen.queryByRole('dialog', { name: 'Revisá los términos y condiciones' });

    it('si cambió una regla y los términos no, se recuerda revisarlos', async () => {
      const { user, save } = await open();
      await user.selectOptions(screen.getByLabelText('Turnos con saldo pendiente'), '1');
      await save();
      await waitFor(() => expect(ask()).toBeInTheDocument());
      // Lo dice el cartel: el aviso de siempre lo tapaba en el celular.
      expect(within(ask()).getByText('Cambios guardados.')).toBeInTheDocument();
      expect(screen.getAllByText('Cambios guardados.')).toHaveLength(1);
      await user.click(within(ask()).getByRole('button', { name: 'Ver los términos' }));
      expect(ask()).toBeNull();
      await waitFor(() => expect(screen.getByLabelText(/Un punto por línea/)).toHaveFocus());
    });

    it('si se cambiaron juntos, o si lo que cambió no es de ellos, no molesta', async () => {
      const { patches, type, save } = await open();
      type('Anticipación para devolución total (días)', '5');
      type(/Un punto por línea/, 'Cancelás hasta 5 días antes.');
      await save();
      await waitFor(() => expect(patches).toHaveLength(1));
      await screen.findByText('Cambios guardados.');
      expect(ask()).toBeNull();
      type('Abre', '09:00');
      await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled());
      await save();
      await waitFor(() => expect(patches).toHaveLength(2));
      expect(ask()).toBeNull();
    });
  });

  describe('los días', () => {
    it('elegir un día para cerrar alcanza: se agrega sin tocar «Agregar», al salir del campo o con Enter', async () => {
      const { patches, user, type, save } = await open();
      const date = screen.getByLabelText('Cerrar otro día');
      const closed = () =>
        screen.queryAllByRole('button', { name: /^Volver a abrir/ }).map((b) => b.ariaLabel);
      await user.click(date);
      type('Cerrar otro día', '2027-01-15');
      await user.tab();
      expect(closed()).toEqual(['Volver a abrir el Vie 15/1/2027']);
      expect(date).toHaveValue('');
      await user.click(date);
      type('Cerrar otro día', '2027-01-20');
      await user.keyboard('{Enter}');
      expect(date).toHaveValue('');
      expect(patches).toEqual([]); // Enter agrega el día, no guarda el formulario
      type('Cerrar otro día', '2027-01-20'); // repetido: queda una vez
      await user.tab();
      await save();
      await waitFor(() => expect(patches).toEqual([{ closedDates: ['2027-01-15', '2027-01-20'] }]));
    });

    it('elegido el día, «Guardar cambios» ya lo guarda; si antes se corrige, vale el último', async () => {
      const { patches, type, save } = await open({ closedDates: ['2027-01-15'] });
      for (const value of [
        '2027-01-15',
        '2027-01-16',
        '0002-01-16',
        '2027-01-18',
        '2026-11-01',
        '2027-01-19',
      ])
        type('Cerrar otro día', value); // como al ir escribiendo: uno ya cerrado, a medio escribir, uno que ya pasó…
      await save();
      await waitFor(() => expect(patches).toEqual([{ closedDates: ['2027-01-15', '2027-01-19'] }]));
      // Sin haber salido del campo, elige otro más: se suma, no reemplaza al que ya se guardó.
      expect(screen.getByLabelText('Cerrar otro día')).toHaveValue('2027-01-19');
      await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled());
      type('Cerrar otro día', '2027-01-20');
      await save();
      await waitFor(() =>
        expect(patches[1]).toEqual({ closedDates: ['2027-01-15', '2027-01-19', '2027-01-20'] }),
      );
    });

    it('destildar un día dice cuántas reservas quedan en pie', async () => {
      // 28/11, 5/12 y 12/12 son sábados; el 4/12, viernes.
      const booked = { '2026-11-28': 2, '2026-12-05': 1, '2026-12-12': 2, '2026-12-04': 1 };
      const { user } = await open({}, { 'GET /settings/holidays': () => [200, { holidays: [], booked }] });
      const day = (name) => user.click(screen.getByRole('checkbox', { name }));
      expect(screen.queryByText(/en pie/)).not.toBeInTheDocument();
      await day('Sáb');
      expect(screen.getByText('Hay 5 reservas los sábados: siguen en pie.')).toBeInTheDocument();
      await day('Vie');
      expect(screen.getByText('Hay 1 reserva un viernes: sigue en pie.')).toBeInTheDocument();
      await day('Lun'); // sin reservas: no hay nada que avisar
      expect(screen.getAllByText(/en pie/)).toHaveLength(2);
      await day('Sáb');
      expect(screen.queryByText(/sábados/)).not.toBeInTheDocument();
    });
  });
});
