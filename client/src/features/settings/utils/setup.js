/*
 * Lo que le falta a la página para quedar lista (SetupList.jsx). Cada cosa: label (qué hacer), why (para qué), go (qué dice
 * el botón), at (a dónde lleva: un selector de Ajustes), name (cómo se nombra cuando ya está), ids (los consultorios a los
 * que les falta) y next (lo mismo que at, en el segundo de ellos). must: sin eso nadie puede reservar. Lo que no se sabe
 * (Mercado Pago, si no contestó) no se nombra.
 */
import { money } from '../../../shared/utils/format.js';

const join = (names) => new Intl.ListFormat('es').format(names);
/** Lo que el aviso de datos personales trae para completar (PRIVACY_TEMPLATE, en el servidor). */
const GAPS = /\[(nombre y apellido de la responsable|domicilio|mail de contacto)\]/i;

function mercadoPago(mp) {
  const connected = mp?.status === 'conectada';
  if (!mp || (mp.canCharge !== false && !connected)) return []; // se cobra con la cuenta del servidor: ni falta ni está
  const down = mp.status === 'caida';
  return [
    {
      name: 'Mercado Pago',
      done: connected && mp.canCharge !== false,
      must: true,
      label: down ? 'Volver a conectar tu Mercado Pago' : 'Conectar tu Mercado Pago',
      why: down ? 'Se cortó la conexión: nadie puede reservar.' : 'Sin esto nadie puede reservar.',
      go: 'Conectar',
      at: '.mp-panel .mp-actions .btn', // el primero: «Conectar», «Volver a conectar» o «Cambiar de cuenta»
    },
  ];
}

/** Lo de los consultorios que se ven al reservar: a cuáles les falta cada dato. */
function ofBoxes(boxes, settings) {
  const active = boxes.filter((b) => b.active !== false);
  if (!active.length) {
    const [first] = boxes;
    return [
      {
        done: false,
        must: true,
        label: first ? 'Activar un consultorio' : 'Agregar un consultorio',
        why: 'No hay ninguno activo: nadie puede reservar.',
        go: first ? 'Activar' : 'Agregar',
        at: first ? `#box-${first.id} .box-card-foot button` : '.box-card-new',
      },
    ];
  }
  const check = (name, has, { label, why, at }) => {
    const lacking = active.filter((b) => !has(b));
    const all = lacking.length === active.length && active.length > 1;
    return {
      name,
      done: !lacking.length,
      label: `${label} ${all ? 'cada consultorio' : join(lacking.map((b) => b.name))}`,
      why: typeof why === 'function' ? why(lacking.length) : why,
      at: lacking.length ? `#box-${lacking[0].id} ${at}` : '',
      next: lacking.length > 1 ? `#box-${lacking[1].id} ${at}` : '',
      ids: lacking.map((b) => b.id),
    };
  };
  return [
    check('los precios', (b) => b.pricePerHour > 0, {
      label: 'Poner el precio de',
      why: (n) =>
        `Ahora ${n === 1 ? 'cobra' : 'cobran'} ${money(settings.pricePerHour)} la hora, el precio general.`,
      at: '[name="pricePerHour"]',
    }),
    check('las fotos', (b) => b.photos?.length > 0, {
      label: 'Subir fotos de',
      why: 'Es lo primero que se mira al elegir dónde reservar.',
      at: 'input[type="file"]',
    }),
    check('qué tiene cada consultorio', (b) => b.desc?.trim(), {
      label: 'Contar qué tiene',
      why: 'La camilla, el escritorio, la luz: se ve al elegir dónde reservar.',
      at: '[name="desc"]',
    }),
    check('para qué es ideal', (b) => b.ideal?.trim(), {
      label: 'Decir para qué es ideal',
      why: 'Por ejemplo: «Ideal para masajes y depilación».',
      at: '[name="ideal"]',
    }),
  ];
}

function contact({ whatsapp, contactEmail }) {
  const [label, why, at] = !whatsapp
    ? contactEmail
      ? ['Cargar tu WhatsApp', 'Aparece un botón para escribirte.', '#set-whatsapp']
      : ['Cargar tu WhatsApp y tu mail', 'Para que puedan escribirte y contestar los mails.', '#set-whatsapp']
    : ['Cargar tu mail', 'Ahí te llega lo que contestan a los mails de la página.', '#set-mail'];
  return { name: 'tu contacto', done: Boolean(whatsapp && contactEmail), label, why, at };
}

const BILLING = {
  cuit: 'billingCuit',
  businessName: 'billingName',
  pointOfSale: 'billingPos',
  address: 'billingAddress',
};
function invoicing({ billing = {} }) {
  const lacking = Object.keys(BILLING).find((key) => !billing[key]);
  return {
    name: 'los datos para facturar',
    done: !lacking,
    label: 'Cargar tus datos para facturar',
    why: 'CUIT, razón social, domicilio y punto de venta.',
    at: `[name="${BILLING[lacking]}"]`,
  };
}

/** Todo, en orden: primero lo que no deja reservar. settings y boxes: los guardados; mp: la cuenta (useMpAccount). */
export function setupOf({ settings, boxes, mp }) {
  const all = [
    ...mercadoPago(mp),
    ...ofBoxes(boxes, settings),
    contact(settings),
    {
      name: 'el aviso de datos personales',
      done: !GAPS.test(settings.privacyText ?? ''),
      label: 'Completar el aviso de datos personales',
      why: 'Lo aceptan al reservar, y le faltan tus datos: van en lugar de lo que está entre corchetes.',
      at: '[name="privacyText"]',
    },
    invoicing(settings),
  ].map((x) => ({ go: 'Completar', must: false, ...x }));
  return {
    missing: all.filter((x) => !x.done).sort((a, b) => b.must - a.must),
    done: all.filter((x) => x.done).map((x) => x.name),
  };
}
