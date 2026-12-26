import { describe, expect, it } from 'vitest';
import { fitIn, imageSize } from '../src/utils/image-size.util.js';

const block = (mark, ...data) => Buffer.from([0xff, mark, 0, data.length + 2, ...data]);

describe('el tamaño de una imagen', () => {
  it('de un JPG lo saca del bloque que lo dice, salteando los demás', () => {
    const size = block(0xc0, 8, 0, 120, 1, 44, 3, 0, 0); // alto 120, ancho 300
    const jpg = [Buffer.from([0xff, 0xd8]), block(0xe0, 1, 2, 3), block(0xc4, 9, 9), size, Buffer.alloc(9)];
    expect(imageSize(Buffer.concat(jpg))).toEqual({ width: 300, height: 120 });
  });

  it('si está cortado o no es una imagen, no lo inventa', () => {
    for (const bad of ['', 'hola, no soy una imagen', '\x89PNG'])
      expect(imageSize(Buffer.from(bad, 'latin1'))).toBeNull();
    expect(
      imageSize(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7)])),
    ).toBeNull();
  });

  it('entra en la caja sin deformarse', () => {
    const box = { width: 224, height: 112 };
    expect(fitIn({ width: 1000, height: 100 }, box)).toEqual({ width: 224, height: 22 });
    expect(fitIn({ width: 50, height: 50 }, box)).toEqual({ width: 112, height: 112 });
  });
});
