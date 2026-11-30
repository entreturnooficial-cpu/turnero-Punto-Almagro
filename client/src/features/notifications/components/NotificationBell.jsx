import { useState } from 'react';
import { Modal } from '../../../shared/ui/Modal.jsx';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { EmptyState, ErrorState, Spinner } from '../../../shared/ui/feedback.jsx';
import { fmtStamp } from '../../../shared/utils/format.js';
import { useInbox, useMarkAllRead } from '../hooks/useNotifications.js';
import { EmailsDialog } from './EmailsDialog.jsx';

/**
 * Campanita de avisos en la barra superior, con el número de avisos sin leer. Al abrirla se marcan
 * como leídos, pero en esa apertura se siguen resaltando los nuevos. La administradora también
 * puede ver los mails que mandó el sistema.
 */
export function NotificationBell({ isAdmin }) {
  const inbox = useInbox();
  const markRead = useMarkAllRead();
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(null); // los avisos tal como estaban al abrir
  const [mails, setMails] = useState(false);
  const unread = inbox.data?.unread ?? 0;

  const show = () => {
    setSeen(inbox.data?.notifications ?? null);
    setOpen(true);
    if (unread > 0) markRead.mutate();
  };
  const list = seen ?? inbox.data?.notifications;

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
                <li key={n.id} className={n.read ? '' : 'unread'}>
                  <span>
                    {!n.read && <span className="sr-only">Nuevo: </span>}
                    {n.text}
                  </span>
                  <small>{fmtStamp(n.createdAt)}</small>
                </li>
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
