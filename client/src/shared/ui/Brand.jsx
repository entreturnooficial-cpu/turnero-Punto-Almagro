import { useSite } from '../site/useSite.js';

/**
 * Marca del consultorio de esta dirección: su isotipo (o, si no tiene logo, tres columnas de colores: los boxes),
 * su nombre y su descripción corta («Consultorios y gabinetes»). Mientras no se sabe de qué consultorio es, ocupa
 * el mismo lugar sin mostrarse, para que no aparezca un instante la marca de otro.
 */
export function Brand() {
  const { site, loading } = useSite();
  return (
    <div className="brand" style={loading ? { visibility: 'hidden' } : undefined}>
      {site.brand ? (
        <img className="brand-mark logo" src={`${site.brand}/isotipo.png`} alt="" width="38" height="38" />
      ) : (
        <span className="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 32 32" width="32" height="32">
            <rect x="3" y="5" width="7.5" height="22" rx="3" />
            <rect x="12.25" y="11" width="7.5" height="16" rx="3" />
            <rect x="21.5" y="8" width="7.5" height="19" rx="3" />
          </svg>
        </span>
      )}
      <div>
        <strong>{site.name}</strong>
        <small>{site.subtitle || (site.slug ? 'Alquiler de boxes' : '')}</small>
      </div>
    </div>
  );
}
