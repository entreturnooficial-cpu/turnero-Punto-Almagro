import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import config from '../../vite.config.js';

// Lo que WhatsApp, Instagram y Facebook leen al mandar el link. Si falta algo, el link va pelado.
const client = join(dirname(fileURLToPath(import.meta.url)), '../..');
const { handler } = config.plugins.find((p) => p?.name === 'site-url').transformIndexHtml;
const page = new DOMParser().parseFromString(
  handler(readFileSync(join(client, 'index.html'), 'utf8')),
  'text/html',
);
const tag = (name) => page.head.querySelector(`meta[property="og:${name}"]`)?.content;

describe('el link, al mandarlo', () => {
  it('lleva el nombre y de qué se trata', () => {
    expect(tag('title')).toBe('Punto Almagro · Agendá tu espacio');
    expect(tag('description')).toMatch(/Consultorios y gabinetes/);
    expect(tag('url')).toMatch(/^https:\/\/[^/%]+\/$/);
  });

  it('lleva una foto que WhatsApp acepta: con la dirección completa, apaisada y liviana', () => {
    expect(tag('image')).toBe(`${tag('url')}compartir.jpg`);
    const photo = readFileSync(join(client, 'public/compartir.jpg'));
    expect(photo.length).toBeLessThan(300_000); // WhatsApp pide menos de 600 KB
    // El tamaño está en el encabezado del JPG (SOF0 o SOF2).
    const at = photo.findIndex((b, i) => b === 0xff && [0xc0, 0xc2].includes(photo[i + 1]));
    const [height, width] = [photo.readUInt16BE(at + 5), photo.readUInt16BE(at + 7)];
    expect([width, height].map(String)).toEqual([tag('image:width'), tag('image:height')]);
  });
});
