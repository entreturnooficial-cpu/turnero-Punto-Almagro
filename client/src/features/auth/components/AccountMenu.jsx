import { useState } from 'react';
import { useIsMutating } from '@tanstack/react-query';
import { WhatsAppLink } from '../../../shared/contact/WhatsAppLink.jsx';
import { Modal } from '../../../shared/ui/Modal.jsx';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { PREVIEW_URL } from '../../../shared/preview.js';
import { firstName } from '../../../shared/utils/format.js';
import { SAVING, useLogout, useSession } from '../hooks/useSession.js';
import { PasswordSection } from './PasswordSection.jsx';
import { ProfileForm } from './ProfileForm.jsx';
import '../styles/account.css';

const roleLabel = (u) =>
  u.role === 'admin' ? (u.support ? 'Soporte' : 'Administradora') : u.profession || 'Profesional';

/** Chip del usuario en la barra superior; abre "Tu cuenta": sus datos, la contraseña y el botón para salir. */
export function AccountMenu({ user }) {
  const [open, setOpen] = useState(false);
  const [changing, setChanging] = useState(null); // si está cambiando la contraseña (PasswordSection)
  const logout = useLogout();
  const { refetch } = useSession();
  const saving = useIsMutating({ mutationKey: SAVING }) > 0;
  const show = () => {
    setChanging(null);
    setOpen(true);
    // Sus datos también los corrige la administradora: que se vean como están ahora. Mientras se guarda la contraseña no: con
    // la cookie de antes contesta que no hay nadie, y la mandaba a ingresar sin que llegara a tocar «Salir».
    if (!saving) refetch();
  };
  return (
    <>
      <button type="button" className="user-chip" onClick={show} aria-label="Tu cuenta">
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
        // En la vista previa la sesión es la de la administradora: no se sale desde ahí. Y mientras cambia la contraseña
        // tampoco: que no toque «Salir» creyendo que la guarda.
        footer={
          !user.preview &&
          !changing && (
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
          )
        }
      >
        {/* En la vista previa se ve todo, pero desde ahí no se cambia nada. */}
        <fieldset className="plain-fieldset account-window" disabled={user.preview}>
          <div className="account">
            <span className="avatar big">{user.name.charAt(0)}</span>
            <div>
              <strong>{user.name}</strong>
              <p className="muted small">
                {user.email} · {roleLabel(user)}
              </p>
            </div>
          </div>
          {user.role === 'tenant' && <ProfileForm user={user} />}
          <PasswordSection user={user} open={changing} onOpen={setChanging} />
          <WhatsAppLink className="btn btn-ghost btn-block" />
          {user.role === 'admin' && (
            <a className="btn btn-ghost btn-block" href={PREVIEW_URL} target="_blank" rel="noopener">
              <Icon name="external" size={18} />
              Verla como profesional
            </a>
          )}
        </fieldset>
      </Modal>
    </>
  );
}
