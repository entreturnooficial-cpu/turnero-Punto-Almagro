import { useId, useState } from 'react';
import { Modal } from '../../../../shared/ui/Modal.jsx';
import { FormError } from '../../../../shared/ui/feedback.jsx';
import { minToStr, strToMin } from '../../../../shared/utils/format.js';
import { useAddBlock, useAddWindow } from '../../hooks/useAdminAgenda.js';

const TEXT = {
  block: {
    title: 'Bloquear horario',
    intro: 'Marcá cuándo usás vos el consultorio. Para los profesionales va a figurar como "Ocupado".',
    ok: 'Bloquear',
  },
  window: {
    title: 'Publicar horario libre',
    intro:
      'Usalo para ofrecer un rato que no coincide con los turnos fijos (por ejemplo, 2 horas que te quedaron libres).',
    ok: 'Publicar',
  },
};

/**
 * Formulario de box, día y horario para bloquear ("lo uso yo") o publicar un horario extra.
 * onDone(resultado, valores) se llama cuando la API lo guardó.
 */
export function RangeDialog({ kind, initial, boxes, onClose, onDone }) {
  const id = useId();
  const addBlock = useAddBlock();
  const addWindow = useAddWindow();
  const mutation = kind === 'block' ? addBlock : addWindow;
  const [v, setV] = useState({
    boxId: initial.boxId ?? boxes[0]?.id,
    date: initial.date,
    start: minToStr(initial.start),
    end: minToStr(initial.end),
    note: '',
    boxIds: [initial.boxId ?? boxes[0]?.id].filter(Boolean),
    weekly: false,
  });
  const [problem, setProblem] = useState(null);
  const [tries, setTries] = useState(0); // el mismo error de nuevo también se lleva a la vista
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));
  const text = TEXT[kind];

  const submit = (e) => {
    e.preventDefault();
    setTries((n) => n + 1);
    if (!v.date || !v.start || !v.end) return setProblem('Completá el día y el horario.');
    const values = { boxId: v.boxId, date: v.date, start: strToMin(v.start), end: strToMin(v.end) };
    if (values.end <= values.start)
      return setProblem('La hora de fin tiene que ser posterior a la de inicio.');
    setProblem(null);
    let body = values;
    if (kind === 'block') {
      if (!v.boxIds.length) return setProblem('Elegí al menos un consultorio.');
      body = { boxIds: v.boxIds, date: values.date, start: values.start, end: values.end, weekly: v.weekly };
      if (v.note.trim()) body.note = v.note.trim();
      body.boxId = v.boxIds[0]; // para ofrecer publicar lo que quedó libre en ese box
    }
    const { boxId: _first, ...send } = body;
    mutation.mutate(kind === 'block' ? send : body, { onSuccess: (result) => onDone(result, body) });
  };

  return (
    <Modal
      open
      title={text.title}
      onClose={onClose}
      busy={mutation.isPending}
      autoFocus={kind !== 'block'} // arrancaba parada en una casilla, y ahí un Enter de más lo bloqueaba
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={mutation.isPending}>
            Cancelar
          </button>
          <button type="submit" form={id} className="btn btn-primary" disabled={mutation.isPending}>
            {mutation.isPending && <span className="spinner" aria-hidden="true" />}
            {text.ok}
          </button>
        </>
      }
    >
      <form id={id} className="stack" noValidate onSubmit={submit}>
        <p className="muted">{text.intro}</p>
        <div className="grid-2">
          {kind === 'block' ? (
            <fieldset className="field plain-fieldset">
              <legend>Consultorios</legend>
              <div className="pills">
                {boxes.map((b) => (
                  <label key={b.id} className="pill-check">
                    <input
                      type="checkbox"
                      checked={v.boxIds.includes(b.id)}
                      onChange={(e) =>
                        setV((x) => ({
                          ...x,
                          boxIds: e.target.checked ? [...x.boxIds, b.id] : x.boxIds.filter((y) => y !== b.id),
                        }))
                      }
                    />
                    <span>{b.name}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : (
            <label className="field">
              <span>Consultorio</span>
              <select value={v.boxId} onChange={set('boxId')}>
                {boxes.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="field">
            <span>Día</span>
            <input type="date" value={v.date} onChange={set('date')} required />
          </label>
          <label className="field">
            <span>Desde</span>
            <input type="time" step="1800" value={v.start} onChange={set('start')} required />
          </label>
          <label className="field">
            <span>Hasta</span>
            <input type="time" step="1800" value={v.end} onChange={set('end')} required />
          </label>
        </div>
        {kind === 'block' && (
          <label className="check-card">
            <input
              type="checkbox"
              checked={v.weekly}
              onChange={(e) => setV((x) => ({ ...x, weekly: e.target.checked }))}
            />
            <span>Repetir todas las semanas (por ejemplo, todos los martes)</span>
          </label>
        )}
        {kind === 'block' && (
          <label className="field">
            <span>Nota (solo la ves vos)</span>
            <input
              type="text"
              value={v.note}
              onChange={set('note')}
              maxLength={200}
              placeholder="Ej.: pacientes propios"
            />
          </label>
        )}
        <FormError key={tries}>{problem ?? mutation.error?.message}</FormError>
      </form>
    </Modal>
  );
}
