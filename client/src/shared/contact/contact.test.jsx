import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { boxes, laura, settings } from '../../test/fixtures.js';
import { adminApi } from '../../test/admin-fixtures.js';
import { ErrorState, FormError } from '../ui/feedback.jsx';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear(); // la última marca que se vio, con su número
});

const NUMBER = '5491123456789';
const branding = { url: 'https://ejemplo.com', color: '', logo: null, covers: [] };
const down = () => [500, { error: { message: 'Se rompió' } }];
/** La página con esa sesión. whatsapp: el número de la administradora, como lo manda el servidor. */
function open(path, { user = laura, whatsapp = NUMBER, ...routes } = {}) {
  const fetch = mockApi({
    'GET /auth/session': () => [200, { user }],
    'GET /public/branding': () => [200, { ...branding, whatsapp }],
    'GET /settings': () => [200, { settings }],
    'GET /boxes': () => [200, { boxes }],
    'GET /catalog/machines': () => [200, { machines: [] }],
    'GET /notifications': () => [200, { notifications: [], unread: 0 }],
    'GET /bookings/mine': () => [200, { reservations: [] }],
    ...routes,
  });
  return { fetch, user: userEvent.setup(), ...renderApp(path) };
}
/** Con qué mensaje se abre el chat. */
const message = (link) => {
  const url = new URL(link.href);
  expect(url.origin + url.pathname).toBe(`https://wa.me/${NUMBER}`);
  return url.searchParams.get('text');
};
const link = (name = 'Escribinos por WhatsApp') => screen.findByRole('link', { name });

describe('escribirle a la administradora por WhatsApp', () => {
  it('se puede desde la entrada, sin cuenta', async () => {
    open('/registro', { user: null });
    expect(message(await link())).toBe('Hola. Te escribo desde la página de Punto Almagro.');
  });

  it('desde el reglamento y desde «Tu cuenta», y el mensaje ya dice quién es', async () => {
    const { user } = open('/reglamento', { user: { ...laura, name: 'Laura & Cía' } });
    expect(message(await link())).toBe(
      'Hola, soy Laura & Cía. Tengo una duda sobre el reglamento de Punto Almagro.',
    );
    await user.click(screen.getByRole('button', { name: 'Tu cuenta' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Tu cuenta' }));
    expect(message(dialog.getByRole('link', { name: 'Escribinos por WhatsApp' }))).toBe(
      'Hola, soy Laura & Cía. Te escribo desde la página de Punto Almagro.',
    );
  });

  it.each([
    ['pendiente', 'Te escribo por mi solicitud para alquilar en Punto Almagro.'],
    ['rechazado', 'Te escribo por mi solicitud para alquilar en Punto Almagro.'],
    ['suspendido', 'Te escribo porque mi cuenta de Punto Almagro está suspendida.'],
  ])('con la cuenta en «%s», también', async (status, about) => {
    open('/cuenta', { user: { ...laura, status } });
    expect(message(await link())).toBe(`Hola, soy Laura Gómez. ${about}`);
  });

  it('suspendida, también desde Mis reservas', async () => {
    open('/mis-reservas', { user: { ...laura, status: 'suspendido' } });
    expect(message(await link())).toMatch(/está suspendida\.$/);
  });

  it('si ella lo cambia, quien tenía la página abierta ve el nuevo al volver', async () => {
    let whatsapp = NUMBER;
    open('/registro', {
      user: null,
      'GET /public/branding': () => [200, { ...branding, whatsapp }],
    });
    expect((await link()).href).toContain(NUMBER);
    whatsapp = '5491198765432';
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 2 * 60_000 });
    window.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(screen.getByRole('link', { name: /WhatsApp/ }).href).toContain(whatsapp));
    vi.useRealTimers();
  });

  it('si el servidor no contesta, queda el último que se vio: es cuando más hace falta', async () => {
    localStorage.setItem('onzari-marca', JSON.stringify({ ...branding, whatsapp: NUMBER }));
    const { qc } = open('/registro', { user: null, 'GET /public/branding': down });
    await waitFor(() => expect(qc.getQueryState(['branding'])?.status).toBe('error'));
    expect((await link()).href).toContain(NUMBER);
  });

  it('si no cargó su número, no se ofrece en ningún lado', async () => {
    const { user } = open('/reglamento', { whatsapp: '' });
    await screen.findByRole('heading', { name: 'Cancelaciones' });
    expect(screen.queryByRole('heading', { name: '¿Te quedó alguna duda?' })).toBeNull();
    await user.click(await screen.findByRole('button', { name: 'Tu cuenta' }));
    await screen.findByRole('dialog', { name: 'Tu cuenta' });
    expect(screen.queryByRole('link', { name: /WhatsApp/ })).toBeNull();
  });

  it('un error que manda a hablar con ella dice cómo; los demás, no', async () => {
    const text = 'Ese equipo no tiene un precio cargado. Consultalo con la administración.';
    const { qc } = open('/ingresar', { user: null });
    await link();
    const { QueryClientProvider } = await import('@tanstack/react-query');
    const show = (ui) => render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
    show(<FormError>{text}</FormError>);
    expect(message(await link('Escribirle por WhatsApp'))).toBe(`Hola. La página me dice: «${text}»`);
    show(<FormError>Lo quita la administración: se devuelve todo.</FormError>);
    show(<FormError>Ese turno ya lo reservó otra persona.</FormError>);
    show(<ErrorState error={{ message: 'No pudimos conectarnos.' }} />);
    show(<ErrorState />);
    expect(screen.getAllByRole('link', { name: 'Escribirle por WhatsApp' })).toHaveLength(1);
    show(<ErrorState error={{ message: 'Tu cuenta está suspendida. Comunicate con la administración.' }} />);
    expect(screen.getAllByRole('link', { name: 'Escribirle por WhatsApp' })).toHaveLength(2);
  });
});

describe('Ajustes → Contacto', () => {
  const WRONG = 'Revisá el WhatsApp: escribilo con el código de área, por ejemplo 11 2345-6789.';
  /** El servidor: guarda lo que llega y devuelve también el número para el link. change: desde otro lado. */
  async function openSettings({ 'PATCH /settings': patchSettings, ...start } = {}) {
    let db = { ...settings, whatsapp: '', contactEmail: '', ...start };
    const now = () => {
      const digits = db.whatsapp.replace(/\D/g, '');
      return { settings: { ...db, whatsappLink: digits && `549${digits}` } };
    };
    const fetch = mockApi(
      adminApi({
        'GET /settings': () => [200, now()],
        'PATCH /settings': (patch) => {
          if (patchSettings) return patchSettings(patch);
          if (/^\d{4}-\d{4}$/.test(patch.whatsapp)) return [400, { error: { message: WRONG } }];
          db = { ...db, ...patch };
          return [200, now()];
        },
        'GET /public/branding': () => [200, { ...branding, whatsapp: now().settings.whatsappLink }],
      }),
    );
    const { qc } = renderApp('/admin/ajustes');
    const change = (patch) => {
      db = { ...db, ...patch };
      return act(() => qc.invalidateQueries({ queryKey: ['settings'] }));
    };
    const number = await screen.findByLabelText('Tu WhatsApp');
    const sent = () =>
      fetch.mock.calls.filter(([, o]) => o?.method === 'PATCH').map(([, o]) => JSON.parse(o.body));
    const mail = screen.getByLabelText('Mail donde te llegan las respuestas');
    return { number, mail, sent, change, user: userEvent.setup() };
  }
  const save = (user) => user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  const tryIt = () => screen.queryByRole('link', { name: 'Probarlo: se tiene que abrir tu chat' });

  it('carga su WhatsApp y su mail, y lo puede probar apenas lo guarda', async () => {
    const { number, mail, sent, user } = await openSettings();
    expect(tryIt()).toBeNull();
    await user.type(number, ' 11 2345-6789');
    await user.type(mail, 'Yanina@Ejemplo.com');
    expect(tryIt()).toBeNull(); // todavía no está guardado
    await save(user);
    await waitFor(() => expect(tryIt()).toHaveAttribute('href', `https://wa.me/${NUMBER}`));
    expect(sent()).toEqual([{ whatsapp: '11 2345-6789', contactEmail: 'yanina@ejemplo.com' }]);
    expect(screen.queryByText('Tenés cambios sin guardar.')).toBeNull();
  });

  it('mientras lo cambia no ofrece probar el de antes, y lo puede sacar', async () => {
    const { number, sent, user } = await openSettings({ whatsapp: '11 2345-6789' });
    await waitFor(() => expect(tryIt()).toBeInTheDocument());
    await user.clear(number);
    expect(tryIt()).toBeNull();
    await save(user);
    await waitFor(() => expect(sent()).toEqual([{ whatsapp: '' }]));
  });

  it('si lo cambió desde el celular, acá también cambia: el campo, y el que se prueba', async () => {
    const { number, mail, sent, change, user } = await openSettings();
    // Escritos con un espacio y mayúsculas de más: se guardan limpios, y no cuentan como algo sin guardar.
    await user.type(number, ' 11 2345-6789');
    await user.type(mail, 'Yanina@Ejemplo.com');
    await save(user);
    await waitFor(() => expect(tryIt()).toBeInTheDocument());
    await change({ whatsapp: '11 9876-5432', contactEmail: 'otra@ejemplo.com' });
    await waitFor(() => expect(number).toHaveValue('11 9876-5432'));
    expect(mail).toHaveValue('otra@ejemplo.com');
    expect(tryIt()).toHaveAttribute('href', 'https://wa.me/5491198765432');
    expect(screen.queryByText('Tenés cambios sin guardar.')).toBeNull();
    await change({ whatsapp: '' });
    await waitFor(() => expect(number).toHaveValue(''));
    expect(tryIt()).toBeNull();
    expect(sent()).toHaveLength(1);
  });

  it('si lo escribió mal, lo dice hasta que lo corrige', async () => {
    const { number, user } = await openSettings();
    await user.type(number, '2345-6789');
    await save(user);
    expect(await screen.findByText(WRONG)).toBeInTheDocument();
    await user.type(number, '1');
    expect(screen.queryByText(WRONG)).toBeNull();
  });

  it('si lo corrige mientras se guarda, el error de lo que había mandado ya no corre', async () => {
    let answer;
    const { number, user } = await openSettings({
      'PATCH /settings': () => new Promise((done) => (answer = done)),
    });
    await user.type(number, '2345-6789');
    await save(user);
    await user.clear(number);
    await user.type(number, '11 2345-6789');
    await act(async () => answer([400, { error: { message: WRONG } }]));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled());
    expect(screen.queryByText(WRONG)).toBeNull();
  });

  it('a ella no se le ofrece escribirse', async () => {
    const { user } = await openSettings({ whatsapp: '11 2345-6789' });
    await waitFor(() => expect(tryIt()).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Tu cuenta' }));
    await screen.findByRole('dialog', { name: 'Tu cuenta' });
    expect(screen.queryByRole('link', { name: 'Escribinos por WhatsApp' })).toBeNull();
  });
});
