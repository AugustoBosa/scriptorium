// Máscaras e traços em raster, usados pelos dois modos da oficina Imagem (cores e traço). Puro, sem DOM.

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
