import { Link, Navigate, useNavigate } from 'react-router';
import { useLogout, useSession } from '../hooks/useSession.js';
import { WhatsAppLink } from '../../../shared/contact/WhatsAppLink.jsx';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { SuccessMark } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { useTitle } from '../../../shared/hooks/useTitle.js';

const MESSAGES = {
  pendiente: [
    'Tu solicitud está en revisión',
    'Desde Punto Almagro se van a comunicar con vos para coordinar una entrevista. Cuando aprueben tu cuenta, te avisamos por mail y vas a poder reservar.',
  ],
  rechazado: [
    'Tu solicitud no fue aprobada',
    'Por el momento no podés reservar consultorios. Ante cualquier duda, comunicate con la administración.',
  ],
  suspendido: [
    'Tu cuenta está suspendida',
    'No podés hacer nuevas reservas. Tus turnos siguen en pie: los podés ver, pagar o cancelar. Comunicate con la administración para más información.',
  ],
};

/** Estado de una cuenta que todavía no puede reservar (pendiente, rechazada o suspendida). */
export function AccountStatusPage({ homeFor }) {
  useTitle('Tu cuenta');
  const { user, refetch } = useSession();
  const logout = useLogout();
  const navigate = useNavigate();
  const toast = useToast();

  // Al salir, la sesión pasa a null un instante antes de que el guard redirija.
  if (!user) return null;
  const [title, text] = MESSAGES[user.status] ?? [];
  if (!title) return <Navigate to={homeFor(user)} replace />;

  async function checkAgain() {
    const { data, error } = await refetch();
    if (error) return toast(error.message, { kind: 'error' });
    if (data?.status === 'aprobado') {
      toast('¡Tu cuenta ya está aprobada!');
      navigate(homeFor(data), { replace: true });
    } else if (data?.status === user.status) {
      toast('Todavía no hay novedades. Te avisamos por mail.', { kind: 'info' });
    }
  }

  return (
    <div className="waiting">
      {user.status === 'pendiente' ? (
        <span className="waiting-icon" aria-hidden="true">
          <Icon name="clock" size={34} />
        </span>
      ) : (
        <SuccessMark kind="warn" />
      )}
      <h1>{title}</h1>
      <p>{text}</p>
      <div className="waiting-actions">
        {user.status === 'pendiente' && (
          <button type="button" className="btn btn-primary" onClick={checkAgain}>
            <Icon name="refresh" size={18} />
            Revisar si ya me aprobaron
          </button>
        )}
        {user.status === 'suspendido' && (
          <Link className="btn btn-primary" to="/mis-reservas">
            Ver mis reservas
          </Link>
        )}
        <WhatsAppLink
          about={
            user.status === 'suspendido'
              ? 'Te escribo porque mi cuenta de Punto Almagro está suspendida.'
              : 'Te escribo por mi solicitud para alquilar en Punto Almagro.'
          }
        />
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => logout.mutate()}
          disabled={logout.isPending}
        >
          {logout.isPending ? (
            <span className="spinner" aria-hidden="true" />
          ) : (
            <Icon name="logout" size={18} />
          )}
          Salir
        </button>
      </div>
    </div>
  );
}
