import { mailHtml, mailText } from '../utils/mail-html.util.js';

/**
 * Envío de mails. Con RESEND_API_KEY usa Resend; si no, escribe el mail en el log (modo desarrollo).
 * Se manda con diseño y también en texto solo (para los programas que no muestran diseño).
 * Devuelve { provider, ok, error? } y nunca tira: un mail que falla no debe romper una reserva.
 */
/** "Punto Almagro <avisos@…>": el nombre es el del consultorio; la dirección, la de MAIL_FROM. */
export function fromOf(mailFrom, name) {
  const address = (/<([^>]+)>/.exec(mailFrom)?.[1] ?? mailFrom).trim();
  const clean = String(name ?? '')
    .replace(/[<>"\r\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean ? `${clean} <${address}>` : mailFrom;
}

export function createMailer(env, logger) {
  if (env.features.resend) {
    return {
      provider: 'resend',
      async send({ to, subject, text, look, fromName, place }) {
        try {
          const mail = { subject, text, look, place: place ?? { url: env.CLIENT_URL, name: 'Entreturno' } };
          const res = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              from: fromOf(env.MAIL_FROM, fromName),
              to,
              subject,
              html: mailHtml(mail),
              text: mailText(mail),
            }),
          });
          if (!res.ok) throw new Error(`Resend respondió ${res.status}: ${await res.text()}`);
          return { provider: 'resend', ok: true };
        } catch (err) {
          logger.error({ err, to, subject }, 'No se pudo enviar el mail');
          return { provider: 'resend', ok: false, error: err.message };
        }
      },
    };
  }
  return {
    provider: 'consola',
    async send({ to, subject, text }) {
      logger.info({ to, subject }, `✉ Mail (simulado)\n${text}`);
      return { provider: 'consola', ok: true };
    },
  };
}
