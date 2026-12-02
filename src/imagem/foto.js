// Fotos na oficina Imagem: preparo (níveis, brilho, contraste, gama, detalhe local, nitidez, suavização que guarda
// borda, fundo apagado) e o modo "foto em gravura": contornos por Canny (claridade e cor) + tom em níveis (chapados ou em
// degradê), cada nível somando uma direção de hachura. Elementos separados pela pessoa ganham caneta, tipo, ângulo e espaço
// de hachura próprios; a cor automática põe hachura leve na caneta de matiz mais perto onde a foto é colorida.
// Puro (sem DOM). Coordenadas em mm da imagem, y para baixo.
import { caminhos, compr, fundirManchas, hachurar, tirarDegraus } from './raster.js';
import { gauss, dilatar, alisarMm, carimbar, APAGAR } from './traco.js';
import { mapaElementos } from './selecao.js';
import { lab as labHex, hexRgb } from './cor.js';

export { APAGAR };
export const PADRAO_FOTO = {
  brilho: 0, contraste: 0, suavizar: 0.3, realce: 0.4, // brilho/contraste em -1..1; suavizar em mm; realce: quanto a cor clareia o tom
  gama: 1, local: 0, nitidez: 0, saturacao: 1, inverter: false, degrade: 0, // gama dos meios-tons; detalhe local e nitidez 0..1; saturação 0..2; degradê 0..1 (0 = níveis chapados)
  corAuto: false, canetasCor: [], corMin: 12, // cor automática: canetas de cor (além da principal) e croma mínimo (ΔE) para ganhar cor
  linhas: true, detalhe: 0.35, forte: 0.25, cor: 1, linhaMin: 3, // bordas (Canny): sigma em mm, força da borda forte (claridade/mm; a fraca é metade), peso da cor; traço mínimo em mm
  auto: true, papel: 0.4, // níveis automáticos: fração da foto que fica papel; o resto se divide em 3 níveis
  niveis: [25, 45, 65], mancha: 6, espaco: 1.4, folga: 0.5, // níveis manuais: claridade (0–100) abaixo da qual cada nível entra; mancha mínima em mm²; espaço da hachura e folga branca em volta do contorno, em mm
  caneta: 'preta',
};

const LIN = Float32Array.from({ length: 256 }, (_, v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const fL = (Y) => (Y > 0.008856 ? Math.cbrt(Y) : 7.787 * Y + 16 / 116);

// claridade 0..1 (0 = preto, 1 = papel) pronta para converter: níveis automáticos, brilho, contraste, suavização, fundo apagado
// com rgb = true devolve também `dados` (RGBA) suavizado do mesmo jeito e com o fundo apagado em branco, para o modo colorido
// elementos com estilo apagar (ou o mapa já pronto) viram papel
export function preparar({ largura: w, altura: h, dados }, o, pxmm, elementos = [], rgb = false, mapa = null) {
  const n = w * h, V = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = dados[4 * i + 3] / 255, f = 255 * (1 - a), px = (k) => LIN[Math.round(dados[4 * i + k] * a + f)];
    const r = px(0), g = px(1), b = px(2), fy = fL(0.2126 * r + 0.7152 * g + 0.0722 * b);
    const fx = fL((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505), fz = fL((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089);
    V[i] = (116 * fy - 16) / 100;
    A[i] = ((500 * (fx - fy)) / 100) * (o.saturacao ?? 1); B[i] = ((200 * (fy - fz)) / 100) * (o.saturacao ?? 1); // eixos de cor, para achar borda entre cores de mesma claridade
    V[i] += o.realce * Math.hypot(A[i], B[i]); // cor saturada parece mais clara que cinza de mesma claridade (Helmholtz–Kohlrausch)
  }
  const am = Float32Array.from({ length: Math.min(n, 40000) }, (_, k) => V[Math.floor((k * n) / Math.min(n, 40000))]).sort();
  const lo = am[Math.floor(am.length * 0.01)], hi = am[Math.floor(am.length * 0.99)], g = 2 ** -o.brilho * (o.gama ?? 1), k = 3 ** o.contraste;
  for (let i = 0; i < n; i++) {
    let v = Math.min(1, Math.max(0, (V[i] - lo) / Math.max(1e-3, hi - lo))) ** g;
    if (o.inverter) v = 1 - v;
    V[i] = Math.min(1, Math.max(0, 0.5 + (v - 0.5) * k));
  }
  if (o.local > 0) { // detalhe local: afasta cada pixel da média em volta (~8 mm), puxa detalhe na sombra e na luz
    const M = gauss(V, w, h, 8 * pxmm);
    for (let i = 0; i < n; i++) V[i] = Math.min(1, Math.max(0, V[i] + o.local * 1.5 * (V[i] - M[i])));
  }
  if (o.nitidez > 0) { // nitidez: máscara de desfoque fina (~0,3 mm)
    const M = gauss(V, w, h, Math.max(0.6, 0.3 * pxmm));
    for (let i = 0; i < n; i++) V[i] = Math.min(1, Math.max(0, V[i] + o.nitidez * 2 * (V[i] - M[i])));
  }
  const canais = rgb ? [0, 1, 2].map((c) => Float32Array.from({ length: n }, (_, i) => dados[4 * i + c])) : [];
  const S = bilateral(V, w, h, Math.round(o.suavizar * pxmm), 0.08, canais);
  const apagado = bordasLisas(V, w, h);
  for (let i = 0; i < n; i++) if (apagado[i]) S[i] = 1;
  if (elementos.some(ehApagar)) {
    mapa ??= mapaElementos(elementos, { largura: w, altura: h, dados });
    for (let i = 0; i < n; i++) if (mapa[i] >= 0 && ehApagar(elementos[mapa[i]])) { apagado[i] = 1; S[i] = 1; }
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

export const ehApagar = (e) => e?.estilo?.tipo === 'apagar' || e?.caneta === APAGAR;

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

const ANGULOS = [45, 135, 90, 0], SOBE = [0, 90, -45]; // nível k: ângulo base + SOBE[k] (elemento com ângulo próprio)
const passa = (x) => Math.min(1, Math.max(0, x));

// img a op.pxmm; op = { pxmm, gravura: PADRAO_FOTO parcial, elementos, canetas }; devolve camadas em mm da imagem
export function converterGravura(img, op, canetas, progresso = () => {}) {
  const o = { ...PADRAO_FOTO, ...op.gravura }, P = op.pxmm, { largura: w, altura: h } = img, n = w * h;
  const base = canetas[o.caneta] ? o.caneta : Object.keys(canetas)[0];
  const els = op.elementos ?? [], mapa = mapaElementos(els, img);
  const { V, A, B, apagado } = preparar(img, o, P, els, false, mapa);
  // estilo de cada pixel: -1 = o da foto; k = o do elemento k (apagar já virou papel)
  const estilos = els.map((e) => (e.estilo?.tipo === 'estilo' ? { ...e.estilo, caneta: canetas[e.estilo.caneta] ? e.estilo.caneta : base } : null));
  for (let i = 0; i < n; i++) { const k = mapa[i]; if (k >= 0 && estilos[k]?.clarear) V[i] = passa(V[i] + estilos[k].clarear * 0.3); }
  progresso(0.3);
  const rot = niveisDeTom(V, w, h, o, P, apagado), T = o.degrade > 0 ? gauss(V, w, h, 0.5 * P) : null;
  const lim = T ? (o.auto ? limiaresAuto(V, apagado, o.papel) : [...o.niveis]).sort((a, b) => b - a) : null;
  progresso(0.45);
  const camadas = {}, por = (id, k, t) => { if (t.length >= 2) (camadas[id + '|' + k] ??= []).push(t); };
  const linhas = o.linhas ? contornos(V, A, B, w, h, o, P, apagado) : [];
  // cada contorno vai para a caneta do elemento onde está (cortado na borda); elemento sem contorno não ganha linha
  const qual = ([x, y]) => mapa[Math.min(h - 1, Math.max(0, Math.floor(y * P))) * w + Math.min(w - 1, Math.max(0, Math.floor(x * P)))];
  const livre = new Uint8Array(n);
  for (const t of linhas) {
    let ini = 0;
    for (let q = 1; q <= t.length; q++) {
      if (q < t.length && qual(t[q]) === qual(t[ini])) continue;
      const pedaco = t.slice(Math.max(0, ini - 1), q), e = estilos[qual(t[ini])];
      if (!(e && e.contorno === false)) {
        const k = e ? e.canetaContorno || e.caneta : base;
        por('linhas', k, pedaco);
        if (o.folga > 0) carimbar(livre, w, h, P, pedaco, canetas[k].espessura + 2 * o.folga); // a hachura não encosta no contorno
      }
      ini = q;
    }
  }
  progresso(0.6);
  // tom: por grupo (foto, cada elemento com estilo) e por nível
  const grupos = [{ k: -1, caneta: base, tipo: 'paralela', angulo: null, espaco: o.espaco }, ...estilos.map((e, k) => e && { k, caneta: e.caneta, tipo: e.hachura || 'paralela', angulo: e.angulo ?? null, espaco: e.espaco || o.espaco })].filter(Boolean);
  for (const g of grupos) {
    const esp = canetas[g.caneta].espessura, dmax = Math.min(0.95, esp / g.espaco);
    for (let nv = 1; nv <= 3; nv++) {
      const D = new Float32Array(n);
      let algum = false;
      for (let i = 0; i < n; i++) {
        if (mapa[i] !== g.k || livre[i] || apagado[i]) continue;
        const d = T ? passa((lim[nv - 1] - T[i] * 100) / (o.degrade * 25) + 0.5) : +(rot[i] >= nv); // degradê: a camada entra aos poucos
        if (d > 0) { D[i] = d * dmax; algum = true; }
      }
      if (!algum) continue;
      const angulo = g.angulo == null ? ANGULOS[nv - 1] : g.angulo + SOBE[nv - 1];
      for (const t of hachurar(D, w, h, P, { angulo, esp, dmax, tipo: g.tipo })) if (compr(t) >= 1.5) por('tom', g.caneta, t); // pedacinho na borda do nível é sujeira
    }
  }
  progresso(0.8);
  if (o.corAuto) corPorMatiz(A, B, mapa, estilos, apagado, w, h, P, o, base, canetas, (k, t) => por('cor', k, t));
  progresso(1);
  const claro = (k) => labHex(hexRgb(canetas[k].cor))[0], ordemTipo = { cor: 0, tom: 1, linhas: 2 };
  const lista = Object.entries(camadas).map(([chave, tracos]) => { const [tipo, caneta] = chave.split('|'); return { id: caneta === base ? tipo : `${tipo}-${caneta}`, tipo, caneta, personagem: null, ordem: 'otimizada', tracos }; });
  lista.sort((a, b) => claro(b.caneta) - claro(a.caneta) || ordemTipo[a.tipo] - ordemTipo[b.tipo]); // claras primeiro; na mesma caneta, contorno por último
  return { camadas: lista.map(({ tipo, ...c }) => c), grupos: [], avisos: [], largura: w / P, altura: h / P };
}

// cor automática: croma acima de corMin ganha hachura leve na caneta de cor com matiz mais perto (só onde a foto não tem
// estilo próprio); cinza fica só na caneta principal. Matiz a mais de ~70° de todas as canetas fica sem cor.
function corPorMatiz(A, B, mapa, estilos, apagado, w, h, P, o, base, canetas, por) {
  const ks = (o.canetasCor ?? []).filter((k) => canetas[k] && k !== base);
  if (!ks.length) return;
  const matiz = ks.map((k) => { const [, a, b] = labHex(hexRgb(canetas[k].cor)); return Math.atan2(b, a); });
  const rot = new Uint8Array(w * h), C = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (apagado[i] || (mapa[i] >= 0 && estilos[mapa[i]])) continue;
    const a = A[i] * 100, b = B[i] * 100; C[i] = Math.hypot(a, b);
    if (C[i] < o.corMin) continue;
    const hh = Math.atan2(b, a); let m = 0, dm = 9;
    matiz.forEach((t, k) => { const d = Math.abs(Math.atan2(Math.sin(hh - t), Math.cos(hh - t))); if (d < dm) { dm = d; m = k; } });
    if (dm < 1.2) rot[i] = m + 1;
  }
  fundirManchas(rot, w, h, Math.round(o.mancha * P * P));
  ks.forEach((k, j) => {
    const esp = canetas[k].espessura, dmax = Math.min(0.95, esp / Math.max(0.6, o.espaco * 0.75));
    const D = Float32Array.from(rot, (r, i) => (r === j + 1 ? dmax * Math.min(1, 0.35 + (C[i] - o.corMin) / 40) : 0));
    if (D.some((d) => d)) for (const t of hachurar(D, w, h, P, { angulo: [0, 60, 120, 30][j % 4], esp, dmax, tipo: 'paralela' })) if (compr(t) >= 1.5) por(k, t);
  });
}
