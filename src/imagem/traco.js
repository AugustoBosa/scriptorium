// Modo traço da oficina Imagem: desenho a tinta (linha sobre papel) → traços na linha central da tinta,
// com os riscos claros do original como hachura e os olhos refeitos. Cor de cada traço: a caneta mais parecida
// com a tinta, ou a da região pintada pela pessoa. Puro (sem DOM). Coordenadas em mm, y para baixo.
import { afinar, caminhos, alisar, simplificar, compr, tirarDegraus } from './raster.js';
import { mapaElementos, migrarRegioes } from './selecao.js';
import { lab, dE, hexRgb } from './cor.js';

export const APAGAR = '_apagar'; // "caneta" de região que vira papel (some o que estiver dentro)
export const PADRAO_TRACO = {
  forte: 0.28, fraco: 0.31, // cinza (0 = preto, 1 = papel): mais escuro que forte sempre entra; até fraco, se encosta numa forte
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
export function dilatar(M, w, h, r, losango = false) {
  if (r <= 0) return M.slice();
  const O = new Uint8Array(M.length), d = disco(r, losango);
  for (let i = 0; i < M.length; i++) {
    if (!M[i]) continue;
    const x = i % w, y = (i - x) / w;
    for (const [dx, dy] of d) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h) O[yy * w + xx] = 1; }
  }
  return O;
}
const nao = (M) => M.map((v) => 1 - v);
const erodir = (M, w, h, r) => nao(dilatar(nao(M), w, h, r));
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

  let tinta = histerese(Cb, w, h, o.forte, o.fraco);
  tinta = fechar(tinta, w, h, Math.floor((o.emenda * P) / 2));
  tirarPequenos(tinta, w, h, Math.round((0.5 * P) ** 2));
  taparFuros(tinta, w, h, Math.round((0.4 * P) ** 2));
  progresso(0.25);

  const mm = ([x, y]) => [(x + 0.5) / P, (y + 0.5) / P];
  const esq = tirarDegraus(afinar(tinta, w, h), w, h);
  const tracos = caminhos(esq, w, h).filter((c) => c.length >= o.minimo * P).map((c) => alisarMm(c.map(mm), o.alisa));
  const tipos = tracos.map(() => 'linha');
  progresso(0.5);
  const espMax = Math.max(...chaves.map((k) => canetas[k].espessura));
  if (o.olhos) for (const t of olhos(tinta, w, h, P, o, espMax)) { tracos.push(t); tipos.push('olho'); }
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
      tracos.push(t); tipos.push('hachura'); carimbar(ocupado, w, h, P, t, larg);
    }
  }
  progresso(0.9);

  // cor: região pintada manda; fora dela, a caneta do tipo (hachura, olhos) ou a mais parecida com a tinta sob o traço
  const labs = chaves.map((k) => lab(hexRgb(canetas[k].cor)));
  const corDaTinta = (t) => {
    if (o.caneta !== 'auto' && canetas[o.caneta]) return o.caneta;
    let r = 0, g = 0, b = 0, k = 0;
    for (const [x, y] of reamostrar(t, 0.25)) { const i = Math.min(h - 1, Math.floor(y * P)) * w + Math.min(w - 1, Math.floor(x * P)); r += dados[4 * i]; g += dados[4 * i + 1]; b += dados[4 * i + 2]; k++; }
    const l = lab([r / k, g / k, b / k]);
    let m = 0; labs.forEach((c, j) => { if (dE(l, c) < dE(l, labs[m])) m = j; });
    return chaves[m];
  };
  const corPara = (t, tipo) => { const k = { olho: o.canetaOlhos, hachura: o.canetaHachura }[tipo]; return k && canetas[k] ? k : corDaTinta(t); };
  // elemento: apagar some com o traço; com caneta, o traço vai nela; o resto segue a regra acima
  const els = op.elementos ?? migrarRegioes(op.regioes, APAGAR), mapa = mapaElementos(els, img);
  const canetaEl = els.map((e) => (e.estilo?.tipo === 'apagar' || e.caneta === APAGAR ? APAGAR : canetas[e.estilo?.caneta] ? e.estilo.caneta : null));
  const regioes = canetaEl.some((k) => k) ? canetaEl : [], porCaneta = {};
  const qual = ([x, y]) => { const k = mapa[Math.min(h - 1, Math.max(0, Math.floor(y * P))) * w + Math.min(w - 1, Math.max(0, Math.floor(x * P)))]; return k >= 0 && canetaEl[k] ? k : -1; };
  const por = (k, t) => { if (k !== APAGAR) (porCaneta[k] ??= []).push(t); };
  tracos.forEach((t, it) => {
    if (!regioes.length) { por(corPara(t, tipos[it]), t); return; }
    const pts = reamostrar(t, 0.25), rs = pts.map(qual); // corta o traço na borda da região (repete o ponto da borda)
    let ini = 0;
    for (let k = 1; k <= pts.length; k++) {
      if (k < pts.length && rs[k] === rs[ini]) continue;
      const pedaco = simplificar(pts.slice(Math.max(0, ini - 1), k), 0.05);
      if (pedaco.length >= 2 && compr(pedaco) > 0) por(rs[ini] >= 0 ? canetaEl[rs[ini]] : corPara(pedaco, tipos[it]), pedaco);
      ini = k;
    }
  });
  progresso(1);
  const claro = (k) => lab(hexRgb(canetas[k].cor))[0];
  const camadas = Object.keys(porCaneta).sort((a, b) => claro(b) - claro(a)) // claras primeiro
    .map((k) => ({ id: k, caneta: k, personagem: null, ordem: 'otimizada', tracos: porCaneta[k] }));
  return { camadas, grupos: [], avisos: [], largura: w / P, altura: h / P };
}
