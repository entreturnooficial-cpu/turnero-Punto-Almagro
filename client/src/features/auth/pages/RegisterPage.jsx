import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRegister, useResendConfirmation } from '../hooks/useSession.js';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { Field, PasswordField, FormError, SubmitButton } from '../components/fields.jsx';
import { PrivacyDialog } from '../components/PrivacyNotice.jsx';
import { formValues, looksLikeEmail, markInvalid, MIN_PASSWORD } from '../utils/forms.js';
import { isValidCuit, IVA_OPTIONS } from '../utils/cuit.js';
import { authApi } from '../api/auth.api.js';
import { useTitle } from '../../../shared/hooks/useTitle.js';

/** Después de pedir acceso: falta confirmar el mail. */
function CheckYourMail({ email }) {
  const resend = useResendConfirmation();
  const toast = useToast();
  return (
    <div className="stack center-text">
      <h2>Confirmá tu mail</h2>
      <p>
        Te mandamos un link a <strong>{email}</strong>. Abrilo para terminar de pedir acceso (vence en 24
        horas).
      </p>
      <p className="small muted">
        Si ya tenías una cuenta con ese mail, no te va a llegar nada: entrá con tu contraseña o recuperala.
      </p>
      <button
        type="button"
        className="btn btn-ghost"
        disabled={resend.isPending}
        onClick={() =>
          resend.mutate(email, {
            onSuccess: () => toast('Listo: si corresponde, te mandamos otro link.'),
            onError: (err) => toast(err.message, { kind: 'error' }),
          })
        }
      >
        Mandarlo de nuevo
      </button>
      <Link className="link-btn" to="/ingresar">
        <Icon name="left" size={16} />
        Ir a Ingresar
      </Link>
    </div>
  );
}

const PATIENCE = 8000; // cuánto se espera el aviso de datos, en milisegundos

/** Pedir acceso: la cuenta queda pendiente hasta que la administración de Punto Almagro la aprueba (RF01, RN01). */
export function RegisterPage() {
  useTitle('Pedir acceso');
  const register = useRegister();
  const qc = useQueryClient();
  const info = useQuery({ queryKey: ['signup-info'], queryFn: authApi.signupInfo, staleTime: 5 * 60_000 });
  const [error, setError] = useState('');
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [sentTo, setSentTo] = useState(null);
  const [waiting, setWaiting] = useState(false); // el aviso de datos, si no llegó antes que la solicitud

  async function onSubmit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = formValues(form);
    const fail = (name, msg) => {
      markInvalid(form, name);
      setError(msg);
    };
    const required = ['name', 'profession', 'email', 'phone', 'cuit', 'ivaCondition', 'password'];
    const missing = required.find((k) => !data[k]);
    if (missing) return fail(missing, 'Completá todos los datos.');
    if (!looksLikeEmail(data.email)) return fail('email', 'Revisá el mail: parece incompleto.');
    if (data.phone.replace(/\D/g, '').length < 8) {
      return fail('phone', 'Revisá el teléfono: tiene que tener al menos 8 números.');
    }
    if (!isValidCuit(data.cuit)) {
      return fail(
        'cuit',
        'Revisá la CUIT: son 11 números y el último tiene que coincidir (está en tu constancia).',
      );
    }
    if (data.password.length < MIN_PASSWORD) {
      return fail('password', `La contraseña tiene que tener al menos ${MIN_PASSWORD} caracteres.`);
    }
    if (!form.elements.namedItem('acceptPrivacy').checked) {
      return fail('acceptPrivacy', 'Para pedir acceso, leé y aceptá el aviso de datos personales.');
    }
    markInvalid(form);
    setError('');
    // El aviso que acepta. Si todavía no llegó (mala señal), se espera un rato.
    let signup = info.data;
    if (!signup) {
      setWaiting(true);
      const late = new Promise((done) => setTimeout(done, PATIENCE));
      signup = (await Promise.race([info.refetch({ cancelRefetch: false }), late]))?.data;
      setWaiting(false);
    }
    if (!signup) return setError('No pudimos cargar el formulario. Revisá tu conexión y probá de nuevo.');
    const { acceptPrivacy: _ignored, ...rest } = data;
    register.mutate(
      {
        ...rest,
        acceptPrivacy: true,
        privacyVersion: signup.privacy.version,
      },
      {
        onSuccess: (r) => setSentTo(r.email),
        onError: (err) => {
          setError(err.message);
          if (err.status !== 409) return;
          // Cambió el aviso de datos mientras llenaba: se trae el nuevo para que lo lea y lo acepte, sin perder lo escrito.
          form.elements.namedItem('acceptPrivacy').checked = false;
          qc.invalidateQueries({ queryKey: ['signup-info'] });
          qc.invalidateQueries({ queryKey: ['privacy'] });
        },
      },
    );
  }

  if (sentTo) return <CheckYourMail email={sentTo} />;

  return (
    <>
      <h2>Pedir acceso</h2>
      <p className="muted small">
        Desde Punto Almagro te van a contactar para una entrevista. Cuando aprueben tu cuenta, vas a poder
        reservar.
      </p>
      <form className="stack" onSubmit={onSubmit} noValidate>
        <Field label="Nombre y apellido" name="name" autoComplete="name" maxLength={120} required />
        <Field label="Profesión o especialidad" name="profession" maxLength={120} required />
        <div className="grid-2">
          <Field label="Mail" name="email" type="email" autoComplete="email" inputMode="email" required />
          <Field label="Teléfono" name="phone" type="tel" autoComplete="tel" maxLength={40} required />
        </div>
        <div className="grid-2">
          <Field label="CUIT" name="cuit" inputMode="numeric" placeholder="20-12345678-9" required />
          <div className="field">
            <label htmlFor="reg-iva">Condición frente al IVA</label>
            <select id="reg-iva" name="ivaCondition" defaultValue="" required>
              <option value="" disabled>
                Elegí una
              </option>
              {IVA_OPTIONS.map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <PasswordField
          name="password"
          autoComplete="new-password"
          minLength={MIN_PASSWORD}
          hint={`Al menos ${MIN_PASSWORD} caracteres.`}
          required
        />
        <label className="check-line">
          <input type="checkbox" name="acceptPrivacy" />
          <span>
            Leí y acepto el{' '}
            <button type="button" className="inline-link" onClick={() => setShowPrivacy(true)}>
              aviso de datos personales
            </button>
            , incluido que mis datos se guarden en servidores fuera de la Argentina.
          </span>
        </label>
        <FormError>{error}</FormError>
        <SubmitButton busy={register.isPending || waiting}>Enviar solicitud</SubmitButton>
      </form>
      <div className="auth-links">
        <Link className="link-btn" to="/ingresar">
          <Icon name="left" size={16} />
          Ya tengo cuenta
        </Link>
      </div>
      <PrivacyDialog open={showPrivacy} onClose={() => setShowPrivacy(false)} />
    </>
  );
}
