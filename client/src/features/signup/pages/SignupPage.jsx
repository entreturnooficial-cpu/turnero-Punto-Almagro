import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useOutletContext } from 'react-router';
import { useTitle } from '../../../shared/hooks/useTitle.js';
import { money } from '../../../shared/utils/format.js';
import { Field, FormError, PasswordField, SubmitButton } from '../../auth/components/fields.jsx';
import { MIN_PASSWORD, formValues, looksLikeEmail, markInvalid } from '../../auth/utils/forms.js';
import { cleanAddress, finalAddress } from '../address.js';
import { useAddress, useOffer, useStart } from '../api.js';
import { forgetBrought } from '../brought.js';
import { AddressField } from '../components/AddressField.jsx';

const digits = (v = '') => v.replace(/\D/g, '').length;

/** [campo, si está mal, qué se le dice], en el orden en que se ven. */
const problemsOf = (d) => [
  ['name', !d.name, 'Escribí tu nombre.'],
  ['business', !d.business, 'Escribí el nombre del consultorio.'],
  ['phone', digits(d.phone) < 8, 'Escribí tu teléfono con la característica.'],
  ['email', !looksLikeEmail(d.email), 'Revisá el mail: parece incompleto.'],
  [
    'password',
    d.password.length < MIN_PASSWORD,
    `La contraseña lleva al menos ${MIN_PASSWORD} letras o números.`,
  ],
  ['repeatPassword', d.password !== d.repeatPassword, 'Las dos contraseñas tienen que ser iguales.'],
];

/** Lo que no viaja en el link: se dice antes de crear la página, no después. */
function StillPending({ photos, logo, boxes }) {
  if (!photos && !logo && !boxes) return null;
  return (
    <p className="alta-aviso">
      {boxes && 'Los boxes y sus precios todavía son los de ejemplo: los cambiás en Ajustes, apenas entres. '}
      {photos &&
        'Las fotos de los boxes no pasan solas: en Ajustes subís de nuevo la principal de cada uno. '}
      {logo && 'Tu logo tampoco pasa todavía: la página arranca con tu nombre.'}
    </p>
  );
}

/**
 * Crear la página y empezar la prueba. Si viene de armarla en entreturno.com.ar, solo falta la contraseña: lo demás se pide
 * únicamente si no lo trajo.
 */
export function SignupPage() {
  useTitle('Creá tu página');
  const { hash } = useLocation();
  const navigate = useNavigate();
  const { brought, slug, setSlug } = useOutletContext();
  const [typed, setTyped] = useState(Boolean(brought?.slug)); // si no la tocó, la dirección sale del nombre
  const [error, setError] = useState('');
  const start = useStart();
  const { days, prices } = useOffer();
  const status = useAddress(finalAddress(slug));
  const busy = start.isPending || start.isSuccess; // hasta que se abra su panel
  const showAddress = !brought?.slug || status?.free === false || slug !== brought.slug;

  // Trae su mail y su teléfono: que no queden a la vista en la dirección ni en el historial. Ya se guardó en la pestaña.
  useEffect(() => {
    if (hash) navigate({ hash: '' }, { replace: true });
  }, [hash, navigate]);

  function submit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = { ...brought, ...formValues(form) };
    const [name, , message] = problemsOf(data).find(([, wrong]) => wrong) ?? [];
    const address = finalAddress(slug);
    markInvalid(form, name ?? (address.length < 2 || status?.free === false ? 'slug' : undefined));
    if (name) return setError(message);
    if (address.length < 2) return setError('Escribí la dirección de tu página.');
    if (status?.free === false) return setError('Esa dirección no se puede usar: elegí otra.');
    setError('');
    start.mutate(
      {
        slug: address,
        exact: true,
        name: data.name,
        business: data.business,
        phone: data.phone,
        email: data.email,
        password: data.password,
        website: data.website,
        ...(brought && { setup: brought.setup }),
      },
      { onSuccess: forgetBrought },
    );
  }

  return (
    <>
      <h2>Probá tu página {days} días gratis</h2>
      <p className="muted">
        {brought
          ? 'Elegí tu contraseña y entrás a tu página, como la armaste. Sin tarjeta.'
          : 'Sin tarjeta. En un minuto entrás a tu página.'}
      </p>
      <form className="stack" onSubmit={submit} noValidate>
        {!brought?.name && <Field label="Tu nombre" name="name" autoComplete="name" maxLength={80} />}
        {!brought?.business && (
          <Field
            label="Nombre del consultorio"
            name="business"
            autoComplete="organization"
            maxLength={60}
            onChange={(e) => !typed && setSlug(cleanAddress(e.target.value))}
          />
        )}
        {showAddress && (
          <AddressField
            value={slug}
            status={status}
            onType={(value) => {
              setTyped(true);
              setSlug(value);
            }}
          />
        )}
        {digits(brought?.phone) < 8 && (
          <Field label="Teléfono" name="phone" type="tel" autoComplete="tel" maxLength={30} />
        )}
        <Field
          label="Mail"
          name="email"
          type="email"
          autoComplete="username"
          inputMode="email"
          autoCapitalize="off"
          defaultValue={brought?.email}
          hint="Con este mail vas a entrar."
        />
        <PasswordField
          label="Creá una contraseña"
          name="password"
          autoComplete="new-password"
          hint={`Al menos ${MIN_PASSWORD} letras o números.`}
        />
        <PasswordField label="Repetí la contraseña" name="repeatPassword" autoComplete="new-password" />
        {/* No se ve: lo completan solo los robots. */}
        <div className="alta-no" aria-hidden="true">
          <input name="website" tabIndex={-1} autoComplete="off" />
        </div>
        {brought && <StillPending {...brought.pending} />}
        <FormError>{error || start.error?.message}</FormError>
        {start.error?.code === 'YA_TIENE_PAGINA' && (
          <Link className="btn btn-ghost btn-block" to="/alta/entrar">
            Iniciar sesión
          </Link>
        )}
        <SubmitButton busy={busy}>{busy ? 'Creando tu página…' : 'Empezar prueba gratis'}</SubmitButton>
      </form>
      <p className="muted small">
        Cuando terminan los {days} días no se te cobra nada. Si querés seguir, elegís un plan desde Ajustes
        {prices && `: ${money(prices.mensual)} por mes o ${money(prices.anual)} por año`}.
      </p>
    </>
  );
}
