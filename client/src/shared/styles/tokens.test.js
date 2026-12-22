import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Se lee el archivo tal cual: las pruebas no cargan los estilos (css: false), así que «?raw» viene
// vacío. import.meta.url va como texto porque el URL de las pruebas (jsdom) no es el de Node.
const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'tokens.css'), 'utf8');

const vars = (block) =>
  Object.fromEntries(
    [...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]),
  );
const block = (re) => {
  const found = css.match(re);
  if (!found) throw new Error(`No encontré el bloque ${re}`);
  return vars(found[1]);
};

const light = block(/^:root \{([^}]*)\}/m);
const systemDark = block(
  /@media \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme='light'\]\) \{([^}]*)\}/,
);
const chosenDark = block(/^:root\[data-theme='dark'\] \{([^}]*)\}/m);

describe('colores del modo oscuro', () => {
  it('el modo oscuro elegido con el interruptor es el mismo que el del celular o la compu', () => {
    expect(chosenDark).toEqual(systemDark);
  });

  it('cada color del modo claro tiene su versión oscura', () => {
    // Medidas y letras no cambian con el modo; todo lo demás es un color.
    const notColors = [
      '--font-display',
      '--font',
      '--radius',
      '--radius-sm',
      '--hour',
      '--gutter-l',
      '--gutter-r',
    ];
    const colors = Object.keys(light).filter((name) => !notColors.includes(name));
    const missing = colors.filter((name) => !(name in chosenDark));
    expect(missing).toEqual([]);
  });
});
