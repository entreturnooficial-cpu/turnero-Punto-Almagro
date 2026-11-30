import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Modal } from '../../../shared/ui/Modal.jsx';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { FormError } from '../../../shared/ui/feedback.jsx';
import { fmtDateShort, money } from '../../../shared/utils/format.js';
import { policyLines, quote } from '../../settings/index.js';
import { useSeries } from '../../agenda/hooks/useAgenda.js';
import { openCheckout, paymentsApi } from '../../payments/checkout.js';
import { useBook } from '../hooks/useBooking.js';
import { Ticket } from './Ticket.jsx';
import { TermsDialog } from './TermsDialog.jsx';
import { bookingApi } from '../api/booking.api.js';
import { PrivacyDialog, authApi } from '../../auth/index.js';

const STEPS = ['Monto', 'Confirmar y pagar'];
const WEEKS = [
  [1, 'Solo este día'],
  [4, '4 semanas'],
  [8, '8 semanas'],
];

function Stepper({ step }) {
  return (
    <ol className="steps" aria-label="Pasos">
      {STEPS.map((name, i) => {
        const k = i + 1;
        const cls = k < step ? 'is-done' : k === step ? 'is-current' : '';
        return (
          <li key={name} className={cls} aria-current={k === step ? 'step' : undefined}>
            {name}
          </li>
        );
      })}
    </ol>
  );
}

function Option({ selected, onClick, title, sub, amount, icon, flag, disabled }) {
  return (
    <button
      type="button"
      className={`opt${selected ? ' selected' : ''}`}
      aria-pressed={selected}
      onClick={onClick}
      disabled={disabled}
    >
      {icon && (
        <span className="opt-ico">
          <Icon name={icon} size={22} />
        </span>
      )}
      <span className="opt-text">
        <strong>{title}</strong>
        <small>{sub}</small>
      </span>
      {amount && <span className="opt-amount">{amount}</span>}
      {flag && <span className="opt-flag">{flag}</span>}
    </button>
  );
}

/**
 * Reserva en dos pasos: cuánto pagar (seña o total, y si se repite todas las semanas) y confirmar
 * aceptando los términos. Se paga siempre por Mercado Pago (es el único medio de pago).
 * slot = { box, boxStyle, date, start, end }.
 */
export function BookingDialog({ slot, settings, onClose }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const book = useBook();

  const [step, setStep] = useState(1); // 1, 2 o 'redirect'
  const [weeks, setWeeks] = useState(1);
  const [payType, setPayType] = useState(null);
  const [terms, setTerms] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [error, setError] = useState(null);
  // Reservas ya creadas (retenidas): si falla el link de pago, se reintenta solo eso.
  const [created, setCreated] = useState(null);
  const [service, setService] = useState('');
  const [machineIds, setMachineIds] = useState([]);
  const [askPrivacy, setAskPrivacy] = useState(false);

  const { box, boxStyle, date, start, end } = slot;
  const series = useSeries({ boxId: box.id, date, start, end, weeks });
  const dates = weeks <= 1 ? [date] : series.data?.filter((x) => x.ok).map((x) => x.date);
  const n = dates?.length ?? 0;
  // Máquinas que se pueden sumar (y si están libres en ese horario).
  const machinesQuery = useQuery({
    queryKey: ['machines-availability', date, start, end],
    queryFn: () => bookingApi.machinesAvailability({ date, start, end }),
  });
  const machines = machinesQuery.data ?? [];
  const chosen = machines.filter((m) => machineIds.includes(m.id));
  // El precio por hora de quien reserva (su categoría) viene en el precio del turno de la agenda.
  const pricePerHour = slot.price ? slot.price / ((end - start) / 60) : settings.pricePerHour;
  const q = quote(settings, start, end, { pricePerHour, machines: chosen });
  const each = payType === 'sena' ? q.deposit : q.total;
  const amountNow = each * n;
  const balance = (q.total - each) * n;
  const many = n > 1;
  const busy = book.isPending;

  async function confirm() {
    setError(null);
    try {
      if (!created) {
        const res = await book.mutateAsync({
          boxId: box.id,
          dates,
          start,
          end,
          payType,
          method: 'mp',
          acceptTerms: true,
          termsVersion: settings.termsVersion,
          service: service.trim() || undefined,
          machineIds: machineIds.length ? machineIds : undefined,
        });
        setCreated(res.reservations);
        if (!res.checkout)
          throw new Error('Reservamos el turno, pero no pudimos abrir Mercado Pago. Probá de nuevo.');
        setStep('redirect');
        return openCheckout(res.checkout, navigate);
      }
      setStep('redirect');
      return openCheckout(await paymentsApi.checkoutForBooking(created[0].id), navigate);
    } catch (err) {
      setStep(2);
      if (err.code === 'PRIVACY_REQUIRED') {
        setAskPrivacy(true);
        return;
      }
      setError(err.message);
      if (err.status === 409) {
        qc.invalidateQueries({ queryKey: ['agenda'] });
        qc.invalidateQueries({ queryKey: ['settings'] });
      }
    }
  }

  const ticket = (
    <Ticket
      boxName={box.name}
      style={boxStyle}
      dates={dates ?? [date]}
      start={start}
      end={end}
      total={q.total * Math.max(n, 1)}
    />
  );
  let body;

  if (step === 'redirect') {
    body = (
      <div className="paying" role="status">
        <span className="spinner big-spinner" aria-hidden="true" />
        <p>
          <strong>Te llevamos a Mercado Pago…</strong>
        </p>
        <p className="muted small">
          El turno queda guardado {settings.payWindowMin ?? 15} minutos mientras pagás.
        </p>
      </div>
    );
  } else {
    body = (
      <div className="bk-step" key={step}>
        <Stepper step={step} />
        {ticket}

        {step === 1 && (
          <>
            <div className="repeat">
              <span className="repeat-label" id="bk-repeat">
                ¿Lo querés fijo todas las semanas?
              </span>
              <div className="seg" role="group" aria-labelledby="bk-repeat">
                {WEEKS.map(([w, label]) => (
                  <button
                    key={w}
                    type="button"
                    className={weeks === w ? 'on' : ''}
                    aria-pressed={weeks === w}
                    onClick={() => setWeeks(w)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {weeks > 1 && series.isPending && (
                <p className="small muted">Buscando si está libre esas semanas…</p>
              )}
              {weeks > 1 && series.error && <FormError>{series.error.message}</FormError>}
              {weeks > 1 && series.data && (
                <>
                  <div className="series">
                    {series.data.map((x) => (
                      <span
                        key={x.date}
                        className={x.ok ? 'ok' : 'no'}
                        title={x.ok ? 'Disponible' : 'Ocupado'}
                      >
                        {x.ok ? <Icon name="check" size={13} /> : '×'}
                        {fmtDateShort(x.date)}
                        <span className="sr-only">{x.ok ? ' disponible' : ' ocupado'}</span>
                      </span>
                    ))}
                  </div>
                  {series.data.some((x) => !x.ok) && (
                    <p className="small muted">
                      Las fechas ocupadas se saltean. Se reservan {n} de {weeks}.
                    </p>
                  )}
                </>
              )}
            </div>
            <div className="field">
              <label htmlFor="bk-service">¿Qué vas a hacer? (opcional)</label>
              <input
                id="bk-service"
                type="text"
                value={service}
                maxLength={120}
                placeholder="Ej.: consultas de nutrición"
                onChange={(e) => setService(e.target.value)}
              />
            </div>
            {machines.length > 0 && (
              <fieldset className="machines-pick">
                <legend>¿Sumás alguna máquina?</legend>
                {machines.map((m) => (
                  <label key={m.id} className={`machine-opt${m.available ? '' : ' busy'}`}>
                    <input
                      type="checkbox"
                      checked={machineIds.includes(m.id)}
                      disabled={!m.available || Boolean(created)}
                      onChange={(e) =>
                        setMachineIds((ids) =>
                          e.target.checked ? [...ids, m.id] : ids.filter((x) => x !== m.id),
                        )
                      }
                    />
                    {m.hasPhoto && <img src={bookingApi.photoUrl('machines', m.id)} alt="" />}
                    <span>
                      <strong>{m.name}</strong>
                      <small>
                        {m.available ? `${money(m.pricePerHour)} la hora` : 'Ocupada en ese horario'}
                      </small>
                    </span>
                  </label>
                ))}
              </fieldset>
            )}
            <h3 className="q">¿Cuánto pagás ahora?</h3>
            <div className="opts">
              <Option
                selected={payType === 'total'}
                onClick={() => {
                  setPayType('total');
                  setStep(2);
                }}
                disabled={!n}
                title="Todo ahora"
                amount={money(q.total * n)}
                sub={many ? `${n} turnos abonados` : 'Ya queda todo abonado'}
                flag="Recomendado"
              />
              <Option
                selected={payType === 'sena'}
                onClick={() => {
                  setPayType('sena');
                  setStep(2);
                }}
                disabled={!n}
                title={`Seña del ${settings.depositPct}%`}
                amount={money(q.deposit * n)}
                sub={`El resto (${money((q.total - q.deposit) * n)}) ${many ? 'antes de cada turno' : 'antes del turno'}`}
              />
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <h3 className="q">Revisá y confirmá</h3>
            <dl className="recap">
              <dt>Pagás ahora</dt>
              <dd>
                <strong>{money(amountNow)}</strong> · {payType === 'total' ? 'total' : 'seña'}
              </dd>
              {many && (
                <>
                  <dt>Turnos</dt>
                  <dd>{dates.map(fmtDateShort).join(', ')}</dd>
                </>
              )}
              {balance > 0 && (
                <>
                  <dt>Saldo</dt>
                  <dd>
                    {money(balance)} {many ? 'antes de cada turno' : 'antes del turno'}
                  </dd>
                </>
              )}
              <dt>Medio</dt>
              <dd>Mercado Pago (tarjeta o dinero en cuenta)</dd>
            </dl>
            <details className="policy">
              <summary>¿Y si tengo que cancelar?</summary>
              <ul>
                {policyLines(settings).map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </details>
            <label className={`check-card${terms ? ' on' : ''}`}>
              <input
                type="checkbox"
                checked={terms}
                onChange={(e) => setTerms(e.target.checked)}
                disabled={Boolean(created)}
              />
              <span>
                Acepto los{' '}
                <button type="button" className="inline-link" onClick={() => setShowTerms(true)}>
                  términos y condiciones
                </button>
                : dejo el box limpio y ordenado al terminar.
              </span>
            </label>
            <FormError>{error}</FormError>
            <button
              type="button"
              className="btn btn-primary btn-block btn-lg"
              onClick={confirm}
              disabled={!terms || busy}
            >
              {busy ? <span className="spinner" aria-hidden="true" /> : <Icon name="lock" size={18} />}
              {`Pagar ${money(amountNow)} con Mercado Pago`}
            </button>
          </>
        )}

        {step > 1 && !created && (
          <button type="button" className="back-link" onClick={() => setStep(step - 1)} disabled={busy}>
            <Icon name="left" size={16} />
            Volver
          </button>
        )}
      </div>
    );
  }

  return (
    <>
      <Modal
        open
        title="Reservar turno"
        onClose={busy || step === 'redirect' ? undefined : onClose}
        className="bk-modal"
        autoFocus={false}
      >
        {body}
      </Modal>
      <TermsDialog open={showTerms} settings={settings} onClose={() => setShowTerms(false)} />
      <PrivacyDialog
        open={askPrivacy}
        onClose={() => setAskPrivacy(false)}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setAskPrivacy(false)}>
              Volver
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={async () => {
                try {
                  const p = await authApi.privacy();
                  await authApi.acceptPrivacy({ version: p.version, hash: p.hash });
                  setAskPrivacy(false);
                  confirm();
                } catch (err) {
                  setAskPrivacy(false);
                  setError(err.message);
                }
              }}
            >
              Acepto y reservo
            </button>
          </>
        }
      />
    </>
  );
}
