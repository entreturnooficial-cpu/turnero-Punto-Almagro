import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, agendaFor, laura, tenantApi } from '../../test/fixtures.js';
import { adminApi } from '../../test/admin-fixtures.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const inbox = {
  unread: 2,
  notifications: [
    {
      id: 'n1',
      text: 'Pago verificado · reserva confirmada',
      read: false,
      createdAt: '2026-11-25T12:30:00Z',
    },
    {
      id: 'n2',
      text: '¡Se liberó un horario que esperabas!',
      read: false,
      createdAt: '2026-11-25T11:00:00Z',
    },
    { id: 'n3', text: 'Reserva confirmada · Mar 24/11', read: true, createdAt: '2026-11-20T15:00:00Z' },
  ],
};

describe('campanita de avisos', () => {
  it('muestra cuántos avisos hay sin leer y al abrirla los marca como leídos', async () => {
    let read = false;
    const fetch = mockApi(
      tenantApi({
        'GET /notifications': () => [200, read ? { ...inbox, unread: 0 } : inbox],
        'POST /notifications/read': () => {
          read = true;
          return [204, null];
        },
      }),
    );
    renderApp('/agenda');
    const user = userEvent.setup();
    const bell = await screen.findByRole('button', { name: 'Avisos (2 sin leer)' });
    await user.click(bell);
    const dialog = screen.getByRole('dialog', { name: 'Avisos' });
    expect(within(dialog).getAllByText(/Nuevo:/)).toHaveLength(2);
    expect(within(dialog).getByText('25/11 09:30')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Avisos' })).toBeInTheDocument();
    expect(
      fetch.mock.calls.some(([url, o]) => o.method === 'POST' && url.endsWith('/notifications/read')),
    ).toBe(true);
    expect(within(dialog).getAllByText(/Nuevo:/)).toHaveLength(2); // en esta apertura se siguen viendo cuáles son
    // La inquilina no ve los mails del sistema
    expect(within(dialog).queryByRole('button', { name: /Mails enviados/ })).not.toBeInTheDocument();
  });

  it('sin avisos lo dice', async () => {
    mockApi(tenantApi());
    renderApp('/agenda');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Avisos' }));
    expect(screen.getByText('No tenés avisos.')).toBeInTheDocument();
  });

  describe('cada aviso lleva a donde el botón de su mail', () => {
    const at = (day) => `2026-11-${day}T12:00:00Z`;
    const freed = {
      id: 'n1',
      text: '¡Se liberó un horario que esperabas! · Vie 27/11, 12 a 16 h',
      read: false,
      createdAt: at(25),
      link: { label: 'Reservarlo', path: '/agenda/b1?dia=2026-11-27&turno=720-960' },
    };
    const paid = {
      id: 'n2',
      text: 'Pago del saldo registrado · Jue 3/12, 8 a 12 h',
      read: true,
      createdAt: at(24),
      link: { label: 'Ver el turno', path: '/mis-reservas?turno=r1' },
    };
    const old = { id: 'n3', text: 'Reserva confirmada · Mar 24/11', read: true, createdAt: at(20) };
    const withInbox = (...notifications) => ({
      'GET /notifications': () => [
        200,
        { unread: notifications.filter((n) => !n.read).length, notifications },
      ],
      'POST /notifications/read': () => [204, null],
    });
    const openInbox = async (user) => {
      await user.click(await screen.findByRole('button', { name: /^Avisos/ }));
      return within(screen.getByRole('dialog', { name: 'Avisos' }));
    };

    it('los nuevos con botón, los leídos con un link; los de antes, sin nada', async () => {
      mockApi(tenantApi(withInbox(freed, paid, old)));
      renderApp('/agenda');
      const inbox = await openInbox(userEvent.setup());
      const [first, second, third] = inbox.getAllByRole('listitem').map((li) => within(li));
      // El nombre dice de qué aviso es: si no, un lector de pantalla lee «Ver el turno» tres veces seguidas.
      const go = first.getByRole('link', { name: `Reservarlo: ${freed.text}` });
      expect(go).toHaveClass('btn-primary');
      expect(go).toHaveAttribute('href', freed.link.path);
      expect(first.getByText('25/11 09:00')).toBeInTheDocument();
      const read = second.getByRole('link', { name: `Ver el turno: ${paid.text}` });
      expect(read).not.toHaveClass('btn-primary');
      expect(read).toHaveAttribute('href', paid.link.path);
      expect(third.queryByRole('link')).not.toBeInTheDocument();
      expect(third.getByText(old.text)).toBeInTheDocument();
    });

    it('al tocarlo se cierra y va; si estaba en ese mismo día, con lo que había antes, lo mira de nuevo', async () => {
      let taken = true;
      mockApi(
        tenantApi({
          ...withInbox(freed),
          'GET /agenda': (_b, q) => {
            const agenda = agendaFor(q);
            const turn = { kind: 'libre', start: 720, end: 960, past: false, price: 40000 };
            for (const d of agenda.days) if (d.date === '2026-11-27' && !taken) d.boxes.b1[1] = turn;
            return [200, agenda];
          },
        }),
      );
      const { router } = renderApp('/agenda/b1?dia=2026-11-27');
      const user = userEvent.setup();
      await screen.findByRole('button', { name: /^Box 1 de 12:00 a 16:00: ocupado/ });
      taken = false; // se libera mientras tiene la página abierta
      const inbox = await openInbox(user);
      await user.click(inbox.getByRole('link', { name: /^Reservarlo/ }));
      const dialog = within(await screen.findByRole('dialog', { name: 'Reservar turno' }));
      expect(dialog.getByText(/12:00 a 16:00/)).toBeInTheDocument();
      expect(screen.queryByRole('dialog', { name: 'Avisos' })).not.toBeInTheDocument();
      expect(screen.queryByText(/ya lo reservó otra persona/)).not.toBeInTheDocument();
      await waitFor(() => expect(router.state.location.search).toBe('?dia=2026-11-27'));
    });

    it('a la administradora, a esa reserva en la agenda', async () => {
      const notice = {
        ...freed,
        text: 'Nueva reserva: Laura Gómez · Mié 25/11, 8 a 12 h',
        link: { label: 'Ver en la agenda', path: '/admin/agenda?dia=2026-11-25&turno=r5' },
      };
      mockApi(adminApi(withInbox(notice)));
      const { router } = renderApp('/admin/pagos');
      const user = userEvent.setup();
      const inbox = await openInbox(user);
      await user.click(inbox.getByRole('link', { name: /^Ver en la agenda/ }));
      expect(await screen.findByRole('dialog', { name: 'Reserva de Laura Gómez' })).toBeInTheDocument();
      expect(router.state.location.pathname).toBe('/admin/agenda/todos');
      await waitFor(() => expect(router.state.location.search).toBe('?dia=2026-11-25'));
    });

    it('desde Ajustes, con algo sin guardar, también pregunta antes de irse', async () => {
      const link = { label: 'Ver en la agenda', path: '/admin/agenda?dia=2026-11-25&turno=r5' };
      mockApi(adminApi(withInbox({ ...freed, link })));
      const { router } = renderApp('/admin/ajustes');
      const user = userEvent.setup();
      const deposit = await screen.findByLabelText('¿Cuándo se puede dejar seña?');
      await user.selectOptions(deposit, '4');
      const go = async () =>
        user.click((await openInbox(user)).getByRole('link', { name: /^Ver en la agenda/ }));
      await go();
      const ask = within(await screen.findByRole('dialog', { name: '¿Salir sin guardar?' }));
      expect(router.state.location.pathname).toBe('/admin/ajustes');
      await user.click(ask.getByRole('button', { name: 'Seguir acá' }));
      expect(screen.getByLabelText('¿Cuándo se puede dejar seña?')).toHaveValue('4');
      // Y si decide irse, va a donde decía el aviso.
      await go();
      await user.click(await screen.findByRole('button', { name: 'Salir sin guardar' }));
      expect(await screen.findByRole('dialog', { name: 'Reserva de Laura Gómez' })).toBeInTheDocument();
    });

    it('si le aprobaron la cuenta con la página abierta, el botón la deja entrar', async () => {
      let status = 'pendiente';
      const text = '¡Tu cuenta fue aprobada!';
      const approved = { ...freed, text, link: { label: 'Agendá tu espacio', path: '/agenda' } };
      const session = { 'GET /auth/session': () => [200, { user: { ...laura, status } }] };
      mockApi(tenantApi({ ...withInbox(approved), ...session }));
      const { router } = renderApp('/cuenta');
      const user = userEvent.setup();
      await screen.findByRole('heading', { name: 'Tu solicitud está en revisión' });
      status = 'aprobado';
      const inbox = await openInbox(user);
      await user.click(inbox.getByRole('link', { name: /^Agendá tu espacio/ }));
      expect(
        await screen.findByRole('heading', { name: '¿Dónde vas a atender, Laura?' }),
      ).toBeInTheDocument();
      expect(router.state.location.pathname).toBe('/agenda');
    });

    it('en Mis reservas, ir de un aviso a otro no suma pantallas: con un «atrás» se sale', async () => {
      const notices = ['r1', 'r2', 'r1'].map((id, i) => ({
        ...paid,
        id: `n${i}`,
        text: `Aviso ${i}`,
        link: { label: 'Ver el turno', path: `/mis-reservas?turno=${id}` },
      }));
      mockApi(tenantApi(withInbox(...notices)));
      const { router } = renderApp('/equipos');
      const user = userEvent.setup();
      for (const { text } of notices) {
        await user.click((await openInbox(user)).getByRole('link', { name: `Ver el turno: ${text}` }));
        await waitFor(() => expect(router.state.location.pathname).toBe('/mis-reservas'));
        await waitFor(() => expect(router.state.location.search).toBe(''));
      }
      await router.navigate(-1);
      await waitFor(() => expect(router.state.location.pathname).toBe('/equipos'));
    });

    it('en Pagos, tampoco el que lleva a donde ya está', async () => {
      const pays = ['n1', 'n2'].map((id) => ({
        ...paid,
        id,
        text: id,
        link: { label: 'Ver', path: '/admin/pagos' },
      }));
      mockApi(adminApi(withInbox(...pays)));
      const { router } = renderApp('/admin/profesionales');
      await screen.findByRole('heading', { level: 1 });
      await router.navigate('/admin/pagos');
      const user = userEvent.setup();
      for (const { text } of pays)
        await user.click((await openInbox(user)).getByRole('link', { name: `Ver: ${text}` }));
      await router.navigate(-1);
      await waitFor(() => expect(router.state.location.pathname).toBe('/admin/profesionales'));
    });

    it('si en la portada le avisan de horarios de varios consultorios, dice que elija uno; de un día que pasó, no', async () => {
      const freed = (id, dia) => ({
        ...paid,
        id,
        text: id,
        link: { label: 'Ver los horarios', path: `/agenda?dia=${dia}` },
      });
      mockApi(tenantApi(withInbox(freed('viejo', '2026-11-23'), freed('nuevo', '2026-11-30'))));
      renderApp('/agenda');
      const user = userEvent.setup();
      const text = /^Esos horarios son de más de un consultorio: elegí uno y se abre desde el/;
      await user.click((await openInbox(user)).getByRole('link', { name: 'Ver los horarios: viejo' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(screen.queryByText(text)).not.toBeInTheDocument();
      await user.click((await openInbox(user)).getByRole('link', { name: 'Ver los horarios: nuevo' }));
      expect(await screen.findByText(text)).toHaveTextContent(/el lun 30\/11\.$/);
    });
  });

  describe('uno que llegó desde la última vez que preguntó', () => {
    const link = { label: 'Ver en Pagos', path: '/admin/pagos' };
    const before = { id: 'n1', text: 'Uno de antes', read: false, link, createdAt: '2026-11-25T12:00:00Z' };
    const fresh = { ...before, id: 'n2', text: 'Uno que recién llegó', createdAt: '2026-11-25T12:59:00Z' };

    /** La campanita con el de antes; reply es lo que contesta la API de ahí en más. */
    async function open() {
      const state = { reply: () => [200, { unread: 1, notifications: [before] }] };
      const read = vi.fn(() => [204, null]);
      mockApi(adminApi({ 'GET /notifications': () => state.reply(), 'POST /notifications/read': read }));
      renderApp('/admin/pagos');
      const user = userEvent.setup();
      const bell = await screen.findByRole('button', { name: 'Avisos (1 sin leer)' });
      return { state, read, user, bell, box: () => within(screen.getByRole('dialog', { name: 'Avisos' })) };
    }
    const both = [200, { unread: 2, notifications: [fresh, before] }];

    it('se ve al abrirla, y recién ahí queda leído', async () => {
      const { state, read, user, bell, box } = await open();
      state.reply = () => both;
      await user.click(bell);
      expect(await box().findByText(/Uno que recién llegó/)).toBeInTheDocument();
      expect(box().getAllByText('Nuevo:')).toHaveLength(2);
      await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
      expect(read.mock.calls[0][0]).toEqual({ until: fresh.createdAt });
    });

    it('sin señal se ve lo que había, y no se marca nada', async () => {
      const { state, read, user, bell, box } = await open();
      state.reply = vi.fn(() => [500, { error: { message: 'Se cortó.' } }]);
      await user.click(bell);
      await waitFor(() => expect(state.reply).toHaveBeenCalled());
      expect(box().getByText(/Uno de antes/)).toBeInTheDocument();
      expect(read).not.toHaveBeenCalled();
    });

    it.each([
      ['la cierra', 'button', 'Listo'],
      ['se va por el de antes', 'link', 'Ver en Pagos: Uno de antes'],
    ])('si %s antes de que llegue, queda leído solo el que vio', async (_what, role, name) => {
      const { state, read, user, bell, box } = await open();
      const arrive = [];
      state.reply = () =>
        new Promise((done) =>
          arrive.push(() =>
            done(
              read.mock.calls.length
                ? [200, { unread: 1, notifications: [fresh, { ...before, read: true }] }]
                : both,
            ),
          ),
        );
      await user.click(bell);
      await user.click(box().getByRole(role, { name }));
      await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
      expect(read.mock.calls[0][0]).toEqual({ until: before.createdAt });
      for (const answer of arrive) answer();
      expect(await screen.findByRole('button', { name: 'Avisos (1 sin leer)' })).toBeInTheDocument();
    });
  });

  it('la administradora ve los mails que mandó el sistema', async () => {
    mockApi(
      adminApi({
        'GET /notifications/emails': () => [
          200,
          {
            emails: [
              {
                id: 'm1',
                to: 'laura@demo.com',
                subject: 'Reserva confirmada',
                body: 'Hola Laura:\n\nTu reserva quedó confirmada.',
                provider: 'consola',
                status: 'enviado',
                at: '2026-11-25T12:00:00Z',
              },
              {
                id: 'm2',
                to: 'laura@demo.com',
                subject: 'Factura del alquiler de octubre de 2026',
                body: 'Hola Laura:\n\nSe emitió la factura.',
                provider: 'resend',
                status: 'enviado',
                files: ['Factura - Laura Gómez - octubre de 2026.pdf'],
                at: '2026-11-02T12:00:00Z',
              },
            ],
          },
        ],
      }),
    );
    renderApp('/admin/agenda');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Avisos' }));
    await user.click(screen.getByRole('button', { name: /Mails enviados/ }));
    const dialog = screen.getByRole('dialog', { name: 'Mails enviados' });
    expect(await within(dialog).findByText('Reserva confirmada')).toBeInTheDocument();
    expect(within(dialog).getAllByText('Para laura@demo.com')).toHaveLength(2);
    // Lo que se mandó adjunto se ve en ese mail, y en los demás no se nombra.
    expect(within(dialog).getAllByText('Adjunto:')).toHaveLength(1);
    const invoice = within(dialog).getByText('Factura del alquiler de octubre de 2026').closest('details');
    expect(invoice).toHaveTextContent('Adjunto: Factura - Laura Gómez - octubre de 2026.pdf');
    expect(within(dialog).getByText(/quedan registrados acá pero no salen/)).toBeInTheDocument();
  });
});
