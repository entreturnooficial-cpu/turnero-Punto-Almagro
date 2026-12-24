import { Link } from 'react-router';
import { Icon } from '../../shared/ui/Icon.jsx';
import { usePlan } from './api.js';
import './plan.css';

const left = (n) => (n === 0 ? 'hoy es el último día' : n === 1 ? 'te queda 1 día' : `te quedan ${n} días`);

/** Arriba de todo el panel mientras prueba, y cuando se terminó. */
export function PlanNotice() {
  const { data: plan } = usePlan();
  if (plan?.state !== 'prueba' && plan?.state !== 'pausado') return null;
  const over = plan.state === 'pausado';
  return (
    <p className={`plan-aviso ${over ? 'terminado' : ''}`}>
      <Icon name={over ? 'alert' : 'clock'} size={18} />
      <span>
        {over
          ? `Se terminó tu ${plan.paid ? 'plan' : 'prueba'}: tu página no toma reservas nuevas. No se borró nada.`
          : `Prueba gratis: ${left(plan.daysLeft)}.`}{' '}
        <Link to="/admin/ajustes#plan">{over ? 'Elegir un plan' : 'Ver los planes'}</Link>
      </span>
    </p>
  );
}
