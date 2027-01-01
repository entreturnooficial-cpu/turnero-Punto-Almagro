import { Link } from 'react-router';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { useMpAccount } from '../hooks/useMpAccount.js';
import './mp-notice.css';

/**
 * Para la administradora: sin su Mercado Pago no se puede cobrar y nadie puede reservar, pero la agenda se ve como siempre.
 * Con todo en orden, con pagos de prueba o mientras no se sabe, no muestra nada: se puede poner en cualquier pantalla.
 */
export function MpNotice() {
  const { data } = useMpAccount();
  if (data?.canCharge !== false) return null;
  const down = data.status === 'caida';
  return (
    <div className="mp-notice" role="status">
      <Icon name="alert" size={22} />
      <p>
        <strong>
          Nadie puede reservar hasta que {down ? 'vuelvas a conectar' : 'conectes'} tu Mercado Pago.
        </strong>
        {down && ' Se cortó la conexión.'}
      </p>
      <Link className="btn btn-primary btn-sm" to="/admin/ajustes">
        Ir a Ajustes
      </Link>
    </div>
  );
}
