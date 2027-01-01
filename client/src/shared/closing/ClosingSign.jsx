import { Fragment } from 'react';
import { Icon } from '../ui/Icon.jsx';
import { phrasesOf } from './closing.js';
import './closing.css';

/**
 * El cartel de los días que cierra la administradora: por qué (lo escribe ella), qué días son y cuándo vuelve. inviting: ver
 * phrasesOf. more: otra frase, al final. Cada frase va entera en su renglón si no entran juntas.
 */
export function ClosingSign({ notice, inviting = false, more }) {
  const phrases = [...phrasesOf(notice, { inviting }), more].filter(Boolean);
  return (
    <div className="closing-sign">
      <Icon name={/vacacion|verano/i.test(notice.text) ? 'sun' : 'calendar'} size={26} />
      <div>
        <strong>{notice.text}</strong>
        <p>
          {phrases.map((phrase) => (
            <Fragment key={phrase}>
              <span>{phrase}</span>{' '}
            </Fragment>
          ))}
        </p>
      </div>
    </div>
  );
}
