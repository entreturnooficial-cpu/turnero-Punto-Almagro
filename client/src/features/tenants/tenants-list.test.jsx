import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { adminApi, tenants } from '../../test/admin-fixtures.js';

afterEach(() => vi.unstubAllGlobals());

const [laura, martin, paula] = tenants;
const many = Array.from({ length: 10 }, (_, i) => ({
  ...laura,
  id: `x${i}`,
  name: `Colega ${i}`,
  email: `colega${i}@ejemplo.com`,
  profession: 'Masajista',
  activeReservations: i,
}));

describe('profesionales: la lista', () => {
  it('las reservas activas son las que cuenta el servidor, sin pedir la lista entera', async () => {
    const fetch = mockApi(
      adminApi({ 'GET /users': () => [200, { users: [{ ...laura, activeReservations: 612 }] }] }),
    );
    renderApp('/admin/profesionales');
    expect(await screen.findByRole('cell', { name: '612' })).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Suspender' }));
    expect(screen.getByRole('dialog')).toHaveTextContent(
      'Tiene 612 reservas por delante: las confirmadas siguen en pie.',
    );
    expect(fetch.mock.calls.some(([url]) => /\/bookings\?/.test(url))).toBe(false);
  });

  describe('el buscador', () => {
    const names = () =>
      screen
        .getAllByRole('row')
        .slice(1)
        .map((r) => within(r).getAllByRole('button')[0].textContent);
    const open = async (users) => {
      mockApi(adminApi({ 'GET /users': () => [200, { users }] }));
      renderApp('/admin/profesionales');
      await screen.findByRole('table');
      return userEvent.setup();
    };

    it('aparece recién con más de diez', async () => {
      await open([...many, paula]); // Paula está pendiente: va arriba, no en esta lista
      expect(screen.queryByLabelText('Buscar profesionales')).not.toBeInTheDocument();
    });

    it('encuentra por nombre, mail o profesión, sin importar tildes ni mayúsculas', async () => {
      const user = await open([...many, laura, martin]);
      const box = screen.getByLabelText('Buscar profesionales');
      for (const [text, found] of [
        ['gomez LAURA', ['Laura Gómez']],
        ['martin@demo', ['Martín Ruiz']],
        ['psicologa', ['Laura Gómez']],
        ['colega7', ['Colega 7']],
      ]) {
        await user.clear(box);
        await user.type(box, text);
        expect(names()).toEqual(found);
      }
      await user.clear(box);
      await user.type(box, 'zzz');
      expect(screen.getByText('No hay nadie con «zzz».')).toBeInTheDocument();
      await user.clear(box);
      await user.type(box, '  ');
      expect(names()).toHaveLength(12);
    });
  });

  it('si el mail de aprobada no salió, lo dice', async () => {
    const approve = async (mailed) => {
      mockApi(
        adminApi({
          'PATCH /users/u3/status': () => [200, { user: { ...paula, status: 'aprobado' }, mailed }],
        }),
      );
      const { unmount } = renderApp('/admin/profesionales');
      await userEvent.setup().click(await screen.findByRole('button', { name: 'Aprobar' }));
      const toast = (await screen.findByText(/^Se aprobó la cuenta de Paula Herrera/)).closest('.toast');
      const said = [toast.textContent, toast.className];
      unmount();
      return said;
    };
    expect(await approve(false)).toEqual([
      'Se aprobó la cuenta de Paula Herrera, pero el mail no salió: avisale vos.',
      'toast error',
    ]);
    expect(await approve(true)).toEqual([
      'Se aprobó la cuenta de Paula Herrera. Se le avisó por mail.',
      'toast ok',
    ]);
  });
});

describe('«Cambiar datos»', () => {
  const summary = { paid: 0, hours: 0, cancelled: 0, total: 0, upcoming: [], debt: 0, consent: null };
  async function edit(user) {
    const patches = [];
    mockApi(
      adminApi({
        'GET /users': () => [200, { users: [user] }],
        'GET /users/u1/summary': () => [200, { user, ...summary }],
        'PATCH /users/u1/profile': (b) => {
          patches.push(b);
          return [200, { user: { ...user, ...b } }];
        },
      }),
    );
    renderApp('/admin/profesionales');
    const ev = userEvent.setup();
    await ev.click(await screen.findByRole('button', { name: 'Laura Gómez' }));
    await ev.click(await screen.findByRole('button', { name: 'Cambiar datos' }));
    const form = within(screen.getByRole('dialog', { name: 'Datos de Laura Gómez' }));
    const save = () => ev.click(form.getByRole('button', { name: 'Guardar' }));
    return { ev, form, save, patches };
  }
  const complete = { ...laura, cuit: '27123456780', ivaCondition: 'monotributo', address: 'Calle 1' };

  it.each([
    ['CUIT', (ev, field) => ev.clear(field)],
    ['Domicilio fiscal', (ev, field) => ev.clear(field)],
    ['Condición frente al IVA', (ev, field) => ev.selectOptions(field, '')],
  ])('vaciar «%s» avisa que no se puede, en vez de decir que se guardó', async (label, empty) => {
    const { ev, form, save, patches } = await edit(complete);
    await empty(ev, form.getByLabelText(label));
    await save();
    expect(form.getByRole('alert')).toHaveTextContent(
      'La CUIT, la condición frente al IVA y el domicilio se pueden cambiar, pero no dejar vacíos.',
    );
    expect(patches).toEqual([]);
    expect(screen.queryByText(/Se guardaron los datos/)).not.toBeInTheDocument();
  });

  it('corrige el teléfono, con la misma regla que al registrarse', async () => {
    const { ev, form, save, patches } = await edit(laura);
    const phone = form.getByLabelText('Teléfono');
    expect(phone).toHaveValue('11 5555-0001');
    for (const wrong of ['5555-000', null]) {
      await ev.clear(phone);
      if (wrong) await ev.type(phone, wrong);
      await save();
      expect(form.getByRole('alert')).toHaveTextContent(
        'Revisá el teléfono: tiene que tener al menos 8 números.',
      );
    }
    expect(patches).toEqual([]);
    await ev.type(phone, ' 11 4444-7777 ');
    await save();
    expect(await screen.findByText('Se guardaron los datos de Laura Gómez.')).toBeInTheDocument();
    expect(patches).toEqual([{ phone: '11 4444-7777' }]);
  });

  it('un teléfono viejo que no cumple la regla no traba lo demás', async () => {
    const { ev, form, save, patches } = await edit({ ...laura, phone: '4861-12' });
    await ev.type(form.getByLabelText('Domicilio fiscal'), 'Calle 2');
    await save();
    expect(await screen.findByText('Se guardaron los datos de Laura Gómez.')).toBeInTheDocument();
    expect(patches).toEqual([{ address: 'Calle 2' }]);
  });

  it('lo que no tocó no va: el teléfono y el domicilio los puede haber cambiado ella mientras tanto', async () => {
    const { ev, form, save, patches } = await edit(complete);
    await ev.selectOptions(form.getByLabelText('Condición frente al IVA'), 'exento');
    await save();
    expect(await screen.findByText('Se guardaron los datos de Laura Gómez.')).toBeInTheDocument();
    expect(patches).toEqual([{ cuit: '27-12345678-0', ivaCondition: 'exento' }]);
  });

  it('desde Facturación, para completar lo que falta, no pide el teléfono', async () => {
    const tenant = { id: laura.id, name: laura.name, cuit: '27123456780', ivaCondition: 'monotributo' };
    const turns = { amount: 40000, hours: 4, reservations: ['r1'], items: [], invoice: null };
    const rows = [{ tenant, ...turns, missing: 'domicilio fiscal' }];
    mockApi(adminApi({ 'GET /invoices': () => [200, { mode: 'prueba', rows }] }));
    renderApp('/admin/facturacion');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Completar datos' }));
    const form = within(screen.getByRole('dialog', { name: 'Datos para facturar a Laura Gómez' }));
    expect(form.getByLabelText('CUIT')).toBeInTheDocument();
    expect(form.queryByLabelText('Teléfono')).not.toBeInTheDocument();
  });

  it('sin nada cargado no dice que guardó; con un dato solo, lo guarda', async () => {
    const { ev, form, save, patches } = await edit(laura);
    await save();
    expect(form.getByRole('alert')).toHaveTextContent('Todavía no cargaste ningún dato.');
    await ev.type(form.getByLabelText('Domicilio fiscal'), 'Calle 2');
    await save();
    expect(await screen.findByText('Se guardaron los datos de Laura Gómez.')).toBeInTheDocument();
    expect(patches).toEqual([{ address: 'Calle 2' }]);
  });
});
