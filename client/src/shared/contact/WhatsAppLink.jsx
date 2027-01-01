import { useContext } from 'react';
import { useBranding } from '../branding/useBranding.js';
import { Icon } from '../ui/Icon.jsx';
import { WriterContext } from './writer.js';

/**
 * Link para escribirle a la administradora por WhatsApp, con el mensaje empezado: quién es y de qué se trata (about). Si no
 * cargó su número en Ajustes, no aparece.
 */
export function WhatsAppLink({
  about = 'Te escribo desde la página de Punto Almagro.',
  className = 'btn btn-ghost',
  children = 'Escribinos por WhatsApp',
}) {
  const { whatsapp } = useBranding();
  const name = useContext(WriterContext);
  if (!whatsapp || name === null) return null;
  const text = `Hola${name && `, soy ${name}`}. ${about}`;
  return (
    <a
      className={`${className} wa-link`}
      href={`https://wa.me/${whatsapp}?text=${encodeURIComponent(text)}`}
      target="_blank"
      rel="noopener noreferrer"
    >
      <Icon name="whatsapp" size={18} />
      {children}
    </a>
  );
}

/** Va al lado de un texto del servidor: si manda a hablar con la administración («Avisale a…»), agrega cómo. */
export function HowToAsk({ text }) {
  if (!/\b(a|con) la administración/.test(text)) return null;
  return (
    <>
      {' '}
      <WhatsAppLink className="inline-link" about={`La página me dice: «${text}»`}>
        Escribirle por WhatsApp
      </WhatsAppLink>
    </>
  );
}
