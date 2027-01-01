import { describe, it, expect, beforeEach } from 'vitest';
import { z } from 'zod';
import { makeApp, seed, loginAs } from './helpers.js';
import { Settings } from '../src/DAO/mongo/models/index.js';
import { validate } from '../src/middlewares/validate.middleware.js';

describe('los topes de Ajustes', () => {
  let yanina;
  beforeEach(async () => {
    const ctx = makeApp();
    await seed();
    yanina = await loginAs(ctx.app, 'yanina');
  });
  const save = (patch) => yanina.patch('/api/settings').send(patch);
  const saved = () => Settings.findOne({ key: 'main' });

  it('la seña va de 1 a 99 %: para no pedirla está «Nunca»', async () => {
    for (const depositPct of [0, 100]) {
      const res = await save({ depositPct });
      expect(res.status).toBe(400);
      expect(res.body.error.message).toBe(
        'La seña va de 1 a 99 %. Si no querés que dejen seña, elegí «Nunca: se paga el total».',
      );
    }
    expect((await saved()).depositPct).toBe(50);
    for (const depositPct of [1, 99]) expect((await save({ depositPct })).status).toBe(200);
  });

  it('una base que ya la tenía en 0 o en 100 puede cambiar lo demás, también desde una página vieja', async () => {
    for (const depositPct of [0, 100]) {
      await Settings.updateOne({ key: 'main' }, { depositPct, depositFrom: 1 });
      expect((await save({ cancelDays: 5 })).status).toBe(200);
      // La versión anterior de la página mandaba todos los campos, hubieran cambiado o no.
      expect((await save({ depositPct, depositFrom: 1, cancelDays: 6 })).status).toBe(200);
      expect(await saved()).toMatchObject({ depositPct, cancelDays: 6 });
      // Lo que no puede es seguir con esa seña si la toca.
      expect((await save({ depositPct, depositFrom: 4 })).status).toBe(400);
      expect((await save({ depositFrom: 4 })).status).toBe(400);
      expect((await save({ depositFrom: 4, depositPct: 30 })).status).toBe(200);
    }
  });

  it('sin seña, el porcentaje no molesta; al volver a pedirla tiene que servir', async () => {
    expect((await save({ depositFrom: null, depositPct: 0 })).status).toBe(200);
    expect((await save({ cancelDays: 3 })).status).toBe(200);
    expect((await save({ depositFrom: 1 })).status).toBe(400);
    expect((await save({ depositFrom: 1, depositPct: 40 })).status).toBe(200);
  });

  it.each([
    [{ cancelDays: 90 }, 'Anticipación para devolución total (días): ingresá un número entero de 0 a 60.'],
    [{ cancelDays: 2.5 }, 'Anticipación para devolución total (días): ingresá un número entero de 0 a 60.'],
    [{ rescheduleDaysBefore: 61 }, 'Cambiar de día hasta (días antes): ingresá un número entero de 0 a 60.'],
    [{ lateRefundPct: 120 }, 'Devolución si pagó el total y cancela tarde: ingresá un número de 0 a 100.'],
    [{ bookingWeeksAhead: 0 }, 'Se puede reservar hasta (semanas): ingresá un número entero de 1 a 52.'],
    [
      { billing: { pointOfSale: 0 } },
      'Punto de venta (web services): ingresá un número entero de 1 a 99998.',
    ],
    [{ terms: '  ' }, 'Los términos no pueden quedar vacíos.'],
    [{ privacyText: 'x' }, 'El aviso de datos personales es demasiado corto.'],
  ])('%o: dice qué campo está mal', async (patch, message) => {
    const res = await save(patch);
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe(message);
  });

  it('el precio de un equipo también se explica', async () => {
    const message = async (pricePerHour) =>
      (await yanina.post('/api/catalog/machines').send({ name: 'Sculp', pricePerHour })).body.error.message;
    expect(await message(10_000_001)).toBe('Revisá el precio por hora.');
    expect(await message(2.5)).toBe('El precio por hora va sin centavos.');
  });
});

describe('un campo sin su propio texto', () => {
  /** Lo que se contesta si eso no pasa esa regla. */
  const answer = (rule, value) => {
    let error;
    validate({ body: z.object({ x: rule }).strict() })({ body: value }, null, (err) => (error = err));
    expect(error.status).toBe(400);
    return error.message;
  };

  it('se contesta en castellano', () => {
    expect(answer(z.string(), {})).toBe('Falta completar un dato.');
    expect(answer(z.string(), { x: 3 })).toBe('Hay un dato que no es válido.');
    expect(answer(z.string().max(1000), { x: 'a'.repeat(1001) })).toBe(
      'Hay un texto demasiado largo: entran hasta 1.000 letras.',
    );
    expect(answer(z.string().min(1), { x: '' })).toBe('Falta completar un dato.');
    expect(answer(z.number().max(60), { x: 90 })).toBe('Hay un número demasiado grande: puede ser hasta 60.');
    expect(answer(z.number().min(1), { x: 0 })).toBe('Hay un número demasiado chico: tiene que ser 1 o más.');
    expect(answer(z.number().int(), { x: 1.5 })).toBe(
      'Hay un dato que no es válido: tiene que ser un número entero.',
    );
    expect(answer(z.array(z.string()).max(2), { x: ['a', 'b', 'c'] })).toBe(
      'Elegiste demasiadas opciones: pueden ser hasta 2.',
    );
    expect(answer(z.array(z.string()).min(1), { x: [] })).toBe('Falta elegir al menos una opción.');
    expect(answer(z.enum(['a', 'b']), { x: 'c' })).toBe('Esa opción no es válida.');
    expect(answer(z.string().regex(/^a$/), { x: 'b' })).toBe('Hay un dato que no es válido.');
    expect(answer(z.string(), { x: 'a', y: 1 })).toBe(
      'La página cambió desde que la abriste: recargala y probá de nuevo.',
    );
  });
});
