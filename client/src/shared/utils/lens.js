/*
 * El borde de un vidrio que curva lo que tiene atrás (shared/ui/Glass.jsx).
 *
 * Es un filtro SVG con un mapa de desplazamiento dibujado a la medida de cada placa: en el borde, cada punto muestra lo
 * que está más adentro, según la pendiente de un bisel redondeado (la cuenta es la de la luz al entrar en un vidrio).
 * Solo Chrome y Edge saben usar un filtro así sobre el fondo; en Safari, Firefox y equipos lentos queda el esmerilado
 * de siempre, que se lee igual.
 */
import { isStill } from './motion.js';

const SVG = 'http://www.w3.org/2000/svg';
const canBend = () =>
  /Chrom(e|ium)\//.test(navigator.userAgent) &&
  window.CSS?.supports?.('backdrop-filter', 'url(#a) blur(1px)');

/** Cuánto se desvía la luz a cada distancia del borde: de 0 (el filo) a 1 (donde termina el bisel). */
const BEND = (() => {
  const height = (x) => (1 - (1 - x) ** 4) ** 0.25;
  const raw = Array.from({ length: 129 }, (_, i) => {
    const x = Math.max(0.012, i / 128);
    const slope = (height(Math.min(1, x + 0.01)) - height(Math.max(0, x - 0.01))) / 0.02;
    const angle = Math.atan(slope);
    return Math.tan(angle - Math.asin(Math.sin(angle) / 1.5)) * (0.35 + height(x));
  });
  const top = Math.max(...raw);
  return raw.map((v) => v / top);
})();

/** Dibuja el mapa y las dos máscaras (el borde y el centro) para una placa de w × h con esquinas r y bisel b. */
function drawMaps(w, h, r, b) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const [map, rim, body] = Array.from({ length: 3 }, () => ctx.createImageData(w, h));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - w / 2;
      const py = y + 0.5 - h / 2;
      const qx = Math.abs(px) - (w / 2 - r);
      const qy = Math.abs(py) - (h / 2 - r);
      let nx = 0;
      let ny = 0;
      let depth;
      if (qx > 0 && qy > 0) {
        const len = Math.hypot(qx, qy) || 1;
        nx = (qx / len) * Math.sign(px);
        ny = (qy / len) * Math.sign(py);
        depth = r - len;
      } else if (qx > qy) {
        nx = Math.sign(px);
        depth = r - qx;
      } else {
        ny = Math.sign(py);
        depth = r - qy;
      }
      let bend = 0;
      let edge = 0;
      if (depth < b) {
        const t = Math.max(0, depth) / b;
        const q = Math.max(0, (t - 0.08) / 0.92);
        bend = BEND[Math.round(t * 128)];
        edge = 1 - q * q * (3 - 2 * q);
      }
      const k = (y * w + x) * 4;
      map.data[k] = 128 - nx * bend * 127;
      map.data[k + 1] = 128 - ny * bend * 127;
      map.data[k + 2] = 128;
      map.data[k + 3] = 255;
      rim.data[k + 3] = edge * 255;
      body.data[k + 3] = (1 - edge) * 255;
    }
  }
  return [map, rim, body].map((image) => {
    ctx.putImageData(image, 0, 0);
    return canvas.toDataURL();
  });
}

const maps = new Map(); // una sola vez por medida
let count = 0;

function newFilter() {
  let defs = document.getElementById('lenses');
  if (!defs) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.position = 'absolute';
    defs = document.createElementNS(SVG, 'defs');
    defs.id = 'lenses';
    svg.append(defs);
    document.body.append(svg);
  }
  const filter = document.createElementNS(SVG, 'filter');
  filter.id = `lens-${++count}`;
  defs.append(filter);
  return filter;
}

const set = (el, attrs) => Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));

/**
 * Le pone la lente a una placa y la rehace si cambia de tamaño. bevel: el ancho del borde (--bevel en el CSS lo
 * cambia, por ejemplo en el celular); strength: cuánto curva.
 * Espera a que la página termine de entrar (wait), para no trabarla. Devuelve cómo sacarla.
 */
export function addLens(el, { bevel, strength, wait = 0 }) {
  if (!canBend() || !window.ResizeObserver) return undefined;
  const filter = newFilter();
  let done = '';
  let timer;
  const cut = () => {
    const w = Math.round(el.offsetWidth);
    const h = Math.round(el.offsetHeight);
    if (!w || !h || done === `${w}x${h}`) return;
    done = `${w}x${h}`;
    const style = getComputedStyle(el);
    const r = Math.min(parseFloat(style.borderTopLeftRadius) || 0, w / 2, h / 2);
    const b = Math.min(parseFloat(style.getPropertyValue('--bevel')) || bevel, h / 2.2);
    const key = [w, h, r, b].join();
    if (!maps.has(key)) maps.set(key, drawMaps(w, h, r, b));
    const [map, rim, body] = maps.get(key);
    set(filter, {
      filterUnits: 'userSpaceOnUse',
      primitiveUnits: 'userSpaceOnUse',
      x: 0,
      y: 0,
      width: w,
      height: h,
      'color-interpolation-filters': 'sRGB',
    });
    const image = document.createElementNS(SVG, 'feImage');
    set(image, { href: map, x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'map' });
    const shift = document.createElementNS(SVG, 'feDisplacementMap');
    set(shift, {
      in: 'SourceGraphic',
      in2: 'map',
      scale: strength,
      xChannelSelector: 'R',
      yChannelSelector: 'G',
    });
    filter.replaceChildren(image, shift);
    el.style.setProperty('--lens', `url(#${filter.id})`);
    el.style.setProperty('--rim-mask', `url(${rim})`);
    el.style.setProperty('--body-mask', `url(${body})`);
    el.dataset.lens = 'on';
  };
  const later = (ms) => {
    clearTimeout(timer);
    timer = setTimeout(cut, ms);
  };
  const observer = new ResizeObserver(() => later(done ? 160 : isStill() ? 0 : wait));
  observer.observe(el);
  return () => {
    clearTimeout(timer);
    observer.disconnect();
    filter.remove();
    delete el.dataset.lens;
  };
}

/**
 * Si con la foto en movimiento más de la mitad de los cuadros llega tarde, la lente se apaga y queda el esmerilado; si
 * ni así alcanza, la foto se queda quieta (hooks/useDepth.js). Se cuentan cuadros, no el promedio: así no engañan los
 * primeros, que siempre tardan.
 */
const pace = { frames: 0, late: 0, last: 0 };
export function watchPace(now) {
  const gap = now - pace.last;
  pace.last = now;
  if (gap > 200) return; // venía quieto
  if (gap > 25) pace.late++;
  if (++pace.frames < 45) return;
  const { dataset } = document.documentElement;
  if (pace.late > 23) dataset[dataset.lenses ? 'depth' : 'lenses'] = 'off';
  pace.frames = 0;
  pace.late = 0;
}
