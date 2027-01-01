import { useState } from 'react';
import { WhatsAppLink } from '../../../shared/contact/WhatsAppLink.jsx';
import { Modal } from '../../../shared/ui/Modal.jsx';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { PREVIEW_URL } from '../../../shared/preview.js';
import { firstName } from '../../../shared/utils/format.js';
import { useLogout } from '../hooks/useSession.js';

const roleLabel = (u) =>
  u.role === 'admin' ? (u.support ? 'Soporte' : 'Administradora') : u.profession || 'Profesional';

/** Chip del usuario en la barra superior; abre "Tu cuenta" con el botón para salir. */
export function AccountMenu({ user }) {
  const [open, setOpen] = useState(false);
  const logout = useLogout();
  return (
    <>
      <button type="button" className="user-chip" onClick={() => setOpen(true)} aria-label="Tu cuenta">
        <span className={`avatar${user.role === 'admin' ? ' admin' : ''}`}>{user.name.charAt(0)}</span>
        <span className="user-name">
          <strong>{firstName(user.name)}</strong>
          <small>{roleLabel(user)}</small>
        </span>
      </button>
      <Modal
        open={open}
        title="Tu cuenta"
        onClose={() => setOpen(false)}
        autoFocus={false}
        // En la vista previa la sesión es la de la administradora: no se sale desde ahí.
        footer={
          !user.preview && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => logout.mutate()}
              disabled={logout.isPending}
            >
              <Icon name="logout" size={18} />
              Salir
            </button>
          )
        }
      >
        <div className="account">
          <span className="avatar big">{user.name.charAt(0)}</span>
          <div>
            <strong>{user.name}</strong>
            <p className="muted small">
              {user.email} · {roleLabel(user)}
            </p>
          </div>
        </div>
        <WhatsAppLink className="btn btn-ghost btn-block" />
        {user.role === 'admin' && (
          <a className="btn btn-ghost btn-block" href={PREVIEW_URL} target="_blank" rel="noopener">
            <Icon name="external" size={18} />
            Verla como profesional
          </a>
        )}
      </Modal>
    </>
  );
}
