import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Modal } from '../../../shared/ui/Modal.jsx';
import { FormError } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { money } from '../../../shared/utils/format.js';
import { IVA_OPTIONS, formatCuit, isValidCuit } from '../../auth/index.js';
import { useSettings } from '../../settings/index.js';
import { tenantsApi } from '../api/tenants.api.js';

/** La administradora cambia la categoría (el precio) o los datos para facturar de una profesional. */
export function TenantProfileDialog({ user, category, onClose, billingOnly = false }) {
  const toast = useToast();
  const settings = useSettings();
  const byCategory = !billingOnly && Boolean(settings.data?.priceByCategory);
  const refresh = useRefreshAll();
  const categories = useQuery({
    queryKey: ['categories'],
    queryFn: tenantsApi.categories,
    enabled: byCategory,
  });
  const [v, setV] = useState({
    category: category?.id ?? category?._id ?? user.category?.id ?? '',
    cuit: user.cuit ? formatCuit(user.cuit) : '',
    ivaCondition: user.ivaCondition ?? '',
    address: user.address ?? '',
  });
  const [problem, setProblem] = useState(null);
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
        };
        return setArcaNote(
          `${why[r.error.codigo] ?? `ARCA no contestó: ${r.error.mensaje}.`} Cargalo a mano.`,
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
    // A consumidor final no le hace falta el domicilio en la factura (RG 1415, Anexo II).
    const needsAddress = v.ivaCondition !== 'consumidor_final';
    if (billingOnly && (!v.cuit.trim() || !v.ivaCondition || (needsAddress && !v.address.trim())))
      return setProblem(
        needsAddress
          ? 'Completá la CUIT, la condición frente al IVA y el domicilio fiscal.'
          : 'Completá la CUIT y la condición frente al IVA.',
      );
    if (v.cuit && !isValidCuit(v.cuit)) return setProblem('Revisá la CUIT: el último número no coincide.');
    setProblem(null);
    const patch = {};
    if (byCategory && v.category) patch.category = v.category;
    if (v.cuit) patch.cuit = v.cuit;
    if (v.ivaCondition) patch.ivaCondition = v.ivaCondition;
    if (v.address.trim()) patch.address = v.address.trim();
    save.mutate(patch);
  };
  const active = (categories.data ?? []).filter((c) => c.active);

  return (
    <Modal
      open
      stacked
      title={billingOnly ? `Datos para facturar a ${user.name}` : `Datos de ${user.name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" form="tenant-profile" className="btn btn-primary" disabled={save.isPending}>
            Guardar
          </button>
        </>
      }
    >
      <form id="tenant-profile" className="stack" noValidate onSubmit={submit}>
        {byCategory && (
          <label className="field">
            <span>Categoría (define el precio por hora)</span>
            <select value={v.category} onChange={set('category')}>
              <option value="">Sin categoría (precio general)</option>
              {active.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {money(c.pricePerHour)} la hora
                </option>
              ))}
            </select>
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
        <FormError>{problem ?? save.error?.message}</FormError>
      </form>
    </Modal>
  );
}
