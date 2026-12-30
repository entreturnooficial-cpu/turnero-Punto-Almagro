import { logoUrl, useBranding } from '../branding/useBranding.js';

/** Marca: el logo que subió la administradora (o el isotipo «PA» de Punto Almagro) y el nombre del lugar. */
export function Brand() {
  const own = logoUrl(useBranding());
  return (
    <div className="brand">
      {own ? (
        <img className="brand-mark logo own" src={own} alt="" />
      ) : (
        <img className="brand-mark logo" src="/isotipo-punto-almagro.png" alt="" width="38" height="38" />
      )}
      <div>
        <strong>Punto Almagro</strong>
        <small>Consultorios y gabinetes</small>
      </div>
    </div>
  );
}
