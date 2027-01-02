import { useEffect, useRef, useState } from 'react';
import { useChangePassword, useForgotPassword } from '../hooks/useSession.js';
import { formValues, markInvalid, MIN_PASSWORD } from '../utils/forms.js';
import { FormError, PasswordField } from './fields.jsx';

/** Si no se acuerda la de ahora: el mismo link que «¿Olvidaste tu contraseña?», sin tener que salir para pedirlo. */
function Forgot({ email }) {
  const forgot = useForgotPassword();
  if (forgot.isSuccess)
    return (
      <p className="small muted" role="status">
        Te mandamos un mail a <strong>{email}</strong> con un link para elegir otra. Vence en 1 hora.
      </p>
    );
  return (
    <>
      <p className="small muted account-forgot">
        ¿No te acordás la actual?{' '}
        <button
          type="button"
          className="inline-link"
          disabled={forgot.isPending}
          onClick={() => forgot.mutate(email)}
        >
          Mandarme un link por mail
        </button>
      </p>
      <FormError>{forgot.error?.message}</FormError>
    </>
  );
}

function PasswordForm({ user, onClose }) {
  const change = useChangePassword();
  const [problem, setProblem] = useState(null);
  const formRef = useRef(null);
  // En una pantalla chica queda abajo: que se vea entera al abrirla y, si algo está mal, que se lea qué.
  useEffect(() => {
    formRef.current.scrollIntoView?.({ block: 'nearest' });
  }, [problem]);

  function submit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const { currentPassword: current, newPassword: password } = formValues(form);
    const fail = (name, text) => {
      markInvalid(form, name);
      setProblem(text);
    };
    if (!current) return fail('currentPassword', 'Ingresá tu contraseña actual.');
    if (password.length < MIN_PASSWORD)
      return fail('newPassword', `La contraseña nueva tiene que tener al menos ${MIN_PASSWORD} caracteres.`);
    if (password === current)
      return fail('newPassword', 'La contraseña nueva tiene que ser distinta de la actual.');
    markInvalid(form);
    setProblem(null);
    change.mutate(
      { current, password },
      {
        onSuccess: onClose,
        onError: (err) => {
          if (err.status === 400) fail('currentPassword', err.message);
          else setProblem(err.message);
        },
      },
    );
  }

  /** Apenas corrige algo, el error de antes ya no corre. */
  const clear = (e) => {
    markInvalid(e.currentTarget);
    setProblem(null);
  };

  return (
    <form ref={formRef} className="stack" noValidate onSubmit={submit} onChange={clear}>
      {/* Para que el navegador sepa de qué cuenta es la contraseña que va a guardar. */}
      <input type="email" name="username" autoComplete="username" value={user.email} readOnly hidden />
      <PasswordField
        label="Contraseña actual"
        name="currentPassword"
        autoComplete="current-password"
        autoFocus
        required
      />
      <PasswordField
        label="Contraseña nueva"
        name="newPassword"
        autoComplete="new-password"
        minLength={MIN_PASSWORD}
        hint={`Al menos ${MIN_PASSWORD} caracteres.`}
        required
      />
      <p className="small muted">En tus otros dispositivos vas a tener que ingresar de nuevo.</p>
      <FormError>{problem}</FormError>
      <div className="account-pass-actions">
        <button type="submit" className="btn btn-primary" disabled={change.isPending}>
          {change.isPending && <span className="spinner" aria-hidden="true" />}
          Guardar la contraseña
        </button>
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Cancelar
        </button>
      </div>
      <Forgot email={user.email} />
    </form>
  );
}

/**
 * «Tu cuenta»: cambiar la contraseña, ahí mismo. Pide la de ahora: que no la cambie quien encuentre la página abierta.
 * open: null si no se tocó; false si se cerró, y el foco vuelve a «Cambiarla».
 */
export function PasswordSection({ user, open, onOpen }) {
  return (
    <section className="account-pass" aria-labelledby="account-pass-title">
      <div className="account-pass-head">
        <h3 id="account-pass-title">Contraseña</h3>
        {!open && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            autoFocus={open === false}
            onClick={() => onOpen(true)}
          >
            Cambiarla
            <span className="sr-only"> (la contraseña)</span>
          </button>
        )}
      </div>
      {open && <PasswordForm user={user} onClose={() => onOpen(false)} />}
    </section>
  );
}
