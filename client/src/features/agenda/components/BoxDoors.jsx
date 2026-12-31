import { useEffect, useRef, useState } from 'react';
import { Link, useViewTransitionState } from 'react-router';
import { CountUp } from '../../../shared/ui/CountUp.jsx';
import { Glass } from '../../../shared/ui/Glass.jsx';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { useDepth } from '../../../shared/hooks/useDepth.js';
import { photosOf } from '../../../shared/utils/photos.js';
import { useDoorsFit } from '../hooks/useDoorsFit.js';
import { holeOf, usePass } from '../hooks/usePass.js';
import { longestWord } from '../utils/one-box.js';
import { WeekBars } from './WeekBars.jsx';
import { WholePhoto } from './WholePhoto.jsx';

const GIVE = 4.5; // cuánto se corre el tabique al apoyar el mouse, en % del ancho
const ENTRANCE = 1250; // lo que tarda la entrada en milisegundos (styles/doors.css)
const IN_ROW = 3; // hasta cuántos entran uno al lado del otro
const TWICE = 700; // dos clics más seguidos que esto son uno solo
const BLANK = '\u00a0'; // ocupa su renglón aunque no diga nada

/** Mientras se pasa a la otra pantalla no se toca nada: el navegador avisa que el mouse «salió» y se cerraría. */
const passing = () => Boolean(document.documentElement.dataset.vt);

/** «Sáb 2/1, 8 a 12 h»: si no entra en un renglón, se parte después de la coma. */
const unbroken = (when) => when.replace(/, .+$/, (hours) => `, ${hours.slice(2).replaceAll(' ', BLANK)}`);

/**
 * Una puerta. Mide todo el ancho y se recorta (from y to, en %): así el tabique entre dos es una sola línea.
 * facts: { label, when, note, free, days, cta }, lo que cambia según quién mira; sin datos todavía, deja el lugar.
 * rows: qué renglones hay que dejar aunque esta no los tenga, porque los tiene la de al lado. wait: cuándo termina la
 * entrada, para la lente.
 */
function Door({ box, index, count, from, to, shift, open, facts, rows, href, entering, wait, onOpen }) {
  const door = useRef(null);
  const link = useRef(null);
  const clicked = useRef(-TWICE);
  const going = useViewTransitionState(href);
  const arrived = usePass(going, {
    arriving: 'out',
    leaving: 'in',
    right: index > 0,
    measure: () => ({
      image: door.current.querySelector('.whole img, .no-photo > .door-room'),
      hole: holeOf(door.current),
    }),
  });
  // Al volver de un box, el teclado y los lectores siguen desde su puerta.
  useEffect(() => {
    if (arrived && !going) link.current.focus({ preventScroll: true });
  }, [arrived, going]);
  const once = (e) => {
    if (e.timeStamp - clicked.current < TWICE) e.preventDefault();
    else clicked.current = e.timeStamp;
  };
  const [photo] = photosOf('boxes', box);
  const state = open === null ? '' : open === index ? ' is-open' : ' is-back';
  return (
    <article
      ref={door}
      className={`door${state}${going ? ' is-going' : ''}${photo ? '' : ' no-photo'}`}
      style={{
        clipPath: `inset(0 ${100 - to}% 0 ${from}%)`,
        '--from': from,
        '--to': to,
        '--at': (index * 100) / count,
        '--span': 100 / count,
        '--shift': shift,
      }}
      onPointerEnter={(e) => e.pointerType === 'mouse' && onOpen(index)}
      onPointerDown={() => onOpen(index)}
      onPointerCancel={() => onOpen(null)}
    >
      <div className="door-room">
        {photo && (
          <div className="door-drift" data-depth="15">
            <WholePhoto photo={photo} fetchPriority="high" />
          </div>
        )}
      </div>
      <div className="door-shade" />
      {entering && <div className="door-leaf" />}
      <Link
        ref={link}
        className="door-link"
        to={href}
        viewTransition
        aria-label={`${box.name}: ${facts.cta.toLowerCase()}`}
        draggable="false"
        onClick={once}
        onFocus={(e) => e.currentTarget.matches(':focus-visible') && onOpen(index)}
        onBlur={() => onOpen(null)}
      />
      <div className="door-content">
        <div data-depth="5">
          <div className="door-words">
            <h2>{box.name}</h2>
            {box.ideal && <p>Ideal para {box.ideal}.</p>}
          </div>
        </div>
        <Glass
          className={`door-plate${open === index ? ' shines' : ''}`}
          bevel={27}
          strength={74}
          wait={wait}
        >
          <div className="door-next">
            <p className={facts.when ? 'is-ready' : ''}>
              <span className="glass-label">{facts.label}</span>
              <strong>{facts.when ? unbroken(facts.when) : BLANK}</strong>
              {rows.note && <span className="door-note">{facts.note || BLANK}</span>}
            </p>
            <span className="btn btn-primary">
              {facts.cta}
              <Icon name="right" size={18} />
            </span>
          </div>
          <div className="door-week">
            <p className={facts.days ? 'is-ready' : ''}>
              <strong>
                {facts.days ? <CountUp value={facts.free} delay={entering ? 380 : 0} /> : BLANK}
              </strong>
              <span className="glass-label">
                {facts.free === 1 ? 'turno libre' : 'turnos libres'} en&nbsp;7&nbsp;días
              </span>
            </p>
            <WeekBars days={facts.days} />
          </div>
          {rows.desc && <p className={`door-desc${box.desc ? '' : ' is-empty'}`}>{box.desc}</p>}
        </Glass>
        <span className="door-focus" />
      </div>
    </article>
  );
}

/**
 * La portada: una puerta por box, todas del mismo ancho y tan altas como la pantalla. Al apoyar el mouse, esa se abre
 * un poco y las otras retroceden; al tocarla, se entra. title y aside van arriba, sobre el tabique: es lo que vale
 * para todas (aside puede llegar después: undefined si no va a haber). factsOf(box): ver Door. hrefOf(box): a dónde
 * lleva.
 */
export function BoxDoors({ boxes, title, aside, factsOf, hrefOf }) {
  const scene = useRef(null);
  const [open, setOpen] = useState(null);
  const [entering, setEntering] = useState(() => !passing());
  const [wait] = useState(entering ? ENTRANCE : 0);
  useDepth(scene);
  useEffect(() => {
    if (!entering) return undefined;
    const done = setTimeout(() => setEntering(false), ENTRANCE);
    return () => clearTimeout(done);
  }, [entering]);

  const count = boxes.length;
  const facts = boxes.map(factsOf);
  const rows = { note: facts.some((f) => f.note), desc: boxes.some((b) => b.desc) };
  const said = boxes.map((b, i) => [b.name, b.ideal, b.desc, facts[i].when, facts[i].note, facts[i].free]);
  useDoorsFit(scene, [title, Boolean(aside), said].join());
  const choose = (i) => !passing() && setOpen(i);
  /** Cuánto se corrió el tabique que está a la izquierda de la puerta i (los de las puntas no se mueven). */
  const shiftOf = (i) => (open === null || i === 0 || i === count ? 0 : i <= open ? -GIVE : GIVE);
  const edge = (i) => (i * 100) / count + shiftOf(i);

  return (
    <section
      ref={scene}
      className={`doors${entering ? ' is-entering' : ''}${count > IN_ROW ? ' many' : ''}`}
      style={{
        // Los nombres van todos con la misma letra: la que necesita el más largo.
        '--letters': Math.max(...boxes.map((b) => longestWord(b.name))),
        '--chars': Math.max(...boxes.map((b) => b.name.length)),
      }}
      data-count={count}
      onPointerLeave={() => choose(null)}
    >
      <div className="doors-title">
        <Glass style={{ '--shift': count === 2 ? shiftOf(1) : 0 }} bevel={17} strength={46} wait={wait}>
          <h1>{title}</h1>
          {aside !== undefined && (
            <div className={`doors-aside${aside ? ' is-ready' : ''}`}>
              <div>
                <p>{aside || BLANK}</p>
              </div>
            </div>
          )}
        </Glass>
      </div>
      {boxes.map((box, i) => (
        <Door
          key={box.id}
          box={box}
          index={i}
          count={count}
          from={edge(i)}
          to={edge(i + 1)}
          shift={shiftOf(i)}
          open={open}
          entering={entering}
          wait={wait}
          facts={facts[i]}
          rows={rows}
          href={hrefOf(box)}
          onOpen={choose}
        />
      ))}
      {boxes.slice(1).map((box, i) => (
        <div
          key={box.id}
          className="door-wall"
          style={{ '--at': ((i + 1) * 100) / count, '--shift': shiftOf(i + 1) }}
        />
      ))}
    </section>
  );
}
