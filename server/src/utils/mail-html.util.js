import { fitIn } from './image-size.util.js';

/*
 * El diseño de los mails: logo, título, tarjetas de los turnos y un botón en lugar del link pelado.
 *
 * Los textos salen de mail-templates.util.js y son los mismos para las dos versiones del mail (con diseño y
 * solo texto). Acá se arma la versión con diseño reconociendo los renglones: un turno se vuelve tarjeta, un
 * dato ("Teléfono: ...") se vuelve fila y el link se vuelve botón.
 *
 * Tablas y estilos en cada etiqueta a propósito: es lo que Gmail y Outlook muestran bien. No hay links
 * automáticos: el único link del mensaje es el del botón (los nombres los escribe la gente).
 */

const C = {
  bg: '#eff3f2',
  surface: '#ffffff',
  soft: '#f6f9f8',
  ink: '#12211f',
  muted: '#586966',
  line: '#dbe4e2',
  accent: '#1b6a5f',
  mint: '#92ddd0',
};
const TONES = {
  info: ['#11493f', '#d9efea'],
  ok: ['#23774a', '#dcf2e4'],
  warn: ['#8f610b', '#fbefd5'],
  danger: ['#b2382c', '#fbe5e2'],
};
const FONT = "font-family:'Segoe UI',Helvetica,Arial,sans-serif;";

const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

/** El link del botón: una pantalla del sistema (path) o una dirección completa (url). */
const buttonUrl = (button, clientUrl) => button && (button.url ?? `${clientUrl}${button.path}`);

const table = (style, rows, attrs = '') =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"${attrs} style="${style}">${rows}</table>`;

const paragraph = (html) =>
  `<p style="margin:0 0 16px;${FONT}font-size:16px;line-height:1.55;color:${C.ink};">${html}</p>`;

/* ---------- Renglones ---------- */

// "Box 2 · Martes 1 de diciembre · 08:00 a 12:00", con "• ", "Antes: " o "Ahora: " adelante y, si se pagó, cuánto al final.
// Uno de hace rato dice el año: "Martes 13 de enero de 2026".
const TURN =
  /^(?:• |(Antes|Ahora): )?(.+) · (\p{L}+) (\d{1,2}) de (\p{L}+(?: de \d{4})?) · (\d\d:\d\d a \d\d:\d\d)(?: · (\$[\d.]+))?$/u;
const FACT =
  /^(Teléfono|Mail|CAE|Abonado|Saldo|Total|Saldo a abonar antes de(?:l| cada) turno|Devolución a realizar): (.+)$/;

/** Un turno: la hojita del calendario (como en la app) y al lado el box, el horario y lo que se pagó, si lo dice. */
function turnCard([, when, box, day, number, month, hours, amount]) {
  const old = when === 'Antes';
  const color = old ? C.muted : C.accent;
  const strike = old ? 'text-decoration:line-through;' : '';
  const label = when
    ? `<div style="${FONT}font-size:12px;font-weight:700;color:${color};padding-bottom:2px;">${when.toUpperCase()}</div>`
    : '';
  const sheet = (size, text) =>
    `<div style="${FONT}font-size:${size}px;line-height:1.2;font-weight:700;color:${size > 20 ? C.ink : C.muted};">${text}</div>`;
  return table(
    `margin:0 0 16px;background:${C.soft};border:1px solid ${C.line};border-left:4px solid ${old ? C.line : C.accent};border-radius:10px;border-collapse:separate;`,
    `<tr>
<td width="58" align="center" valign="middle" style="padding:14px 0 14px 14px;">${sheet(12, esc(day.slice(0, 3).toUpperCase()))}${sheet(26, number)}${sheet(12, esc(month.slice(0, 3).toUpperCase()))}</td>
<td valign="middle" style="padding:14px 16px;">${label}<div style="${FONT}font-size:18px;line-height:1.35;font-weight:700;color:${old ? C.muted : C.ink};${strike}">${esc(box)}</div><div style="${FONT}font-size:15px;line-height:1.45;color:${C.muted};${strike}">${esc(`${day} ${number} de ${month}`)}<br>${hours}${amount ? ` · <strong style="color:${C.ink};">${amount}</strong>` : ''}</div></td>
</tr>`,
  );
}

const factRow = ([, label, value]) =>
  `<tr><td style="padding:9px 0;border-bottom:1px solid ${C.line};${FONT}font-size:15px;line-height:1.4;color:${C.muted};">${label}</td><td align="right" style="padding:9px 0 9px 12px;border-bottom:1px solid ${C.line};${FONT}font-size:15px;line-height:1.4;font-weight:700;color:${C.ink};">${esc(value.replace(/\.$/, ''))}</td></tr>`;

function buttonHtml(label, url) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:8px auto 20px;"><tr><td align="center" bgcolor="${C.accent}" style="background:${C.accent};border-radius:999px;"><a href="${esc(url)}" target="_blank" style="display:inline-block;padding:15px 34px;${FONT}font-size:17px;line-height:1.2;font-weight:700;color:#ffffff;text-decoration:none;border-radius:999px;">${esc(label)}</a></td></tr></table>`;
}

/** El texto del mail, en bloques. El botón va donde el texto trae el link o, si no lo trae, al final. */
function bodyHtml(text, button, url) {
  let out = '';
  let placed = false;
  for (const block of text.split(/\n{2,}/)) {
    let plain = [];
    let facts = [];
    const flush = () => {
      if (plain.length) out += paragraph(plain.map(esc).join('<br>'));
      if (facts.length)
        out += table('margin:0 0 20px;border-collapse:collapse;', facts.map(factRow).join(''));
      plain = [];
      facts = [];
    };
    for (const line of block.split('\n')) {
      const turn = line.match(TURN);
      const fact = line.match(FACT);
      if (url && line.trim() === url) {
        flush();
        out += buttonHtml(button.label, url);
        placed = true;
      } else if (turn) {
        flush();
        out += turnCard(turn);
      } else if (fact) {
        if (plain.length) flush();
        facts.push(fact);
      } else {
        if (facts.length) flush();
        plain.push(line);
      }
    }
    flush();
  }
  return { html: placed || !url ? out : out + buttonHtml(button.label, url), placed };
}

/* ---------- El mail entero ---------- */

/** Lo más grande que puede ser el logo propio, arriba de todo. */
const LOGO_BOX = { width: 224, height: 112 };

/** El logo que subió la administradora (services/branding.service.js) o, si no, el de Punto Almagro. */
function logoHtml(logo, clientUrl) {
  const { src, ...size } = logo ?? { src: `${clientUrl}/logo-punto-almagro.png`, width: 1, height: 1 };
  const { width, height } = fitIn(size, LOGO_BOX);
  return `<img src="${esc(src)}" width="${width}" height="${height}" alt="Punto Almagro" style="display:block;border:0;width:${width}px;height:${height}px;">`;
}

/** Cómo contestarle a la administradora, o '' si no se puede. wa: cómo se pone el link de WhatsApp. */
function replyWays({ email, whatsapp } = {}, wa) {
  if (email && whatsapp) return `Contestá este mail o ${wa('escribinos por WhatsApp')}`;
  if (email) return 'Contestá este mail';
  return whatsapp ? wa('Escribinos por WhatsApp') : '';
}

/**
 * look: { tag, tone, button: { label, path | url } }. Ver mail-templates.util.js.
 * logo: el propio, si subió uno: { src, width, height }.
 * reply: cómo contestarle a la administradora, si cargó algo: { email, whatsapp (el link) }.
 */
export function mailHtml({ subject, text, look = {}, logo, reply, clientUrl }) {
  const url = buttonUrl(look.button, clientUrl);
  const { html, placed } = bodyHtml(text, look.button, url);
  const [toneInk, toneSoft] = TONES[look.tone] ?? TONES.info;
  // El asunto puede traer la fecha ("... · Lun 28/12"); abajo ya está en la tarjeta.
  const title = subject.split(' · ')[0];
  // Lo que se lee al lado del asunto en la bandeja de entrada.
  const preview = text
    .split('\n')
    .filter((l) => l.trim() && l.trim() !== url && !/^Hola\b.*:$/.test(l))
    .join(' ')
    .slice(0, 140);
  const tag = look.tag
    ? `<div style="text-align:center;padding-bottom:12px;"><span style="display:inline-block;padding:5px 14px;border-radius:999px;background:${toneSoft};${FONT}font-size:13px;font-weight:700;color:${toneInk};">${esc(look.tag)}</span></div>`
    : '';
  // Por si el programa de mail no muestra el botón: solo cuando el link es la razón del mail.
  const fallback = placed
    ? `<p style="margin:0;padding-top:16px;border-top:1px solid ${C.line};${FONT}font-size:13px;line-height:1.5;color:${C.muted};">¿No funciona el botón? Copiá esta dirección en tu navegador:<br><a href="${esc(url)}" style="color:${C.accent};word-break:break-all;">${esc(url)}</a></p>`
    : '';
  const ways = replyWays(
    reply,
    (label) => `<a href="${esc(reply.whatsapp)}" target="_blank" style="color:${C.accent};">${label}</a>`,
  );
  const doubts = ways
    ? `<p style="margin:${fallback ? '16px' : 0} 0 0;padding-top:16px;border-top:1px solid ${C.line};${FONT}font-size:15px;line-height:1.5;text-align:center;color:${C.ink};">¿Tenés una duda? ${ways}.</p>`
    : '';
  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${C.bg};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preview)}</div>
${table(
  `background:${C.bg};`,
  `<tr><td align="center" style="padding:24px 12px;">
${table(
  `max-width:560px;background:${C.surface};border:1px solid ${C.line};border-radius:16px;border-collapse:separate;overflow:hidden;`,
  `<tr><td align="center" bgcolor="${C.mint}" style="background:${C.mint};padding:24px;border-radius:15px 15px 0 0;"><a href="${esc(clientUrl)}" target="_blank" style="text-decoration:none;${FONT}font-size:20px;font-weight:700;color:${C.ink};">${logoHtml(logo, clientUrl)}</a></td></tr>
<tr><td style="padding:28px 28px 24px;">
${tag}<h1 style="margin:0 0 22px;${FONT}font-size:25px;line-height:1.25;font-weight:700;text-align:center;color:${C.ink};">${esc(title)}</h1>
${html}
${fallback}${doubts}
</td></tr>`,
)}
<p style="margin:18px 0 0;${FONT}font-size:13px;line-height:1.6;color:${C.muted};text-align:center;"><strong>Punto Almagro</strong> · Consultorios y gabinetes<br>Este aviso se manda solo desde el sistema de turnos.</p>
</td></tr>`,
)}
</body></html>`;
}

/** La versión sin diseño. Si el texto no traía el link del botón, se agrega al final, y abajo cómo contestar. */
export function mailText({ text, look = {}, reply, clientUrl }) {
  const url = buttonUrl(look.button, clientUrl);
  const placed = !url || text.split('\n').some((l) => l.trim() === url);
  const ways = replyWays(reply, (label) => `${label}: ${reply.whatsapp.split('?')[0]}`);
  return [text, !placed && `${look.button.label}: ${url}`, ways && `¿Tenés una duda? ${ways}`]
    .filter(Boolean)
    .join('\n\n');
}
