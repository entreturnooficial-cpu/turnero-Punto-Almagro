import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Modal } from '../../../shared/ui/Modal.jsx';
import { FormError } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { IVA_OPTIONS, formatCuit, isValidCuit, phoneProblem } from '../../auth/index.js';
import { tenantsApi } from '../api/tenants.api.js';

/** La administradora cambia los datos de una profesional: el teléfono y los de la factura. billingOnly: solo estos. */
export function TenantProfileDialog({ user, onClose, billingOnly = false }) {
  const toast = useToast();
  const refresh = useRefreshAll();
  const [before] = useState({
    phone: user.phone ?? '',
    cuit: user.cuit ? formatCuit(user.cuit) : '',
    ivaCondition: user.ivaCondition ?? '',
    address: user.address ?? '',
  });
  const [v, setV] = useState(before);
  const [problem, setProblem] = useState(null);
  const [tries, setTries] = useState(0); // el mismo error de nuevo también se lleva a la vista
  const save = useMutation({
    mutationFn: (patch) => tenantsApi.updateProfile(user.id, patch),
    onSuccess: () => {
      refresh();
      toast(`Se guardaron los datos de ${user.name}.`);
      onClose();
    },
  });
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));
  // "Traer de ARCA": el domicilio fiscal sale del padrón, con la CUIT. Se muestra el nombre que tiene ARCA para
  // que se vea si la CUIT es de esta persona.
  const [arcaNote, setArcaNote] = useState(null);
  const lookup = useMutation({
    mutationFn: (cuit) => tenantsApi.arcaLookup(cuit),
    onSuccess: (r) => {
      if (!r.ok) {
        const why = {
          sin_autorizacion: 'Todavía no está habilitada la consulta a ARCA (la autoriza Entreturno).',
          apagado: 'La conexión con ARCA está apagada.',
          sin_respuesta: 'ARCA no respondió.',
        };
        return setArcaNote(
          `${why[r.error.codigo] ?? `No se pudo consultar ARCA: ${r.error.mensaje}.`} Cargalo a mano.`,
        );
      }
      if (!r.found) return setArcaNote('ARCA no tiene a nadie con esa CUIT: revisala.');
      if (!r.address) return setArcaNote(`ARCA no tiene el domicilio de ${r.name}: cargalo a mano.`);
      setV((x) => ({ ...x, address: r.address }));
      setArcaNote(`Lo trajo ARCA. En ARCA figura: ${r.name}.`);
    },
    onError: (err) => setArcaNote(`No se pudo consultar ARCA: ${err.message} Cargalo a mano.`),
  });
  const fromArca = () => {
    if (!isValidCuit(v.cuit)) return setProblem('Revisá la CUIT: el último número no coincide.');
    setProblem(null);
    setArcaNote(null);
    lookup.mutate(v.cuit);
  };
  const submit = (e) => {
    e.preventDefault();
    setTries((n) => n + 1);
    // A consumidor final no le hace falta el domicilio en la factura (RG 1415, Anexo II).
    const needsAddress = v.ivaCondition !== 'consumidor_final';
    if (billingOnly && (!v.cuit.trim() || !v.ivaCondition || (needsAddress && !v.address.trim())))
      return setProblem(
        needsAddress
          ? 'Completá la CUIT, la condición frente al IVA y el domicilio fiscal.'
          : 'Completá la CUIT y la condición frente al IVA.',
      );
    const [phone, address] = [v.phone.trim(), v.address.trim()];
    if (phone !== before.phone && phoneProblem(phone)) return setProblem(phoneProblem(phone));
    // Lo que ya tenía se puede cambiar, pero no borrar: hace falta para la factura.
    if (Object.keys(v).some((k) => user[k] && !v[k].trim()))
      return setProblem(
        'La CUIT, la condición frente al IVA y el domicilio se pueden cambiar, pero no dejar vacíos.',
      );
    if (v.cuit && !isValidCuit(v.cuit)) return setProblem('Revisá la CUIT: el último número no coincide.');
    setProblem(null);
    const patch = {};
    if (v.cuit) patch.cuit = v.cuit;
    if (v.ivaCondition) patch.ivaCondition = v.ivaCondition;
    // Estos dos los cambia también ella, desde «Tu cuenta»: van solo si se tocaron acá, para no pisar lo que haya puesto.
    if (phone !== before.phone) patch.phone = phone;
    if (address && address !== before.address) patch.address = address;
    if (!Object.keys(patch).length) return setProblem('Todavía no cargaste ningún dato.');
    save.mutate(patch);
  };

  return (
    <Modal
      open
      stacked
      title={billingOnly ? `Datos para facturar a ${user.name}` : `Datos de ${user.name}`}
      onClose={onClose}
      busy={save.isPending}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={save.isPending}>
            Cancelar
          </button>
          <button type="submit" form="tenant-profile" className="btn btn-primary" disabled={save.isPending}>
            {save.isPending && <span className="spinner" aria-hidden="true" />}
            Guardar
          </button>
        </>
      }
    >
      <form id="tenant-profile" className="stack" noValidate onSubmit={submit}>
        {!billingOnly && (
          <label className="field">
            <span>Teléfono</span>
            <input type="tel" maxLength={40} value={v.phone} onChange={set('phone')} />
          </label>
        )}
        <div className="grid-2">
          <label className="field">
            <span>CUIT</span>
            <input type="text" inputMode="numeric" value={v.cuit} onChange={set('cuit')} />
          </label>
          <label className="field">
            <span>Condición frente al IVA</span>
            <select value={v.ivaCondition} onChange={set('ivaCondition')}>
              <option value="">Sin cargar</option>
              {IVA_OPTIONS.map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="field">
          <span>Domicilio fiscal</span>
          <input type="text" maxLength={200} value={v.address} onChange={set('address')} />
        </label>
        <div className="row-actions">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={fromArca}
            disabled={lookup.isPending}
          >
            {lookup.isPending ? 'Buscando en ARCA…' : 'Traer de ARCA'}
          </button>
          {arcaNote && (
            <span className="small muted" role="status">
              {arcaNote}
            </span>
          )}
        </div>
        <FormError key={tries}>{problem ?? save.error?.message}</FormError>
      </form>
    </Modal>
  );
}
