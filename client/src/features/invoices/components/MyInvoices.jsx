import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { useDropParam } from '../../../shared/hooks/useDropParam.js';
import { money, moreText } from '../../../shared/utils/format.js';
import { isStill } from '../../../shared/utils/motion.js';
import { useSession } from '../../auth/index.js';
import { downloadInvoicePdf, invoicesApi } from '../api/invoices.api.js';
import { creditNoteFileName, invoiceFileName, numberLabel, ofRange, rangeLabel } from '../utils/invoices.js';

const AT_FIRST = 3;
const capital = (text) => text[0].toUpperCase() + text.slice(1);

/** Una factura: de cuándo es, su número y cuánto, con el PDF. Si se anuló, también el de la nota de crédito. */
function Invoice({ inv, test, name, pdf }) {
  const voided = inv.status === 'anulada';
  const button = (path, file, text, label) => (
    <button
      type="button"
      className="btn btn-ghost btn-sm"
      aria-label={label}
      disabled={pdf.isPending}
      onClick={() => pdf.mutate({ path, file })}
    >
      {pdf.isPending && pdf.variables.path === path ? (
        <span className="spinner" aria-hidden="true" />
      ) : (
        <Icon name="download" size={16} />
      )}
      {text}
    </button>
  );
  const number = `N.º ${numberLabel(inv.pointOfSale, inv.number)}`;
  const which = `factura ${ofRange(inv.from, inv.to)}, ${number}`; // de un mismo mes puede haber dos: la anulada y la nueva
  return (
    <li>
      <div>
        <strong>{capital(rangeLabel(inv.from, inv.to))}</strong>{' '}
        {voided && <span className="badge muted">Anulada</span>}
        <p className="muted small">
          <span className="nowrap">{number}</span> · {money(inv.amount)}
          {test && ' · de prueba'}
        </p>
        {inv.creditNoteNumber && (
          <p className="muted small">
            La anuló la nota de crédito{' '}
            <span className="nowrap">N.º {numberLabel(inv.pointOfSale, inv.creditNoteNumber)}</span>
          </p>
        )}
      </div>
      <div className="row-actions">
        {button(
          `/invoices/mine/${inv.id}/pdf`,
          invoiceFileName(name, inv.from, inv.to),
          'PDF',
          `PDF de la ${which}`,
        )}
        {voided &&
          button(
            `/invoices/mine/${inv.id}/credit-note/pdf`,
            creditNoteFileName(name, inv.from, inv.to),
            'PDF de la nota de crédito',
            `PDF de la nota de crédito que anuló la ${which}`,
          )}
      </div>
    </li>
  );
}

/**
 * Mis reservas → «Mis facturas»: las que recibió, la más nueva primero. Si no tiene ninguna no aparece, y mientras carga
 * tampoco. Con ?ver=facturas (el botón del mail) la página baja hasta acá.
 * ready: ya están los turnos, que van arriba. Se piden a la vez, pero no se muestran antes.
 */
export function MyInvoices({ ready }) {
  const { user } = useSession();
  const toast = useToast();
  const [params] = useSearchParams();
  const drop = useDropParam();
  const [all, setAll] = useState(false);
  const q = useQuery({ queryKey: ['invoices', 'mine'], queryFn: invoicesApi.mine });
  const pdf = useMutation({
    mutationFn: ({ path, file }) => downloadInvoicePdf(path, file),
    onError: (err) => toast(`No se pudo descargar el PDF: ${err.message}`, { kind: 'error' }),
  });

  const title = useRef(null);
  const wanted = params.get('ver') === 'facturas';
  // Con la lista recién traída: si es la primera que recibe, la que estaba guardada no tiene ninguna.
  const settled = ready && !q.isFetching && (Boolean(q.data) || q.isError);
  useEffect(() => {
    if (!wanted || !settled) return;
    title.current?.scrollIntoView?.({ behavior: isStill() ? 'auto' : 'smooth', block: 'start' });
    title.current?.focus({ preventScroll: true });
    drop('ver');
  }, [wanted, settled, drop]);

  // «Ver más» se va al tocarlo: quien usa teclado sigue por la primera que apareció.
  const list = useRef(null);
  useEffect(() => {
    if (all) list.current?.children[AT_FIRST]?.querySelector('button').focus({ preventScroll: true });
  }, [all]);

  const invoices = q.data?.invoices ?? [];
  const failed = !q.data && q.errorUpdateCount > 0; // también mientras se vuelve a intentar
  if (!ready || (!invoices.length && !failed)) return null;
  return (
    <section aria-labelledby="my-invoices">
      <h2 className="section-title my-invoices-title" id="my-invoices" ref={title} tabIndex={-1}>
        Mis facturas
      </h2>
      {failed ? (
        <p className="muted small" role="status">
          No pudimos cargar tus facturas.{' '}
          <button type="button" className="link-btn" disabled={q.isFetching} onClick={() => q.refetch()}>
            Reintentar
          </button>
        </p>
      ) : (
        <ul className="my-invoices" ref={list}>
          {(all ? invoices : invoices.slice(0, AT_FIRST)).map((inv) => (
            <Invoice key={inv.id} inv={inv} test={q.data.test} name={user?.name} pdf={pdf} />
          ))}
        </ul>
      )}
      {!all && invoices.length > AT_FIRST && (
        <button type="button" className="btn btn-ghost btn-block" onClick={() => setAll(true)}>
          {moreText(invoices.length - AT_FIRST)}
        </button>
      )}
    </section>
  );
}
