import { CountUp } from '../../../shared/ui/CountUp.jsx';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { equipment } from '../../boxes/index.js';
import { WeekBars } from './WeekBars.jsx';

/*
 * Lo que va en la placa de cada puerta (BoxDoors.jsx), según quién mira. facts: lo que cambia de un box a otro; sin
 * datos todavía, dejan el lugar. delay: cuánto espera el número para empezar a subir.
 */
const BLANK = '\u00a0'; // ocupa su renglón aunque no diga nada
const FEW = 4; // en el celular entran estas cosas; las demás van abajo de las puertas

/** «Sáb 2/1, 8 a 12 h»: si no entra en un renglón, se parte después de la coma. */
const unbroken = (when) => when.replace(/, .+$/, (hours) => `, ${hours.slice(2).replaceAll(' ', BLANK)}`);

function Go({ children }) {
  return (
    <span className="btn btn-primary">
      {children}
      <Icon name="right" size={18} />
    </span>
  );
}

/** Las cosas que tiene un box, con su ícono. */
export function GearList({ items }) {
  const more = items.length - FEW;
  return (
    <ul className="gear-list">
      {items.map((it, i) => (
        <li key={i} className={more > 1 && i >= FEW ? 'is-extra' : ''}>
          <Icon name={it.icon} size={19} />
          {it.text}
        </li>
      ))}
      {more > 1 && <li className="is-more">y {more} cosas más</li>}
    </ul>
  );
}

/**
 * Para reservar: cuánto sale, qué tiene (es lo que los hace distintos) y cuándo hay lugar.
 * facts: { price, unit, when, free, days }.
 */
export function OfferPlate({ box, facts, delay }) {
  const { items, notes } = equipment(box.desc);
  return (
    <>
      <div className="plate-offer">
        <p className={`plate-price${facts.price ? ' is-ready' : ''}`}>
          <strong>{facts.price || BLANK}</strong>
          <span className="glass-label">{facts.unit}</span>
        </p>
        <p className={facts.when ? 'is-ready' : ''}>
          <span className="glass-label">Próximo turno libre</span>
          <strong>{facts.when ? unbroken(facts.when) : BLANK}</strong>
        </p>
        <Go>Ver turnos</Go>
      </div>
      {(items.length > 0 || notes) && (
        <div className="plate-gear">
          <h3>Qué tiene</h3>
          {items.length > 0 && <GearList items={items} />}
          {notes && <p>{notes}</p>}
        </div>
      )}
      <div className="plate-soon">
        <p className={facts.days ? 'is-ready' : ''}>
          <strong>{facts.days ? <CountUp value={facts.free} delay={delay} /> : BLANK}</strong>
          <span className="glass-label">{facts.free === 1 ? 'libre' : 'libres'} en&nbsp;7&nbsp;días</span>
        </p>
        <WeekBars days={facts.days} />
      </div>
    </>
  );
}

/**
 * Para la administradora: la próxima reserva y cuánto queda libre. facts: { when, note, free, days }. rows: qué
 * renglones hay que dejar aunque este box no los tenga, porque los tiene el de al lado.
 */
export function WatchPlate({ box, facts, rows, delay }) {
  return (
    <>
      <div className="door-next">
        <p className={facts.when ? 'is-ready' : ''}>
          <span className="glass-label">Próxima reserva</span>
          <strong>{facts.when ? unbroken(facts.when) : BLANK}</strong>
          {rows.note && <span className="door-note">{facts.note || BLANK}</span>}
        </p>
        <Go>Ver agenda</Go>
      </div>
      <div className="door-week">
        <p className={facts.days ? 'is-ready' : ''}>
          <strong>{facts.days ? <CountUp value={facts.free} delay={delay} /> : BLANK}</strong>
          <span className="glass-label">
            {facts.free === 1 ? 'turno libre' : 'turnos libres'} en&nbsp;7&nbsp;días
          </span>
        </p>
        <WeekBars days={facts.days} />
      </div>
      {rows.desc && <p className={`door-desc${box.desc ? '' : ' is-empty'}`}>{box.desc}</p>}
    </>
  );
}
