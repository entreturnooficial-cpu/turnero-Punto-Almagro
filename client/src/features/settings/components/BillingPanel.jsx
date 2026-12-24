import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AutoInput } from '../../../shared/ui/AutoInput.jsx';
import { FormError } from '../../../shared/ui/feedback.jsx';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { Seg } from '../../../shared/ui/Seg.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { fmtDate, localNow } from '../../../shared/utils/format.js';
import { invoicesApi } from '../../invoices/api/invoices.api.js';
import { adminSettingsApi } from '../api/settings.api.js';
import { SETTINGS_KEY } from '../hooks/useSettings.js';
import './billing.css';

/**
 * El video que muestra los dos pasos que se hacen en ARCA (el punto de venta y la autorización). Está en
 * public/tutoriales; el nombre lleva la versión: si se rehace, se le cambia y nadie se queda viendo el anterior.
 */
const ARCA_VIDEO = { src: '/tutoriales/arca-v1.mp4', poster: '/tutoriales/arca-v1.jpg' };

const cuitText = (cuit) => String(cuit ?? '').replace(/^(\d{2})(\d{8})(\d)$/, '$1-$2-$3');

/** Guarda un dato de facturación apenas se cambia: save({ pointOfSale: 2 }). Si no se puede, vuelve lo que estaba. */
function useSaveBilling() {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    scope: { id: 'billing' }, // de a uno: dos cambios seguidos no se pisan
    mutationFn: (patch) => adminSettingsApi.update({ billing: patch }),
    onMutate: (patch) =>
      qc.setQueryData(SETTINGS_KEY, (now) => now && { ...now, billing: { ...now.billing, ...patch } }),
    onSuccess: () => toast('Guardado.'),
    onError: (err) => toast(err.message, { kind: 'error' }),
    onSettled: () => qc.invalidateQueries({ queryKey: SETTINGS_KEY }),
  }).mutate;
}

/** Ajustes → con qué datos factura el consultorio y la conexión con ARCA. */
export function BillingPanel({ billing = {} }) {
  const save = useSaveBilling();
  const field = (label, key, props) => (
    <label className="field">
      <span>{label}</span>
      <AutoInput type="text" value={billing[key]} onSave={(v) => save({ [key]: v })} {...props} />
    </label>
  );
  return (
    <>
      <section className="panel stack" aria-labelledby="billing-title">
        <div>
          <h2 className="card-title" id="billing-title">
            Tus datos para facturar
          </h2>
          <p className="muted small">
            Salen en cada factura: tienen que ser los que tenés en ARCA. Se guardan solos. Las facturas las
            hacés en <Link to="/admin/facturacion">Facturación</Link>, una por profesional y por las fechas
            que elijas.
          </p>
        </div>
        <Seg
          label="Tu condición frente al IVA"
          name="billing-condition"
          value={billing.condition ?? 'monotributo'}
          onChange={(condition) => save({ condition })}
          options={[
            ['monotributo', 'Monotributo'],
            ['exento', 'Exento'],
          ]}
        />
        <p className="muted small">Las dos hacen factura C. Para responsable inscripto todavía no está.</p>
        <div className="grid-2">
          {field('CUIT', 'cuit', {
            inputMode: 'numeric',
            value: cuitText(billing.cuit),
            parse: (v) => cuitText(v.replace(/\D/g, '')),
            onSave: (cuit) => save({ cuit: cuit.replace(/\D/g, '') }),
            placeholder: '20-12345678-6',
          })}
          {field('Punto de venta', 'pointOfSale', {
            inputMode: 'numeric',
            maxLength: 5,
            value: billing.pointOfSale ?? '',
            parse: (v) => {
              const n = Number(v.trim());
              return Number.isInteger(n) && n >= 1 && n <= 99998 ? n : undefined;
            },
            placeholder: 'El de web services',
          })}
        </div>
        {field('Nombre o razón social', 'businessName', {
          maxLength: 120,
          placeholder: 'Como figura en ARCA',
        })}
        {field('Domicilio comercial', 'address', { maxLength: 200 })}
      </section>
      <ArcaPanel billing={billing} />
    </>
  );
}

/** Autorizar a Entreturno en ARCA, una sola vez, y probar que ande. */
function ArcaPanel({ billing }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['invoices', 'arca'], queryFn: invoicesApi.arca });
  const test = useMutation({
    mutationFn: async () => {
      const r = await invoicesApi.test();
      if (!r.ok) throw new Error(r.error?.mensaje ?? 'La facturación está apagada en el servidor.');
      return r;
    },
    onSuccess: (r) => toast(`Conexión correcta. Último comprobante: ${r.lastNumber || 'todavía ninguno'}.`),
    onSettled: () => qc.invalidateQueries({ queryKey: SETTINGS_KEY }),
  });
  const ready = billing.cuit && billing.pointOfSale && billing.businessName && billing.address;
  const off = data?.mode === 'apagado';
  const cuit = cuitText(data?.representativeCuit);
  const copyCuit = async () => {
    try {
      await navigator.clipboard.writeText(data.representativeCuit);
      toast('CUIT copiada.');
    } catch {
      toast('No se pudo copiar la CUIT.', { kind: 'error' });
    }
  };
  const testButton = (text, className) => (
    <button
      type="button"
      className={className}
      disabled={!ready || !data || off || test.isPending}
      onClick={() => test.mutate()}
    >
      {test.isPending && <span className="spinner" aria-hidden="true" />}
      {text}
    </button>
  );

  if (billing.testedAt) {
    return (
      <section className="panel stack" aria-labelledby="arca-title">
        <h2 className="card-title" id="arca-title">
          Conexión con ARCA
        </h2>
        <div className="arca-ok">
          <Icon name="check" size={22} />
          <div>
            <b>Conectada</b>
            <p>
              Entreturno puede emitir tus facturas. Probada el{' '}
              {fmtDate(localNow(new Date(billing.testedAt)).date).toLowerCase()}.
            </p>
          </div>
        </div>
        <div>{testButton('Probarla de nuevo', 'btn btn-ghost btn-sm')}</div>
        <FormError>{test.error?.message}</FormError>
      </section>
    );
  }
  return (
    <section className="panel stack" aria-labelledby="arca-title">
      <div>
        <h2 className="card-title" id="arca-title">
          Conexión con ARCA
        </h2>
        <p className="muted small">
          Autorizás a Entreturno a emitir tus facturas. Es una sola vez, con tu clave fiscal: no nos la pasás.
        </p>
      </div>
      <figure className="arca-video">
        {/* Recién se baja cuando le dan play: pesa varios megas y no todas lo van a mirar. */}
        <video
          controls
          playsInline
          preload="none"
          poster={ARCA_VIDEO.poster}
          aria-label="Video: cómo conectar ARCA, paso a paso"
        >
          <source src={ARCA_VIDEO.src} type="video/mp4" />
        </video>
        <figcaption className="muted small">
          Los pasos 1 y 2, pantalla por pantalla, en un video de 2 minutos. No tiene sonido. Podés pausarlo y
          verlo en pantalla completa.
        </figcaption>
      </figure>
      <ol className="arca-steps">
        <li>
          <b>Creá un punto de venta</b>
          <p>
            En ARCA, «Administración de puntos de venta y domicilios». El sistema tiene que ser «Factura
            Electrónica - Monotributo - Web Services». El número que te da va arriba, en «Punto de venta».
          </p>
        </li>
        <li>
          <b>Autorizá a Entreturno</b>
          <p>
            En «Administrador de Relaciones de Clave Fiscal», tocá «Nueva Relación» y buscá ARCA, WebServices,
            «Facturación Electrónica». Como representante poné esta CUIT y confirmá las dos veces.
          </p>
          {cuit ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={copyCuit}>
              <Icon name="copy" size={16} />
              {cuit}
            </button>
          ) : (
            data && <p>La CUIT de Entreturno va a aparecer acá apenas terminemos nuestra parte.</p>
          )}
        </li>
        <li>
          <b>Avisanos</b>
          <p>Entreturno acepta la autorización de su lado. Hasta que lo haga, la prueba no va a andar.</p>
        </li>
        <li>
          <b>Probá la conexión</b>
          <p>
            {ready
              ? 'No emite nada: le pregunta a ARCA si ya podemos facturar por vos.'
              : 'Primero cargá tus cuatro datos, arriba.'}
          </p>
          {testButton('Probar la conexión', 'btn btn-primary')}
          <FormError>{test.error?.message}</FormError>
        </li>
      </ol>
    </section>
  );
}
