import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';

afterEach(() => vi.unstubAllGlobals());

const laura = { id: 'u1', name: 'Laura Gómez', email: 'laura@demo.com', role: 'tenant', status: 'aprobado' };
const yanina = {
  id: 'u0',
  name: 'Yanina Onzari',
  email: 'yanina@demo.com',
  role: 'admin',
  status: 'aprobado',
};
const nadie = { 'GET /auth/session': () => [200, { user: null }] };

describe('ingresar', () => {
  it('con datos correctos entra y va al inicio de su rol', async () => {
    const fetch = mockApi({ ...nadie, 'POST /auth/login': () => [200, { user: yanina }] });
    renderApp('/ingresar');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Mail'), 'yanina@demo.com');
    await user.type(screen.getByLabelText('Contraseña'), 'demo1234');
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));
    expect(await screen.findByRole('heading', { name: '¿Cuál querés ver, Yanina?' })).toBeInTheDocument();
    const login = fetch.mock.calls.find(([url]) => url.endsWith('/auth/login'));
    expect(JSON.parse(login[1].body)).toEqual({ email: 'yanina@demo.com', password: 'demo1234' });
  });

  it('muestra el error de la API', async () => {
    mockApi({
      ...nadie,
      'POST /auth/login': () => [401, { error: { message: 'El mail o la contraseña no son correctos.' } }],
    });
    renderApp('/ingresar');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Mail'), 'laura@demo.com');
    await user.type(screen.getByLabelText('Contraseña'), 'otra');
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('El mail o la contraseña no son correctos.');
  });

  it('valida el mail antes de mandar', async () => {
    const fetch = mockApi(nadie);
    renderApp('/ingresar');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Mail'), 'laura');
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Revisá el mail');
    expect(fetch.mock.calls.some(([url]) => url.endsWith('/auth/login'))).toBe(false);
  });

  it('muestra u oculta la contraseña', async () => {
    mockApi(nadie);
    renderApp('/ingresar');
    const user = userEvent.setup();
    const input = await screen.findByLabelText('Contraseña');
    expect(input).toHaveAttribute('type', 'password');
    await user.click(screen.getByRole('button', { name: 'Mostrar contraseña' }));
    expect(input).toHaveAttribute('type', 'text');
    // A la vista, el teclado del celular no la corrige ni le pone mayúscula.
    expect(input).toHaveAttribute('autocapitalize', 'none');
    expect(input).toHaveAttribute('autocorrect', 'off');
    expect(input).toHaveAttribute('spellcheck', 'false');
  });

  it('vuelve a la página que quería ver después de ingresar', async () => {
    mockApi({ ...nadie, 'POST /auth/login': () => [200, { user: laura }] });
    renderApp('/mis-reservas');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Mail'), 'laura@demo.com');
    await user.type(screen.getByLabelText('Contraseña'), 'demo1234');
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));
    expect(await screen.findByRole('heading', { name: 'Mis reservas' })).toBeInTheDocument();
  });
});

const signup = {
  'GET /public/signup': () => [
    200,
    {
      privacy: { version: 2, text: 'Aviso de privacidad (Ley 25.326). Responsable: Yanina Onzari.' },
    },
  ],
};

async function fillRegister(user, { cuit = '20-12345678-6', password = 'claveSegura1' } = {}) {
  await user.type(await screen.findByLabelText('Nombre y apellido'), 'Paula Herrera');
  await user.type(screen.getByLabelText('Profesión o especialidad'), 'Psicóloga');
  await user.type(screen.getByLabelText('Mail'), 'paula@demo.com');
  await user.type(screen.getByLabelText('Teléfono'), '11 5555-9999');
  await user.type(screen.getByLabelText('CUIT'), cuit);
  await user.selectOptions(screen.getByLabelText('Condición frente al IVA'), 'monotributo');
  await user.type(screen.getByLabelText('Contraseña'), password);
}

describe('pedir acceso', () => {
  it('manda la solicitud con la profesión, la CUIT y el aviso aceptado, y pide confirmar el mail', async () => {
    const fetch = mockApi({
      ...nadie,
      ...signup,
      'POST /auth/register': () => [201, { pending: true, email: 'paula@demo.com' }],
      'POST /auth/resend-confirmation': () => [200, { message: 'ok' }],
    });
    renderApp('/registro');
    const user = userEvent.setup();
    await fillRegister(user);
    await user.click(screen.getByRole('checkbox', { name: /Leí y acepto/ }));
    await user.click(screen.getByRole('button', { name: 'Enviar solicitud' }));
    expect(await screen.findByRole('heading', { name: 'Confirmá tu mail' })).toBeInTheDocument();
    expect(screen.getByText(/paula@demo.com/)).toBeInTheDocument();
    const call = fetch.mock.calls.find(([url]) => url.endsWith('/auth/register'));
    expect(JSON.parse(call[1].body)).toMatchObject({
      name: 'Paula Herrera',
      password: 'claveSegura1',
      profession: 'Psicóloga',
      cuit: '20-12345678-6',
      ivaCondition: 'monotributo',
      acceptPrivacy: true,
      privacyVersion: 2,
    });
    // Sin confirmar el mail no hay sesión: no ve las secciones
    expect(screen.queryByRole('link', { name: 'Reservar' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Mandarlo de nuevo/ }));
    expect(fetch.mock.calls.some(([url]) => url.endsWith('/auth/resend-confirmation'))).toBe(true);
  });

  it('si el aviso de datos todavía no llegó, lo espera y manda la solicitud', async () => {
    let arrive;
    const late = new Promise((done) => (arrive = done));
    const fetch = mockApi({
      ...nadie,
      'GET /public/signup': async () => {
        await late;
        return signup['GET /public/signup']();
      },
      'POST /auth/register': () => [201, { pending: true, email: 'paula@demo.com' }],
    });
    renderApp('/registro');
    const user = userEvent.setup();
    await fillRegister(user);
    await user.click(screen.getByRole('checkbox', { name: /Leí y acepto/ }));
    await user.click(screen.getByRole('button', { name: 'Enviar solicitud' }));
    expect(screen.queryByText(/No pudimos cargar/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enviar solicitud' })).toBeDisabled(); // se ve que está en eso
    arrive();
    expect(await screen.findByRole('heading', { name: 'Confirmá tu mail' })).toBeInTheDocument();
    const call = fetch.mock.calls.find(([url]) => url.endsWith('/auth/register'));
    expect(JSON.parse(call[1].body)).toMatchObject({ privacyVersion: 2 });
  });

  it('pide todos los datos, una CUIT válida, 8 caracteres y aceptar el aviso', async () => {
    const fetch = mockApi({ ...nadie, ...signup });
    renderApp('/registro');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Enviar solicitud' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Completá todos los datos.');

    await fillRegister(user, { cuit: '20-12345678-0', password: 'corta' });
    await user.click(screen.getByRole('button', { name: 'Enviar solicitud' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Revisá la CUIT');

    const cuit = screen.getByLabelText('CUIT');
    await user.clear(cuit);
    await user.type(cuit, '20-12345678-6');
    await user.click(screen.getByRole('button', { name: 'Enviar solicitud' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('al menos 8 caracteres');

    const pass = screen.getByLabelText('Contraseña');
    await user.clear(pass);
    await user.type(pass, 'claveSegura1');
    await user.click(screen.getByRole('button', { name: 'Enviar solicitud' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('aceptá el aviso de datos personales');
    expect(fetch.mock.calls.some(([url]) => url.endsWith('/auth/register'))).toBe(false);
  });

  it('el link del mail confirma la cuenta y entra', async () => {
    const fetch = mockApi({
      ...nadie,
      'POST /auth/confirm': () => [200, { user: { ...laura, status: 'pendiente' } }],
    });
    renderApp('/confirmar?token=abc123');
    expect(await screen.findByRole('heading', { name: 'Tu solicitud está en revisión' })).toBeInTheDocument();
    const call = fetch.mock.calls.find(([url]) => url.endsWith('/auth/confirm'));
    expect(JSON.parse(call[1].body)).toEqual({ token: 'abc123' });
  });

  it('un link vencido lo explica', async () => {
    mockApi({
      ...nadie,
      'POST /auth/confirm': () => [400, { error: { message: 'El link venció o ya se usó.' } }],
    });
    renderApp('/confirmar?token=viejo');
    expect(await screen.findByRole('heading', { name: 'El link no sirve' })).toBeInTheDocument();
    expect(screen.getByText('El link venció o ya se usó.')).toBeInTheDocument();
  });

  it('si no confirmó el mail, al ingresar ofrece mandar el link de nuevo', async () => {
    const fetch = mockApi({
      ...nadie,
      'POST /auth/login': () => [
        403,
        { error: { code: 'EMAIL_NOT_VERIFIED', message: 'Antes de entrar, confirmá tu mail.' } },
      ],
      'POST /auth/resend-confirmation': () => [200, { message: 'ok' }],
    });
    renderApp('/ingresar');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Mail'), 'paula@demo.com');
    await user.type(screen.getByLabelText('Contraseña'), 'claveSegura1');
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));
    await user.click(await screen.findByRole('button', { name: /Mandar el link de nuevo/ }));
    const call = fetch.mock.calls.find(([url]) => url.endsWith('/auth/resend-confirmation'));
    expect(JSON.parse(call[1].body)).toEqual({ email: 'paula@demo.com' });
  });
});

describe('recuperar y restablecer la contraseña', () => {
  it('pide el link y avisa que revise el mail', async () => {
    mockApi({ ...nadie, 'POST /auth/forgot': () => [200, { message: 'ok' }] });
    renderApp('/recuperar');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Mail'), 'laura@demo.com');
    await user.click(screen.getByRole('button', { name: 'Enviar link' }));
    expect(await screen.findByRole('heading', { name: 'Revisá tu mail' })).toBeInTheDocument();
    expect(screen.getByText('laura@demo.com')).toBeInTheDocument();
  });

  it('sin token avisa que el link no es válido', async () => {
    mockApi(nadie);
    renderApp('/restablecer');
    expect(await screen.findByRole('heading', { name: 'El link no es válido' })).toBeInTheDocument();
  });

  it('con token guarda la contraseña nueva y entra', async () => {
    const fetch = mockApi({ ...nadie, 'POST /auth/reset': () => [200, { user: laura }] });
    renderApp('/restablecer?token=abcdefghijklmnopqrstuvwxyz');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Contraseña nueva'), 'otraClave123');
    await user.type(screen.getByLabelText('Repetila'), 'otraClave123');
    await user.click(screen.getByRole('button', { name: 'Guardar contraseña' }));
    expect(await screen.findByRole('heading', { name: '¿Dónde vas a atender, Laura?' })).toBeInTheDocument();
    const call = fetch.mock.calls.find(([url]) => url.endsWith('/auth/reset'));
    expect(JSON.parse(call[1].body)).toEqual({
      token: 'abcdefghijklmnopqrstuvwxyz',
      password: 'otraClave123',
    });
  });

  it('avisa si las contraseñas no coinciden', async () => {
    mockApi(nadie);
    renderApp('/restablecer?token=abcdefghijklmnopqrstuvwxyz');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Contraseña nueva'), 'otraClave123');
    await user.type(screen.getByLabelText('Repetila'), 'otraClave124');
    await user.click(screen.getByRole('button', { name: 'Guardar contraseña' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Las contraseñas no coinciden.');
  });
});

describe('estado de la cuenta', () => {
  it('una cuenta suspendida ve su aviso y puede salir', async () => {
    mockApi({
      'GET /auth/session': () => [200, { user: { ...laura, status: 'suspendido' } }],
      'POST /auth/logout': () => [204, null],
    });
    renderApp('/agenda');
    expect(await screen.findByRole('heading', { name: 'Tu cuenta está suspendida' })).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Salir' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Ingresar' })).toBeInTheDocument());
  });

  it('"Revisar si ya me aprobaron" vuelve a consultar y entra si la aprobaron', async () => {
    let status = 'pendiente';
    mockApi({ 'GET /auth/session': () => [200, { user: { ...laura, status } }] });
    renderApp('/cuenta');
    expect(await screen.findByRole('heading', { name: 'Tu solicitud está en revisión' })).toBeInTheDocument();
    status = 'aprobado';
    await userEvent.setup().click(screen.getByRole('button', { name: 'Revisar si ya me aprobaron' }));
    expect(await screen.findByRole('heading', { name: '¿Dónde vas a atender, Laura?' })).toBeInTheDocument();
  });
});
