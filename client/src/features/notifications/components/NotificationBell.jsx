import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link, useLocation } from 'react-router';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { Modal } from '../../../shared/ui/Modal.jsx';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { EmptyState, ErrorState, Spinner } from '../../../shared/ui/feedback.jsx';
import { fmtStamp } from '../../../shared/utils/format.js';
import { useSession } from '../../auth/index.js';
import { useInbox, useMarkRead } from '../hooks/useNotifications.js';
import { EmailsDialog } from './EmailsDialog.jsx';

const FROM_NOTICE = { notice: true }; // la página de un consultorio, si ya se está en ella, baja hasta los horarios (BoxShow.jsx)

/**
 * Un aviso. Si lleva a algún lado, abajo va su botón (el del mail) con la hora al costado. De un turno a otro de Mis reservas
 * no suma una página más: si no, para salir de ahí había que tocar «atrás» una vez por cada aviso.
 */
function Notice({ n, onGo }) {
  const { pathname } = useLocation();
  const inList = (path) => path.startsWith('/mis-reservas');
  return (
    <li className={`${n.read ? '' : 'unread'}${n.link ? ' has-link' : ''}`}>
      <span>
        {!n.read && <span className="sr-only">Nuevo: </span>}
        {n.text}
      </span>
      {n.link && (
        <Link
          className={n.read ? 'link-btn' : 'btn btn-primary btn-sm'}
          to={n.link.path}
          state={FROM_NOTICE}
          // undefined, no false: así, si el aviso lleva a donde ya está, el enrutador tampoco suma una página.
          replace={(inList(pathname) && inList(n.link.path)) || undefined}
          onClick={onGo}
          aria-label={`${n.link.label}: ${n.text}`}
        >
          {n.link.label}
          {n.read && <Icon name="right" size={16} />}
        </Link>
      )}
      <small>{fmtStamp(n.createdAt)}</small>
    </li>
  );
}

/**
 * Campanita de avisos en la barra superior, con el número de avisos sin leer. Al abrirla se piden de nuevo y quedan leídos
 * los que llegó a ver, pero en esa apertura se siguen resaltando los nuevos. La administradora también puede ver los mails
 * que mandó el sistema.
 */
export function NotificationBell({ isAdmin }) {
  const inbox = useInbox();
  const { refetch } = inbox;
  const { mutate: markRead } = useMarkRead();
  const refresh = useRefreshAll();
  const session = useSession();
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(null); // los avisos tal como estaban al abrir
  const shown = useRef(null); // lo guardado, que es lo que se ve hasta que llega la lista de ahora
  const [mails, setMails] = useState(false);
  const unread = inbox.data?.unread ?? 0;

  const show = () => {
    shown.current = inbox.data;
    setSeen(inbox.data?.notifications ?? null);
    setOpen(true);
  };
  // Lo guardado puede ser de hace un minuto, y uno recién llegado quedaba leído sin que lo viera. Se marcan los de la lista de
  // ahora, cuando llega; si antes la cierra o se va por un aviso, los que se veían. Si no se pudo traer, no se marca nada.
  useEffect(() => {
    if (!open) return undefined;
    const mark = (list) =>
      list?.unread > 0 && list.notifications.length && markRead(list.notifications[0].createdAt);
    let waiting = true;
    refetch().then(({ data, isError }) => {
      if (!waiting) return;
      waiting = false;
      if (isError) return;
      setSeen(data.notifications);
      mark(data);
    });
    return () => {
      if (waiting) mark(shown.current);
      waiting = false;
    };
  }, [open, refetch, markRead]);
  const list = seen ?? inbox.data?.notifications;
  /**
   * Va a lo que cuenta el aviso. Lo que esa pantalla tenía guardado puede ser de antes: se pide todo de nuevo, también la
   * sesión (le pueden haber aprobado la cuenta). La ventana se cierra antes de irse: abierta, su freno de «atrás» tapaba el
   * de Ajustes y se iba sin preguntar por lo que faltaba guardar.
   */
  const go = () => {
    flushSync(() => setOpen(false));
    refresh();
    session.refetch();
  };

  return (
    <>
      <button
        type="button"
        className="icon-btn bell"
        onClick={show}
        aria-label={unread ? `Avisos (${unread} sin leer)` : 'Avisos'}
      >
        <Icon name="bell" />
        {unread > 0 && (
          <span className="dot" aria-hidden="true">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      <Modal
        open={open}
        title="Avisos"
        onClose={() => setOpen(false)}
        autoFocus={false}
        footer={
          <>
            {isAdmin && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setOpen(false);
                  setMails(true);
                }}
              >
                <Icon name="mail" size={18} />
                Mails enviados
              </button>
            )}
            <button type="button" className="btn btn-primary" onClick={() => setOpen(false)}>
              Listo
            </button>
          </>
        }
      >
        {inbox.isPending && <Spinner label="Cargando avisos…" />}
        {inbox.error && !list && <ErrorState error={inbox.error} onRetry={inbox.refetch} />}
        {list &&
          (list.length ? (
            <ul className="notif-list">
              {list.map((n) => (
                <Notice key={n.id} n={n} onGo={go} />
              ))}
            </ul>
          ) : (
            <EmptyState icon="bell" small>
              No tenés avisos.
            </EmptyState>
          ))}
      </Modal>
      {isAdmin && mails && <EmailsDialog onClose={() => setMails(false)} />}
    </>
  );
}
