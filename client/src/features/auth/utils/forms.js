/** Datos del formulario como objeto, con los textos recortados (las contraseñas, tal cual). */
export function formValues(form) {
  return Object.fromEntries(
    [...new FormData(form)].map(([k, v]) => [
      k,
      typeof v === 'string' && !/password/i.test(k) ? v.trim() : v,
    ]),
  );
}

export const looksLikeEmail = (v) => /^\S+@\S+\.\S+$/.test(v);
export const MIN_PASSWORD = 8;
/** Qué le falta a ese teléfono (null si está bien). La misma regla que la API. */
export const phoneProblem = (v) =>
  v.replace(/\D/g, '').length < 8 ? 'Revisá el teléfono: tiene que tener al menos 8 números.' : null;

/**
 * Marca un campo con error (aria-invalid) y le pasa el foco, para que se sepa cuál corregir.
 * Antes saca las marcas anteriores. Sin name, solo las saca.
 */
export function markInvalid(form, name) {
  form.querySelectorAll('[aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
  if (!name) return;
  const el = form.elements.namedItem(name);
  el?.setAttribute('aria-invalid', 'true');
  el?.focus();
}
