import { useState } from 'react';
import { Link } from 'react-router';
import { useForgotPassword } from '../hooks/useSession.js';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { SuccessMark } from '../../../shared/ui/feedback.jsx';
import { Field, FormError, SubmitButton } from '../components/fields.jsx';
import { formValues, looksLikeEmail, markInvalid } from '../utils/forms.js';
import { useTitle } from '../../../shared/hooks/useTitle.js';

/** Pide el link para elegir una contraseña nueva. Responde igual exista o no la cuenta. */
export function ForgotPasswordPage() {
  useTitle('Recuperar la contraseña');
  const forgot = useForgotPassword();
  const [error, setError] = useState('');
  const [sentTo, setSentTo] = useState('');

  function onSubmit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const { email } = formValues(form);
    if (!looksLikeEmail(email)) {
      markInvalid(form, 'email');
      return setError('Revisá el mail: parece incompleto.');
    }
    markInvalid(form);
    setError('');
    forgot.mutate(email, { onSuccess: () => setSentTo(email), onError: (err) => setError(err.message) });
  }

  if (sentTo) {
    return (
      <div className="auth-sent">
        <SuccessMark />
        <h2>Revisá tu mail</h2>
        <p className="muted">
          Si <strong>{sentTo}</strong> tiene una cuenta, te mandamos un link para elegir una contraseña nueva.
          Vence en 1 hora.
        </p>
        <Link className="btn btn-ghost" to="/ingresar">
          <Icon name="left" size={16} />
          Volver a ingresar
        </Link>
      </div>
    );
  }

  return (
    <>
      <h2>Recuperar contraseña</h2>
      <p className="muted small">Escribí el mail de tu cuenta y te mandamos un link para elegir una nueva.</p>
      <form className="stack" onSubmit={onSubmit} noValidate>
        <Field label="Mail" name="email" type="email" autoComplete="email" inputMode="email" required />
        <FormError>{error}</FormError>
        <SubmitButton busy={forgot.isPending}>Enviar link</SubmitButton>
      </form>
      <div className="auth-links">
        <Link className="link-btn" to="/ingresar">
          <Icon name="left" size={16} />
          Volver
        </Link>
      </div>
    </>
  );
}
