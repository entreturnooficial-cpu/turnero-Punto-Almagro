import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { FormError } from '../../../shared/ui/feedback.jsx';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { ConfirmDialog } from '../../../shared/ui/Modal.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { money } from '../../../shared/utils/format.js';
import { adminBoxesApi, boxesApi } from '../../boxes/index.js';
import { useSyncedText } from '../hooks/useSyncedText.js';
import { isAmount, parseAmount } from '../utils/amount.js';
import { PhotoControl } from './CatalogPanels.jsx';
import './boxes.css';

/** Lo escrito en un campo, listo para guardar: [valor, qué está mal]. */
const READ = {
  name: (text) => [text.trim(), !text.trim() && 'El consultorio tiene que tener un nombre.'],
  desc: (text) => [text.trim()],
  // Va en medio de una frase que arma la página, «Ideal para … .»: sin eso, sin el punto y sin mayúscula («PRP» queda).
  ideal: (text) => [
    text
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^ideal para:?\s*/i, '')
      .replace(/[\s.…]+$/, '')
      .replace(/^[A-ZÁÉÍÓÚÑ](?=[a-záéíóúñ])/, (letter) => letter.toLowerCase()),
  ],
  pricePerHour: (text) => {
    const n = parseAmount(text);
    return [n, !(isAmount(n) && n > 0) && 'Poné cuánto sale la hora: un número sin centavos.'];
  },
};
const valueOf = (key, text) => READ[key](text)[0];

/**
 * Un box: sus fotos y sus datos. Cada dato se guarda al salir del campo; si está mal, lo dice y no lo borra. price: el que
 * cobra; si es el general (todavía no tiene el suyo), al salir del campo queda como propio aunque no lo cambie.
 */
function BoxCard({ box, price, busy, onLeave }) {
  const toast = useToast();
  const refresh = useRefreshAll();
  const saved = {
    name: box.name,
    pricePerHour: String(price),
    desc: box.desc ?? '',
    ideal: box.ideal ?? '',
  };
  const [text, setText, edit] = useSyncedText(saved, valueOf);
  const [wrong, setWrong] = useState({}); // qué está mal en cada campo: se avisa hasta que se corrija
  const [refused, setRefused] = useState(''); // lo que no aceptó el servidor
  const [sent, setSent] = useState({}); // lo último que se mandó de cada dato, y sobre cuál: la lista tarda en traerlo
  const problem = Object.values(wrong).find(Boolean) || refused;
  const save = useMutation({
    scope: { id: `box-${box.id}` }, // de a uno: dos cambios seguidos no se pisan
    /** untouched: dejó el precio general, sin escribir nada. No pisa el que le haya puesto recién desde el celular. */
    mutationFn: async ({ patch, untouched }) => {
      if (untouched) {
        const now = (await boxesApi.list()).find((b) => b.id === box.id);
        if (now?.pricePerHour) return now;
      }
      return adminBoxesApi.update(box.id, patch);
    },
    onSuccess: (now, { patch }) => {
      refresh();
      // El precio, como quedó: si se comió un cero, que salte a la vista.
      toast(patch.pricePerHour ? `Guardado: ${money(now.pricePerHour)} la hora.` : 'Guardado.');
    },
    onError: (err, { patch }) => {
      setSent((x) => Object.fromEntries(Object.entries(x).filter(([key]) => !(key in patch))));
      setRefused(err.message);
    },
  });
  const field = (key) => ({
    name: key,
    value: text[key],
    onFocus: () => edit(key),
    onChange: (e) => setText((x) => ({ ...x, [key]: e.target.value })),
    onBlur: (e) => {
      // Si pasó a otra ventana el cursor sigue acá: no salió del campo, así que sin cambios no confirma nada.
      if (document.activeElement === e.currentTarget && text[key] === saved[key]) return;
      edit(null);
      const [value, bad] = READ[key](text[key]);
      setWrong((x) => ({ ...x, [key]: bad }));
      if (key === 'ideal') setText((x) => ({ ...x, ideal: value })); // que vea cómo queda
      const before = key === 'pricePerHour' ? (box.pricePerHour ?? null) : valueOf(key, saved[key]);
      const last = sent[key]?.over === saved[key] ? sent[key].value : before;
      if (bad || value === last) return;
      setSent((x) => ({ ...x, [key]: { value, over: saved[key] } }));
      setRefused('');
      save.mutate({ patch: { [key]: value }, untouched: text[key] === saved[key] && !sent[key] });
    },
    // Enter guarda, menos en la descripción, que puede tener renglones.
    onKeyDown: (e) => {
      if (e.key !== 'Enter' || key === 'desc') return;
      e.preventDefault();
      e.currentTarget.blur();
    },
  });
  const active = box.active !== false;

  return (
    <li className={`box-card${active ? '' : ' off'}`} id={`box-${box.id}`} aria-label={box.name}>
      <PhotoControl kind="boxes" item={box} />
      <label className="field">
        <span>Nombre</span>
        <input type="text" maxLength={60} {...field('name')} />
      </label>
      <label className="field">
        <span>Precio por hora ($)</span>
        <input type="text" inputMode="numeric" {...field('pricePerHour')} />
      </label>
      <label className="field">
        <span>Ideal para</span>
        <textarea rows={3} maxLength={200} placeholder="consultas, nutrición, masajes…" {...field('ideal')} />
      </label>
      <label className="field">
        <span>Qué tiene</span>
        <textarea
          rows={5}
          maxLength={1000}
          placeholder="Tiene camilla, escritorio y dos sillas."
          {...field('desc')}
        />
      </label>
      <div className="box-card-foot">
        <button
          type="button"
          className="inline-link"
          // Mientras se guarda otro dato se puede tocar igual: van de a uno. Si no, al salir del precio se perdía el toque.
          disabled={busy || (save.isPending && 'active' in save.variables.patch)}
          onClick={() => {
            setRefused('');
            save.mutate({ patch: { active: !active } });
          }}
        >
          {active ? 'Desactivar' : 'Activar'}
        </button>
        {onLeave && (
          <button
            type="button"
            className="inline-link"
            aria-label={`Sacar ${box.name}`}
            disabled={busy}
            onClick={onLeave}
          >
            Sacar
          </button>
        )}
      </div>
      {/* Abajo de todo: si aparece un aviso, los botones no se corren justo cuando se los toca. */}
      {!active && (
        <p className="small muted">Desactivado: no aparece para reservar hasta que toques «Activar».</p>
      )}
      <FormError>{problem}</FormError>
    </li>
  );
}

/**
 * Ajustes → Boxes: todo lo de los boxes en un solo lugar (fotos, datos, precio, sumar, desactivar y sacar).
 * price: el que vale para un box que todavía no tenga el suyo.
 */
export function BoxesPanel({ boxes, price }) {
  const toast = useToast();
  const refresh = useRefreshAll();
  const [leaving, setLeaving] = useState(null); // el box que está por sacar
  const options = (done) => ({
    onSuccess: (_data, box) => {
      refresh();
      toast(done(box));
    },
    onError: (err) => toast(err.message, { kind: 'error' }),
  });
  const add = useMutation({
    mutationFn: adminBoxesApi.create,
    ...options((b) => `Agregaste ${b.name}. Ponele su precio y sus fotos, y activalo.`),
  });
  const remove = useMutation({
    mutationFn: (b) => adminBoxesApi.remove(b.id),
    ...options((b) => `Sacaste ${b.name}.`),
  });
  const busy = add.isPending || remove.isPending;

  /** El primer «Box N» que no esté usado. */
  function nextName() {
    const used = new Set(boxes.map((b) => b.name.trim().toLowerCase()));
    let n = boxes.length + 1;
    while (used.has(`consultorio ${n}`)) n++;
    return `Consultorio ${n}`;
  }

  return (
    <section className="panel stack" aria-labelledby="boxes-title">
      <div>
        <h2 className="card-title" id="boxes-title">
          Consultorios
        </h2>
        <p className="muted small">
          Los cambios se guardan solos. Cada consultorio tiene su precio por hora, igual para todas las
          profesionales, salvo las que tengan uno arreglado con vos. El precio, lo que tiene y para qué es
          ideal se ven al elegir dónde reservar. «Qué tiene» se muestra como una lista: empezá con «Tiene» y
          separá cada cosa con una coma.
        </p>
      </div>
      <ul className="box-cards">
        {boxes.map((b) => (
          <BoxCard
            key={b.id}
            box={b}
            price={b.pricePerHour ?? price}
            busy={busy}
            onLeave={boxes.length > 1 ? () => setLeaving(b) : undefined}
          />
        ))}
        <li>
          <button
            type="button"
            className="box-card-new"
            disabled={busy}
            // Desactivado: si no, se podía reservar y pagar antes de que ella lo completara.
            onClick={() => add.mutate({ name: nextName(), active: false })}
          >
            <Icon name="plus" size={22} />
            Agregar un consultorio
          </button>
        </li>
      </ul>
      <ConfirmDialog
        open={Boolean(leaving)}
        title={`¿Sacás ${leaving?.name}?`}
        okLabel="Sacarlo"
        danger
        busy={remove.isPending}
        onClose={() => setLeaving(null)}
        onOk={() => remove.mutate(leaving, { onSettled: () => setLeaving(null) })}
      >
        Se borran su descripción, su precio y sus fotos. Si ya tuvo reservas no se puede sacar, pero sí
        desactivar.
      </ConfirmDialog>
    </section>
  );
}
