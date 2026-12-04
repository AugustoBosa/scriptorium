import { test } from 'node:test';
import assert from 'node:assert/strict';
import { caixaDaTinta } from '../src/imagem/raster.js';

const imagem = (w, h, pinta) => { const d = new Uint8ClampedArray(4 * w * h).fill(255); for (const [x, y, c] of pinta) d.set(c, 4 * (y * w + x)); return d; };

test('caixaDaTinta: corta a margem de papel e deixa folga de 1%', () => {
  const pts = [];
  for (let x = 40; x <= 59; x++) for (let y = 30; y <= 69; y++) pts.push([x, y, [30, 120, 40, 255]]); // linha verde
  assert.deepEqual(caixaDaTinta(imagem(200, 100, pts), 200, 100), { x: 38, y: 28, w: 24, h: 44 });
});

test('caixaDaTinta: papel puro ou foto sem margem devolvem a imagem toda', () => {
  assert.deepEqual(caixaDaTinta(imagem(50, 40, []), 50, 40), { x: 0, y: 0, w: 50, h: 40 });
  const cheia = []; for (let x = 0; x < 50; x++) for (let y = 0; y < 40; y++) cheia.push([x, y, [(x * 5) % 256, 90, 60, 255]]);
  assert.deepEqual(caixaDaTinta(imagem(50, 40, cheia), 50, 40), { x: 0, y: 0, w: 50, h: 40 });
});
