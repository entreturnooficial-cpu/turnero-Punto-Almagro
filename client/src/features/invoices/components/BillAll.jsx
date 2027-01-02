import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { Modal } from '../../../shared/ui/Modal.jsx';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { hoursLabel, money } from '../../../shared/utils/format.js';
import { invoicesApi } from '../api/invoices.api.js';
import {
  NO_MAIL,
  alsoSettled,
  billable,
  failProblem,
  issuedTo,
  leftOutText,
  numberLabel,
  ofRange,
  runProblem,
  sentence,
  turnsText,
} from '../utils/invoices.js';

const sum = (list) => list.reduce((total, who) => total + who.amount, 0);

/**
 * Le factura a una, con lo que mostró la ventana. Devuelve { issued, problem, stop, passed }: la que le salió, qué hubo, si
 * hay que frenar y qué pasó de paso con las que estaban en duda. Solo tira si venció la sesión: hay que volver a ingresar.
 */
async function billOne({ tenant, name, amount, reservations }, { from, to }) {
  try {
    const r = await invoicesApi.run({ from, to, tenant, expected: { amount, reservations } });
    const issued = issuedTo(r, tenant);
    return {
      issued,
      problem: issued
        ? r.error && sentence(r.error.mensaje)
        : (runProblem(r, { tenant, name }) ??
          'Ya se le facturó, o se está haciendo desde otra ventana. Fijate en la lista.'),
      // Que la rechace ARCA o que le hayan cambiado los turnos es cosa de ella. Con una en duda no se puede hacer otra.
      stop: r.inciertas.length > 0 || Boolean(r.error && r.error.codigo !== 'cambio_desde_el_cartel'),
      passed: alsoSettled(r, tenant),
    };
  } catch (err) {
    if (err.status === 401) throw err;
    // 404: a esa persona ya no le queda nada en estas fechas. Lo demás les pasaría también a las que siguen.
    return { problem: failProblem(err, { name }), stop: err.status !== 404, passed: [] };
  }
}

/** Cómo va cada una. Las que faltan dejan el lugar, así los nombres no se corren. */
function Mark({ result, now }) {
  return (
    <span className={`bill-mark${result?.problem ? ' bad' : ''}`} aria-hidden="true">
      {now ? <span className="spinner" /> : result && <Icon name={result.problem ? 'alert' : 'check'} />}
    </span>
  );
}

/** Cuántas salieron. No dice que una no salió: puede que no se sepa. passed: las de otras fechas, que van abajo. */
function summary(list, results, passed) {
  const ok = results.filter((r) => r.issued).length;
  const left = passed.filter((x) => x.bad).length;
  if (ok === list.length)
    return left
      ? `Salieron las ${ok} facturas, pero ${left === 1 ? 'te queda otra' : `te quedan otras ${left}`} por resolver:`
      : `Listo: salieron las ${ok} facturas.`;
  const count = ok ? `${ok === 1 ? 'Salió' : 'Salieron'} ${ok} de ${list.length}. ` : '';
  if (results.length < list.length)
    return `${count}Frenamos en la de ${list[results.length - 1].name}, sin intentar las que faltaban.`;
  return `${count}Abajo dice qué pasó con ${ok ? (list.length - ok === 1 ? 'la otra' : 'las otras') : 'cada una'}.`;
}

/** Qué se le va a facturar. */
const ToBill = ({ who }) => (
  <>
    <p className="small muted">
      {turnsText(who.reservations.length)} · {hoursLabel(Math.round(who.hours * 60))}
    </p>
    {who.unpaid > 0 && <p className="small warn-text">{money(who.unpaid)} sin cobrar</p>}
    {who.pending && (
      <p className="small warn-text">
        Quedó en duda: primero se le pregunta a ARCA si ya salió, para no hacerla dos veces.
      </p>
    )}
  </>
);

/** Cómo salió. */
const Outcome = ({ issued, problem }) => (
  <>
    {issued && (
      <p className="small muted">
        Factura N.º <span className="nowrap">{numberLabel(issued.pointOfSale, issued.number)}</span>
      </p>
    )}
    {issued?.mailed === false && <p className="small warn-text">{NO_MAIL}</p>}
    {problem && <p className="small warn-text">{problem}</p>}
  </>
);

/**
 * La ventana de «Facturar a todas»: a quién y cuánto; después, cómo van (de a una, así no se factura nada que haya cambiado)
 * y al final cómo salió cada una. Mientras se hacen no se cierra.
 */
function BillAllDialog({ batch: { list, from, to, mode }, onDownload, onClose }) {
  const refresh = useRefreshAll();
  const [done, setDone] = useState(() => new Map()); // cómo salió la de cada persona
  const started = useRef(false);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false; // se fue de la página: la que se está haciendo termina, pero no se hace ninguna más
    };
  }, []);
  const run = useMutation({
    mutationFn: async () => {
      const results = new Map();
      const passed = [];
      for (const who of list) {
        if (!open.current) break;
        // Estaba en duda y se confirmó junto con otra: ya está.
        const issued = passed.find((x) => x.here && x.tenantId === who.tenant)?.issued;
        const result = issued ? { issued, passed: [] } : await billOne(who, { from, to });
        passed.push(...result.passed);
        results.set(who.tenant, result);
        setDone(new Map(results));
        if (result.stop) break;
      }
      return passed.filter((x) => !x.here || !results.has(x.tenantId));
    },
    onSettled: () => void refresh(), // sin esperarlo: mientras tanto parecería que sigue con la próxima
  });
  const start = (e) => {
    if (e.detail > 1 || started.current) return; // el segundo de un doble clic para abrirla puede caer en este botón
    started.current = true;
    run.mutate();
  };

  const asking = run.isIdle;
  const running = run.isPending;
  const finished = !asking && !running;
  const results = [...done.values()];
  const now = running ? list[done.size] : null;
  const passed = run.data ?? [];
  // Al terminar, primero las que necesitan algo.
  const needs = ({ problem, issued }) => Boolean(problem) || issued?.mailed === false;
  const rank = (who) => (!done.has(who.tenant) ? 2 : needs(done.get(who.tenant)) ? 0 : 1);
  const shown = finished ? [...list].sort((a, b) => rank(a) - rank(b)) : list;

  const said = useRef(null); // lo que dice cómo va: se lee al empezar y al terminar
  useEffect(() => {
    if (!asking) said.current?.focus();
  }, [asking, running]);
  const current = useRef(null);
  useEffect(() => {
    current.current?.scrollIntoView?.({ block: 'nearest' });
  }, [now]);
  // Recargar, cerrar la pestaña o «atrás» hacia otra página: el navegador pregunta antes de irse.
  useEffect(() => {
    if (!running) return undefined;
    const ask = (e) => {
      e.preventDefault();
      e.returnValue = true; // los navegadores de antes
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [running]);

  let footer = (
    <>
      <p className="bill-total">
        <strong>Total</strong>
        <span className="bill-amount">{money(sum(list))}</span>
      </p>
      <button type="button" className="btn btn-ghost" onClick={onClose}>
        Volver
      </button>
      <button type="button" className="btn btn-primary" onClick={start}>
        Sí, facturar a las {list.length}
      </button>
    </>
  );
  if (running)
    footer = (
      <div className="bill-progress" ref={said} tabIndex={0}>
        <strong role="status">
          Facturando {Math.min(done.size + 1, list.length)} de {list.length}: {(now ?? list.at(-1)).name}…
        </strong>
        <p className="small muted">No cierres esta página hasta que termine.</p>
      </div>
    );
  if (finished)
    footer = (
      <>
        {results.some((r) => r.issued) && (
          <button type="button" className="btn btn-ghost" onClick={onDownload}>
            Descargar todas (PDF)
          </button>
        )}
        <button type="button" className="btn btn-primary" onClick={onClose}>
          Listo
        </button>
      </>
    );

  return (
    <Modal
      open
      title={asking ? `Facturar a ${list.length} profesionales` : running ? 'Facturando…' : 'Cómo salieron'}
      onClose={running ? undefined : onClose}
      onBack={running ? () => {} : onClose}
      className={`bill-all-dialog${running ? ' busy' : ''}`}
      autoFocus={false}
      footer={footer}
    >
      {asking && (
        <p className="bill-note">
          {ofRange(from, to).startsWith('del ') ? 'Solo los turnos' : 'Turnos'} {ofRange(from, to)}.
        </p>
      )}
      {asking && mode === 'real' && (
        <p className="small bill-note">
          Son facturas reales: una vez emitidas no se pueden borrar (para anular una hace falta una nota de
          crédito). A cada profesional le llega la suya por mail.
        </p>
      )}
      {asking && mode === 'prueba' && (
        <p className="small muted bill-note">Modo prueba: no valen fiscalmente.</p>
      )}
      {finished && (
        <p className="lead" ref={said} tabIndex={-1}>
          {run.error ? run.error.message : summary(list, results, passed)}
        </p>
      )}
      {passed.map((x) => (
        <p key={x.text} className={`small bill-note ${x.bad ? 'warn-text' : 'muted'}`}>
          {x.text}
        </p>
      ))}
      <ul className={`bill-list${asking ? '' : ' marked'}`}>
        {shown.map((who) => {
          const result = done.get(who.tenant);
          return (
            <li
              key={who.tenant}
              ref={who === now ? current : undefined}
              aria-current={who === now ? 'step' : undefined}
            >
              {!asking && <Mark result={result} now={who === now} />}
              <strong>{who.name}</strong>
              <span className="bill-amount">{money(who.amount)}</span>
              <div className="bill-what">
                {result ? (
                  <Outcome {...result} />
                ) : finished ? (
                  <p className="small muted">No se intentó.</p>
                ) : (
                  <ToBill who={who} />
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}

/**
 * «Facturar a 6 profesionales», arriba de la tabla, si hay dos o más a quienes se les puede facturar; abajo, quiénes quedan
 * afuera y por qué. Lo que se factura es lo que había al abrir la ventana, aunque la tabla cambie atrás.
 */
export function BillAll({ rows, mode, emitterMissing, from, to, disabled, onDownload }) {
  const [batch, setBatch] = useState(null);
  const list = billable(rows, mode, emitterMissing);
  const leftOut = leftOutText(rows);
  return (
    <>
      {list.length > 1 && (
        <div className="bill-all">
          <button
            type="button"
            className="btn btn-primary btn-lg btn-block"
            disabled={disabled}
            onClick={() => setBatch({ list, from, to, mode })}
          >
            <span>Facturar a {list.length} profesionales</span>{' '}
            <span className="bill-dot" aria-hidden="true">
              ·
            </span>{' '}
            <span>{money(sum(list))}</span>
          </button>
          {leftOut && <p className="small muted">{leftOut}</p>}
        </div>
      )}
      {batch && <BillAllDialog batch={batch} onDownload={onDownload} onClose={() => setBatch(null)} />}
    </>
  );
}
