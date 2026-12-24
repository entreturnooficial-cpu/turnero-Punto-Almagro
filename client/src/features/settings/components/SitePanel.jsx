import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Seg } from '../../../shared/ui/Seg.jsx';
import { FormError } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { coverUrl, useSite } from '../../../shared/site/useSite.js';
import { shrinkPhoto } from '../../../shared/utils/shrinkPhoto.js';
import { PhotoPicker } from './PhotoPicker.jsx';
import { adminSettingsApi } from '../api/settings.api.js';

const FACTORY_COLOR = '#1b6a5f';
const LETTERS = [
  ['moderna', 'Moderna'],
  ['clasica', 'Clásica'],
];

/** Ajustes → Tu consultorio: cómo se presenta, dónde queda y el color de la página. */
function SiteForm({ site }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [f, setF] = useState({
    name: site.name,
    subtitle: site.subtitle,
    tagline: site.tagline,
    address: site.contact?.address ?? '',
    phone: site.contact?.phone ?? '',
    instagram: site.contact?.instagram ?? '',
    color: site.theme?.color ?? '',
    letter: site.theme?.letter ?? 'moderna',
  });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = useMutation({
    mutationFn: ({ name, subtitle, tagline, address, phone, instagram, color, letter }) =>
      adminSettingsApi.updateSite({
        name: name.trim(),
        subtitle,
        tagline,
        contact: { address, phone, instagram: instagram.replace(/^@/, '') },
        theme: { color, letter },
      }),
    onSuccess: (updated) => {
      qc.setQueryData(['site'], updated);
      toast('Cambios guardados.');
    },
  });
  const field = (label, k, props) => (
    <label className="field">
      <span>{label}</span>
      <input type="text" value={f[k]} onChange={set(k)} {...props} />
    </label>
  );
  return (
    <form
      className="panel stack"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(f);
      }}
    >
      <h2 className="card-title">Tu consultorio</h2>
      <p className="muted small">
        Es lo que ven tus colegas en <strong>{(site.url ?? '').replace(/^https?:\/\//, '')}</strong>.
      </p>
      <div className="grid-2">
        {field('Nombre del consultorio', 'name', { maxLength: 80 })}
        {field('Una línea debajo del nombre', 'subtitle', { maxLength: 60 })}
        {field('Dirección', 'address', { maxLength: 120 })}
        {field('Teléfono', 'phone', { type: 'tel', maxLength: 40 })}
        {field('Instagram, sin @', 'instagram', { maxLength: 60 })}
        {field('Frase de la entrada', 'tagline', {
          maxLength: 160,
          placeholder: 'Por ejemplo: Tu espacio para atender',
        })}
      </div>
      <div className="grid-2">
        <label className="field">
          <span>Color</span>
          <input
            type="color"
            className="color-input"
            value={f.color || FACTORY_COLOR}
            onChange={set('color')}
          />
        </label>
        <Seg
          label="Letra de los títulos"
          name="letter"
          options={LETTERS}
          value={f.letter}
          onChange={(letter) => setF((x) => ({ ...x, letter }))}
        />
      </div>
      <FormError>{save.error?.message}</FormError>
      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={save.isPending || !f.name.trim()}>
          Guardar
        </button>
      </div>
    </form>
  );
}

/** Ajustes → la foto de la entrada: ocupa el lado izquierdo de «Ingresar». Sin foto, queda el color. */
function CoverPanel({ site }) {
  const toast = useToast();
  const qc = useQueryClient();
  const options = (message) => ({
    onSuccess: (updated) => {
      qc.setQueryData(['site'], updated);
      toast(message);
    },
    onError: (err) => toast(err.message, { kind: 'error' }),
  });
  const upload = useMutation({
    mutationFn: async (file) => adminSettingsApi.uploadCover(await shrinkPhoto(file)),
    ...options('Foto guardada.'),
  });
  const remove = useMutation({ mutationFn: adminSettingsApi.removeCover, ...options('Se quitó la foto.') });
  return (
    <section className="panel stack" aria-labelledby="cover-title">
      <h2 className="card-title" id="cover-title">
        Foto de la entrada
      </h2>
      <p className="muted small">
        Ocupa todo el lado izquierdo de la pantalla donde tus colegas ingresan, y se acomoda sola a ese
        tamaño. Sin foto, queda tu color.
      </p>
      <PhotoPicker
        src={coverUrl(site)}
        alt="Foto de la entrada"
        busy={upload.isPending || remove.isPending}
        onPick={(file) => upload.mutate(file)}
        onRemove={() => remove.mutate()}
      />
    </section>
  );
}

export function SitePanel() {
  const { site } = useSite();
  if (!site.slug) return null;
  return (
    <>
      <SiteForm key={site.slug} site={site} />
      <CoverPanel site={site} />
    </>
  );
}
