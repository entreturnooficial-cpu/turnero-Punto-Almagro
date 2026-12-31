import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api } from '../../../shared/api/client.js';
import { downloadFile } from '../../../shared/api/download.js';
import { useBranding } from '../../../shared/branding/useBranding.js';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { Modal } from '../../../shared/ui/Modal.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { copyText } from '../../../shared/utils/copyText.js';
import './link.css';

/** Ajustes → Tu link: la dirección para pasarles a los profesionales y su código QR. La imagen la arma la API. */
export function LinkPanel() {
  const { url } = useBranding();
  const toast = useToast();
  const [showQr, setShowQr] = useState(false);
  const save = useMutation({
    mutationFn: () => downloadFile('/branding/qr.png', 'QR - Punto Almagro.png'),
    onError: (err) => toast(err.message, { kind: 'error' }),
  });
  if (!url) return null;

  const address = url.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const [name, ...domain] = address.split('.');
  const image = api.url('/branding/qr.png');

  async function copy() {
    if (await copyText(url)) toast('Link copiado.');
    else toast(`No se pudo copiar. Es: ${url}`, { kind: 'error' });
  }
  async function share() {
    if (!navigator.share) return copy();
    try {
      await navigator.share({ title: 'Agendá tu espacio en Punto Almagro', url });
    } catch {
      // cerró el cuadro para compartir
    }
  }

  return (
    <section className="panel site-link" aria-labelledby="link-title">
      <div className="site-link-data">
        <h2 className="card-title" id="link-title">
          Tu link
        </h2>
        <p className="muted small">
          Pasáselo a los profesionales: desde ahí piden su cuenta, ven qué está libre y reservan solos.
        </p>
        <p className="site-link-url">
          {name}
          <wbr />
          {domain.length > 0 && <span>.{domain.join('.')}</span>}
        </p>
        <div className="site-link-actions">
          <button type="button" className="btn btn-primary" onClick={copy}>
            <Icon name="copy" size={18} />
            Copiar el link
          </button>
          <button type="button" className="btn btn-ghost" onClick={share}>
            <Icon name="share" size={18} />
            Compartir
          </button>
        </div>
      </div>
      <button type="button" className="site-link-qr" onClick={() => setShowQr(true)}>
        <img src={image} alt="" width="1200" height="1200" />
        <span>Código QR</span>
      </button>
      <Modal
        open={showQr}
        title="Código QR"
        onClose={() => setShowQr(false)}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={copy}>
              Copiar el link
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => save.mutate()}
              disabled={save.isPending}
            >
              Bajar la imagen
            </button>
          </>
        }
      >
        <div className="qr-big">
          <p className="muted">Se escanea con la cámara del celular y abre tu página.</p>
          <img src={image} alt={`Código QR de ${address}`} width="1200" height="1200" />
          <p className="qr-address">{address}</p>
          <p className="muted small">
            Sirve para una historia, una tarjeta, un volante o la puerta del consultorio.
          </p>
        </div>
      </Modal>
    </section>
  );
}
