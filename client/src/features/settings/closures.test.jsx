import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, settings } from '../../test/fixtures.js';
import { adminApi } from '../../test/admin-fixtures.js';
import { backAfter, shownFrom, spanText, wrongDates } from './utils/closures.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW); // miércoles 25/11/2026
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear(); // lo último que se vio de la página, con su cartel
});

const SUMMER = { id: 'c1', from: '2027-01-04', to: '2027-01-23', message: 'Cerramos por vacaciones' };

/** Ajustes, con un servidor que guarda los días cerrados. sent: lo que se le mandó; now(cambio): cambia desde otro lado. */
async function open(initial = {}, routes = {}) {
  let saved = { ...settings, closures: [], ...initial };
  let next = 9;
  const sent = [];
  const answer = (change) => [200, { settings: (saved = { ...saved, ...change }) }];
  const without = (id) => saved.closures.filter((x) => x.id !== id);
  const handlers = { ...routes };
  for (const id of ['c1', 'c2', 'c9', 'c10']) {
    handlers[`PATCH /settings/closures/${id}`] ??= (b) => {
      sent.push(['cambiar', id, b]);
      return answer({ closures: [...without(id), { id, ...b }] });
    };
    handlers[`DELETE /settings/closures/${id}`] ??= () => {
      sent.push(['abrir', id]);
      return answer({ closures: without(id) });
    };
  }
  mockApi(
    adminApi({
      'GET /settings': () => answer({}),
      'PATCH /settings': (b) => {
        sent.push(['ajustes', b]);
        return answer(b);
      },
      ...handlers,
      'POST /settings/closures': (b) => {
        const refused = routes['POST /settings/closures']?.(b);
        if (refused) return refused;
        sent.push(['cerrar', b]);
        return answer({ closures: [...saved.closures, { id: `c${next++}`, ...b }] });
      },
    }),
  );
  const { qc, unmount } = renderApp('/admin/ajustes');
  const user = userEvent.setup();
  const panel = within(await screen.findByRole('region', { name: 'Días cerrados' }));
  const type = (label, value) => fireEvent.change(panel.getByLabelText(label), { target: { value } });
  const rows = () =>
    panel
      .queryAllByRole('listitem')
      .map((li) => within(li).getByText(/^(El|Del) /).parentElement.textContent);
  const now = (change) => (saved = { ...saved, ...change });
  return { sent, user, panel, type, rows, now, refetch: () => qc.invalidateQueries(), unmount };
}

describe('cerrar varios días juntos', () => {
  it('desde, hasta y un cartel: muestra cómo queda, qué reservas siguen en pie, y se guarda con su botón', async () => {
    const booked = { '2027-01-05': 2, '2027-01-06': 1, '2027-01-25': 4 };
    const t = await open({}, { 'GET /settings/holidays': () => [200, { holidays: [], booked }] });
    t.type('Cerrar desde', '2027-01-04');
    expect(t.panel.getByText('Sin cartel: ese día dice «Cerrado», y nada más.')).toBeInTheDocument();
    t.type('Hasta', '2027-01-23');
    expect(t.panel.getByLabelText('Cartel en la portada')).toHaveValue('Cerramos por vacaciones'); // se propone
    expect(t.panel.getByText('Del lunes 4/1 al sábado 23/1.')).toBeInTheDocument();
    expect(await t.panel.findByText('Volvemos el lunes 25/1.')).toBeInTheDocument();
    expect(
      t.panel.getByText(
        'Así se va a ver en tu página cuando toques el botón. Se va solo cuando volvés.', // todavía no se guardó nada
      ),
    ).toBeInTheDocument();
    const warning = t.panel.getByText(/^Hay 3 reservas que siguen en pie/);
    expect(warning).toHaveTextContent(
      'mar 5/1/2027 (2), mié 6/1/2027. Si no vas a abrir, cambialas de día o cancelalas.',
    );
    expect(within(warning).getByRole('link', { name: 'mar 5/1/2027' })).toHaveAttribute(
      'href',
      '/admin/agenda?dia=2027-01-05',
    );

    t.type('Cartel en la portada', '  Nos vamos   de viaje ');
    await t.user.click(t.panel.getByRole('button', { name: 'Cerrar estos días' }));
    expect(await screen.findByText('Listo: cerrás del lun 4/1/2027 al sáb 23/1/2027.')).toBeInTheDocument();
    const sent = { from: '2027-01-04', to: '2027-01-23', message: 'Nos vamos de viaje' };
    expect(t.sent).toEqual([['cerrar', sent]]);
    expect(t.rows()).toEqual([
      expect.stringMatching(/^Del lun 4\/1\/2027 al sáb 23\/1\/2027 «Nos vamos de viaje»/),
    ]);
    expect(t.panel.getByLabelText('Cerrar desde')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled(); // no hace falta
  });

  it('un solo día: alcanza con el primero, y no propone un cartel', async () => {
    const t = await open();
    t.type('Cerrar desde', '2026-12-07');
    expect(await t.panel.findByText(/^Hay 1 reserva que sigue en pie/)).toHaveTextContent(
      'lun 7/12. Si no vas a abrir, cambiala de día o cancelala.',
    );
    await t.user.click(t.panel.getByRole('button', { name: 'Cerrar ese día' }));
    await waitFor(() =>
      expect(t.sent).toEqual([['cerrar', { from: '2026-12-07', to: '2026-12-07', message: '' }]]),
    );
    expect(await t.panel.findByText('El lun 7/12')).toBeInTheDocument();
  });

  it('dice qué está mal, y el error del servidor se va al corregir', async () => {
    const answer = [400, { error: { message: 'Revisá el año.' } }];
    const t = await open({}, { 'POST /settings/closures': () => answer });
    const alert = () => t.panel.queryByRole('alert')?.textContent;
    await t.user.click(t.panel.getByRole('button', { name: 'Cerrar estos días' }));
    expect(alert()).toBe('Elegí desde qué día cerrás.');
    expect(t.panel.getByLabelText('Cerrar desde')).toHaveFocus();
    t.type('Cerrar desde', '2027-01-04');
    expect(alert()).toBeUndefined();
    t.type('Hasta', '2027-01-02');
    expect(alert()).toMatch(/^El último día tiene que ser el mismo/);
    t.type('Hasta', '2027-01-05');
    await t.user.click(t.panel.getByRole('button', { name: 'Cerrar estos días' }));
    await waitFor(() => expect(alert()).toBe('Revisá el año.'));
    t.type('Hasta', '2027-01-06');
    expect(alert()).toBeUndefined();
    expect(t.sent).toEqual([]);
  });

  it('se cambian los que ya cerró, o se deja como estaba', async () => {
    const t = await open({ closures: [SUMMER] });
    await t.user.click(t.panel.getByRole('button', { name: /^Cambiar lo que cerraste del lun 4/ }));
    expect(t.panel.getByText(/^Estás cambiando lo que cerraste/)).toBeInTheDocument();
    expect(t.panel.getByLabelText('Cerrar desde')).toHaveValue('2027-01-04');
    await t.user.click(t.panel.getByRole('button', { name: 'Cancelar' }));
    expect(t.panel.queryByText(/^Estás cambiando/)).not.toBeInTheDocument();

    await t.user.click(t.panel.getByRole('button', { name: /^Cambiar/ }));
    t.type('Hasta', '2027-01-30');
    // Lo que se está cambiando no cuenta: vuelve el lunes siguiente.
    expect(await t.panel.findByText('Volvemos el lunes 1/2.')).toBeInTheDocument();
    await t.user.click(t.panel.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(t.sent).toEqual([
        ['cambiar', 'c1', { from: SUMMER.from, to: '2027-01-30', message: SUMMER.message }],
      ]),
    );
    expect(await t.panel.findByRole('button', { name: 'Cerrar estos días' })).toBeInTheDocument();
    expect(t.rows()[0]).toMatch(/^Del lun 4\/1\/2027 al sáb 30\/1\/2027/);
  });

  it('si mientras lo cambia se abrió desde el celular, al guardar se cierra de nuevo', async () => {
    const t = await open(
      { closures: [SUMMER] },
      {
        'PATCH /settings/closures/c1': () => [
          404,
          { error: { message: 'Esos días ya estaban abiertos: cerralos de nuevo.' } },
        ],
      },
    );
    await t.user.click(t.panel.getByRole('button', { name: /^Cambiar/ }));
    t.now({ closures: [] });
    await t.user.click(t.panel.getByRole('button', { name: 'Guardar' }));
    expect(await t.panel.findByRole('alert')).toHaveTextContent('Esos días ya estaban abiertos');
    await t.user.click(await t.panel.findByRole('button', { name: 'Cerrar estos días' }));
    const { id: _id, ...closure } = SUMMER;
    await waitFor(() => expect(t.sent).toEqual([['cerrar', closure]]));
  });

  it('se vuelven a abrir, y se puede deshacer', async () => {
    const t = await open({ closures: [SUMMER] });
    await t.user.click(t.panel.getByRole('button', { name: /^Volver a abrir del lun 4/ }));
    expect(await screen.findByText('Volvés a abrir del lun 4/1/2027 al sáb 23/1/2027.')).toBeInTheDocument();
    expect(t.rows()).toEqual([]);
    await t.user.click(screen.getByRole('button', { name: 'Deshacer' }));
    await waitFor(() => expect(t.rows()).toHaveLength(1));
    const { id: _id, ...closure } = SUMMER;
    expect(t.sent).toEqual([
      ['abrir', 'c1'],
      ['cerrar', closure],
    ]);
  });

  it('las fechas que se cerraban de a una también se abren, sin pisar las que se cerraron en otro lado', async () => {
    const t = await open({ closedDates: ['2026-11-02', '2026-12-10'], closures: [SUMMER] });
    expect(t.rows().map((text) => text.slice(0, 12))).toEqual(['El jue 10/12', 'Del lun 4/1/']); // la que pasó, no
    t.now({ closedDates: ['2026-11-02', '2026-12-10', '2026-12-30'] });
    t.type('Cerrar desde', '2027-02-10');
    await t.user.click(t.panel.getByRole('button', { name: 'Volver a abrir el jue 10/12' }));
    await waitFor(() => expect(t.sent).toEqual([['ajustes', { closedDates: ['2026-11-02', '2026-12-30'] }]]));
    await screen.findByText('Volvés a abrir el jue 10/12.');
    expect(t.panel.getByLabelText('Cerrar desde')).toHaveValue('2027-02-10'); // lo que estaba por cerrar sigue ahí
  });

  it('una fecha que no existe, o a medio escribir, no cierra un día solo: lo dice', async () => {
    const t = await open();
    const to = t.panel.getByLabelText('Hasta');
    const half = (badInput) =>
      Object.defineProperty(to, 'validity', { configurable: true, value: { badInput } });
    t.type('Cerrar desde', '2027-04-12');
    half(true); // escribió 31/04/2027: para el navegador el campo está vacío
    await t.user.click(t.panel.getByRole('button', { name: 'Cerrar ese día' }));
    expect(t.panel.getByRole('alert')).toHaveTextContent(
      'Esa fecha no existe o le falta una parte: revisala.',
    );
    expect(to).toHaveFocus();
    expect(t.sent).toEqual([]);
    await t.user.click(t.panel.getByRole('button', { name: 'Cancelar' }));
    expect(t.panel.queryByRole('alert')).not.toBeInTheDocument();
    t.type('Cerrar desde', '2027-04-12');
    half(false);
    t.type('Hasta', '2027-04-30');
    expect(t.panel.queryByRole('alert')).not.toBeInTheDocument();
    await t.user.click(t.panel.getByRole('button', { name: 'Cerrar estos días' }));
    await waitFor(() => expect(t.sent).toEqual([['cerrar', expect.objectContaining({ to: '2027-04-30' })]]));
  });

  it('si se pisan con otros que ya cerró, lo dice enseguida, con lo que tiene que tocar, y no los guarda', async () => {
    const works = { id: 'c2', from: '2027-02-01', to: '2027-02-06', message: '' };
    const t = await open({ closures: [SUMMER, works] });
    const alert = () => t.panel.queryByRole('alert')?.textContent;
    t.type('Cerrar desde', '2027-01-04'); // quiere alargarlo cargándolo de nuevo
    expect(alert()).toBe(
      'Ya cerraste del lun 4/1/2027 al sáb 23/1/2027. Para alargarlo o acortarlo, tocá «Cambiar» en esos días.',
    );
    t.type('Hasta', '2027-01-30');
    await t.user.click(t.panel.getByRole('button', { name: 'Cerrar estos días' }));
    t.type('Cerrar desde', '2027-01-25'); // pegado al otro, sí
    expect(alert()).toBeUndefined();
    await t.user.click(t.panel.getByRole('button', { name: /^Cambiar lo que cerraste del lun 4/ }));
    expect(alert()).toBeUndefined();
    t.type('Hasta', '2027-02-02');
    expect(alert()).toBe(
      'También cerraste del lun 1/2/2027 al sáb 6/2/2027. Para juntarlos, primero tocá «Volver a abrir» en esos días.',
    );
    await t.user.click(t.panel.getByRole('button', { name: 'Guardar' }));
    expect(t.sent).toEqual([]);
  });

  it('avisa también los horarios extra que publicó: esos se pueden reservar aunque cierre', async () => {
    const published = { '2027-01-05': 1, '2027-01-10': 2, '2027-01-25': 1 };
    const t = await open(
      { closures: [SUMMER] },
      { 'GET /settings/holidays': () => [200, { holidays: [], booked: {}, published }] },
    );
    const warning = await t.panel.findByText(/^Hay 3 horarios extra/);
    expect(warning).toHaveTextContent(
      'Hay 3 horarios extra que publicaste y se pueden reservar: mar 5/1/2027, dom 10/1/2027 (2). Si no vas a abrir, quitalos.',
    );
    t.type('Cerrar desde', '2027-01-25');
    expect(t.panel.getByText(/^Hay 1 horario extra/)).toHaveTextContent(
      'Hay 1 horario extra que publicaste y se puede reservar: lun 25/1/2027. Si no vas a abrir, quitalo.',
    );
  });

  it('si no sabe qué feriados hay, no promete cuándo vuelve ni calla que no pudo ver las reservas', async () => {
    const t = await open({}, { 'GET /settings/holidays': () => [500, { error: { message: 'No anda' } }] });
    t.type('Cerrar desde', '2027-02-01');
    t.type('Hasta', '2027-02-06');
    expect(
      await t.panel.findByText('No pudimos ver si hay reservas: fijate en la agenda.'),
    ).toBeInTheDocument();
    expect(t.panel.getByText('Del lunes 1/2 al sábado 6/2.')).toBeInTheDocument();
    expect(t.panel.queryByText(/^Volvemos/)).not.toBeInTheDocument();
  });

  it('con otros carteles antes, dice después de cuál se va a ver', async () => {
    const works = { id: 'c2', from: '2026-12-14', to: '2026-12-19', message: 'Estamos de obra' };
    const t = await open({ closures: [works, SUMMER] });
    t.type('Cerrar desde', '2027-01-25');
    t.type('Cartel en la portada', 'Estamos pintando');
    expect(
      t.panel.getByText(
        'Así se va a ver después del cartel de «Cerramos por vacaciones» (del lun 4/1/2027 al sáb 23/1/2027). Se va solo cuando volvés.',
      ),
    ).toBeInTheDocument();
    t.type('Cerrar desde', '2026-12-09'); // antes que los otros
    expect(t.panel.getByText(/^Así se va a ver en tu página cuando toques el botón\./)).toBeInTheDocument();
  });

  it.each([
    ['ya llegaron a la página', true],
    ['la página todavía no se enteró', false],
  ])('guardar el cartel no deshace las fechas que cambió desde el celular: %s', async (_name, arrived) => {
    const t = await open({ closures: [SUMMER] });
    await t.user.click(t.panel.getByRole('button', { name: /^Cambiar/ }));
    t.type('Cartel en la portada', 'De viaje');
    t.now({ closures: [{ ...SUMMER, to: '2027-01-30' }] });
    if (arrived) {
      await t.refetch();
      await waitFor(() => expect(t.panel.getByLabelText('Hasta')).toHaveValue('2027-01-30'));
      expect(t.panel.getByLabelText('Cartel en la portada')).toHaveValue('De viaje');
    }
    await t.user.click(t.panel.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Listo: cerrás del lun 4/1/2027 al sáb 30/1/2027.')).toBeInTheDocument();
    expect(t.sent).toEqual([['cambiar', 'c1', { from: SUMMER.from, to: '2027-01-30', message: 'De viaje' }]]);
  });

  it('un solo día que pasa a otro día sigue siendo uno solo', async () => {
    const t = await open({ closures: [{ id: 'c1', from: '2026-12-10', to: '2026-12-10', message: '' }] });
    await t.user.click(t.panel.getByRole('button', { name: /^Cambiar/ }));
    t.type('Cerrar desde', '2026-12-14');
    await t.user.click(t.panel.getByRole('button', { name: 'Guardar' }));
    const closure = { from: '2026-12-14', to: '2026-12-14', message: '' };
    await waitFor(() => expect(t.sent).toEqual([['cambiar', 'c1', closure]]));
  });

  it('para atender desde hoy le dice que los vuelva a abrir, y al abrirlos se va el error', async () => {
    const t = await open({ closures: [{ ...SUMMER, from: '2026-11-16', to: '2026-12-05' }] });
    await t.user.click(t.panel.getByRole('button', { name: /^Cambiar/ }));
    t.type('Hasta', '2026-11-24');
    await t.user.click(t.panel.getByRole('button', { name: 'Guardar' }));
    expect(t.panel.getByRole('alert')).toHaveTextContent(
      'Esos días ya pasaron. Si ya atendés, tocá «Volver a abrir».',
    );
    await t.user.click(t.panel.getByRole('button', { name: /^Volver a abrir/ }));
    await waitFor(() => expect(t.rows()).toEqual([]));
    expect(t.panel.queryByRole('alert')).not.toBeInTheDocument();
    expect(t.panel.getByLabelText('Cerrar desde')).toHaveValue('');
  });

  it('el segundo toque de un doble clic no abre el de abajo', async () => {
    const t = await open({
      closures: [SUMMER, { ...SUMMER, id: 'c2', from: '2027-02-15', to: '2027-02-20' }],
    });
    const [first, second] = t.panel.getAllByRole('button', { name: /^Volver a abrir/ });
    fireEvent.click(first, { detail: 1 });
    await waitFor(() => expect(t.rows()).toHaveLength(1));
    fireEvent.click(second, { detail: 2 }); // ya subió a su lugar
    expect(await screen.findByText(/^Volvés a abrir/)).toBeInTheDocument();
    expect(t.sent).toEqual([['abrir', 'c1']]);
  });

  it('«Deshacer» no los cierra encima de otros que cerró recién', async () => {
    const t = await open({ closures: [SUMMER] });
    await t.user.click(t.panel.getByRole('button', { name: /^Volver a abrir/ }));
    const undo = await screen.findByRole('button', { name: 'Deshacer' });
    t.now({ closures: [{ id: 'c2', from: '2027-01-20', to: '2027-01-26', message: '' }] });
    await t.refetch();
    await waitFor(() => expect(t.rows()).toHaveLength(1));
    await t.user.click(undo);
    expect(
      await screen.findByText('No se puede: ya cerraste del mié 20/1/2027 al mar 26/1/2027.'),
    ).toBeInTheDocument();
    expect(t.sent).toEqual([['abrir', 'c1']]);
  });

  it('si «Deshacer» falla, queda el botón para probar de nuevo', async () => {
    let down = true;
    const t = await open(
      { closures: [SUMMER] },
      {
        'POST /settings/closures': () => (down ? [500, { error: { message: 'Sin conexión.' } }] : undefined),
      },
    );
    await t.user.click(t.panel.getByRole('button', { name: /^Volver a abrir/ }));
    await t.user.click(await screen.findByRole('button', { name: 'Deshacer' }));
    const failed = (await screen.findByText('Sin conexión.')).closest('.toast');
    down = false;
    await t.user.click(within(failed).getByRole('button', { name: 'Deshacer' }));
    await waitFor(() => expect(t.rows()).toHaveLength(1));
  });

  it('un error se dice enseguida, aunque lo demás de Ajustes tarde en volver', async () => {
    let asked = 0;
    const t = await open(
      {},
      {
        'POST /settings/closures': () => [500, { error: { message: 'No se pudo.' } }],
        'GET /payments/mp/account': () =>
          asked++ ? new Promise(() => {}) : [200, { mode: 'oauth', status: 'sin_conectar', account: null }],
      },
    );
    t.type('Cerrar desde', '2027-01-04');
    await t.user.click(t.panel.getByRole('button', { name: 'Cerrar ese día' }));
    expect(await t.panel.findByRole('alert')).toHaveTextContent('No se pudo.');
    expect(t.panel.getByRole('button', { name: 'Cerrar ese día' })).toBeEnabled();
  });

  it('cuando ya terminó pero el cartel se sigue viendo, se puede sacar', async () => {
    const works = { id: 'c1', from: '2026-11-16', to: '2026-11-24', message: 'Estamos de obra' };
    const gone = await open({ closures: [works] });
    expect(gone.rows()).toEqual([]); // su cartel ya no se ve
    gone.unmount();

    const notice = {
      text: works.message,
      from: works.from,
      to: works.to,
      back: '2026-11-26',
      bookable: true,
    };
    const branding = { url: '', color: '', logo: null, covers: [], whatsapp: '', notice };
    const t = await open({ closures: [works] }, { 'GET /public/branding': () => [200, branding] });
    await waitFor(() => expect(t.rows()).toHaveLength(1));
    expect(
      t.panel.getByText('Ya pasaron, pero el cartel se sigue viendo hasta que volvés.'),
    ).toBeInTheDocument();
    expect(t.panel.queryByRole('button', { name: /^Cambiar/ })).not.toBeInTheDocument();
    await t.user.click(t.panel.getByRole('button', { name: /^Sacar el cartel del lun 16\/11/ }));
    expect(await screen.findByText('Sacaste el cartel.')).toBeInTheDocument();
    expect(t.rows()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Deshacer' })).not.toBeInTheDocument();
  });

  it('al volver de resolver una reserva, Ajustes baja hasta los días cerrados', async () => {
    const seen = vi.fn();
    Element.prototype.scrollIntoView = function see() {
      if (this.getAttribute('aria-labelledby') && within(this).queryByText('Días cerrados')) seen();
    };
    /** En las pruebas la dirección del navegador no cambia sola. */
    const at = (path) => window.history.replaceState(null, '', path);
    try {
      const booked = { '2027-01-05': 1 };
      const t = await open(
        { closures: [SUMMER] },
        { 'GET /settings/holidays': () => [200, { holidays: [], booked }] },
      );
      const go = async (name, path) => {
        at(path);
        await t.user.click(screen.getAllByRole('link', { name })[0]);
        await waitFor(() =>
          expect(Boolean(screen.queryByRole('heading', { level: 1, name: 'Ajustes' }))).toBe(
            name === 'Ajustes',
          ),
        );
      };
      await screen.findByRole('link', { name: 'mar 5/1/2027' });
      await go('mar 5/1/2027', '/admin/agenda?dia=2027-01-05');
      await go('Ajustes', '/admin/ajustes');
      await screen.findByRole('region', { name: 'Días cerrados' });
      expect(seen).toHaveBeenCalledTimes(1);
      // Entrando por otro lado abre arriba, como siempre. También si había tocado un día sin irse («Seguir acá»).
      await go('Agenda', '/admin/agenda');
      await go('Ajustes', '/admin/ajustes');
      await screen.findByRole('region', { name: 'Días cerrados' });
      expect(seen).toHaveBeenCalledTimes(1);
    } finally {
      delete Element.prototype.scrollIntoView;
      at('/');
    }
  });

  it('si se termina de guardar mientras pregunta si sale, sigue adonde iba', async () => {
    let save;
    const t = await open(
      {},
      {
        'POST /settings/closures': (b) =>
          new Promise((done) => {
            save = () => done([200, { settings: { ...settings, closures: [{ id: 'c9', ...b }] } }]);
          }),
      },
    );
    t.type('Cerrar desde', '2027-01-04');
    await t.user.click(t.panel.getByRole('button', { name: 'Cerrar ese día' }));
    await t.user.click(screen.getAllByRole('link', { name: 'Pagos' })[0]);
    expect(await screen.findByRole('dialog', { name: '¿Salir sin guardar?' })).toBeInTheDocument();
    save();
    expect(await screen.findByRole('heading', { level: 1, name: 'Pagos' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('si eligió los días y no tocó el botón, pregunta antes de irse', async () => {
    const t = await open();
    t.type('Cerrar desde', '2027-01-04');
    await t.user.click(screen.getAllByRole('link', { name: 'Pagos' })[0]);
    const ask = within(await screen.findByRole('dialog', { name: '¿Salir sin guardar?' }));
    expect(
      ask.getByText('Lo que elegiste en «Días cerrados» todavía no quedó guardado.'),
    ).toBeInTheDocument();
    await t.user.click(ask.getByRole('button', { name: 'Seguir acá' }));
    await t.user.click(t.panel.getByRole('button', { name: 'Cancelar' }));
    await t.user.click(screen.getAllByRole('link', { name: 'Pagos' })[0]);
    expect(await screen.findByRole('heading', { level: 1, name: 'Pagos' })).toBeInTheDocument();
  });

  it('un feriado que abrió, si cae en esos días, sigue cerrado', async () => {
    await open({
      openHolidays: ['2026-12-08', '2026-12-25'],
      closures: [{ ...SUMMER, from: '2026-12-20', to: '2026-12-26' }],
    });
    const holiday = async (name) =>
      (await screen.findByRole('checkbox', { name })).closest('label').textContent;
    expect(await holiday(/Navidad/)).toMatch(/\(cerrado: está en tus días cerrados\)$/);
    expect(await holiday(/Inmaculada/)).toMatch(/\(abierto\)$/);
  });
});

describe('las cuentas de los días cerrados', () => {
  const carnival = [
    { date: '2027-02-08', name: 'Carnaval' },
    { date: '2027-02-09', name: 'Carnaval' },
  ];

  it('vuelve el primer día que se atiende', () => {
    const s = { ...settings, closures: [SUMMER], closedDates: ['2027-01-25'] };
    expect(backAfter('2027-01-10', settings, [])).toBe('2027-01-11');
    expect(backAfter('2027-01-02', s, [])).toBe('2027-01-26'); // saltea el domingo, lo cerrado y la fecha suelta
    expect(backAfter('2027-01-02', s, [], 'c1')).toBe('2027-01-04'); // el que se está cambiando no cuenta
    expect(backAfter('2027-02-06', s, carnival)).toBe('2027-02-10');
    expect(backAfter('2027-02-06', { ...s, openHolidays: ['2027-02-09'] }, carnival)).toBe('2027-02-09');
    const always = { from: '2027-01-01', to: '2027-12-31', message: '' };
    expect(backAfter('2027-01-02', { ...settings, closures: [always] }, [])).toBeNull();
  });

  it('dice qué fechas no van, y desde cuándo se ve el cartel', () => {
    const wrong = (from, to) => wrongDates({ from, to });
    expect(wrong('2026-11-24', '2026-11-25')).toBe(''); // ya empezó
    expect(wrong('2026-11-20', '2026-11-24')).toBe('Esos días ya pasaron.');
    expect(wrong('2027-01-04', '2027-07-22')).toBe('');
    expect(wrong('2027-01-04', '2027-07-23')).toMatch(/hasta 200 días seguidos/);
    expect(spanText({ from: '2026-12-07', to: '2026-12-07' })).toBe('el lun 7/12');
    expect(shownFrom('2027-02-10', { bookingWeeksAhead: 4 })).toBe('2027-01-11'); // ese lunes se abre esa semana
  });
});
