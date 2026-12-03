import { hashPassword } from '../src/services/auth.service.js';
import { User } from '../src/DAO/mongo/models/index.js';
import { ask, askSecret } from './ask.js';

const ROLE_LABEL = { admin: 'administración', tenant: 'inquilino' };

/**
 * Pide los datos de una cuenta de administración y la crea. Si el mail ya tiene una cuenta
 * (por ejemplo, una de inquilino creada al probar el registro), ofrece convertirla: mantiene su
 * contraseña, así que no hace falta escribir ninguna.
 * Devuelve { name, email, promoted } o null si no se hizo nada.
 */
export async function createOrPromoteAdmin({ nameQuestion, emailQuestion, defaultName = '' }) {
  const email = (await ask(emailQuestion)).toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    console.error('El mail no parece válido.');
    return null;
  }

  const existing = await User.findOne({ email });
  if (existing) {
    if (existing.role === 'admin') {
      console.log(`${email} ya es una cuenta de administración: entrá con su contraseña.`);
      return null;
    }
    console.log(
      `Ya hay una cuenta con ese mail: ${existing.name} (${ROLE_LABEL[existing.role] ?? existing.role}, ${existing.status}).`,
    );
    const ok = (await ask('¿La convierto en cuenta de administración? Mantiene su contraseña. (s/N): '))
      .toLowerCase()
      .startsWith('s');
    if (!ok) return null;
    existing.role = 'admin';
    existing.status = 'aprobado';
    existing.emailVerified = true;
    await existing.save();
    return { name: existing.name, email, promoted: true };
  }

  const name = (await ask(nameQuestion)) || defaultName;
  if (!name) {
    console.error('Falta el nombre.');
    return null;
  }
  const password = await askSecret('Contraseña (mínimo 8 caracteres): ');
  if (password.length < 8 || password !== (await askSecret('Repetila: '))) {
    console.error('La contraseña es corta o no coincide.');
    return null;
  }
  await User.create({
    role: 'admin',
    status: 'aprobado',
    name,
    email,
    emailVerified: true,
    passwordHash: await hashPassword(password),
  });
  return { name, email, promoted: false };
}
