import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ErrorState, FormError, Spinner } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { shrinkPhoto } from '../../../shared/utils/shrinkPhoto.js';
import { PhotoPicker } from './PhotoPicker.jsx';
import { catalogApi } from '../api/catalog.api.js';

const MAX_BYTES = 5 * 1024 * 1024;
const toInt = (v) => (v === '' ? NaN : Number(v));

/**
 * Una fila editable (categoría o máquina): nombre, precio por hora, texto y si está activa.
 * `item` vacío = alta nueva.
 */
function CatalogRow({ item, textKey, textLabel, onSave, saving, onCancel }) {
  const [v, setV] = useState({
    name: item?.name ?? '',
    price: item ? String(item.pricePerHour) : '',
    text: item?.[textKey] ?? '',
  });
  const [problem, setProblem] = useState(null);
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));
  const dirty =
    !item ||
    v.name !== item.name ||
    v.price !== String(item.pricePerHour) ||
    v.text !== (item[textKey] ?? '');
  const submit = (e) => {
    e.preventDefault();
    const price = toInt(v.price);
    if (!v.name.trim()) return setProblem('Poné un nombre.');
    if (!Number.isInteger(price) || price < 0)
      return setProblem('El precio por hora tiene que ser un número entero.');
    setProblem(null);
    onSave({ name: v.name.trim(), pricePerHour: price, [textKey]: v.text.trim() });
  };
  return (
    <form className="catalog-row" noValidate onSubmit={submit}>
      <label className="field">
        <span>Nombre</span>
        <input type="text" value={v.name} onChange={set('name')} maxLength={60} />
      </label>
      <label className="field">
        <span>Precio por hora</span>
        <input type="number" min={0} step={500} value={v.price} onChange={set('price')} />
      </label>
      <label className="field catalog-text">
        <span>{textLabel}</span>
        <input type="text" value={v.text} onChange={set('text')} maxLength={textKey === 'desc' ? 500 : 200} />
      </label>
      <div className="catalog-actions">
        {onCancel && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
            Cancelar
          </button>
        )}
        <button type="submit" className="btn btn-primary btn-sm" disabled={!dirty || saving}>
          {item ? 'Guardar' : 'Agregar'}
        </button>
      </div>
      {problem && (
        <p className="form-error catalog-error" role="alert">
          {problem}
        </p>
      )}
    </form>
  );
}

/** Lista editable compartida por categorías y máquinas. */
function CatalogPanel({
  title,
  intro,
  queryKey,
  list,
  create,
  update,
  textKey,
  textLabel,
  renderExtra,
  noun,
  nested = false, // adentro de otra parte de Ajustes
}) {
  const Wrap = nested ? 'div' : 'section';
  const Title = nested ? 'h3' : 'h2';
  const qc = useQueryClient();
  const toast = useToast();
  const refresh = useRefreshAll();
  const [adding, setAdding] = useState(false);
  const q = useQuery({ queryKey, queryFn: list });
  const after = (msg) => {
    qc.invalidateQueries({ queryKey });
    refresh();
    toast(msg);
  };
  const add = useMutation({
    mutationFn: create,
    onSuccess: (it) => {
      setAdding(false);
      after(`Listo: se agregó ${it.name}.`);
    },
  });
  const edit = useMutation({
    mutationFn: ({ id, patch }) => update(id, patch),
    onSuccess: (it) => after(`Se guardó ${it.name}.`),
    onError: (err) => toast(err.message, { kind: 'error' }),
  });

  return (
    <Wrap className={nested ? 'stack' : 'panel stack'}>
      <div className="panel-head">
        <Title className="card-title">{title}</Title>
        {!adding && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(true)}>
            Agregar {noun}
          </button>
        )}
      </div>
      <p className="muted small">{intro}</p>
      {q.isPending && <Spinner label="Cargando…" />}
      {q.error && <ErrorState error={q.error} onRetry={q.refetch} />}
      {q.data?.map((it) => (
        <div key={it.id} className={`catalog-item${it.active ? '' : ' off'}`}>
          <CatalogRow
            item={it}
            textKey={textKey}
            textLabel={textLabel}
            saving={edit.isPending}
            onSave={(patch) => edit.mutate({ id: it.id, patch })}
          />
          <div className="catalog-foot">
            {renderExtra?.(it)}
            <button
              type="button"
              className="inline-link"
              disabled={edit.isPending}
              onClick={() => edit.mutate({ id: it.id, patch: { active: !it.active } })}
            >
              {it.active ? 'Desactivar' : 'Volver a activar'}
            </button>
            {!it.active && <span className="small muted">Desactivada: no aparece para reservar.</span>}
          </div>
        </div>
      ))}
      {q.data && !q.data.length && !adding && <p className="empty">Todavía no cargaste ninguna.</p>}
      {adding && (
        <div className="catalog-item new">
          <CatalogRow
            textKey={textKey}
            textLabel={textLabel}
            saving={add.isPending}
            onSave={(body) => add.mutate(body)}
            onCancel={() => setAdding(false)}
          />
          <FormError>{add.error?.message}</FormError>
        </div>
      )}
    </Wrap>
  );
}

/** Subir, ver o quitar la foto de un box o una máquina. */
export function PhotoControl({ kind, item, label }) {
  const qc = useQueryClient();
  const toast = useToast();
  const refresh = useRefreshAll();
  const [version, setVersion] = useState(() => Date.now());
  const [has, setHas] = useState(Boolean(item.hasPhoto));
  const fail = (err) => toast(err.message, { kind: 'error' });
  const done = (msg, nowHas) => {
    setHas(nowHas);
    setVersion(Date.now());
    qc.invalidateQueries({ queryKey: kind === 'boxes' ? ['boxes'] : ['machines'] });
    refresh();
    toast(msg);
  };
  const upload = useMutation({
    // Las del celular pesan más de lo que se deja subir: se achican.
    mutationFn: async (file) =>
      catalogApi.uploadPhoto(kind, item.id, file.size > MAX_BYTES ? await shrinkPhoto(file) : file),
    onSuccess: () => done('Foto guardada.', true),
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: () => catalogApi.removePhoto(kind, item.id),
    onSuccess: () => done('Se quitó la foto.', false),
    onError: fail,
  });
  const busy = upload.isPending || remove.isPending;

  return (
    <PhotoPicker
      src={has ? catalogApi.photoUrl(kind, item.id, version) : ''}
      alt={`Foto de ${label}`}
      busy={busy}
      onPick={(file) => upload.mutate(file)}
      onRemove={() => remove.mutate()}
    />
  );
}

/** Va adentro de «Boxes», cuando se cobra según el tipo de profesional. */
export function CategoriesPanel() {
  return (
    <CatalogPanel
      nested
      title="Categorías de profesionales"
      intro="Cada profesional elige la suya al registrarse y paga ese precio. Se la podés cambiar desde Profesionales; quien no tenga ninguna paga el precio general."
      queryKey={['categories']}
      list={catalogApi.categories}
      create={catalogApi.createCategory}
      update={catalogApi.updateCategory}
      textKey="note"
      textLabel="Aclaración (opcional)"
      noun="categoría"
    />
  );
}

export function MachinesPanel() {
  return (
    <CatalogPanel
      title="Máquinas para alquilar"
      intro="Se suman a la reserva: el precio por hora de la máquina se agrega al del box, y una máquina no se puede usar en dos boxes a la vez."
      queryKey={['machines']}
      list={catalogApi.machines}
      create={catalogApi.createMachine}
      update={catalogApi.updateMachine}
      textKey="desc"
      textLabel="Descripción (opcional)"
      noun="máquina"
      renderExtra={(m) => <PhotoControl kind="machines" item={m} label={m.name} />}
    />
  );
}
