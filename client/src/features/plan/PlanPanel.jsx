import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import { useSite } from '../../shared/site/useSite.js';
import { fmtDate, money } from '../../shared/utils/format.js';
import { usePlan } from './api.js';
import './plan.css';

const PHONE = '5491158181836';
const STATE = {
  prueba: (until) => `Estás en la prueba gratis, hasta el ${until} incluido.`,
  al_dia: (until) => `Tu plan está pago hasta el ${until} incluido.`,
  pausado: (until) => `Se terminó el ${until}. Tu página no toma reservas nuevas hasta que elijas un plan.`,
};

/** Ajustes → Tu plan. A los consultorios sin cargo no les aparece. */
export function PlanPanel() {
  const { data: plan } = usePlan();
  const { site } = useSite();
  const { hash } = useLocation();
  const ref = useRef(null);
  const shown = Boolean(plan && STATE[plan.state]);
  useEffect(() => {
    if (shown && hash === '#plan') ref.current?.scrollIntoView?.({ block: 'start' });
  }, [shown, hash]);
  if (!shown) return null;

  const ask = (kind) =>
    `https://api.whatsapp.com/send?phone=${PHONE}&text=${encodeURIComponent(
      `¡Hola, Entreturno! Quiero el plan ${kind} para ${site.name} (${site.url}).`,
    )}`;
  const card = (kind, title, price, detail) => (
    <div className="plan-card">
      <h3>{title}</h3>
      <p className="plan-precio">
        <strong>{money(price)}</strong> {detail}
      </p>
      <a className="btn btn-primary btn-block" href={ask(kind)} target="_blank" rel="noreferrer">
        Quiero el {kind}
      </a>
    </div>
  );
  return (
    <section className="panel stack" id="plan" ref={ref} aria-labelledby="plan-title">
      <h2 className="card-title" id="plan-title">
        Tu plan
      </h2>
      <p>{STATE[plan.state](fmtDate(plan.until))}</p>
      <div className="plan-cards">
        {card('mensual', 'Mensual', plan.prices.mensual, 'por mes')}
        {card('anual', 'Anual', plan.prices.anual, 'por año')}
      </div>
      <p className="muted small">
        Todavía no se paga desde acá: el botón te abre WhatsApp para coordinar el pago con Entreturno.
      </p>
    </section>
  );
}
