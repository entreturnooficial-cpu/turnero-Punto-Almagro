import { mailHtml, mailText } from '../utils/mail-html.util.js';

const MAIL_TIMEOUT_MS = 10_000;

/**
 * Envío de mails. Con RESEND_API_KEY usa Resend; si no, escribe el mail en el log (modo desarrollo).
 * Se manda con diseño y también en texto solo (para los programas que no muestran diseño).
 * reply: cómo contestarle a la administradora, { email, whatsapp (el link) }.
 * files: los adjuntos, [{ name, content: Buffer }].
 * Devuelve { provider, ok, error? } y nunca tira: un mail que falla no debe romper una reserva.
 */
export function createMailer(env, logger) {
  if (env.features.resend) {
    const post = ({ to, subject, reply, files = [], ...rest }) => {
      const mail = { subject, reply, ...rest, clientUrl: env.CLIENT_URL };
      return fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: env.MAIL_FROM,
          to,
          ...(reply?.email && { reply_to: reply.email }),
          subject,
          html: mailHtml(mail),
          text: mailText(mail),
          ...(files.length > 0 && {
            attachments: files.map((f) => ({ filename: f.name, content: f.content.toString('base64') })),
          }),
        }),
        signal: AbortSignal.timeout(MAIL_TIMEOUT_MS), // si no contesta, no deja esperando a quien reserva o cancela
      });
    };
    return {
      provider: 'resend',
      async send({ to, subject, text, look, logo, reply, files }) {
        try {
          const mail = { to, subject, text, look, logo, reply, files };
          let res = await post(mail);
          if (reply?.email && [400, 422].includes(res.status)) {
            // Puede ser que no le guste la dirección para contestar: que nadie se quede sin su mail, sale sin ella.
            logger.warn({ why: await res.text() }, 'Resend rechazó un mail con dirección para contestar');
            res = await post({ ...mail, reply: { ...reply, email: '' } });
          }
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
