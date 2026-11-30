import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Modal } from '../../../shared/ui/Modal.jsx';
import { FormError } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { money } from '../../../shared/utils/format.js';
import { IVA_OPTIONS, formatCuit, isValidCuit } from '../../auth/index.js';
import { tenantsApi } from '../api/tenants.api.js';

/** La administradora cambia la categoría (el precio) o los datos para facturar de una profesional. */
export function TenantProfileDialog({ user, category, onClose }) {
  const toast = useToast();
  const refresh = useRefreshAll();
  const categories = useQuery({ queryKey: ['categories'], queryFn: tenantsApi.categories });
  const [v, setV] = useState({
    category: category?.id ?? category?._id ?? user.category?.id ?? '',
    cuit: user.cuit ? formatCuit(user.cuit) : '',
    ivaCondition: user.ivaCondition ?? '',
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
  const submit = (e) => {
    e.preventDefault();
    if (v.cuit && !isValidCuit(v.cuit)) return setProblem('Revisá la CUIT: el último número no coincide.');
    setProblem(null);
    const patch = {};
    if (v.category) patch.category = v.category;
    if (v.cuit) patch.cuit = v.cuit;
    if (v.ivaCondition) patch.ivaCondition = v.ivaCondition;
    save.mutate(patch);
  };
  const active = (categories.data ?? []).filter((c) => c.active);

  return (
    <Modal
      open
      stacked
      title={`Datos de ${user.name}`}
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
        <FormError>{problem ?? save.error?.message}</FormError>
      </form>
    </Modal>
  );
}
