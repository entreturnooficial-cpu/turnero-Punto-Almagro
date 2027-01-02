import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigationType, useViewTransitionState } from 'react-router';
import { EmptyState, ErrorState, PageLoader } from '../../../shared/ui/feedback.jsx';
import { Glass } from '../../../shared/ui/Glass.jsx';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { useDepth } from '../../../shared/hooks/useDepth.js';
import { useFill } from '../../../shared/hooks/useFill.js';
import { isStill } from '../../../shared/utils/motion.js';
import { photosOf } from '../../../shared/utils/photos.js';
import { equipment } from '../../boxes/index.js';
import { ALL } from '../hooks/useBoxHere.js';
import { usePass } from '../hooks/usePass.js';
import { longestWord } from '../utils/one-box.js';
import { BoxPhotos } from './BoxPhotos.jsx';

const SWITCHED = { switched: true }; // viene de otro box: se queda arriba, donde lo eligió
const SETTLED = 4000; // para entonces ya llegó todo, en milisegundos

/**
 * Volver a la portada o pasar a otro box. all: también la agenda con todos juntos (la administradora). same: el día y la
 * vista que se están mirando (hooks/useAgendaNav.js), para que el otro se abra igual y se puedan comparar.
 */
export function BoxSwitch({ boxes, base, all = false, same = '' }) {
  const bar = useRef(null);
  const { pathname } = useLocation();
  // En el celular la barra se corre de costado: el elegido queda a la vista (sin mover la página).
  useLayoutEffect(() => {
    const here = bar.current.querySelector('.active');
    if (here) bar.current.scrollLeft = here.offsetLeft - (bar.current.clientWidth - here.offsetWidth) / 2;
  }, [pathname, boxes.length]);
  const others = all ? [{ id: ALL, name: boxes.length === 2 ? 'Los dos' : 'Todos' }] : [];
  return (
    <nav ref={bar} className="room-switch" aria-label="Consultorios">
      <Link to={base} viewTransition className="room-back" aria-label="Volver a elegir">
        <Icon name="left" size={17} />
        <span>Volver</span>
      </Link>
      <span className="room-switch-line" />
      {[...boxes, ...others].map((b) => (
        <NavLink key={b.id} to={`${base}/${b.id}${same}`} state={SWITCHED} viewTransition>
          <span>{b.name}</span>
        </NavLink>
      ))}
    </nav>
  );
}

/** La dirección es de un box que ya no se alquila. */
export function BoxGone({ to }) {
  return (
    <EmptyState
      icon="calendar"
      action={
        <Link className="btn btn-primary" to={to}>
          Ver los que hay
        </Link>
      }
    >
      Ese consultorio ya no está disponible.
    </EmptyState>
  );
}

/**
 * La página de un box: sus fotos de lado a lado con lo principal encima, qué tiene y, abajo, sus horarios (children).
 * facts: [{ label, value }], lo que va en la placa; cta: el botón que baja a los horarios. slim: más baja y sin la
 * lista, para la administradora, que ya lo conoce y viene a ver la agenda. title y tools van arriba de los horarios.
 * straight: la dirección pide un día o una vista. same: ver BoxSwitch.
 */
function Room({ box, boxes, base, facts, cta, slim, all, title, note, tools, straight, same, children }) {
  const room = useRef(null);
  const head = useRef(null);
  const turns = useRef(null);
  const photos = photosOf('boxes', box);
  const [picked, setPicked] = useState(0);
  const at = Math.min(picked, Math.max(0, photos.length - 1)); // pueden sacar la que se está mirando
  const place = boxes.findIndex((b) => b.id === box.id);
  const right = place > 0 && place >= boxes.length / 2;

  // El pase con la portada es la puerta; de un box a otro, el tabique que cruza.
  const withDoors = useViewTransitionState(base);
  const passing = useViewTransitionState(`${base}/:boxId`);
  const arrived = usePass(passing, {
    arriving: withDoors ? 'in' : 'cross',
    leaving: withDoors ? 'out' : 'cross',
    right,
    measure: () => {
      const view = head.current.querySelector('.room-view');
      return (
        withDoors && { image: view.querySelector('.is-on img') ?? view, hole: view.getBoundingClientRect() }
      );
    },
  });
  useDepth(head);
  useFill(room);

  const showTurns = (behavior) => turns.current.scrollIntoView?.({ behavior, block: 'start' });
  // Un link a un día, o recargar la página, va derecho a los horarios. Mientras lo demás termina de llegar y cambia de
  // alto (los datos de la placa, el calendario, la letra), los sigue; hasta que la persona toque algo. Solo al abrir:
  // después, elegir un día no desplaza nada.
  const { state, key } = useLocation();
  const [direct] = useState(straight && !arrived && !state?.switched);
  useLayoutEffect(() => {
    if (!direct) return undefined;
    showTurns('instant');
    if (!window.ResizeObserver) return undefined;
    const observer = new ResizeObserver(() => showTurns('instant'));
    for (const part of room.current.children) observer.observe(part);
    const stop = () => observer.disconnect();
    const touches = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
    const later = setTimeout(stop, SETTLED);
    for (const type of touches) window.addEventListener(type, stop, { passive: true });
    return () => {
      stop();
      clearTimeout(later);
      for (const type of touches) window.removeEventListener(type, stop);
    };
  }, [direct]);
  // El aviso de unos horarios, tocado desde esta misma página: cambiaba lo de abajo y parecía que no había pasado nada.
  const lastKey = useRef(key);
  useEffect(() => {
    if (state?.notice && key !== lastKey.current) showTurns(isStill() ? 'auto' : 'smooth');
    lastKey.current = key;
  }, [key, state]);
  // Al cambiar de pantalla (no al recargar), el teclado y los lectores siguen desde el nombre.
  const name = useRef(null);
  const moved = useNavigationType() !== 'POP';
  const [came] = useState(arrived || moved);
  useEffect(() => {
    if (came && !passing) name.current?.focus({ preventScroll: true });
  }, [came, passing]);

  const { items, notes } = equipment(box.desc);
  return (
    <div
      ref={room}
      className={`room${right ? ' is-right' : ''}${slim ? ' is-slim' : ''}${arrived ? '' : ' is-fresh'}${photos.length ? '' : ' no-photo'}`}
      style={{ '--letters': longestWord(box.name) }}
      data-looking={at > 0 || undefined}
    >
      <header ref={head} className="room-head shines">
        {boxes.length > 1 && (
          <div className="room-top">
            <Glass bevel={17} strength={46} wait={arrived ? 0 : 1100}>
              <BoxSwitch boxes={boxes} base={base} all={all} same={same} />
            </Glass>
          </div>
        )}
        <div className="room-words">
          <h1 ref={name} tabIndex={-1}>
            {box.name}
          </h1>
          {box.ideal && <p>Ideal para {box.ideal}.</p>}
        </div>
        <BoxPhotos photos={photos} name={box.name} at={at} onPick={setPicked} />
        <div className="door-wall room-wall" />
        {/* En el celular va abajo de la foto, para no taparla. */}
        {box.ideal && <p className="room-ideal">Ideal para {box.ideal}.</p>}
        <Glass className="room-card" bevel={25} wait={arrived ? 0 : 1100}>
          {facts.map((f) => (
            <p key={f.label} className={f.value ? 'is-ready' : ''}>
              <span className="glass-label">{f.label}</span>
              <strong>{f.value || ' '}</strong>
            </p>
          ))}
          {cta && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => showTurns(isStill() ? 'auto' : 'smooth')}
            >
              {cta}
            </button>
          )}
        </Glass>
      </header>

      {!slim && (items.length > 0 || notes) && (
        <section className="room-gear" aria-label={`Qué tiene: ${box.name}`}>
          <h2>Qué tiene</h2>
          {items.length > 0 && (
            <ul>
              {items.map((it, i) => (
                <li key={i} style={{ '--i': i }}>
                  <Icon name={it.icon} size={22} />
                  {it.text}
                </li>
              ))}
            </ul>
          )}
          {notes && <p>{notes}</p>}
        </section>
      )}

      <section ref={turns} className="room-turns" aria-labelledby="room-turns-title">
        <div className="room-turns-head">
          <div>
            <h2 id="room-turns-title">{title}</h2>
            {note && <p className="muted">{note}</p>}
          </div>
          {tools}
        </div>
        <div className="room-cal">{children}</div>
      </section>
    </div>
  );
}

/** Mientras no se sabe cuál es, espera; si no se pudo saber (failed: { error, onRetry }), lo dice. */
export function BoxShow({ box, failed, ...rest }) {
  if (!box) return failed ? <ErrorState {...failed} /> : <PageLoader />;
  return <Room box={box} {...rest} />;
}
