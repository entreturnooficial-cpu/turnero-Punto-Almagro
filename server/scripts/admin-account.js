import { hashPassword } from '../src/services/auth.service.js';
import { User } from '../src/DAO/mongo/models/index.js';
import { ask, askSecret } from './ask.js';

const ROLE_LABEL = { admin: 'administración', tenant: 'profesional' };
const SUPPORT_QUESTION =
  '¿Es una cuenta de soporte de Entreturno (no recibe los avisos si está la dueña)? (s/N): ';
const siNo = (answer) => /^s/i.test(String(answer ?? '').trim());

/**
 * Pide los datos de una cuenta de administración y la crea. Según el mail:
 *  - si ya es de administración, solo permite marcarla o desmarcarla como soporte;
 *  - si es de una profesional (por ejemplo, una creada al probar el registro), ofrece convertirla:
 *    mantiene su contraseña, así que no hace falta escribir ninguna;
 *  - si no existe, la crea con la contraseña que se elija.
 * Las cuentas de SOPORTE no reciben los avisos de la administración mientras haya otra administradora.
 * Devuelve { name, email, support, action: 'soporte' | 'convertida' | 'creada' } o null si no se hizo nada.
 */
export async function createOrPromoteAdmin({ nameQuestion, emailQuestion, defaultName = '' }) {
  const email = (await ask(emailQuestion)).toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    console.error('El mail no parece válido.');
    return null;
  }

  const existing = await User.findOne({ email });
  if (existing?.role === 'admin') {
    console.log(`Esa cuenta ya es de administración${existing.support ? ' (soporte)' : ''}.`);
    existing.support = siNo(await ask(SUPPORT_QUESTION));
    await existing.save();
    return { name: existing.name, email, support: existing.support, action: 'soporte' };
  }
  if (existing) {
    console.log(
      `Ya hay una cuenta con ese mail: ${existing.name} (${ROLE_LABEL[existing.role] ?? existing.role}, ${existing.status}).`,
    );
    if (!siNo(await ask('¿La convierto en cuenta de administración? Mantiene su contraseña. (s/N): '))) {
      return null;
    }
    existing.role = 'admin';
    existing.status = 'aprobado';
    existing.emailVerified = true;
    existing.support = siNo(await ask(SUPPORT_QUESTION));
    await existing.save();
    return { name: existing.name, email, support: existing.support, action: 'convertida' };
  }

  const name = (await ask(nameQuestion)) || defaultName;
  if (!name) {
    console.error('Falta el nombre.');
    return null;
  }
  const support = siNo(await ask(SUPPORT_QUESTION));
  const password = await askSecret('Contraseña (mínimo 8 caracteres): ');
  if (password.length < 8 || password !== (await askSecret('Repetila: '))) {
    console.error('La contraseña es corta o no coincide.');
    return null;
  }
  await User.create({
    role: 'admin',
    support,
    status: 'aprobado',
    name,
    email,
    emailVerified: true,
    passwordHash: await hashPassword(password),
  });
  return { name, email, support, action: 'creada' };
}

/** Texto final para la consola según lo que se hizo. */
export function adminDoneMessage({ name, email, support, action }) {
  const role = support
    ? 'soporte (no recibe los avisos si está la dueña)'
    : 'administración (recibe los avisos)';
  if (action === 'soporte') return `Listo: ${name} (${email}) quedó como ${role}.`;
  const how = action === 'convertida' ? 'con la contraseña que ya tenía' : 'con la contraseña que elegiste';
  return `Listo: ${name} (${email}) ya puede entrar ${how}, como ${role}.`;
}
