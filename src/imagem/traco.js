// Modo traço da oficina Imagem: desenho a tinta (linha sobre papel) → traços na linha central da tinta,
// uma passada por cor da tinta (linhas vizinhas de cores diferentes não se fundem), com os riscos claros do original
// como hachura e os olhos refeitos. Cor de cada traço: a caneta mais parecida com a cor da tinta dele, ou a da região
// pintada pela pessoa. Puro (sem DOM). Coordenadas em mm, y para baixo.
import { afinar, caminhos, alisar, simplificar, compr, tirarDegraus } from './raster.js';
import { mapaElementos, migrarRegioes } from './selecao.js';
import { lab, dE, hexRgb } from './cor.js';
import { dist } from '../geo.js';

export const APAGAR = '_apagar'; // "caneta" de região que vira papel (some o que estiver dentro)
export const PADRAO_TRACO = {
  forte: 0.28, fraco: 0.31, // cinza da tinta (0 = cor cheia, 1 = papel): força A ≥ 1−forte sempre entra; A ≥ 1−fraco se encosta numa forte (linhas finas e distintas: no mínimo 0,45/0,6)
  emenda: 0.5, minimo: 1.5, alisa: 0.5, // mm
  hachura: true, hachCinza: 0.75, hachDens: 0.06, hachArea: 4, hachFolga: 0.3, hachMin: 1.2,
  olhos: true, olhoMin: 1.5, olhoMax: 3, olhoTinta: 0.4, pupila: 0.7, // olho: furo de olhoMin–olhoMax mm² cercado de tinta com olhoTinta mm
  caneta: 'auto', // linhas: 'auto' = pela cor da tinta; ou a chave de uma caneta
  canetaHachura: '', canetaOlhos: '', // '' = a mesma regra das linhas
};

// ---- raster ----
export function gauss(X, w, h, s) {
  if (s <= 0) return X.slice();
  const r = Math.ceil(3 * s), k = Float32Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * s * s)));
  const soma = k.reduce((a, b) => a + b, 0); k.forEach((v, i) => { k[i] = v / soma; });
  const T = new Float32Array(X.length), O = new Float32Array(X.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let a = 0; for (let i = -r; i <= r; i++) a += k[i + r] * X[y * w + Math.min(w - 1, Math.max(0, x + i))];
    T[y * w + x] = a;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let a = 0; for (let i = -r; i <= r; i++) a += k[i + r] * T[Math.min(h - 1, Math.max(0, y + i)) * w + x];
    O[y * w + x] = a;
  }
  return O;
}
const disco = (r, losango = false) => { const o = [], R = Math.ceil(r); for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) if (losango ? Math.abs(x) + Math.abs(y) <= r : x * x + y * y <= r * r) o.push([x, y]); return o; };
// pixel liga se o ligado mais perto de M está a ≤ r (disco) ou a ≤ r em city-block (losango); custo O(n), qualquer r.
// disco: quadrado da distância exata, separável (coluna, depois linha; Felzenszwalb-Huttenlocher); losango: 2 passes exatos
const INF = 1e12;
function dt1(f, n, d, v, z) { // d[q] = min_p f[p] + (q−p)², envelope inferior de parábolas
  let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k--; s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]); }
    v[++k] = q; z[k] = s; z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) ** 2 + f[v[k]]; }
}
export function dilatar(M, w, h, r, losango = false) {
  if (r <= 0) return M.slice();
  const O = new Uint8Array(M.length), n = M.length;
  if (losango) {
    const D = Int32Array.from(M, (v) => (v ? 0 : 1e9));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (x) D[i] = Math.min(D[i], D[i - 1] + 1); if (y) D[i] = Math.min(D[i], D[i - w] + 1); }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (x < w - 1) D[i] = Math.min(D[i], D[i + 1] + 1); if (y < h - 1) D[i] = Math.min(D[i], D[i + w] + 1); }
    for (let i = 0; i < n; i++) O[i] = +(D[i] <= r);
    return O;
  }
  const m = Math.max(w, h) + 1, f = new Float64Array(m), d = new Float64Array(m), v = new Int32Array(m), z = new Float64Array(m + 1);
  const G = new Float64Array(n); // quadrado da distância por coluna
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = M[y * w + x] ? 0 : INF;
    dt1(f, h, d, v, z);
    for (let y = 0; y < h; y++) G[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = G[y * w + x];
    dt1(f, w, d, v, z);
    for (let x = 0; x < w; x++) O[y * w + x] = +(d[x] <= r * r);
  }
  return O;
}
const nao = (M) => M.map((v) => 1 - v);
const erodir = (M, w, h, r) => nao(dilatar(nao(M), w, h, r)); // fica o pixel cujo desligado mais perto está a > r; borda fora da imagem não come
const fechar = (M, w, h, r) => erodir(dilatar(M, w, h, r), w, h, r);
const abrir = (M, w, h, r) => dilatar(erodir(M, w, h, r), w, h, r);

// componentes 4-conexas dos pixels com M[i] === alvo; fn(lista de pixels, toca a borda) para cada uma
export function componentes(M, w, h, alvo, fn) {
  const vis = new Uint8Array(M.length), fila = new Int32Array(M.length);
  for (let s = 0; s < M.length; s++) {
    if (vis[s] || M[s] !== alvo) continue;
    let ini = 0, fim = 0, borda = false;
    fila[fim++] = s; vis[s] = 1;
    while (ini < fim) {
      const i = fila[ini++], x = i % w, y = (i - x) / w;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) borda = true;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
        if (j >= 0 && !vis[j] && M[j] === alvo) { vis[j] = 1; fila[fim++] = j; }
      }
    }
    fn(fila.slice(0, fim), borda);
  }
}
export function tirarPequenos(M, w, h, max) { componentes(M, w, h, 1, (px) => { if (px.length <= max) for (const i of px) M[i] = 0; }); return M; }
function taparFuros(M, w, h, max) { componentes(M, w, h, 0, (px, borda) => { if (!borda && px.length <= max) for (const i of px) M[i] = 1; }); return M; }

// histerese: pixels escuros até `fraco` que fazem parte de uma mancha com algum pixel até `forte`
function histerese(C, w, h, forte, fraco) {
  const M = Uint8Array.from(C, (v) => +(v < fraco));
  componentes(M, w, h, 1, (px) => { if (!px.some((i) => C[i] < forte)) for (const i of px) M[i] = 2; });
  return M.map((v) => +(v === 1));
}

// distância (em px) até o pixel fora de M mais perto: chanfro 3-4, basta para medir grossura
function distancia(M, w, h) {
  const D = Float32Array.from(M, (v) => (v ? 1e9 : 0));
  const passo = (x, y, dx, dy, c) => { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h) D[y * w + x] = Math.min(D[y * w + x], D[yy * w + xx] + c); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { passo(x, y, -1, 0, 3); passo(x, y, 0, -1, 3); passo(x, y, -1, -1, 4); passo(x, y, 1, -1, 4); }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { passo(x, y, 1, 0, 3); passo(x, y, 0, 1, 3); passo(x, y, 1, 1, 4); passo(x, y, -1, 1, 4); }
  return D.map((d) => d / 3);
}

// ---- tinta por cor ----
const compor = (dados, i, out = [0, 0, 0]) => { const a = dados[4 * i + 3] / 255; for (let j = 0; j < 3; j++) out[j] = dados[4 * i + j] * a + 255 * (1 - a); return out; }; // RGB sobre branco
const amostra = (n, max) => { const m = Math.min(n, max); return Array.from({ length: m }, (_, k) => Math.floor((k * n) / m)); }; // índices espalhados
const num = (x) => String(x.toFixed(2)).replace('.', ',');
// cores da tinta: agrupa a DIREÇÃO papel−pixel (cosseno, k-means) dos pixels escuros; a mesma tinta em tons diferentes
// cai na mesma reta a partir do papel. Cor do grupo = papel − direção·p90(intensidade), a mais comum primeiro
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], norm = (v) => { const m = Math.hypot(v[0], v[1], v[2]) || 1; return v.map((x) => x / m); };
export function coresDaTinta(dados, n, papelRGB) {
  const p = [0, 0, 0], cand = [], cosFundir = 0.985; // ≈10°: direções mais juntas que isso são a mesma tinta
  for (let i = 0; i < n; i++) { compor(dados, i, p); if (Math.min(p[0] / papelRGB[0], p[1] / papelRGB[1], p[2] / papelRGB[2]) < 0.5) cand.push(i); }
  if (!cand.length) return [[0, 0, 0]];
  const S = [];
  for (const k of amostra(cand.length, 20000)) { const rgb = compor(dados, cand[k]), v = [0, 1, 2].map((j) => papelRGB[j] - rgb[j]), m = Math.hypot(...v); if (m > 0) S.push({ d: v.map((x) => x / m), m }); }
  if (!S.length) return [[0, 0, 0]];
  const perto = (d, C) => { let b = 0, c = -2; C.forEach((e, k) => { const q = dot(d, e); if (q > c) { c = q; b = k; } }); return { k: b, c }; };
  let C = [S.reduce((a, s) => (s.m > a.m ? s : a)).d]; // semente: a de maior intensidade
  while (C.length < 8) { // próximos centros: a direção mais longe das já escolhidas
    const longe = S.reduce((a, s) => (perto(s.d, C).c < perto(a.d, C).c ? s : a));
    if (perto(longe.d, C).c > cosFundir) break;
    C.push(longe.d);
  }
  for (let it = 0; it < 10; it++) {
    const asg = S.map((s) => perto(s.d, C).k);
    C = C.map((c, k) => { const mem = S.filter((_, i) => asg[i] === k); return mem.length ? norm([0, 1, 2].map((j) => mem.reduce((a, s) => a + s.d[j], 0))) : c; });
  }
  const asg = S.map((s) => perto(s.d, C).k);
  let G = C.map((c, k) => ({ c, mem: S.flatMap((_, i) => (asg[i] === k ? [i] : [])) })).filter((g) => g.mem.length);
  for (let a = 0; a < G.length; a++) for (let b = G.length - 1; b > a; b--) if (dot(G[a].c, G[b].c) > cosFundir) { // funde centros juntos
    const [x, y] = [G[a], G[b]];
    G[a] = { c: norm([0, 1, 2].map((j) => x.c[j] * x.mem.length + y.c[j] * y.mem.length)), mem: x.mem.concat(y.mem) };
    G.splice(b, 1);
  }
  G = G.filter((g) => g.mem.length >= 0.01 * S.length).sort((a, b) => b.mem.length - a.mem.length); // grupos < 1%: somem
  const K = G.map((g) => g.c), asg2 = S.map((s) => perto(s.d, K).k); // amostras vão para o centro mais perto entre os que ficam
  return K.map((c, k) => {
    const ms = S.filter((_, i) => asg2[i] === k).map((s) => s.m).sort((a, b) => a - b);
    const s90 = ms[Math.min(ms.length - 1, Math.floor(ms.length * 0.9))];
    return [0, 1, 2].map((j) => Math.min(255, Math.max(0, papelRGB[j] - c[j] * s90)));
  }).filter((_, k) => asg2.some((q) => q === k)); // centro sem amostra não vira cor
}
// desmistura: cada pixel ≈ a·cor + (1−a)·papel; fica com a cor de menor resíduo entre as de a ≥ 0,15. A = força, K = cor (−1: papel)
function desmisturar(dados, n, papel, cores) {
  const A = new Float32Array(n), K = new Int8Array(n).fill(-1), p = [0, 0, 0];
  const d = cores.map((c) => [0, 1, 2].map((j) => papel[j] - c[j])), dd = d.map((v) => v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
  for (let i = 0; i < n; i++) {
    compor(dados, i, p);
    const e0 = papel[0] - p[0], e1 = papel[1] - p[1], e2 = papel[2] - p[2];
    let melhor = Infinity;
    cores.forEach((c, k) => {
      if (dd[k] < 1e-9) return;
      const a = Math.min(1, Math.max(0, (e0 * d[k][0] + e1 * d[k][1] + e2 * d[k][2]) / dd[k]));
      if (a < 0.15) return;
      const r = Math.hypot(p[0] - (a * c[0] + (1 - a) * papel[0]), p[1] - (a * c[1] + (1 - a) * papel[1]), p[2] - (a * c[2] + (1 - a) * papel[2]));
      if (r < melhor) { melhor = r; A[i] = a; K[i] = k; }
    });
  }
  return { A, K };
}

// ---- traços ----
function reamostrar(t, passo) {
  const o = [t[0]];
  let resto = 0;
  for (let i = 1; i < t.length; i++) {
    const [x0, y0] = t[i - 1], [x1, y1] = t[i], L = Math.hypot(x1 - x0, y1 - y0);
    let s = passo - resto;
    while (s <= L) { o.push([x0 + ((x1 - x0) * s) / L, y0 + ((y1 - y0) * s) / L]); s += passo; }
    resto = L - (s - passo);
  }
  const u = t.at(-1);
  if (o.at(-1)[0] !== u[0] || o.at(-1)[1] !== u[1]) o.push([...u]);
  return o;
}
// tira o tremor: reamostra a cada 0,25 mm, gaussiana de sigma mm (pontas fixas; laço fechado dá a volta), simplifica
export function alisarMm(t, sigma) {
  if (compr(t) === 0) return [t[0], t[0]];
  const r = reamostrar(t, 0.25);
  return simplificar(r.length > 4 ? alisar(r, sigma / 0.25) : r, 0.05);
}
// ponta s (0 início, 1 fim) e direção unitária para fora dela, medida 0,5 mm para dentro do traço (null se nula)
function pontaFora(t, s) {
  const p = s ? t.slice().reverse() : t;
  let a = 0, k = 1;
  while (k < p.length - 1 && a + dist(p[k - 1], p[k]) < 0.5) { a += dist(p[k - 1], p[k]); k++; }
  const L = dist(p[k - 1], p[k]), f = L ? Math.min(1, (0.5 - a) / L) : 1;
  const v = [p[0][0] - (p[k - 1][0] + (p[k][0] - p[k - 1][0]) * f), p[0][1] - (p[k - 1][1] + (p[k][1] - p[k - 1][1]) * f)], m = Math.hypot(v[0], v[1]);
  return { q: p[0], d: m ? [v[0] / m, v[1] / m] : null };
}
// emenda: liga pontas (mm) a menos de `emenda` que se olham (ângulo < 50° entre a tangente e a reta que as junta);
// gulosa, do par mais perto; um traço ligado a si mesmo vira laço. Os pontos das pontas ficam (o vão é a reta entre eles)
export function emendarTracos(tracos, emenda) {
  const fechado = tracos.map((t) => t.length > 2 && dist(t[0], t.at(-1)) < 1e-6), cos50 = Math.cos((50 * Math.PI) / 180);
  const P = [];
  tracos.forEach((t, i) => { if (!fechado[i] && compr(t) > 0) for (const s of [0, 1]) { const e = pontaFora(t, s); if (e.d) P.push({ i, s, ...e }); } });
  const cel = (x) => Math.floor(x / emenda), chave = (a, b) => a + ',' + b, G = new Map();
  P.forEach((e, k) => { const c = chave(cel(e.q[0]), cel(e.q[1])); if (!G.has(c)) G.set(c, []); G.get(c).push(k); });
  const pares = [];
  P.forEach((a, k) => {
    for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) for (const k2 of G.get(chave(cel(a.q[0]) + u, cel(a.q[1]) + v)) ?? []) {
      const b = P[k2];
      if (k2 <= k || (b.i === a.i && compr(tracos[a.i]) <= 3 * emenda)) continue;
      const c = [b.q[0] - a.q[0], b.q[1] - a.q[1]], L = Math.hypot(c[0], c[1]);
      if (!L || L >= emenda) continue;
      const ux = c[0] / L, uy = c[1] / L;
      if (a.d[0] * ux + a.d[1] * uy < cos50 || -(b.d[0] * ux + b.d[1] * uy) < cos50) continue;
      pares.push([L, k, k2]);
    }
  });
  pares.sort((p, q) => p[0] - q[0]);
  const usada = new Uint8Array(P.length), liga = tracos.map(() => [null, null]);
  for (const [, k, k2] of pares) {
    if (usada[k] || usada[k2]) continue;
    usada[k] = usada[k2] = 1;
    const a = P[k], b = P[k2];
    liga[a.i][a.s] = [b.i, b.s]; liga[b.i][b.s] = [a.i, a.s];
  }
  const vis = new Uint8Array(tracos.length), saida = [];
  const cadeia = (i, e) => { // anda de i (entrando pela ponta e) até ponta livre, ou fecha o laço
    let pts = [], cur = i, ent = e, fechou = false;
    for (;;) {
      vis[cur] = 1;
      for (const p of ent === 0 ? tracos[cur] : tracos[cur].slice().reverse()) pts.push(p);
      const l = liga[cur][1 - ent];
      if (!l) break;
      if (vis[l[0]]) { fechou = true; break; }
      [cur, ent] = l;
    }
    if (fechou) pts.push(pts[0]);
    return pts;
  };
  for (let i = 0; i < tracos.length; i++) for (const s of [0, 1]) if (!vis[i] && !fechado[i] && !liga[i][s]) saida.push(cadeia(i, s));
  for (let i = 0; i < tracos.length; i++) if (!vis[i]) saida.push(fechado[i] ? tracos[i] : cadeia(i, 0));
  return saida;
}

// carimba traços (mm) numa máscara de w×h a pxmm, com a largura dada (mm)
export function carimbar(M, w, h, pxmm, t, largura) {
  const d = disco(Math.max(0, (largura * pxmm - 1) / 2));
  for (const [x, y] of reamostrar(t, 0.5 / pxmm)) {
    const cx = Math.round(x * pxmm - 0.5), cy = Math.round(y * pxmm - 0.5);
    for (const [dx, dy] of d) { const xx = cx + dx, yy = cy + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h) M[yy * w + xx] = 1; }
  }
}

// envoltória convexa (cadeia monótona) de pontos inteiros
function envoltoria(P) {
  P = [...P].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const x = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const meia = (pts) => { const r = []; for (const p of pts) { while (r.length >= 2 && x(r.at(-2), r.at(-1), p) <= 0) r.pop(); r.push(p); } r.pop(); return r; };
  return [...meia(P), ...meia([...P].reverse())];
}
const dentroPoligono = (px, py, H) => { let d = false; for (let i = 0, j = H.length - 1; i < H.length; j = i++) { const [xi, yi] = H[i], [xj, yj] = H[j]; if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) d = !d; } return d; };

// olhos: furo branco pequeno e fechado, cercado de tinta grossa. A linha central atravessa a tinta e apaga o olho;
// aqui o furo ganha um contorno a meia caneta da borda e a pupila (o "dente" que a tinta morde no branco) vira um ponto.
function olhos(tinta, w, h, pxmm, o, esp) {
  const R = Math.max(1, Math.round((esp * pxmm) / 2)), grossura = distancia(tinta, w, h), out = [];
  componentes(tinta, w, h, 0, (px, borda) => {
    const area = px.length / (pxmm * pxmm);
    if (borda || area < o.olhoMin || area > o.olhoMax) return;
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (const i of px) { const x = i % w, y = (i - x) / w; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const Rm = Math.max(1, Math.round(0.5 * pxmm)), m = Math.max(R, Rm) + 2, bw = x1 - x0 + 1 + 2 * m, bh = y1 - y0 + 1 + 2 * m, F = new Uint8Array(bw * bh);
    for (const i of px) { const x = i % w, y = (i - x) / w; F[(y - y0 + m) * bw + (x - x0 + m)] = 1; }
    const D = dilatar(F, bw, bh, R), Dm = dilatar(F, bw, bh, Rm); // grossura medida numa faixa fixa de 0,5 mm em volta
    let s = 0, n = 0;
    for (let k = 0; k < Dm.length; k++) if (Dm[k] && !F[k]) { const x = (k % bw) + x0 - m, y = Math.floor(k / bw) + y0 - m; if (x >= 0 && y >= 0 && x < w && y < h) { s += grossura[y * w + x]; n++; } }
    if (!n || ((s / n) * 2) / pxmm < o.olhoTinta) return;
    const B = D.map((v, k) => { const x = k % bw, y = (k - x) / bw; return +(v && (x === 0 || y === 0 || x === bw - 1 || y === bh - 1 || !D[k - 1] || !D[k + 1] || !D[k - bw] || !D[k + bw])); });
    const mm = ([x, y]) => [(x + x0 - m + 0.5) / pxmm, (y + y0 - m + 0.5) / pxmm];
    for (const c of caminhos(afinar(B, bw, bh), bw, bh)) if (c.length > 4) out.push(alisarMm(c.map(mm), 0.1));
    // pupila: maior pedaço da envoltória convexa do furo que não é furo
    const pts = []; for (let k = 0; k < F.length; k++) if (F[k]) pts.push([k % bw, Math.floor(k / bw)]);
    const H = envoltoria(pts), dente = new Uint8Array(F.length);
    for (let k = 0; k < F.length; k++) if (!F[k] && dentroPoligono(k % bw, Math.floor(k / bw), H)) dente[k] = 1;
    let maior = [];
    componentes(dente, bw, bh, 1, (q) => { if (q.length > maior.length) maior = q; });
    if (maior.length) {
      const cx = maior.reduce((a, k) => a + (k % bw), 0) / maior.length, cy = maior.reduce((a, k) => a + Math.floor(k / bw), 0) / maior.length;
      const [ux, uy] = mm([cx, cy]), r = o.pupila / 2;
      out.push(Array.from({ length: 13 }, (_, k) => [ux + r * Math.cos((2 * Math.PI * k) / 12), uy + r * Math.sin((2 * Math.PI * k) / 12)]));
    }
  });
  return out;
}

// img = { largura, altura, dados: RGBA } a op.pxmm; op = { pxmm, canetas, traco, elementos }; devolve camadas em mm da imagem
export function converterTraco(img, op, canetas, progresso = () => {}) {
  const o = { ...PADRAO_TRACO, ...op.traco }, P = op.pxmm, { largura: w, altura: h, dados } = img, n = w * h;
  const chaves = (op.canetas ?? []).filter((k) => canetas[k]);
  if (!chaves.length) throw new Error('escolha ao menos uma caneta');
  // cinza: o canal mais escuro (tinta de qualquer cor fica escura nele), com o papel levado a 1
  const C = new Float32Array(n);
  for (let i = 0; i < n; i++) { const a = dados[4 * i + 3] / 255, f = 255 * (1 - a); C[i] = Math.min(dados[4 * i] * a + f, dados[4 * i + 1] * a + f, dados[4 * i + 2] * a + f) / 255; }
  const amostraPapel = Float32Array.from({ length: Math.min(n, 20000) }, (_, k) => C[Math.floor((k * n) / Math.min(n, 20000))]).sort();
  const papel = Math.max(0.5, amostraPapel[Math.floor(amostraPapel.length * 0.9)]);
  for (let i = 0; i < n; i++) C[i] = Math.min(1, C[i] / papel);
  const Cb = gauss(C, w, h, 0.08 * P);
  progresso(0.1);

  // papel por canal (90º percentil) e cores da tinta; cada pixel vira força A de uma cor (K), ou de nenhuma (−1)
  const papelRGB = [0, 1, 2].map((j) => { const v = amostra(n, 20000).map((i) => compor(dados, i)[j]).sort((a, b) => a - b); return Math.max(1, v[Math.floor(v.length * 0.9)]); });
  const cores = coresDaTinta(dados, n, papelRGB), labCores = cores.map((c) => lab(c));
  const { A, K } = desmisturar(dados, n, papelRGB, cores);
  // g = meia folga típica entre linhas vizinhas, t = meia grossura típica da tinta (px): picos da distância ao outro lado
  const cru = Uint8Array.from(A, (a) => +(a >= 0.5)); // limiar fixo: a medida não muda com os controles
  const picos = (D, dentro, max) => { const v = []; for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x, d = D[i]; if (!dentro(i) || d > max) continue; if (D[i - 1] > d || D[i + 1] > d || D[i - w] > d || D[i + w] > d || D[i - w - 1] > d || D[i - w + 1] > d || D[i + w - 1] > d || D[i + w + 1] > d) continue; v.push(d); } return v.sort((a, b) => a - b); };
  const pg = picos(distancia(nao(cru), w, h), (i) => !cru[i], 1.5 * P), pt = picos(distancia(cru, w, h), (i) => cru[i], Infinity);
  const g = pg.length < 50 ? Infinity : pg[Math.floor(pg.length * 0.25)], t = pt.length ? pt[pt.length >> 1] : 1;
  // folga menor que a linha = rachadura no traço (fecha como sempre); maior = linhas distintas (não cola as vizinhas)
  const fina = pg.length >= 50 && pg[pg.length >> 1] > 1.25 * t, gl = fina ? g : Infinity;
  // linhas finas e distintas: o antisserrilhado clareia a linha inteira, então aceita tinta mais clara
  const forte = fina ? Math.max(o.forte, 0.45) : o.forte, fraco = fina ? Math.max(o.fraco, 0.6) : o.fraco;
  // e o desenho denso é feito de enfeites curtos, pontas agudas e linhas que o limiar parte:
  // guarda traços de 0,5 mm, emenda até 0,8 mm e alisa só 0,2 mm (0,5 arredonda o serrilhado)
  const minimo = fina ? Math.min(o.minimo, 0.5) : o.minimo, emenda = fina ? Math.max(o.emenda, 0.8) : o.emenda, alisa = fina ? Math.min(o.alisa, 0.2) : o.alisa;
  progresso(0.2);

  // um passe por cor: força dela, borrada, histerese, fecha entre as linhas vizinhas (até a folga g), limpa
  const mm = ([x, y]) => [(x + 0.5) / P, (y + 0.5) / P];
  const sigma = Math.min(0.08 * P, 0.3 * gl), rk = Math.min(Math.floor((o.emenda * P) / 2), Math.max(0, Math.ceil(gl) - 1));
  const espMax = Math.max(...chaves.map((k) => canetas[k].espessura));
  const tinta = new Uint8Array(n), tracos = [], tipos = [], ks = [], esqs = [];
  cores.forEach((_, k) => {
    const Ck = Float32Array.from(A, (a, i) => (K[i] === k ? 1 - a : 1));
    const M = fechar(histerese(gauss(Ck, w, h, sigma), w, h, forte, fraco), w, h, rk);
    tirarPequenos(M, w, h, Math.round((0.5 * P) ** 2));
    taparFuros(M, w, h, Math.min(Math.round((0.4 * P) ** 2), Math.floor(gl * gl)));
    for (let i = 0; i < n; i++) tinta[i] |= M[i];
    const esq = tirarDegraus(afinar(M, w, h), w, h);
    esqs.push(esq);
    const linhas = caminhos(esq, w, h).map((c) => alisarMm(c.map(mm), alisa));
    for (const t of emendarTracos(linhas, emenda).filter((t) => compr(t) >= minimo)) { tracos.push(t); tipos.push('linha'); ks.push(k); }
  });
  progresso(0.5);
  // passo entre linhas (mm) = 2g + grossura típica (2 × mediana da distância no esqueleto); se a caneta mais grossa encosta, avisa
  const Dt = distancia(tinta, w, h), larg = [], avisos = [];
  for (const esq of esqs) for (let i = 0; i < n; i++) if (esq[i]) larg.push(Dt[i]);
  if (larg.length) {
    larg.sort((a, b) => a - b);
    const passo = (2 * g + 2 * larg[Math.floor(larg.length / 2)]) / P;
    if (passo < 1.2 * espMax) avisos.push(`linhas do desenho a ${num(passo)} mm, caneta de ${num(espMax)} mm: para não encostarem, use largura ≥ ${Math.ceil(((w / P) * 1.2 * espMax) / passo)} mm`);
  }
  if (o.olhos) for (const t of olhos(tinta, w, h, P, o, espMax)) { tracos.push(t); tipos.push('olho'); ks.push(null); }
  progresso(0.6);

  if (o.hachura) { // riscos claros do original, só nas áreas sombreadas; do mais longo ao mais curto, sem encostar no resto
    const perto = dilatar(tinta, w, h, 3, true), clara = new Uint8Array(n);
    for (let i = 0; i < n; i++) clara[i] = +(Cb[i] < o.hachCinza && !perto[i]);
    let sombra = Uint8Array.from(gauss(Float32Array.from(clara), w, h, 1.5 * P), (v) => +(v > o.hachDens));
    sombra = tirarPequenos(abrir(sombra, w, h, Math.round(P)), w, h, Math.round(o.hachArea * P * P));
    for (let i = 0; i < n; i++) clara[i] &= sombra[i];
    progresso(0.75);
    const riscos = caminhos(afinar(clara, w, h), w, h).filter((c) => c.length >= o.hachMin * P).map((c) => alisarMm(c.map(mm), 0.2)).sort((a, b) => b.length - a.length); // mais pontos = mais curvo/longo
    const ocupado = new Uint8Array(n), larg = espMax + 2 * o.hachFolga;
    for (const t of tracos) carimbar(ocupado, w, h, P, t, larg);
    for (const t of riscos) {
      const cheio = t.filter(([x, y]) => ocupado[Math.min(h - 1, Math.floor(y * P)) * w + Math.min(w - 1, Math.floor(x * P))]).length / t.length; // nos vértices
      if (cheio > 0.15) continue;
      tracos.push(t); tipos.push('hachura'); ks.push(null); carimbar(ocupado, w, h, P, t, larg);
    }
  }
  progresso(0.9);

  // cor: região pintada manda; fora dela, a caneta do tipo (hachura, olhos) ou a mais parecida com a tinta sob o traço
  const labs = chaves.map((k) => lab(hexRgb(canetas[k].cor)));
  // linha: a caneta mais parecida com a cor do grupo de tinta (ΔE); olho e hachura: a cor da tinta sob o traço
  const corDaTinta = (t, ci) => {
    if (o.caneta !== 'auto' && canetas[o.caneta]) return o.caneta;
    let l = ci != null ? labCores[ci] : null;
    if (!l) {
      let r = 0, g = 0, b = 0, k = 0;
      for (const [x, y] of reamostrar(t, 0.25)) { const i = Math.min(h - 1, Math.floor(y * P)) * w + Math.min(w - 1, Math.floor(x * P)); r += dados[4 * i]; g += dados[4 * i + 1]; b += dados[4 * i + 2]; k++; }
      l = lab([r / k, g / k, b / k]);
    }
    let m = 0; labs.forEach((c, j) => { if (dE(l, c) < dE(l, labs[m])) m = j; });
    return chaves[m];
  };
  const corPara = (t, tipo, ci) => { const k = { olho: o.canetaOlhos, hachura: o.canetaHachura }[tipo]; return k && canetas[k] ? k : corDaTinta(t, ci); };
  // elemento: apagar some com o traço; com caneta, o traço vai nela; o resto segue a regra acima
  const els = op.elementos ?? migrarRegioes(op.regioes, APAGAR), mapa = mapaElementos(els, img);
  const canetaEl = els.map((e) => (e.estilo?.tipo === 'apagar' || e.caneta === APAGAR ? APAGAR : canetas[e.estilo?.caneta] ? e.estilo.caneta : null));
  const regioes = canetaEl.some((k) => k) ? canetaEl : [], porCaneta = {};
  const qual = ([x, y]) => { const k = mapa[Math.min(h - 1, Math.max(0, Math.floor(y * P))) * w + Math.min(w - 1, Math.max(0, Math.floor(x * P)))]; return k >= 0 && canetaEl[k] ? k : -1; };
  const por = (k, t) => { if (k !== APAGAR) (porCaneta[k] ??= []).push(t); };
  tracos.forEach((t, it) => {
    if (!regioes.length) { por(corPara(t, tipos[it], ks[it]), t); return; }
    const pts = reamostrar(t, 0.25), rs = pts.map(qual); // corta o traço na borda da região (repete o ponto da borda)
    let ini = 0;
    for (let k = 1; k <= pts.length; k++) {
      if (k < pts.length && rs[k] === rs[ini]) continue;
      const pedaco = simplificar(pts.slice(Math.max(0, ini - 1), k), 0.05);
      if (pedaco.length >= 2 && compr(pedaco) > 0) por(rs[ini] >= 0 ? canetaEl[rs[ini]] : corPara(pedaco, tipos[it], ks[it]), pedaco);
      ini = k;
    }
  });
  progresso(1);
  const claro = (k) => lab(hexRgb(canetas[k].cor))[0];
  const camadas = Object.keys(porCaneta).sort((a, b) => claro(b) - claro(a)) // claras primeiro
    .map((k) => ({ id: k, caneta: k, personagem: null, ordem: 'otimizada', tracos: porCaneta[k] }));
  return { camadas, grupos: [], avisos, largura: w / P, altura: h / P };
}
