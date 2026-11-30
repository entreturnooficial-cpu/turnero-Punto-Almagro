/** Marca: tres columnas de colores (los tres boxes) y el nombre del consultorio. */
export function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" width="32" height="32">
          <rect x="3" y="5" width="7.5" height="22" rx="3" />
          <rect x="12.25" y="11" width="7.5" height="16" rx="3" />
          <rect x="21.5" y="8" width="7.5" height="19" rx="3" />
        </svg>
      </span>
      <div>
        <strong>Consultorio Onzari</strong>
        <small>Alquiler de boxes</small>
      </div>
    </div>
  );
}
