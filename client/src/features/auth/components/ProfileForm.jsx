import { useState } from 'react';
import { useUpdateProfile } from '../hooks/useSession.js';
import { markInvalid, phoneProblem } from '../utils/forms.js';
import { Field, FormError } from './fields.jsx';

const toForm = (user) => ({ phone: user.phone ?? '', address: user.address ?? '' });
const KEYS = ['phone', 'address'];

/** «Tu cuenta»: el teléfono y el domicilio fiscal de la profesional, que los cambia ella. */
export function ProfileForm({ user }) {
  const save = useUpdateProfile();
  const latest = toForm(user);
  const [saved, setSaved] = useState(latest);
  const [v, setV] = useState(latest);
  const [problem, setProblem] = useState(null);

  if (KEYS.some((k) => latest[k] !== saved[k])) {
    // Se guardó acá, o lo corrigió la administradora: se pone al día lo que en esta ventana no se tocó.
    setSaved(latest);
    setV((x) =>
      Object.fromEntries(
        KEYS.map((k) => [k, [saved[k], latest[k]].includes(x[k].trim()) ? latest[k] : x[k]]),
      ),
    );
  }
  const changed = KEYS.filter((k) => v[k].trim() !== saved[k]);

  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));
  /** Apenas corrige algo, el error de antes ya no corre. */
  const clear = (e) => {
    markInvalid(e.currentTarget);
    setProblem(null);
    if (save.isError) save.reset();
  };

  function submit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const fail = (name, text) => {
      markInvalid(form, name);
      setProblem(text);
    };
    // Va solo lo que cambió: lo demás lo pueden haber corregido en otro lado.
    const patch = Object.fromEntries(changed.map((k) => [k, v[k].trim()]));
    if ('phone' in patch && phoneProblem(patch.phone)) return fail('phone', phoneProblem(patch.phone));
    if (patch.address === '')
      return fail(
        'address',
        'El domicilio fiscal se puede cambiar, pero no dejar vacío: sale en tu factura.',
      );
    save.mutate(patch);
  }

  return (
    <form className="stack" noValidate onSubmit={submit} onChange={clear}>
      <Field
        label="Teléfono"
        name="phone"
        type="tel"
        autoComplete="tel"
        maxLength={40}
        value={v.phone}
        onChange={set('phone')}
      />
      <Field
        label="Domicilio fiscal (sale en tu factura)"
        name="address"
        maxLength={200}
        value={v.address}
        onChange={set('address')}
      />
      <FormError>{problem ?? save.error?.message}</FormError>
      <button type="submit" className="btn btn-primary" disabled={!changed.length || save.isPending}>
        {save.isPending && <span className="spinner" aria-hidden="true" />}
        Guardar
      </button>
    </form>
  );
}
