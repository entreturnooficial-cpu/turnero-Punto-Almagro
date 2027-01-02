import { useId, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { FormError } from '../../../shared/ui/feedback.jsx';
import { ConfirmDialog } from '../../../shared/ui/Modal.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { money } from '../../../shared/utils/format.js';
import { paymentsApi } from '../api/payments.api.js';
import { NOBODY, turnText } from '../utils/texts.js';
import { TurnButton } from './TurnButton.jsx';

const nameOf = (r) => r.tenant?.name ?? NOBODY;
const idsOf = (turns) => turns.map((r) => r.id);
const sumOf = (turns) => turns.reduce((total, r) => total + r.balance, 0);

/** Los saldos de cada persona, juntos. La lista viene por fecha: queda primero quien tiene el turno más viejo. */
function byPerson(balances) {
  const people = new Map();
  for (const r of balances) {
    const key = r.tenant?.id ?? r.id;
    people.set(key, [...(people.get(key) ?? []), r]);
  }
  return [...people.values()];
}

/** El botón dice lo que va a pasar. chosen: los que marcó, de todos los que debe (turns). */
function registerLabel(chosen, turns) {
  if (turns.length === 1) return 'Registrar pago';
  if (!chosen.length) return 'Marcá los que te pagó';
  const which = chosen.length === turns.length ? `los ${turns.length} juntos` : chosen.length;
  return `Registrar ${which} · ${money(sumOf(chosen))}`;
}

/** Lo que debe una persona: un renglón por turno, que abre su detalle. Con dos o más, los que pagó se marcan. */
function PersonBalances({ turns, marked, onMark, onRegister, onOpen }) {
  const nameId = useId();
  const many = turns.length > 1;
  const chosen = many ? turns.filter((r) => marked.includes(r.id)) : turns;
  const all = chosen.length === turns.length;
  return (
    <article className={`owed${many ? '' : ' one'}`} aria-labelledby={nameId}>
      <div className="owed-head">
        <h3 id={nameId}>{nameOf(turns[0])}</h3>
        <span className="amount">{money(sumOf(turns))}</span>
      </div>
      <ul>
        {turns.map((r) => (
          <li key={r.id}>
            {many && (
              <label className="owed-check">
                <input
                  type="checkbox"
                  aria-label={`${turnText(r)}, ${money(r.balance)}`}
                  checked={marked.includes(r.id)}
                  onChange={(e) => onMark([r.id], e.target.checked)}
                />
              </label>
            )}
            <TurnButton turn={r} amount={many ? r.balance : undefined} tellPast onOpen={onOpen} />
          </li>
        ))}
      </ul>
      <div className="owed-actions">
        {many && (
          <button type="button" className="btn btn-ghost" onClick={() => onMark(idsOf(turns), !all)}>
            {all ? 'Desmarcar' : 'Marcar'} los {turns.length}
          </button>
        )}
        <button
          type="button"
          className={`btn ${many ? 'btn-primary' : 'btn-ghost'}`}
          disabled={!chosen.length}
          onClick={() => onRegister(chosen)}
        >
          {registerLabel(chosen, turns)}
        </button>
      </div>
    </article>
  );
}

/**
 * Pagos → Saldos pendientes, agrupados por persona. Los que le pagó en efectivo se registran juntos: arrancan sin marcar (es
 * plata: un toque apurado no alcanza) y antes se pregunta. Si alguno cambió mientras miraba, la API no registra ninguno.
 */
export function BalancesSection({ balances, onOpen }) {
  const toast = useToast();
  const refresh = useRefreshAll();
  const [marked, setMarked] = useState([]);
  const [asking, setAsking] = useState(null); // los que va a registrar, como estaban al tocar el botón
  const mark = (ids, on) =>
    setMarked((list) => [...list.filter((id) => !ids.includes(id)), ...(on ? ids : [])]);
  const register = useMutation({
    mutationFn: (turns) => paymentsApi.registerBalances(turns.map((r) => ({ id: r.id, amount: r.balance }))),
    onSuccess: ({ mailed }, turns) => {
      setAsking((now) => (now === turns ? null : now)); // si tardó y ya está con otra persona, esa pregunta sigue
      mark(idsOf(turns), false);
      refresh();
      const done = `Registraste ${money(sumOf(turns))} de ${nameOf(turns[0])}`;
      if (mailed === false) toast(`${done}, pero el mail no salió: avisale vos.`, { kind: 'error' });
      else toast(`${done}. Se le avisó por mail.`);
    },
    onError: (err) => {
      if (err.status) refresh();
    },
  });
  const ask = (turns) => {
    register.reset(); // cada pregunta empieza sin el error de la anterior
    setAsking(turns);
  };
  const { error } = register;
  const rejected = error?.status >= 400 && error.status < 500; // esa lista ya no sirve: insistir da lo mismo

  return (
    <>
      <h2 className="section-title">
        Saldos pendientes <span className="count">{balances.length}</span>
      </h2>
      {balances.length ? (
        byPerson(balances).map((turns) => (
          <PersonBalances
            key={turns[0].tenant?.id ?? turns[0].id}
            turns={turns}
            marked={marked}
            onMark={mark}
            onRegister={ask}
            onOpen={onOpen}
          />
        ))
      ) : (
        <p className="empty">
          <Icon name="check" size={18} />
          No hay saldos pendientes.
        </p>
      )}
      {asking && (
        <ConfirmDialog
          open
          title="Registrar el pago"
          okLabel="Registrar"
          autoFocus={false}
          busy={register.isPending}
          okDisabled={rejected}
          onOk={() => register.mutate(asking)}
          onClose={() => setAsking(null)}
        >
          <div className="stack owed-ask">
            <p>
              ¿Confirmás que {nameOf(asking[0])} te pagó en efectivo <strong>{money(sumOf(asking))}</strong>
              {asking.length > 1 && `, por ${asking.length} turnos`}?
            </p>
            <ul className="next-list">
              {asking.map((r) => (
                <li key={r.id}>
                  <span>{turnText(r)}</span>
                  <strong>{money(r.balance)}</strong>
                </li>
              ))}
            </ul>
            <p className="muted small">Le llega un mail con el detalle. No se puede deshacer.</p>
            <FormError>{error?.message}</FormError>
          </div>
        </ConfirmDialog>
      )}
    </>
  );
}
