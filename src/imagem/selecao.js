// Elementos da imagem: áreas que a pessoa separa (pincel, laço, varinha, fundo automático) para dar estilo próprio.
// Formas em 0..1 da imagem (recortada): { c: [u, v, r] } círculo (r em fração da largura), { p: [[u, v]…] } laço,
// { w: [u, v, tol] } varinha (área de cor parecida ligada ao ponto, tol em ΔE), { f: 1 } fundo separado sozinho.
// Elemento = { nome, formas, menos, estilo }; onde dois se cruzam, ganha o último da lista. Puro (sem DOM).

const LIN = Float32Array.from({ length: 256 }, (_, v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const fL = (Y) => (Y > 0.008856 ? Math.cbrt(Y) : 7.787 * Y + 16 / 116);

// Lab por pixel (L 0..100), da imagem crua: a varinha e o fundo dão o mesmo resultado na vista e no motor
export function labRaster({ largura: w, altura: h, dados }) {
  const n = w * h, L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const al = dados[4 * i + 3] / 255, f = 255 * (1 - al), px = (k) => LIN[Math.round(dados[4 * i + k] * al + f)];
    const r = px(0), g = px(1), b = px(2), fy = fL(0.2126 * r + 0.7152 * g + 0.0722 * b);
    L[i] = 116 * fy - 16; A[i] = 500 * (fL((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505) - fy); B[i] = 200 * (fy - fL((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089));
  }
  return { L, A, B, w, h };
}

const dE = (lab, i, j) => Math.hypot(lab.L[i] - lab.L[j], lab.A[i] - lab.A[j], lab.B[i] - lab.B[j]);

// varinha: pixels ligados (4-viz.) ao ponto com cor a menos de tol ΔE da cor do ponto
export function varinha(lab, u, v, tol) {
  const { w, h } = lab, M = new Uint8Array(w * h), s = Math.min(h - 1, Math.max(0, Math.floor(v * h))) * w + Math.min(w - 1, Math.max(0, Math.floor(u * w)));
  const fila = [s]; M[s] = 1;
  while (fila.length) {
    const i = fila.pop(), x = i % w;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && !M[j] && dE(lab, s, j) < tol) { M[j] = 1; fila.push(j); }
  }
  return M;
}

// fundo sozinho, estilo GrabCut simplificado (sem IA): cores de fundo vêm da borda da foto, cores do assunto do centro;
// cada pixel vai para o lado de cor mais parecida (com um viés: perto da borda tende a fundo), os modelos são refeitos
// com o resultado e, no fim, fica o maior pedaço de assunto que toca o centro, sem furos. Bom com assunto no meio;
// a pessoa corrige com pincel e laço.
export function separarFundo(lab) {
  const { w, h } = lab, n = w * h;
  const L = caixaMedia(lab.L, w, h, 2), A = caixaMedia(lab.A, w, h, 2), B = caixaMedia(lab.B, w, h, 2); // tira textura
  const raio = (i) => { const x = (i % w) / w - 0.5, y = Math.floor(i / w) / h - 0.5; return Math.max(Math.abs(x), Math.abs(y)) * 2; }; // 0 no centro, 1 na borda
  const passo = Math.max(1, Math.floor(n / 30000)), am = [];
  for (let i = 0; i < n; i += passo) am.push(i);
  const kmeans = (ids, k) => {
    if (!ids.length) return [[50, 0, 0]];
    let cs = Array.from({ length: k }, (_, q) => ids[Math.floor((q * (ids.length - 1)) / Math.max(1, k - 1))]).map((i) => [L[i], A[i], B[i]]);
    for (let it = 0; it < 6; it++) {
      const S = cs.map(() => [0, 0, 0, 0]);
      for (const i of ids) { let m = 0, dm = Infinity; cs.forEach((c, q) => { const d = (L[i] - c[0]) ** 2 + (A[i] - c[1]) ** 2 + (B[i] - c[2]) ** 2; if (d < dm) { dm = d; m = q; } }); const t = S[m]; t[0] += L[i]; t[1] += A[i]; t[2] += B[i]; t[3]++; }
      cs = S.map((t, q) => (t[3] ? [t[0] / t[3], t[1] / t[3], t[2] / t[3]] : cs[q]));
    }
    return cs;
  };
  const dist = (i, cs) => { let dm = Infinity; for (const c of cs) { const d = (L[i] - c[0]) ** 2 + (A[i] - c[1]) ** 2 + (B[i] - c[2]) ** 2; if (d < dm) dm = d; } return Math.sqrt(dm); };
  let fundo = kmeans(am.filter((i) => raio(i) > 0.9), 6), assunto = kmeans(am.filter((i) => raio(i) < 0.4), 6);
  const F = new Uint8Array(n); // 1 = assunto
  for (let it = 0; it < 3; it++) {
    for (let i = 0; i < n; i++) F[i] = +(dist(i, fundo) - dist(i, assunto) + 14 * (0.55 - raio(i)) > 0);
    fundo = kmeans(am.filter((i) => !F[i]), 6); assunto = kmeans(am.filter((i) => F[i]), 6);
  }
  // limpeza: maioria 5×5, maior pedaço que toca o centro, furos tapados
  const S = caixaMedia(Float32Array.from(F), w, h, 2);
  for (let i = 0; i < n; i++) F[i] = +(S[i] > 0.5);
  const comp = new Int32Array(n).fill(-1), info = [];
  for (let s0 = 0; s0 < n; s0++) {
    if (!F[s0] || comp[s0] >= 0) continue;
    const id = info.length, f2 = [s0]; comp[s0] = id; let k = 0, centro = 0;
    while (f2.length) { const i = f2.pop(), x = i % w; k++; if (raio(i) < 0.3) centro++; for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < n && F[j] && comp[j] < 0) { comp[j] = id; f2.push(j); } }
    info.push({ k, centro });
  }
  const melhor = info.reduce((m, c, q) => (c.k + 4 * c.centro > (info[m]?.k ?? -1) + 4 * (info[m]?.centro ?? 0) ? q : m), 0);
  for (let i = 0; i < n; i++) F[i] = comp[i] === melhor ? 1 : 0;
  const fora = new Uint8Array(n), f3 = []; // furos: fundo que não alcança a borda vira assunto
  for (let i = 0; i < n; i++) { const x = i % w, y = (i - x) / w; if (!F[i] && (x === 0 || y === 0 || x === w - 1 || y === h - 1)) { fora[i] = 1; f3.push(i); } }
  while (f3.length) { const i = f3.pop(), x = i % w; for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < n && !F[j] && !fora[j]) { fora[j] = 1; f3.push(j); } }
  return fora; // 1 = fundo
}
function caixaMedia(X, w, h, r) {
  const T = new Float32Array(X.length), O = new Float32Array(X.length);
  for (let y = 0; y < h; y++) { let s = 0, c = 0; for (let x = -r; x < w + r; x++) { if (x + r < w) { s += X[y * w + x + r]; c++; } if (x - r - 1 >= 0) { s -= X[y * w + x - r - 1]; c--; } if (x >= 0 && x < w) T[y * w + x] = s / c; } }
  for (let x = 0; x < w; x++) { let s = 0, c = 0; for (let y = -r; y < h + r; y++) { if (y + r < h) { s += T[(y + r) * w + x]; c++; } if (y - r - 1 >= 0) { s -= T[(y - r - 1) * w + x]; c--; } if (y >= 0 && y < h) O[y * w + x] = s / c; } }
  return O;
}

function poligono(M, w, h, pts) {
  if (pts.length < 3) return;
  const P = pts.map(([u, v]) => [u * w, v * h]);
  const y0 = Math.max(0, Math.floor(Math.min(...P.map((p) => p[1])))), y1 = Math.min(h - 1, Math.ceil(Math.max(...P.map((p) => p[1]))));
  for (let y = y0; y <= y1; y++) { // varredura: cruzamentos da linha y+0,5 com as arestas
    const yc = y + 0.5, xs = [];
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const [xi, yi] = P[i], [xj, yj] = P[j];
      if ((yi > yc) !== (yj > yc)) xs.push(xi + ((yc - yi) * (xj - xi)) / (yj - yi));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x <= Math.min(w - 1, Math.floor(xs[k + 1] - 0.5)); x++) M[y * w + x] = 1;
  }
}
function circulo(M, w, h, [u, v, r]) {
  const cx = u * w, cy = v * h, R = r * w;
  for (let y = Math.max(0, Math.floor(cy - R)); y <= Math.min(h - 1, Math.ceil(cy + R)); y++) for (let x = Math.max(0, Math.floor(cx - R)); x <= Math.min(w - 1, Math.ceil(cx + R)); x++) {
    if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= R * R) M[y * w + x] = 1;
  }
}

// máscara de uma lista de formas; lab só é usado por varinha e fundo (e calculado uma vez, por quem chama)
function formas(lista, w, h, lab, cache) {
  const M = new Uint8Array(w * h);
  for (const f of lista ?? []) {
    if (f.c) circulo(M, w, h, f.c);
    else if (f.p) poligono(M, w, h, f.p);
    else if (f.w && lab) { const V = varinha(lab, ...f.w); for (let i = 0; i < M.length; i++) M[i] |= V[i]; }
    else if (f.f && lab) { cache.fundo ??= separarFundo(lab); for (let i = 0; i < M.length; i++) M[i] |= cache.fundo[i]; }
  }
  return M;
}
const precisaLab = (els) => els.some((e) => [...(e.formas ?? []), ...(e.menos ?? [])].some((f) => f.w || f.f));

// mapa: índice do elemento de cada pixel (−1 = nenhum). img é a imagem crua (RGBA) no tamanho w×h, ou um lab pronto.
export function mapaElementos(elementos, img) {
  const w = img.largura ?? img.w, h = img.altura ?? img.h, mapa = new Int16Array(w * h).fill(-1);
  if (!elementos?.length) return mapa;
  const lab = precisaLab(elementos) ? (img.L ? img : labRaster(img)) : null, cache = {};
  elementos.forEach((e, k) => {
    const M = formas(e.formas, w, h, lab, cache), N = e.menos?.length ? formas(e.menos, w, h, lab, cache) : null;
    for (let i = 0; i < M.length; i++) if (M[i] && !(N && N[i])) mapa[i] = k;
  });
  return mapa;
}

// regiões antigas (pinceladas por caneta) → elementos
export function migrarRegioes(regioes, apagar) {
  return (regioes ?? []).map((r, k) => ({
    nome: `Região ${k + 1}`, formas: (r.mais ?? []).map((c) => ({ c })), menos: (r.menos ?? []).map((c) => ({ c })),
    estilo: r.caneta === apagar ? { tipo: 'apagar' } : { tipo: 'estilo', caneta: r.caneta },
  }));
}

// formas guardadas em 0..1 da foto inteira → 0..1 do recorte
export function recortarElementos(elementos, { u0, v0, u1, v1 }) {
  const su = u1 - u0, sv = v1 - v0, p = ([u, v]) => [(u - u0) / su, (v - v0) / sv];
  const conv = (fs) => (fs ?? []).map((f) => (f.c ? { c: [...p(f.c), f.c[2] / su] } : f.p ? { p: f.p.map(p) } : f.w ? { w: [...p(f.w), f.w[2]] } : f));
  return (elementos ?? []).map((e) => ({ ...e, formas: conv(e.formas), menos: conv(e.menos) }));
}
