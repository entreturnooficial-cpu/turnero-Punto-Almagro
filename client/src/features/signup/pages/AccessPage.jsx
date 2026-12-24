import { useState } from 'react';
import { useTitle } from '../../../shared/hooks/useTitle.js';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { Field, FormError, PasswordField, SubmitButton } from '../../auth/components/fields.jsx';
import { formValues, looksLikeEmail, markInvalid } from '../../auth/utils/forms.js';
import { useEnter, useForgot } from '../api.js';

/** Iniciar sesión sin saber la dirección de la página: con el mail y la contraseña del panel. */
export function AccessPage() {
  useTitle('Iniciar sesión');
  const enter = useEnter();
  const forgot = useForgot();
  const [error, setError] = useState('');
  const pages = enter.data ?? [];
  const busy = enter.isPending || pages.length === 1; // si es una sola, se está abriendo

  function submit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const { email, password } = formValues(form);
    const wrong = !looksLikeEmail(email) ? 'email' : !password ? 'password' : undefined;
    markInvalid(form, wrong);
    setError(
      wrong === 'email' ? 'Revisá el mail: parece incompleto.' : wrong ? 'Ingresá tu contraseña.' : '',
    );
    if (!wrong) enter.mutate({ email, password });
  }

  function sendLink(e) {
    const { form } = e.currentTarget;
    const { email } = formValues(form);
    enter.reset();
    if (!looksLikeEmail(email)) {
      markInvalid(form, 'email');
      return setError('Escribí tu mail y te mandamos un link para elegir otra.');
    }
    markInvalid(form);
    setError('');
    forgot.mutate(email);
  }

  if (pages.length > 1) {
    return (
      <>
        <h2>¿A cuál entrás?</h2>
        <div className="stack">
          {pages.map((p) => (
            <a key={p.address} className="btn btn-ghost btn-block" href={p.url}>
              {p.name}
              <Icon name="right" size={16} />
            </a>
          ))}
        </div>
      </>
    );
  }

  return (
    <>
      <h2>Iniciar sesión</h2>
      <p className="muted">Con el mail y la contraseña que elegiste al crear tu página.</p>
      <form className="stack" onSubmit={submit} noValidate>
        <Field
          label="Mail"
          name="email"
          type="email"
          autoComplete="username"
          inputMode="email"
          autoCapitalize="off"
        />
        <PasswordField name="password" autoComplete="current-password" />
        <FormError>{error || enter.error?.message || forgot.error?.message}</FormError>
        {forgot.isSuccess && !error && !enter.error && (
          <p className="alta-aviso" role="status">
            Si hay una página con <strong>{forgot.variables}</strong>, te mandamos un link para elegir otra
            contraseña. Si no lo ves, fijate en spam.
          </p>
        )}
        <SubmitButton busy={busy}>Entrar a mi página</SubmitButton>
        <button type="button" className="link-btn" onClick={sendLink} disabled={forgot.isPending}>
          ¿Olvidaste tu contraseña?
        </button>
      </form>
    </>
  );
}
