import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ErrorState, FormError, Spinner } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { photosOf } from '../../../shared/utils/photos.js';
import { catalogApi } from '../api/catalog.api.js';
import { FRESH } from '../hooks/useSettings.js';
import { useSyncedText } from '../hooks/useSyncedText.js';
import { isAmount, parseAmount } from '../utils/amount.js';
import { savedPhotos, uploadPhotos } from '../utils/uploadPhotos.js';
import { PhotosEditor } from './PhotosEditor.jsx';

/** Lo que vale lo escrito en un campo de la fila. */
const valueOf = (key, text) => (key === 'pricePerHour' ? parseAmount(text) : text.trim());

/**
 * Una fila editable (una máquina): nombre, precio por hora, texto y si está activa.
 * `item` vacío = alta nueva.
 */
function CatalogRow({ item, textKey, textLabel, onSave, saving, onCancel }) {
  const saved = {
    name: item?.name ?? '',
    pricePerHour: item ? String(item.pricePerHour) : '',
    [textKey]: item?.[textKey] ?? '',
  };
  const [v, setV] = useSyncedText(saved, valueOf);
  const [problem, setProblem] = useState(null);
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));
  const changed = Object.keys(v).filter((k) => !item || valueOf(k, v[k]) !== valueOf(k, saved[k]));
  const submit = (e) => {
    e.preventDefault();
    if (!v.name.trim()) return setProblem('Poné un nombre.');
    if (!isAmount(parseAmount(v.pricePerHour)))
      return setProblem('El precio por hora tiene que ser un número sin centavos.');
    setProblem(null);
    // Solo lo que cambió: lo demás se puede haber tocado en otro lado.
    onSave(Object.fromEntries(changed.map((k) => [k, valueOf(k, v[k])])));
  };
  return (
    <form className="catalog-row" noValidate onSubmit={submit}>
      <label className="field">
        <span>Nombre</span>
        <input type="text" value={v.name} onChange={set('name')} maxLength={60} />
      </label>
      <label className="field">
        <span>Precio por hora</span>
        <input type="text" inputMode="numeric" value={v.pricePerHour} onChange={set('pricePerHour')} />
      </label>
      <label className="field catalog-text">
        <span>{textLabel}</span>
        <input
          type="text"
          value={v[textKey]}
          onChange={set(textKey)}
          maxLength={textKey === 'desc' ? 500 : 200}
        />
      </label>
      <div className="catalog-actions">
        {onCancel && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
            Cancelar
          </button>
        )}
        <button type="submit" className="btn btn-primary btn-sm" disabled={!changed.length || saving}>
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

/** Lista editable. noun: cómo se llama cada uno; male: si es «un» y no «una». */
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
  const q = useQuery({ queryKey, queryFn: list, ...FRESH });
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
      {q.error && !q.data && <ErrorState error={q.error} onRetry={q.refetch} />}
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
              {it.active ? 'Desactivar' : 'Activar'}
            </button>
            {!it.active && <span className="small muted">Desactivad{o}: no aparece para reservar.</span>}
            {it.booked > 0 && (
              <span className="small warn-text">
                {it.booked === 1
                  ? 'Hay 1 reserva que lo tiene: sigue en pie.'
                  : `Hay ${it.booked} reservas que lo tienen: siguen en pie.`}
              </span>
            )}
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
