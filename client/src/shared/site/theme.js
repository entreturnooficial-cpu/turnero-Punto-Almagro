/*
 * El color y la letra que eligió el consultorio. El color puede ser cualquiera, así que se oscurece lo justo para que se lea sobre
 * blanco y para que la letra blanca se lea encima. Los tonos que salen de él están en shared/styles/theme.css.
 */
const toRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (rgb) =>
  '#' +
  rgb
    .map((v) => Math.round(v).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();

function luminance(hex) {
  const [r, g, b] = toRgb(hex).map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** Contraste contra el blanco (WCAG). */
export const contrastWithWhite = (hex) => 1.05 / (luminance(hex) + 0.05);

export function readable(hex) {
  let color = hex;
  while (contrastWithWhite(color) < 4.6) color = toHex(toRgb(color).map((v) => v * 0.94));
  return color;
}

/** Pinta la página. Sin color, quedan los de fábrica (tokens.css). */
export function paint({ color = '', letter = 'moderna' } = {}, root = document.documentElement) {
  const valid = /^#[0-9a-f]{6}$/i.test(color);
  root.classList.toggle('con-marca', valid);
  root.classList.toggle('letra-clasica', letter === 'clasica');
  if (valid) root.style.setProperty('--marca', readable(color));
  else root.style.removeProperty('--marca');
}
