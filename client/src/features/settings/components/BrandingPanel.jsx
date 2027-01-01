import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../../../shared/ui/useToast.js';
import { BRANDING_KEY, coverPhotos, logoUrl, useBranding } from '../../../shared/branding/useBranding.js';
import { shrinkLogo } from '../../../shared/utils/shrinkPhoto.js';
import { adminSettingsApi } from '../api/settings.api.js';
import { useSyncedText } from '../hooks/useSyncedText.js';
import { savedPhotos, uploadPhotos } from '../utils/uploadPhotos.js';
import { LogoPicker } from './LogoPicker.jsx';
import { PhotosEditor } from './PhotosEditor.jsx';
import './branding.css';

const FACTORY_COLOR = '#1b6a5f';

/** Guarda un cambio de cómo se ve la página y lo aplica en el momento. */
function useBrandingChange(mutationFn, message) {
  const toast = useToast();
  const qc = useQueryClient();
  return useMutation({
    scope: { id: 'branding' }, // de a uno: dos cambios seguidos no se pisan
    mutationFn,
    onSuccess: (updated, sent) => {
      qc.setQueryData(BRANDING_KEY, updated);
      toast(typeof message === 'function' ? message(sent) : message);
    },
    onError: (err) => {
      qc.invalidateQueries({ queryKey: BRANDING_KEY }); // de varias fotos, las anteriores ya quedaron
      toast(err.message, { kind: 'error' });
    },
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

function LogoField({ src }) {
  const upload = useBrandingChange(
    async (file) => adminSettingsApi.uploadImage('logo', await shrinkLogo(file)),
    'Logo guardado.',
  );
  const remove = useBrandingChange(adminSettingsApi.removeLogo, 'Volvió el logo de siempre.');
  return (
    <div className="branding-item">
      <h3 className="sub">Logo</h3>
      <p className="muted small">Va arriba de la página y en los mails. JPG o PNG.</p>
      <LogoPicker
        src={src}
        busy={upload.isPending || remove.isPending}
        onPick={(file) => upload.mutate(file)}
        onRemove={() => remove.mutate()}
      />
    </div>
  );
}

/** Lo que se ve en una foto de la entrada. Se guarda al salir del campo. */
function PhotoTitle({ title, onSave }) {
  const [{ text }, setText] = useSyncedText({ text: title }, (_key, t) => t.trim());
  return (
    <label className="field">
      <span>Qué se ve</span>
      <input
        type="text"
        maxLength={40}
        placeholder="Por ejemplo, Recepción"
        value={text}
        onChange={(e) => setText({ text: e.target.value })}
        onBlur={() => text.trim() !== title && onSave(text.trim())}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
    </label>
  );
}

/** Las fotos del lugar que se ven al ingresar y al pedir acceso. */
function CoversField({ photos }) {
  const add = useBrandingChange(
    (files) => uploadPhotos(files, (file) => adminSettingsApi.uploadImage('covers', file)),
    savedPhotos,
  );
  const rename = useBrandingChange(adminSettingsApi.renameCover, 'Guardado.');
  const first = useBrandingChange(adminSettingsApi.makeCoverFirst, 'Ahora es la primera.');
  const remove = useBrandingChange(adminSettingsApi.removeCover, 'Se quitó la foto.');
  return (
    <div className="branding-item">
      <h3 className="sub">Fotos de la entrada</h3>
      <p className="muted small">
        El lugar por dentro: la recepción, los consultorios. Se ven al ingresar y al pedir acceso, una después
        de otra.
      </p>
      <PhotosEditor
        photos={photos}
        busy={add.isPending || first.isPending || remove.isPending}
        onAdd={(files) =>
          add.mutateAsync(files).then(
            (branding) => branding.covers.at(-1).id,
            () => null,
          )
        }
        onFirst={(id) => first.mutate(id)}
        onRemove={(id) => remove.mutate(id)}
      >
        {({ id, title }) => (
          <PhotoTitle key={id} title={title} onSave={(text) => rename.mutate({ id, title: text })} />
        )}
      </PhotosEditor>
    </div>
  );
}

/** Ajustes → Cómo se ve tu página: el logo, el color y las fotos de la entrada. */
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
        <LogoField src={logoUrl(branding)} />
        <ColorField key={branding.color} color={branding.color} />
        <CoversField photos={coverPhotos(branding)} />
      </div>
    </section>
  );
}
