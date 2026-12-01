// Fotos na oficina Imagem: preparo (níveis, brilho, contraste, suavização que guarda borda, fundo apagado) e o modo
// "foto em gravura": contornos por Canny (claridade e cor) + tom em níveis chapados, cada nível somando uma direção de
// hachura (como numa gravura). Uma caneta. Puro (sem DOM). Coordenadas em mm da imagem, y para baixo.
import { caminhos, compr, fundirManchas, hachurar, tirarDegraus } from './raster.js';
import { gauss, dilatar, alisarMm, regiaoDe, carimbar, APAGAR } from './traco.js';

export { APAGAR };
export const PADRAO_FOTO = {
  brilho: 0, contraste: 0, suavizar: 0.3, realce: 0.4, // brilho/contraste em -1..1; suavizar em mm; realce: quanto a cor clareia o tom
  linhas: true, detalhe: 0.35, forte: 0.25, cor: 1, linhaMin: 3, // bordas (Canny): sigma em mm, força da borda forte (claridade/mm; a fraca é metade), peso da cor; traço mínimo em mm
  auto: true, papel: 0.4, // níveis automáticos: fração da foto que fica papel; o resto se divide em 3 níveis
  niveis: [25, 45, 65], mancha: 6, espaco: 1.4, folga: 0.5, // níveis manuais: claridade (0–100) abaixo da qual cada nível entra; mancha mínima em mm²; espaço da hachura e folga branca em volta do contorno, em mm
  caneta: 'preta',
};

const LIN = Float32Array.from({ length: 256 }, (_, v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const fL = (Y) => (Y > 0.008856 ? Math.cbrt(Y) : 7.787 * Y + 16 / 116);

// claridade 0..1 (0 = preto, 1 = papel) pronta para converter: níveis automáticos, brilho, contraste, suavização, fundo apagado
// com rgb = true devolve também `dados` (RGBA) suavizado do mesmo jeito e com o fundo apagado em branco, para o modo colorido
export function preparar({ largura: w, altura: h, dados }, o, pxmm, regioes = [], rgb = false) {
  const n = w * h, V = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = dados[4 * i + 3] / 255, f = 255 * (1 - a), px = (k) => LIN[Math.round(dados[4 * i + k] * a + f)];
    const r = px(0), g = px(1), b = px(2), fy = fL(0.2126 * r + 0.7152 * g + 0.0722 * b);
    const fx = fL((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505), fz = fL((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089);
    V[i] = (116 * fy - 16) / 100;
    A[i] = (500 * (fx - fy)) / 100; B[i] = (200 * (fy - fz)) / 100; // eixos de cor, para achar borda entre cores de mesma claridade
    V[i] += o.realce * Math.hypot(A[i], B[i]); // cor saturada parece mais clara que cinza de mesma claridade (Helmholtz–Kohlrausch)
  }
  const am = Float32Array.from({ length: Math.min(n, 40000) }, (_, k) => V[Math.floor((k * n) / Math.min(n, 40000))]).sort();
  const lo = am[Math.floor(am.length * 0.01)], hi = am[Math.floor(am.length * 0.99)], g = 2 ** -o.brilho, k = 3 ** o.contraste;
  for (let i = 0; i < n; i++) {
    const v = Math.min(1, Math.max(0, (V[i] - lo) / Math.max(1e-3, hi - lo))) ** g;
    V[i] = Math.min(1, Math.max(0, 0.5 + (v - 0.5) * k));
  }
  const canais = rgb ? [0, 1, 2].map((c) => Float32Array.from({ length: n }, (_, i) => dados[4 * i + c])) : [];
  const S = bilateral(V, w, h, Math.round(o.suavizar * pxmm), 0.08, canais);
  const apagado = bordasLisas(V, w, h), ap = regioes.filter((r) => r.caneta === APAGAR);
  for (let i = 0; i < n; i++) if (apagado[i]) S[i] = 1;
  if (ap.length) {
    const qual = regiaoDe(ap, w / pxmm, h / pxmm);
    for (let i = 0; i < n; i++) if (qual([((i % w) + 0.5) / pxmm, (Math.floor(i / w) + 0.5) / pxmm]) >= 0) { apagado[i] = 1; S[i] = 1; }
  }
  let saida = null;
  if (rgb) { // modo colorido: a cor suavizada com a claridade preparada e clareada, para o grosso da foto virar papel ou hachura leve
    const alvo = 1 - o.papel; // claridade que separa os `papel` mais claros
    const qp = (() => { const am = []; for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 40000))) if (!apagado[i]) am.push(S[i]); am.sort((a, b) => a - b); return am[Math.floor(alvo * (am.length - 1))] ?? 1; })();
    saida = new Uint8ClampedArray(4 * n);
    for (let i = 0; i < n; i++) {
      saida[4 * i + 3] = 255;
      if (apagado[i]) { saida[4 * i] = saida[4 * i + 1] = saida[4 * i + 2] = 255; continue; }
      const v = S[i] <= qp ? (S[i] * 0.8) / Math.max(0.05, qp) : 0.8 + ((S[i] - qp) * 0.2) / Math.max(0.05, 1 - qp);
      const r = canais[0][i], g = canais[1][i], b = canais[2][i], l0 = Math.max(1, 0.2126 * r + 0.7152 * g + 0.0722 * b);
      const Y = ((Math.min(1, v) * 100 + 16) / 116) ** 3, k = (255 * (Y <= 0.0031308 ? 12.92 * Y : 1.055 * Y ** (1 / 2.4) - 0.055)) / l0; // mesma cor, outra claridade (em gama sRGB, como o l0)
      saida[4 * i] = r * k; saida[4 * i + 1] = g * k; saida[4 * i + 2] = b * k;
    }
  }
  return { V: S, A, B, apagado, dados: saida };
}

// faixas lisas nas bordas (tarja preta ou branca de foto de celular): linhas/colunas inteiras sem variação e da mesma cor
// que a primeira, até 35 % do lado
function bordasLisas(V, w, h) {
  const M = new Uint8Array(w * h);
  const media = (get, n) => { let s = 0, q = 0; for (let k = 0; k < n; k++) { const v = get(k); s += v; q += v * v; } const m = s / n; return q / n - m * m < 0.0004 && (m < 0.06 || m > 0.97) ? m : -1; };
  const bruta = (get, n) => { let s = 0; for (let k = 0; k < n; k++) s += get(k); return s / n; };
  const faixa = (total, get, getBruta) => { // quantas linhas a partir da borda formam a tarja; tem de acabar de repente
    const m0 = get(0); let k = 0;
    if (m0 < 0) return 0;
    while (k < total && Math.abs(get(k) - m0) < 0.015 && get(k) >= 0) k++;
    return k <= 0.35 * total && k < total && Math.abs(getBruta(Math.min(total - 1, k + 1)) - m0) > 0.08 ? k : 0; // degradê e vinheta não são tarja
  };
  const lin = (y) => media((x) => V[y * w + x], w), col = (x) => media((y) => V[y * w + x], h);
  const linB = (y) => bruta((x) => V[y * w + x], w), colB = (x) => bruta((y) => V[y * w + x], h);
  const t = faixa(h, lin, linB), b = faixa(h, (k) => lin(h - 1 - k), (k) => linB(h - 1 - k)), l = faixa(w, col, colB), r = faixa(w, (k) => col(w - 1 - k), (k) => colB(w - 1 - k));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (y < t || y >= h - b || x < l || x >= w - r) M[y * w + x] = 1;
  return M;
}

// filtro bilateral: média dos vizinhos parecidos em claridade (tira grão e textura, guarda a borda)
// os `extras` (canais de cor) são suavizados com os mesmos pesos, no lugar
function bilateral(V, w, h, r, sr, extras = []) {
  if (r <= 0) return V.slice();
  const E = extras.map((X) => X.slice());
  const O = new Float32Array(V.length), ss = r / 1.5, pesoS = [];
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r) pesoS.push([dx, dy, Math.exp(-(dx * dx + dy * dy) / (2 * ss * ss))]);
  const k = -1 / (2 * sr * sr);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = V[y * w + x];
    let s = 0, p = 0; const se = E.map(() => 0);
    for (const [dx, dy, ws] of pesoS) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const v = V[yy * w + xx], wt = ws * Math.exp(k * (v - c) * (v - c));
      s += wt * v; p += wt;
      for (let e = 0; e < E.length; e++) se[e] += wt * E[e][yy * w + xx];
    }
    O[y * w + x] = s / p;
    for (let e = 0; e < E.length; e++) extras[e][y * w + x] = se[e] / p;
  }
  return O;
}

// níveis de tom: 0 = papel, 1..n = cada vez mais escuro; manchas pequenas entram na vizinha
export function limiaresAuto(V, apagado, papel) { // quantis: `papel` da foto fica branco, o resto em 3 níveis (40 %, 35 %, 25 % do escuro)
  const am = []; for (let i = 0; i < V.length; i += Math.max(1, Math.floor(V.length / 40000))) if (!apagado[i]) am.push(V[i]);
  am.sort((a, b) => a - b);
  const q = (f) => am[Math.min(am.length - 1, Math.floor(f * am.length))] ?? 1, e = 1 - papel;
  return [q(e), q(e * 0.6), q(e * 0.25)].map((v) => Math.min(92, v * 100));
}
export function niveisDeTom(V, w, h, o, pxmm, apagado = new Uint8Array(V.length)) {
  const T = gauss(V, w, h, 0.5 * pxmm), lim = (o.auto ? limiaresAuto(V, apagado, o.papel) : [...o.niveis]).sort((a, b) => b - a), rot = new Uint8Array(V.length);
  for (let i = 0; i < V.length; i++) { let k = 0; for (const t of lim) if (T[i] * 100 < t) k++; rot[i] = k; }
  const r = o.mancha > 0 ? fundirManchas(rot, w, h, Math.round(o.mancha * pxmm * pxmm)) : rot;
  for (let i = 0; i < r.length; i++) if (apagado[i]) r[i] = 0; // o desfoque não pode levar tom para a área apagada
  return r;
}

// contornos: bordas de Canny (gradiente de claridade e de cor, supressão de não-máximos, histerese) → linha central
export function contornos(V, A, B, w, h, o, pxmm, apagado) {
  const n = w * h, s = o.detalhe * pxmm, ch = [gauss(V, w, h, s), ...(o.cor > 0 ? [gauss(A, w, h, s), gauss(B, w, h, s)] : [])];
  const mag = new Float32Array(n), dir = new Uint8Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    let m = 0, gx = 0, gy = 0;
    ch.forEach((G, k) => { // o canal de borda mais forte manda (como o Canny colorido)
      const p = k ? o.cor : 1, ax = (G[i + 1] - G[i - 1]) * p, ay = (G[i + w] - G[i - w]) * p, mm = ax * ax + ay * ay;
      if (mm > m) { m = mm; gx = ax; gy = ay; }
    });
    mag[i] = (Math.sqrt(m) / 2) * pxmm; // claridade por mm
    const a = ((Math.atan2(gy, gx) * 180) / Math.PI + 180) % 180;
    dir[i] = a < 22.5 || a >= 157.5 ? 0 : a < 67.5 ? 1 : a < 112.5 ? 2 : 3;
  }
  const OFF = [[1, 0], [1, 1], [0, 1], [-1, 1]], E = new Uint8Array(n), fraca = o.forte / 2;
  const perto = dilatar(apagado, w, h, Math.ceil(2 * s)); // a borda do fundo apagado não é desenho
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, m = mag[i];
    if (m < fraca || perto[i]) continue;
    const [dx, dy] = OFF[dir[i]];
    if (m >= mag[i + dy * w + dx] && m > mag[i - dy * w - dx]) E[i] = m >= o.forte ? 2 : 1;
  }
  const fila = [];
  for (let i = 0; i < n; i++) if (E[i] === 2) fila.push(i);
  while (fila.length) { // histerese: a borda fraca entra se encosta (8-viz.) numa forte
    const i = fila.pop(), x = i % w;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const j = i + dy * w + dx; if (x + dx >= 0 && x + dx < w && j >= 0 && j < n && E[j] === 1) { E[j] = 2; fila.push(j); } }
  }
  const M = E.map((v) => +(v === 2));
  if (o.soMascara) return M;
  const mmp = ([x, y]) => [(x + 0.5) / pxmm, (y + 0.5) / pxmm];
  return caminhos(tirarDegraus(M, w, h), w, h).filter((c) => c.length >= o.linhaMin * pxmm).map((c) => alisarMm(c.map(mmp), 0.4));
}

const ANGULOS = [45, 135, 90, 0];
// img a op.pxmm; op = { pxmm, foto: PADRAO_FOTO parcial, regioes }; devolve camadas em mm da imagem
export function converterGravura(img, op, canetas, progresso = () => {}) {
  const o = { ...PADRAO_FOTO, ...op.gravura }, P = op.pxmm, { largura: w, altura: h } = img;
  const caneta = canetas[o.caneta] ? o.caneta : Object.keys(canetas)[0], esp = canetas[caneta].espessura;
  const { V, A, B, apagado } = preparar(img, o, P, op.regioes ?? []);
  progresso(0.3);
  const rot = niveisDeTom(V, w, h, o, P, apagado), tom = [];
  progresso(0.45);
  const linhas = o.linhas ? contornos(V, A, B, w, h, o, P, apagado) : [];
  progresso(0.6);
  // folga: a hachura não encosta no contorno, para a linha aparecer dentro da área escura (como numa gravura)
  const livre = new Uint8Array(w * h);
  if (o.folga > 0) for (const t of linhas) carimbar(livre, w, h, P, t, esp + 2 * o.folga);
  for (let k = 1; k <= 3; k++) {
    const D = Float32Array.from(rot, (v, i) => (v >= k && !livre[i] ? 1 : 0)), dmax = Math.min(0.95, esp / o.espaco);
    if (D.some((d) => d)) tom.push(...hachurar(D.map((d) => d * dmax), w, h, P, { angulo: ANGULOS[(k - 1) % 4], esp, dmax, tipo: 'paralela' }).filter((t) => compr(t) >= 1.5)); // pedacinho na borda do nível é sujeira
  }
  progresso(1);
  const camadas = [{ id: 'tom', caneta, personagem: null, ordem: 'otimizada', tracos: tom }, { id: 'linhas', caneta, personagem: null, ordem: 'otimizada', tracos: linhas }].filter((c) => c.tracos.length);
  return { camadas, grupos: [], avisos: [], largura: w / P, altura: h / P };
}
