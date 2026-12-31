import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ErrorState, FormError, Spinner } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { photosOf } from '../../../shared/utils/photos.js';
import { catalogApi } from '../api/catalog.api.js';
import { savedPhotos, uploadPhotos } from '../utils/uploadPhotos.js';
import { PhotosEditor } from './PhotosEditor.jsx';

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

/** Lista editable compartida por categorías y equipos. noun: cómo se llama cada uno; male: si es «un» y no «una». */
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
  male = false,
}) {
  const o = male ? 'o' : 'a';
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
    <section className="panel stack">
      <div className="panel-head">
        <h2 className="card-title">{title}</h2>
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
            {!it.active && <span className="small muted">Desactivad{o}: no aparece para reservar.</span>}
          </div>
        </div>
      ))}
      {q.data && !q.data.length && !adding && <p className="empty">Todavía no cargaste ningun{o}.</p>}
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
    </section>
  );
}

/** Las fotos de un box o una máquina. kind: 'boxes' o 'machines'. */
export function PhotoControl({ kind, item }) {
  const toast = useToast();
  const refresh = useRefreshAll();
  const change = (mutationFn, message) => ({
    mutationFn,
    onSuccess: (_item, sent) => toast(message(sent)),
    onError: (err) => toast(err.message, { kind: 'error' }),
    onSettled: refresh, // también si falló: de varias fotos, las anteriores ya quedaron
  });
  const add = useMutation(
    change((files) => uploadPhotos(files, (file) => catalogApi.addPhoto(kind, item.id, file)), savedPhotos),
  );
  const first = useMutation(
    change(
      (id) => catalogApi.makeFirst(kind, item.id, id),
      () => 'Ahora es la primera.',
    ),
  );
  const remove = useMutation(
    change(
      (id) => catalogApi.removePhoto(kind, item.id, id),
      () => 'Se quitó la foto.',
    ),
  );

  return (
    <PhotosEditor
      photos={photosOf(kind, item)}
      busy={add.isPending || first.isPending || remove.isPending}
      onAdd={(files) =>
        add.mutateAsync(files).then(
          (saved) => saved.photos.at(-1),
          () => null,
        )
      }
      onFirst={(id) => first.mutate(id)}
      onRemove={(id) => remove.mutate(id)}
    />
  );
}

export function CategoriesPanel() {
  return (
    <CatalogPanel
      title="Categorías de profesionales"
      intro="Cada profesional elige su categoría al registrarse y paga el precio por hora de esa categoría, salvo en los consultorios que tengan su propio precio (se pone en «Consultorios»). Desde Profesionales podés cambiarle la categoría o arreglar un precio con ella."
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
      title="Equipos para alquilar"
      intro="Se suman a la reserva: el precio por hora del equipo se agrega al del consultorio, y un equipo no se puede usar en dos consultorios a la vez."
      queryKey={['machines']}
      list={catalogApi.machines}
      create={catalogApi.createMachine}
      update={catalogApi.updateMachine}
      textKey="desc"
      textLabel="Descripción (opcional)"
      noun="equipo"
      male
      renderExtra={(m) => <PhotoControl kind="machines" item={m} />}
    />
  );
}
