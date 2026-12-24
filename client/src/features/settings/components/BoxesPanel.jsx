import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { FormError } from '../../../shared/ui/feedback.jsx';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { ConfirmDialog } from '../../../shared/ui/Modal.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { adminBoxesApi } from '../../boxes/index.js';
import { money } from '../../../shared/utils/format.js';
import { isAmount, parseAmount } from '../utils/amount.js';
import { adminSettingsApi } from '../api/settings.api.js';
import { CategoriesPanel, PhotoControl } from './CatalogPanels.jsx';
import './boxes.css';

const names = new Intl.ListFormat('es', { type: 'conjunction' });

/** Precio propio de un box, o null si no tiene (se cobra el de la categoría de cada profesional o el general). */
const priceOf = (b) => (Number.isFinite(b.pricePerHour) ? b.pricePerHour : null);

/** Lo escrito en un campo, listo para guardar: [valor, qué está mal]. */
const READ = {
  name: (text) => [text.trim(), !text.trim() && 'El box tiene que tener un nombre.'],
  desc: (text) => [text.trim()],
  pricePerHour: (text) => {
    const n = parseAmount(text);
    const bad = n !== null && !isAmount(n);
    return [n, bad && 'Revisá el precio: un número sin centavos, o vacío si no tiene uno propio.'];
  },
};

/** Un box: su foto y sus datos. Cada dato se guarda al salir del campo; si está mal, lo dice y no lo borra. */
function BoxCard({ box, busy, noPrice, onLeave }) {
  const toast = useToast();
  const refresh = useRefreshAll();
  const [text, setText] = useState({
    name: box.name,
    pricePerHour: String(priceOf(box) ?? ''),
    desc: box.desc ?? '',
  });
  const [wrong, setWrong] = useState({}); // qué está mal en cada campo: se avisa hasta que se corrija
  const [refused, setRefused] = useState(''); // lo que no aceptó el servidor
  const problem = Object.values(wrong).find(Boolean) || refused;
  const save = useMutation({
    scope: { id: `box-${box.id}` }, // de a uno: dos cambios seguidos no se pisan
    mutationFn: (patch) => adminBoxesApi.update(box.id, patch),
    onSuccess: () => {
      refresh();
      toast('Guardado.');
    },
    onError: (err) => setRefused(err.message),
  });
  const saved = { name: box.name, pricePerHour: priceOf(box), desc: box.desc ?? '' };
  const field = (key) => ({
    value: text[key],
    onChange: (e) => setText((x) => ({ ...x, [key]: e.target.value })),
    onBlur: () => {
      const [value, bad] = READ[key](text[key]);
      setWrong((x) => ({ ...x, [key]: bad }));
      if (bad || value === saved[key]) return;
      setRefused('');
      save.mutate({ [key]: value });
    },
    onKeyDown: (e) => e.key === 'Enter' && e.currentTarget.tagName === 'INPUT' && e.currentTarget.blur(),
  });
  const active = box.active !== false;

  return (
    <li className={`box-card${active ? '' : ' off'}`} aria-label={box.name}>
      <PhotoControl kind="boxes" item={box} label={box.name} />
      <label className="field">
        <span>Nombre</span>
        <input type="text" maxLength={60} {...field('name')} />
      </label>
      <label className="field">
        <span>Precio por hora</span>
        <input type="text" inputMode="numeric" placeholder={noPrice} {...field('pricePerHour')} />
      </label>
      <label className="field">
        <span>Qué tiene</span>
        <textarea rows={3} maxLength={1000} {...field('desc')} />
      </label>
      <div className="box-card-foot">
        <button
          type="button"
          className="inline-link"
          disabled={busy || save.isPending}
          onClick={() => {
            setRefused('');
            save.mutate({ active: !active });
          }}
        >
          {active ? 'Desactivar' : 'Volver a activar'}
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
      {!active && <p className="small muted">Desactivado: no aparece para reservar.</p>}
      <FormError>{problem}</FormError>
    </li>
  );
}

/** Cobrar distinto según el tipo de profesional: la llave y, si está prendida, las categorías con su precio. */
function CategoryPricing({ boxes, on }) {
  const toast = useToast();
  const refresh = useRefreshAll();
  const turn = useMutation({
    mutationFn: (priceByCategory) => adminSettingsApi.update({ priceByCategory }),
    onSuccess: refresh,
    onError: (err) => toast(err.message, { kind: 'error' }),
  });
  const checked = turn.isPending ? turn.variables : on;
  const priced = boxes.filter((b) => b.active !== false && priceOf(b) !== null).map((b) => b.name);
  return (
    <div className="box-pricing stack">
      <label className="switch-row">
        <input
          type="checkbox"
          role="switch"
          checked={checked}
          disabled={turn.isPending}
          onChange={(e) => turn.mutate(e.target.checked)}
        />
        <span>
          <strong>Cobrar distinto según el tipo de profesional</strong>
          <span className="muted small">Por ejemplo, un precio para psicólogos y otro para médicos.</span>
        </span>
      </label>
      {on && priced.length > 0 && (
        <p className="box-pricing-note small" role="note">
          Hoy todas pagan lo mismo en {names.format(priced)}, porque {priced.length > 1 ? 'tienen' : 'tiene'}{' '}
          su propio precio. Para cobrar ahí según la categoría, dejá vacío «Precio por hora».
        </p>
      )}
      {on && <CategoriesPanel />}
    </div>
  );
}

/** Ajustes → Boxes: todo lo de los boxes en un solo lugar (foto, datos, sumar, desactivar y sacar). */
export function BoxesPanel({ boxes, settings }) {
  const byCategory = Boolean(settings.priceByCategory);
  const general = money(settings.pricePerHour);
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
    ...options((b) => `Agregaste ${b.name}. Ponele su foto y su precio.`),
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
    while (used.has(`box ${n}`)) n++;
    return `Box ${n}`;
  }

  return (
    <section className="panel stack" aria-labelledby="boxes-title">
      <div>
        <h2 className="card-title" id="boxes-title">
          Boxes
        </h2>
        <p className="muted small">
          Los cambios se guardan solos. El precio de un box lo pagan todas las profesionales; si lo dejás
          vacío, vale {byCategory ? 'el de la categoría de cada una' : `el general (${general} la hora)`}. La
          foto la ven en el reglamento y al reservar.
        </p>
      </div>
      <ul className="box-cards">
        {boxes.map((b) => (
          <BoxCard
            key={b.id}
            noPrice={byCategory ? 'Según la categoría' : `General: ${general}`}
            box={b}
            busy={busy}
            onLeave={boxes.length > 1 ? () => setLeaving(b) : undefined}
          />
        ))}
        <li>
          <button
            type="button"
            className="box-card-new"
            disabled={busy}
            onClick={() => add.mutate({ name: nextName() })}
          >
            <Icon name="plus" size={22} />
            Agregar un box
          </button>
        </li>
      </ul>
      <CategoryPricing boxes={boxes} on={byCategory} />
      <ConfirmDialog
        open={Boolean(leaving)}
        title={`¿Sacás ${leaving?.name}?`}
        okLabel="Sacarlo"
        danger
        busy={remove.isPending}
        onClose={() => setLeaving(null)}
        onOk={() => remove.mutate(leaving, { onSettled: () => setLeaving(null) })}
      >
        Se borran su descripción, su precio y su foto. Si ya tuvo reservas no se puede sacar, pero sí
        desactivar.
      </ConfirmDialog>
    </section>
  );
}
