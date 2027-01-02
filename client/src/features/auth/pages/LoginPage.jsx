import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useLogin, useResendConfirmation } from '../hooks/useSession.js';
import { useToast } from '../../../shared/ui/useToast.js';
import { Field, PasswordField, FormError, SubmitButton } from '../components/fields.jsx';
import { formValues, looksLikeEmail, markInvalid } from '../utils/forms.js';
import { useTitle } from '../../../shared/hooks/useTitle.js';

/** Ingresar con mail y contraseña. Al entrar, los guards llevan a cada uno a su inicio. */
export function LoginPage() {
  useTitle('Ingresar');
  const login = useLogin();
  const resend = useResendConfirmation();
  const toast = useToast();
  const [error, setError] = useState('');
  const [unverified, setUnverified] = useState(null); // mail sin confirmar
  const { state } = useLocation();

  function onSubmit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const { email, password } = formValues(form);
    const fail = (name, msg) => {
      markInvalid(form, name);
      setError(msg);
    };
    if (!looksLikeEmail(email)) return fail('email', 'Revisá el mail: parece incompleto.');
    if (!password) return fail('password', 'Ingresá tu contraseña.');
    markInvalid(form);
    setError('');
    setUnverified(null);
    login.mutate(
      { email, password },
      {
        onError: (err) => {
          setError(err.message);
          if (err.code === 'EMAIL_NOT_VERIFIED') setUnverified(email);
        },
      },
    );
  }

  return (
    <>
      <h2>Ingresar</h2>
      {state?.expired && (
        <p className="muted" role="status">
          {state.password
            ? 'Tu sesión se cerró mientras cambiabas la contraseña. Lo más probable es que ya esté cambiada: probá con la nueva y, si no entrás, con la de antes.'
            : 'Tu sesión venció. Ingresá de nuevo y seguís donde estabas.'}
        </p>
      )}
      <form className="stack" onSubmit={onSubmit} noValidate>
        <Field label="Mail" name="email" type="email" autoComplete="username" inputMode="email" required />
        <PasswordField name="password" autoComplete="current-password" required />
        <FormError>{error}</FormError>
        {unverified && (
          <button
            type="button"
            className="btn btn-ghost"
            disabled={resend.isPending}
            onClick={() =>
              resend.mutate(unverified, {
                onSuccess: () => toast('Te mandamos otro link para confirmar el mail.'),
                onError: (err) => toast(err.message, { kind: 'error' }),
              })
            }
          >
            Mandar el link de nuevo
          </button>
        )}
        <SubmitButton busy={login.isPending}>Ingresar</SubmitButton>
      </form>
      {import.meta.env.DEV && (
        <p className="small muted center">
          Usuarios de prueba: yanina@demo.com, laura@demo.com… · contraseña <code>demo1234</code>
        </p>
      )}
      <div className="auth-links">
        <Link className="link-btn" to="/recuperar">
          ¿Olvidaste tu contraseña?
        </Link>
        <Link className="link-btn" to="/registro">
          Pedir acceso como profesional
        </Link>
      </div>
    </>
  );
}
