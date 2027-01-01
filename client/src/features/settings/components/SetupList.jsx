import { useId, useRef, useState } from 'react';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { useMpAccount } from '../hooks/useMpAccount.js';
import { goTo } from '../utils/go-to.js';
import { setupOf } from '../utils/setup.js';
import './setup-list.css';

/** Lo que eligió no ver más, en este navegador. Lo de cada consultorio va aparte: uno nuevo la hace volver. */
const STORE = 'onzari-lista';
const keysOf = ({ name, ids = [''] }) => ids.map((id) => `${name}/${id}`);
function readSkipped() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE));
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

/**
 * Arriba de Ajustes: lo que le falta completar, con el botón que lleva a cada cosa. Se va sola cuando está todo. Lo que no
 * frena las reservas se puede ocultar; si después falta otra cosa, vuelve con esa.
 */
export function SetupList({ settings, boxes }) {
  const id = useId();
  const toast = useToast();
  const mp = useMpAccount();
  const [skipped, setSkipped] = useState(readSkipped);
  const wasIn = useRef(null); // dónde estaba el cursor al apoyar el dedo en el botón
  if (!mp.isFetched) return null; // sin saber lo primero, no se sabe qué decir
  const { missing, done } = setupOf({ settings, boxes, mp: mp.data });
  const left = missing.filter((x) => x.must || keysOf(x).some((key) => !skipped.includes(key)));
  if (!left.length) return null;

  const skip = (keys) => {
    setSkipped(keys);
    try {
      localStorage.setItem(STORE, JSON.stringify(keys));
    } catch {
      // sin almacenamiento, vuelve la próxima vez
    }
  };
  const hide = () => {
    skip([...new Set([...skipped, ...left.flatMap(keysOf)])]);
    toast('Ocultaste la lista.', { undo: () => skip(skipped) });
  };
  const go = ({ at, next }) => {
    const field = document.querySelector(at);
    // Al tocar el botón sale del que estaba completando, y recién ahí se guarda: sigue con el próximo consultorio.
    const isDone = next && field && field === wasIn.current && field.value.trim();
    wasIn.current = null;
    const place = isDone ? document.querySelector(next) : field;
    if (place) goTo(place);
  };
  return (
    <section className="panel setup-list" aria-labelledby={id}>
      <h2 className="card-title" id={id}>
        {left.length === 1 ? 'Te falta 1 cosa' : `Te faltan ${left.length} cosas`} para dejar lista tu página
      </h2>
      <p className="muted small">
        {mp.data && !left[0].must && 'Nada de esto frena las reservas. '}Cuando completes todo, esta lista se
        va sola.
      </p>
      <ul>
        {left.map((x) => (
          <li key={x.name ?? x.label} className={x.must ? 'is-must' : undefined}>
            <span className="setup-dot" aria-hidden="true" />
            <div>
              <strong>{x.label}</strong>
              <p className="small">{x.why}</p>
            </div>
            <button
              type="button"
              className={`btn btn-sm ${x.must ? 'btn-primary' : 'btn-ghost'}`}
              aria-label={`${x.go}: ${x.label}`}
              onPointerDown={() => {
                wasIn.current = document.activeElement;
              }}
              onClick={() => go(x)}
            >
              {x.go}
            </button>
          </li>
        ))}
      </ul>
      {done.length > 0 && (
        <p className="setup-done small">
          <Icon name="check" size={18} />
          <span>Ya está: {new Intl.ListFormat('es').format(done)}.</span>
        </p>
      )}
      {!left[0].must && (
        <button type="button" className="link-btn small" onClick={hide}>
          Ocultar esta lista
        </button>
      )}
    </section>
  );
}
