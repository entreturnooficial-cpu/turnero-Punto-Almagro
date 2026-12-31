import { useEffect, useRef } from 'react';
import { addLens } from '../utils/lens.js';
import './glass.css';

/**
 * Una placa de vidrio sobre una foto. Son tres capas atrás del contenido: el borde, que curva lo que tiene atrás
 * (shared/utils/lens.js); el centro esmerilado, que es donde se lee; y el reflejo que sigue al mouse (hooks/useDepth.js).
 * bevel: el ancho del borde curvo (sin él, solo esmerilado). Nunca una placa arriba de otra: deja de leerse.
 */
export function Glass({ className = '', bevel, strength = 70, wait = 0, children, ...rest }) {
  const ref = useRef(null);
  useEffect(() => addLens(ref.current, { bevel, strength, wait }), [bevel, strength, wait]);
  return (
    <div ref={ref} className={`glass ${className}`.trim()} {...rest}>
      <span className="glass-rim" aria-hidden="true" />
      <span className="glass-body" aria-hidden="true" />
      <span className="glass-shine" aria-hidden="true">
        <i />
      </span>
      {children}
    </div>
  );
}
