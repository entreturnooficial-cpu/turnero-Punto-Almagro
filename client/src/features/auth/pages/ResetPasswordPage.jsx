import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useResetPassword } from '../hooks/useSession.js';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { PasswordField, FormError, SubmitButton } from '../components/fields.jsx';
import { formValues, markInvalid, MIN_PASSWORD } from '../utils/forms.js';
import { useTitle } from '../../../shared/hooks/useTitle.js';

/**
 * Elegir una contraseña nueva desde el link del mail (/restablecer?token=...). Al guardarla queda
 * logueado y se cierran las otras sesiones. homeFor viene del router: a dónde va cada usuario.
 */
export function ResetPasswordPage({ homeFor }) {
  useTitle('Nueva contraseña');
  const [params] = useSearchParams();
  const token = params.get('token');
  const reset = useResetPassword();
  const navigate = useNavigate();
  const toast = useToast();
  const [error, setError] = useState('');

  if (!token) {
    return (
      <>
        <h2>El link no es válido</h2>
        <p className="muted">Abrí el link completo del mail, o pedí uno nuevo.</p>
        <Link className="btn btn-primary btn-block btn-lg" to="/recuperar">
          Pedir otro link
        </Link>
      </>
    );
  }

  function onSubmit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const { password, passwordConfirm } = formValues(form);
    const fail = (name, msg) => {
      markInvalid(form, name);
      setError(msg);
    };
    if (password.length < MIN_PASSWORD) {
      return fail('password', `La contraseña tiene que tener al menos ${MIN_PASSWORD} caracteres.`);
    }
    if (password !== passwordConfirm) return fail('passwordConfirm', 'Las contraseñas no coinciden.');
    markInvalid(form);
    setError('');
    reset.mutate(
      { token, password },
      {
        onSuccess: (user) => {
          toast('Listo: tu contraseña quedó cambiada.');
          navigate(homeFor(user), { replace: true });
        },
        onError: (err) => setError(err.message),
      },
    );
  }

  return (
    <>
      <h2>Elegí una contraseña nueva</h2>
      <form className="stack" onSubmit={onSubmit} noValidate>
        <PasswordField
          label="Contraseña nueva"
          name="password"
          autoComplete="new-password"
          minLength={MIN_PASSWORD}
          hint={`Al menos ${MIN_PASSWORD} caracteres.`}
          required
        />
        <PasswordField label="Repetila" name="passwordConfirm" autoComplete="new-password" required />
        <FormError>{error}</FormError>
        <SubmitButton busy={reset.isPending}>Guardar contraseña</SubmitButton>
      </form>
      <div className="auth-links">
        <Link className="link-btn" to="/recuperar">
          <Icon name="refresh" size={16} />
          Pedir otro link
        </Link>
      </div>
    </>
  );
}
