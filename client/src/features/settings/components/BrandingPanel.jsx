import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../../../shared/ui/useToast.js';
import { BRANDING_KEY, coverUrl, logoUrl, useBranding } from '../../../shared/branding/useBranding.js';
import { shrinkLogo, shrinkPhoto } from '../../../shared/utils/shrinkPhoto.js';
import { adminSettingsApi } from '../api/settings.api.js';
import { PhotoPicker } from './PhotoPicker.jsx';
import './branding.css';

const FACTORY_COLOR = '#1b6a5f';

/** Guarda un cambio de cómo se ve la página y lo aplica en el momento. */
function useBrandingChange(mutationFn, message) {
  const toast = useToast();
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (updated, sent) => {
      qc.setQueryData(BRANDING_KEY, updated);
      toast(typeof message === 'function' ? message(sent) : message);
    },
    onError: (err) => toast(err.message, { kind: 'error' }),
  });
}

function ColorField({ color }) {
  const [picked, setPicked] = useState(color || FACTORY_COLOR);
  const save = useBrandingChange(adminSettingsApi.updateColor, (c) =>
    c ? 'Color guardado.' : 'Volvió el color de siempre.',
  );
  return (
    <div className="branding-item">
      <h3 className="sub">Color</h3>
      <p className="muted small">
        El de los botones y los detalles. Si es muy claro, se oscurece para que se lea.
      </p>
      <div className="branding-actions">
        <input
          type="color"
          className="color-input"
          aria-label="Color de la página"
          value={picked}
          onChange={(e) => setPicked(e.target.value)}
        />
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={save.isPending || picked === (color || FACTORY_COLOR)}
          onClick={() => save.mutate(picked)}
        >
          Guardar color
        </button>
        {color && (
          <button
            type="button"
            className="inline-link"
            disabled={save.isPending}
            onClick={() => save.mutate('', { onSuccess: () => setPicked(FACTORY_COLOR) })}
          >
            Volver al de siempre
          </button>
        )}
      </div>
    </div>
  );
}

/** Una imagen de la página: se sube, se cambia o se quita, y se guarda en el momento. */
function ImageField({ kind, title, help, src, noun, shrink, saved, removed }) {
  const upload = useBrandingChange(
    async (file) => adminSettingsApi.uploadImage(kind, await shrink(file)),
    saved,
  );
  const remove = useBrandingChange(() => adminSettingsApi.removeImage(kind), removed);
  return (
    <div className="branding-item">
      <h3 className="sub">{title}</h3>
      <p className="muted small">{help}</p>
      <PhotoPicker
        src={src}
        alt={title}
        noun={noun}
        whole={kind === 'logo'}
        busy={upload.isPending || remove.isPending}
        onPick={(file) => upload.mutate(file)}
        onRemove={() => remove.mutate()}
      />
    </div>
  );
}

/** Ajustes → Cómo se ve tu página: el color, el logo y la foto de la entrada. */
export function BrandingPanel() {
  const branding = useBranding();
  return (
    <section className="panel stack" aria-labelledby="branding-title">
      <div>
        <h2 className="card-title" id="branding-title">
          Cómo se ve tu página
        </h2>
        <p className="muted small">Lo que no cambies queda como está ahora.</p>
      </div>
      <div className="branding-items">
        <ImageField
          kind="logo"
          title="Logo"
          help="Va arriba de la página y en los mails. JPG o PNG."
          noun="logo"
          src={logoUrl(branding)}
          shrink={shrinkLogo}
          saved="Logo guardado."
          removed="Volvió el logo de siempre."
        />
        <ColorField key={branding.color} color={branding.color} />
        <ImageField
          kind="cover"
          title="Foto de la entrada"
          help="Ocupa todo el lado izquierdo de la pantalla para ingresar, sola y sin texto."
          noun="foto"
          src={coverUrl(branding)}
          shrink={shrinkPhoto}
          saved="Foto guardada."
          removed="Se quitó la foto."
        />
      </div>
    </section>
  );
}
