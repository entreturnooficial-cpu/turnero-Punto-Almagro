import { Link } from 'react-router';
import { Icon } from '../../../../shared/ui/Icon.jsx';
import { useStats } from '../../../stats/index.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * Lo que espera una respuesta de la administradora: solicitudes nuevas y cambios de box sin confirmar. children: lo que
 * va si no hay nada.
 */
export function AdminAlerts({ children }) {
  const { data } = useStats();
  const alerts = [
    [data?.pendingUsers.length, '/admin/profesionales', 'users', 'solicitud nueva', 'solicitudes nuevas'],
    [
      data?.boxChanges?.length,
      '/admin/resumen',
      'calendar',
      'cambio de consultorio sin confirmar',
      'cambios de consultorio sin confirmar',
    ],
  ].filter(([count]) => count > 0);
  if (data && !alerts.length && children) return children;
  return (
    <div className="alerts">
      {alerts.map(([count, to, icon, one, many]) => (
        <Link key={to} className="alert-chip" to={to}>
          <Icon name={icon} size={18} />
          {plural(count, one, many)}
          <Icon name="right" size={16} />
        </Link>
      ))}
    </div>
  );
}
