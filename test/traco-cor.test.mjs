import { test } from 'node:test';
import assert from 'node:assert/strict';
import { converterTraco, coresDaTinta, dilatar, emendarTracos } from '../src/imagem/traco.js';
import { comprimento } from '../src/geo.js';

// 200×120 px a 10 px/mm: linha vermelha (y 50–52) e azul (y 56–58), 3 px de papel entre elas, x 20–180
const w = 200, h = 120, dados = new Uint8ClampedArray(w * h * 4).fill(255);
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
  const i = 4 * (y * w + x);
  if (x >= 20 && x < 180 && y >= 50 && y < 53) dados.set([200, 30, 30], i);
  if (x >= 20 && x < 180 && y >= 56 && y < 59) dados.set([30, 40, 180], i);
}
const img = { largura: w, altura: h, dados };
const canetas = { vermelha: { cor: '#b0302c', espessura: 0.4, nome: 'v' }, azul: { cor: '#1f2f9a', espessura: 0.4, nome: 'a' } };

test('coresDaTinta: duas linhas de cores diferentes dão duas cores', () => {
  const cs = coresDaTinta(dados, w * h, [255, 255, 255]);
  assert.equal(cs.length, 2, JSON.stringify(cs));
  assert.ok(cs.some((c) => Math.hypot(c[0] - 200, c[1] - 30, c[2] - 30) < 10), JSON.stringify(cs));
  assert.ok(cs.some((c) => Math.hypot(c[0] - 30, c[1] - 40, c[2] - 180) < 10), JSON.stringify(cs));
});

test('linhas vizinhas de cores diferentes não se fundem: cada uma na sua caneta e na sua linha', () => {
  const r = converterTraco(img, { pxmm: 10, canetas: ['vermelha', 'azul'], traco: { hachura: false, olhos: false } }, canetas);
  const camada = (id) => r.camadas.find((c) => c.id === id);
  const v = camada('vermelha'), a = camada('azul');
  assert.ok(v && a, `camadas: ${r.camadas.map((c) => c.id)}`);
  const tot = (c) => c.tracos.reduce((s, t) => s + comprimento(t), 0);
  assert.ok(tot(v) >= 14 && tot(a) >= 14, `comprimentos: ${tot(v)} ${tot(a)}`);
  for (const t of v.tracos) for (const [, y] of t) assert.ok(Math.abs(y - 5.15) <= 0.3, `vermelha fora da linha: y=${y}`);
  for (const t of a.tracos) for (const [, y] of t) assert.ok(Math.abs(y - 5.75) <= 0.3, `azul fora da linha: y=${y}`);
});

test('coresDaTinta: a mesma tinta em três intensidades (uma linha cada) dá uma cor só, a da tinta', () => {
  // tinta azul-marinho a 100%, 85% e 75% sobre papel branco: mesma direção a partir do papel, Lab diferente
  const w2 = 60, h2 = 30, d2 = new Uint8ClampedArray(w2 * h2 * 4).fill(255), navy = [10, 14, 80];
  [1, 0.85, 0.75].forEach((a, k) => { for (let y = 5 + 8 * k; y < 8 + 8 * k; y++) for (let x = 5; x < 55; x++) d2.set([...navy.map((c) => 255 - a * (255 - c)), 255], 4 * (y * w2 + x)); });
  const cs = coresDaTinta(d2, w2 * h2, [255, 255, 255]);
  assert.equal(cs.length, 1, JSON.stringify(cs));
  assert.ok(Math.hypot(cs[0][0] - 10, cs[0][1] - 14, cs[0][2] - 80) < 10, JSON.stringify(cs));
});

// referência: carimbo de disco por pixel (implementação anterior de dilatar)
const disco = (r, losango) => { const o = [], R = Math.ceil(r); for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) if (losango ? Math.abs(x) + Math.abs(y) <= r : x * x + y * y <= r * r) o.push([x, y]); return o; };
function dilatarLento(M, w, h, r, losango = false) {
  if (r <= 0) return M.slice();
  const O = new Uint8Array(M.length), d = disco(r, losango);
  for (let i = 0; i < M.length; i++) { if (!M[i]) continue; const x = i % w, y = (i - x) / w; for (const [dx, dy] of d) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h) O[yy * w + xx] = 1; } }
  return O;
}
const nao = (M) => M.map((v) => 1 - v);
const rng = (s) => () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

test('dilatar = disco antigo (euclidiano e losango), r 0 a 6, máscaras aleatórias', () => {
  const R = rng(7);
  for (let t = 0; t < 60; t++) {
    const w = 1 + Math.floor(R() * 45), h = 1 + Math.floor(R() * 35), dens = [0.003, 0.02, 0.1, 0.4][t % 4];
    const M = Uint8Array.from({ length: w * h }, () => +(R() < dens));
    for (let r = 0; r <= 6; r++) for (const losango of [false, true]) assert.deepEqual(dilatar(M, w, h, r, losango), dilatarLento(M, w, h, r, losango), `w${w} h${h} r${r} losango${losango}`);
  }
});

test('erosão (dilatar do desligado) = antiga: borda fora da imagem não come', () => {
  const R = rng(3);
  for (let t = 0; t < 30; t++) {
    const w = 3 + Math.floor(R() * 40), h = 3 + Math.floor(R() * 30), M = Uint8Array.from({ length: w * h }, () => +(R() < 0.8));
    for (let r = 1; r <= 5; r++) assert.deepEqual(nao(dilatar(nao(M), w, h, r)), nao(dilatarLento(nao(M), w, h, r)), `w${w} h${h} r${r}`);
  }
});

test('emendarTracos: dois trechos colineares com vão de 0,3 mm viram um só, de 0 a 2,3', () => {
  const r = emendarTracos([[[0, 0], [1, 0]], [[1.3, 0], [2.3, 0]]], 0.5);
  assert.equal(r.length, 1, JSON.stringify(r));
  assert.deepEqual(r[0][0], [0, 0]); assert.deepEqual(r[0].at(-1), [2.3, 0]);
});

test('emendarTracos: ângulo de 90° com vão de 0,3 mm não se liga', () => {
  assert.equal(emendarTracos([[[0, 0], [1, 0]], [[1.3, 0], [1.3, 1]]], 0.5).length, 2);
});
