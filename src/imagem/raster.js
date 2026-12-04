// Máscaras e traços em raster, usados pelos modos da oficina Imagem (cores, traço, foto). Puro, sem DOM.
import { VAO } from '../geo.js';

// retângulo do que não é papel (RGBA): pixel com algum canal < 80% do papel (90º percentil do mais claro), mais folga
// de 1% do lado maior. Foto sem margem devolve a imagem toda. { x, y, w, h } em px
export function caixaDaTinta(dados, w, h) {
  const n = w * h, cla = new Uint8Array(Math.min(n, 20000));
  for (let k = 0; k < cla.length; k++) { const i = 4 * Math.floor((k * n) / cla.length); cla[k] = Math.max(dados[i], dados[i + 1], dados[i + 2]); }
  const lim = 0.8 * cla.sort()[Math.floor(cla.length * 0.9)];
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = 4 * (y * w + x);
    if (dados[i + 3] > 127 && Math.min(dados[i], dados[i + 1], dados[i + 2]) < lim) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return { x: 0, y: 0, w, h };
  const m = Math.ceil(0.01 * Math.max(w, h));
  x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(w - 1, x1 + m); y1 = Math.min(h - 1, y1 + m);
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// dilatação (max) ou erosão (min) binária num quadrado de raio r, separável por somas acumuladas
export function caixa(M, w, h, r, erode = false) {
  if (r <= 0) return M.slice();
  const T = new Uint8Array(M.length), O = new Uint8Array(M.length), lado = 2 * r + 1;
  const passada = (src, dst, n, m, idx) => { // n linhas de m pixels
    const acc = new Int32Array(m + 1);
    for (let a = 0; a < n; a++) {
      for (let b = 0; b < m; b++) acc[b + 1] = acc[b] + src[idx(a, b)];
      for (let b = 0; b < m; b++) {
        const lo = b - r, hi = b + r, s = acc[Math.min(m, hi + 1)] - acc[Math.max(0, lo)];
        const fora = Math.max(0, -lo) + Math.max(0, hi - m + 1); // borda da imagem conta como "dentro" na erosão
        dst[idx(a, b)] = erode ? +(s + fora === lado) : +(s > 0);
      }
    }
  };
  passada(M, T, h, w, (y, x) => y * w + x);
  passada(T, O, w, h, (x, y) => y * w + x);
  return O;
}

// afinamento de Zhang-Suen: máscara → esqueleto de 1 pixel
export function afinar(M, w, h) {
  const S = M.slice();
  for (let i = 0; i < w; i++) { S[i] = 0; S[(h - 1) * w + i] = 0; }
  for (let j = 0; j < h; j++) { S[j * w] = 0; S[j * w + w - 1] = 0; }
  let mudou = true;
  const apagar = [];
  while (mudou) {
    mudou = false;
    for (const fase of [0, 1]) {
      apagar.length = 0;
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (!S[i]) continue;
        const p = [S[i - w], S[i - w + 1], S[i + 1], S[i + w + 1], S[i + w], S[i + w - 1], S[i - 1], S[i - w - 1]];
        const b = p.reduce((s, v) => s + v, 0);
        if (b < 2 || b > 6) continue;
        let a = 0;
        for (let k = 0; k < 8; k++) if (!p[k] && p[(k + 1) % 8]) a++;
        if (a !== 1) continue;
        if (fase === 0 ? (p[0] * p[2] * p[4] || p[2] * p[4] * p[6]) : (p[0] * p[2] * p[6] || p[0] * p[4] * p[6])) continue;
        apagar.push(i);
      }
      for (const i of apagar) S[i] = 0;
      if (apagar.length) mudou = true;
    }
  }
  return S;
}

// esqueleto → caminhos de pixels: começa nas pontas, depois fecha os laços
const VIZ = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]]; // 4-vizinhos primeiro
export function caminhos(S, w, h) {
  const vis = new Uint8Array(S.length), out = [];
  const viz = (i) => { const x = i % w, y = (i - x) / w, r = []; for (const [dx, dy] of VIZ) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h && S[yy * w + xx]) r.push(yy * w + xx); } return r; };
  const andar = (i) => {
    const c = [i]; vis[i] = 1;
    for (;;) {
      const v = viz(i), prox = v.find((k) => !vis[k]);
      if (prox == null) { const j = v.find((k) => k !== c[c.length - 2] && vis[k]); if (j != null && c.length > 2) c.push(j); break; } // encosta na junção
      vis[prox] = 1; c.push(prox); i = prox;
    }
    return c;
  };
  for (let i = 0; i < S.length; i++) if (S[i] && !vis[i] && viz(i).length === 1) out.push(andar(i));
  const encosta = (a, b) => Math.abs((a % w) - (b % w)) <= 1 && Math.abs(Math.floor(a / w) - Math.floor(b / w)) <= 1;
  for (let i = 0; i < S.length; i++) if (S[i] && !vis[i]) { const c = andar(i); if (c.length > 2 && encosta(c.at(-1), c[0])) c.push(c[0]); out.push(c); } // só fecha laço de verdade
  return out.map((c) => c.map((i) => [i % w, Math.floor(i / w)]));
}

// suaviza (gaussiana nos pontos, pontas fixas) e simplifica (Douglas-Peucker)
export function alisar(t, sigma) {
  if (t.length < 3 || sigma <= 0) return t;
  const r = Math.ceil(2 * sigma), g = Array.from({ length: 2 * r + 1 }, (_, k) => Math.exp(-((k - r) ** 2) / (2 * sigma * sigma)));
  const fechado = t.length > 3 && t[0][0] === t.at(-1)[0] && t[0][1] === t.at(-1)[1], n = fechado ? t.length - 1 : t.length;
  const o = t.slice(0, n).map((p, i) => {
    if (!fechado && (i === 0 || i === n - 1)) return p;
    let sx = 0, sy = 0, sw = 0;
    for (let k = -r; k <= r; k++) {
      const j = fechado ? (((i + k) % n) + n) % n : Math.min(n - 1, Math.max(0, i + k));
      sx += t[j][0] * g[k + r]; sy += t[j][1] * g[k + r]; sw += g[k + r];
    }
    return [sx / sw, sy / sw];
  });
  if (fechado) o.push(o[0]);
  return o;
}
export function simplificar(t, tol) {
  if (t.length < 3) return t;
  const manter = new Uint8Array(t.length); manter[0] = manter[t.length - 1] = 1;
  const pilha = [[0, t.length - 1]];
  while (pilha.length) {
    const [a, b] = pilha.pop();
    const [x0, y0] = t[a], [x1, y1] = t[b], L = Math.hypot(x1 - x0, y1 - y0);
    let m = -1, dm = tol;
    for (let i = a + 1; i < b; i++) {
      const d = L ? Math.abs((x1 - x0) * (y0 - t[i][1]) - (x0 - t[i][0]) * (y1 - y0)) / L : Math.hypot(t[i][0] - x0, t[i][1] - y0);
      if (d > dm) { dm = d; m = i; }
    }
    if (m > 0) { manter[m] = 1; pilha.push([a, m], [m, b]); }
  }
  return t.filter((_, i) => manter[i]);
}
export const compr = (t) => t.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - t[i][0], p[1] - t[i][1]), 0);


// tira os degraus que o Zhang-Suen deixa (pixel cujos vizinhos continuam ligados entre si sem ele): esqueleto
// 8-conexo de 1 pixel, como o skeletonize do scikit-image. Em sequência, no lugar, para nunca partir uma linha.
const ANEL = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
export function tirarDegraus(S, w, h) {
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (!S[i]) continue;
    const v = ANEL.filter(([dx, dy]) => S[i + dy * w + dx]);
    if (v.length < 2) continue;
    const vis = [v[0]], fila = [v[0]]; // os vizinhos formam um só grupo 8-conexo?
    while (fila.length) { const [a, b] = fila.pop(); for (const q of v) if (!vis.includes(q) && Math.abs(q[0] - a) <= 1 && Math.abs(q[1] - b) <= 1) { vis.push(q); fila.push(q); } }
    if (vis.length === v.length && v.length <= 4) S[i] = 0;
  }
  return S;
}

// manchas menores que `min` pixels (4-conexas) passam para a cor vizinha mais comum: limpa textura e granulação
export function fundirManchas(rot, w, h, min) {
  const n = rot.length, comp = new Int32Array(n).fill(-1), fila = new Int32Array(n);
  let id = 0;
  for (let s = 0; s < n; s++) {
    if (comp[s] >= 0) continue;
    const r = rot[s], viz = new Map();
    let ini = 0, fim = 0;
    fila[fim++] = s; comp[s] = id;
    while (ini < fim) {
      const i = fila[ini++], x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= n) continue;
        if (rot[j] === r) { if (comp[j] < 0) { comp[j] = id; fila[fim++] = j; } } else viz.set(rot[j], (viz.get(rot[j]) ?? 0) + 1);
      }
    }
    if (fim < min && viz.size) {
      const novo = [...viz].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
      for (let k = 0; k < fim; k++) rot[fila[k]] = novo;
    }
    id++;
  }
  return rot;
}

// ---- hachura ----
const inverso4 = (j) => ((j & 1) << 3) | ((j & 2) << 1) | ((j & 4) >> 1) | ((j & 8) >> 3); // 0,8,4,12,2…: linhas espalhadas

// D = cobertura desejada por pixel (0..dmax). Linhas a cada e0 = esp/dmax; a linha j só risca onde D/dmax passa do
// limiar dela, então a fração de linhas que sobra (e a cobertura) segue D. Devolve traços em mm da imagem.
export function hachurar(D, w, h, pxmm, { angulo, esp, dmax, tipo }) {
  const W = w / pxmm, H = h / pxmm, R = Math.hypot(W, H) / 2, e0 = esp / dmax, hs = 0.5 / pxmm;
  const th = (angulo * Math.PI) / 180, ux = Math.cos(th), uy = Math.sin(th), nx = -uy, ny = ux;
  const amp = tipo === 'ondulada' ? Math.min(0.6, e0 * 0.8) : 0, lam = 4, P = 1.2, fator = tipo === 'pontilhado' ? 2 : 1;
  const em = (x, y) => (x >= 0 && y >= 0 && x < W && y < H ? D[Math.floor(y * pxmm) * w + Math.floor(x * pxmm)] : 0);
  const linhas = [];
  for (let j = 0, v = -R + e0 / 2; v < R; j++, v += e0) {
    const lim = (inverso4(j & 15) + 0.5) / 16, runs = [];
    let atual = null;
    for (let s = -R; s <= R; s += hs) {
      const o = v + (amp ? amp * Math.sin((2 * Math.PI * s) / lam) : 0), x = W / 2 + ux * s + nx * o, y = H / 2 + uy * s + ny * o;
      const d = em(x, y);
      const ok = d > 0 && (fator * d) / dmax > lim && (fator === 1 || ((s + R) % P) < P / 2);
      if (ok) { if (!atual) { atual = [[x, y]]; runs.push(atual); } else if (amp) atual.push([x, y]); else atual[1] = [x, y]; } else atual = null;
    }
    const bons = runs.filter((t) => t.length >= 2 && compr(t) >= VAO).map((t) => (amp ? simplificar(t, 0.03) : t));
    if (bons.length) linhas.push(linhas.length % 2 ? bons.reverse().map((t) => t.reverse()) : bons); // ziguezague entre as linhas que sobram
    if (bons.length) linhas.at(-1).j = j;
  }
  if (tipo !== 'serpentina') return linhas.flat();
  // serpentina: liga o fim de um trecho ao começo do próximo, se perto e se a ligação fica dentro da área
  const area = caixa(D.map((d) => +(d > 0)), w, h, 1); // a ligação corre rente à borda: aceita 1 px de folga
  const naArea = (x, y) => x >= 0 && y >= 0 && x < W && y < H && area[Math.floor(y * pxmm) * w + Math.floor(x * pxmm)];
  const dentro = (a, b) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.25); for (let k = 1; k < n; k++) if (!naArea(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)) return false; return true; };
  const cadeias = [];
  linhas.forEach((runs) => {
    const j = runs.j;
    for (const t of runs) {
      let melhor = null, dm = Math.min(5, 8 * e0); // ao longo de borda inclinada o vão é espaço·√2
      for (let k = cadeias.length - 1; k >= 0 && cadeias[k].j >= j - 16; k--) {
        const c = cadeias[k]; if (c.j >= j) continue;
        const d = Math.hypot(c.t.at(-1)[0] - t[0][0], c.t.at(-1)[1] - t[0][1]);
        if (d < dm && dentro(c.t.at(-1), t[0])) { dm = d; melhor = c; }
      }
      if (melhor) { melhor.t.push(...t); melhor.j = j; cadeias.splice(cadeias.indexOf(melhor), 1); cadeias.push(melhor); } else cadeias.push({ t: [...t], j });
    }
  });
  return cadeias.map((c) => c.t);
}

