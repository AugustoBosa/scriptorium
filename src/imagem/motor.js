// Oficina Imagem: imagem (RGBA) → traços de caneta. Cores chapadas e sombra viram hachura de uma ou mais canetas
// (mistura óptica, ver cor.js); bordas viram contorno, que pode ser engrossado com passadas paralelas.
// Puro (sem DOM): roda no Web Worker e nos testes. Coordenadas de saída em mm no papel, y para baixo.
import { rng } from '../rng.js';
import { VAO, deslocar } from '../geo.js';
import { labDeLinear, linear, deLinear, rgbHex, hexRgb, paletaAtingivel, escolher, corDaMistura } from './cor.js';
import { caixa, afinar, caminhos, alisar, simplificar, compr } from './raster.js';
import { converterTraco } from './traco.js';

export const TIPOS_HACHURA = ['paralela', 'cruzada', 'ondulada', 'pontilhado', 'serpentina'];
export const PADRAO = {
  pxmm: 4, x: 0, y: 0, K: 6, foto: false, fundo: true, mancha: 4, canetas: ['preta', 'vermelha', 'sepia', 'azul'], maxMistura: 2, cobMax: 0.6,
  tipo: 'paralela', angulo: 45, sombrear: true,
  contorno: { ligado: true, caneta: 'preta', regioes: true, linhas: true, bordas: false, limiar: 45, sensib: 20, passadas: 1, folga: 0.4, minimo: 3 },
};

const LUT = Float32Array.from({ length: 256 }, (_, v) => linear([v, 0, 0])[0]);

// ---- raster ----
function paraLab({ largura: w, altura: h, dados }) {
  const n = w * h, L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n), RGB = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = dados[4 * i + 3] / 255, fundo = 255 * (1 - a); // transparente = papel
    const r = LUT[Math.round(dados[4 * i] * a + fundo)], g = LUT[Math.round(dados[4 * i + 1] * a + fundo)], b = LUT[Math.round(dados[4 * i + 2] * a + fundo)];
    RGB[3 * i] = r; RGB[3 * i + 1] = g; RGB[3 * i + 2] = b;
    [L[i], A[i], B[i]] = labDeLinear([r, g, b]);
  }
  return { L, A, B, RGB };
}

// média 3×3 (foto: tira granulação antes de agrupar)
function borrar(X, w, h) {
  const o = new Float32Array(X.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < w && yy < h) { s += X[yy * w + xx]; n++; }
    }
    o[y * w + x] = s / n;
  }
  return o;
}

// k-means em Lab (k-means++ com semente fixa: mesma imagem, mesmo resultado)
function agrupar({ L, A, B }, K, semente = 1) {
  const n = L.length, passo = Math.max(1, Math.floor(n / 30000)), am = [];
  for (let i = 0; i < n; i += passo) am.push(i);
  const r = rng(semente), d2 = (i, c) => (L[i] - c[0]) ** 2 + (A[i] - c[1]) ** 2 + (B[i] - c[2]) ** 2;
  const C = [[L[am[0]], A[am[0]], B[am[0]]]];
  const dist = new Float64Array(am.length).fill(Infinity);
  while (C.length < K) {
    let tot = 0;
    am.forEach((i, k) => { dist[k] = Math.min(dist[k], d2(i, C[C.length - 1])); tot += dist[k]; });
    if (!(tot > 0)) break; // menos cores que K
    let alvo = r() * tot, k = 0;
    while (k < am.length - 1 && (alvo -= dist[k]) > 0) k++;
    C.push([L[am[k]], A[am[k]], B[am[k]]]);
  }
  const perto = (i) => { let m = 0, dm = Infinity; C.forEach((c, k) => { const d = d2(i, c); if (d < dm) { dm = d; m = k; } }); return m; };
  for (let it = 0; it < 12; it++) {
    const S = C.map(() => [0, 0, 0, 0]);
    for (const i of am) { const s = S[perto(i)]; s[0] += L[i]; s[1] += A[i]; s[2] += B[i]; s[3]++; }
    S.forEach((s, k) => { if (s[3]) C[k] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
  }
  const rot = new Uint8Array(n);
  for (let i = 0; i < n; i++) rot[i] = perto(i);
  return { rot, K: C.length };
}

// moda 3×3: some com pixels soltos de outra cor
function moda(rot, w, h, K) {
  const o = new Uint8Array(rot.length), cont = new Uint16Array(K);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    cont.fill(0);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < w && yy < h) cont[rot[yy * w + xx]]++;
    }
    let m = rot[y * w + x];
    for (let k = 0; k < K; k++) if (cont[k] > cont[m]) m = k;
    o[y * w + x] = m;
  }
  return o;
}

// manchas menores que `min` pixels (4-conexas) passam para a cor vizinha mais comum: limpa textura e granulação
function fundirManchas(rot, w, h, min) {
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

// ---- contorno ----
function mascaraContorno(rot, L, w, h, pxmm, c) {
  const n = w * h, M = new Uint8Array(n);
  if (c.regioes) for (let i = 0; i < n; i++) {
    const x = i % w;
    if ((x < w - 1 && rot[i] !== rot[i + 1]) || (i + w < n && rot[i] !== rot[i + w])) M[i] = 1;
  }
  if (c.linhas) { // tinta escura fina: o escuro menos a massa (o que sobrevive a uma erosão de ~1 mm)
    const esc = new Uint8Array(n);
    for (let i = 0; i < n; i++) esc[i] = L[i] < c.limiar ? 1 : 0;
    const r = Math.max(1, Math.round(0.5 * pxmm)), massa = caixa(caixa(esc, w, h, r, true), w, h, r + 1);
    for (let i = 0; i < n; i++) if (esc[i] && !massa[i]) M[i] = 1;
  }
  if (c.bordas) { // foto: gradiente de Sobel no L
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x, l = (dx, dy) => L[i + dy * w + dx];
      const gx = l(1, -1) + 2 * l(1, 0) + l(1, 1) - l(-1, -1) - 2 * l(-1, 0) - l(-1, 1);
      const gy = l(-1, 1) + 2 * l(0, 1) + l(1, 1) - l(-1, -1) - 2 * l(0, -1) - l(1, -1);
      if (Math.hypot(gx, gy) / 4 > c.sensib) M[i] = 1;
    }
  }
  return M;
}

function contorno(rot, L, w, h, pxmm, c, esp) {
  const S = afinar(mascaraContorno(rot, L, w, h, pxmm, c), w, h);
  const mm = (p) => [(p[0] + 0.5) / pxmm, (p[1] + 0.5) / pxmm];
  const base = caminhos(S, w, h).map((t) => simplificar(alisar(t.map(mm), 0.4 * pxmm), 0.05)).filter((t) => compr(t) >= c.minimo);
  const n = Math.max(1, Math.round(c.passadas)), tracos = [];
  for (const t of base) for (let k = 0; k < n; k++) {
    const d = (k - (n - 1) / 2) * 0.7 * esp; // passadas encostadas: 70 % da largura da caneta entre elas
    tracos.push(d ? deslocar(t, d) : t);
  }
  return { S, tracos };
}

// ---- hachura ----
const inverso4 = (j) => ((j & 1) << 3) | ((j & 2) << 1) | ((j & 4) >> 1) | ((j & 8) >> 3); // 0,8,4,12,2…: linhas espalhadas

// D = cobertura desejada por pixel (0..dmax). Linhas a cada e0 = esp/dmax; a linha j só risca onde D/dmax passa do
// limiar dela, então a fração de linhas que sobra (e a cobertura) segue D. Devolve traços em mm da imagem.
function hachurar(D, w, h, pxmm, { angulo, esp, dmax, tipo }) {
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

// ---- tudo junto ----
// img = { largura, altura, dados: RGBA } já na resolução pxmm; canetas = estojo { chave: { nome, cor, espessura } }.
// progresso(f) recebe a fração feita (0..1) entre as etapas.
export function converter(img, opcoes, canetas, progresso = () => {}) {
  const op = { ...PADRAO, ...opcoes, contorno: { ...PADRAO.contorno, ...opcoes.contorno } };
  if (op.modo === 'traco') { // desenho a tinta: linha central (traco.js)
    const r = converterTraco(img, op, canetas, progresso);
    return { ...r, camadas: r.camadas.map((c) => ({ ...c, tracos: c.tracos.map((t) => t.map(([x, y]) => [x + op.x, y + op.y])) })) };
  }
  const { largura: w, altura: h } = img, n = w * h, pxmm = op.pxmm, avisos = [];
  const chaves = op.canetas.filter((k) => canetas[k]);
  if (!chaves.length) throw new Error('escolha ao menos uma caneta');
  let lab = paraLab(img);
  progresso(0.07);
  if (op.foto) lab = { ...lab, L: borrar(borrar(lab.L, w, h), w, h), A: borrar(lab.A, w, h), B: borrar(lab.B, w, h) };
  let { rot, K } = agrupar(lab, Math.max(1, Math.min(32, op.K | 0)));
  progresso(0.25);
  rot = moda(rot, w, h, K);
  if (op.foto) rot = moda(rot, w, h, K);
  if (op.mancha > 0) rot = fundirManchas(rot, w, h, Math.round(op.mancha * pxmm * pxmm));

  progresso(0.4);
  // cor média de cada grupo (do original) e a mistura de canetas que chega mais perto
  const soma = Array.from({ length: K }, () => [0, 0, 0, 0]);
  for (let i = 0; i < n; i++) { const s = soma[rot[i]]; s[0] += lab.RGB[3 * i]; s[1] += lab.RGB[3 * i + 1]; s[2] += lab.RGB[3 * i + 2]; s[3]++; }
  const medias = soma.map((s) => (s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : [1, 1, 1]));
  const paleta = paletaAtingivel(chaves, canetas, { max: op.maxMistura, cobMax: op.cobMax });
  const escolhas = escolher(medias.map(labDeLinear), paleta);
  if (op.fundo) { // a cor mais clara, se clara o bastante, é o papel: não leva hachura
    const Ls = medias.map((m, k) => (soma[k][3] ? labDeLinear(m)[0] : -1)), k = Ls.indexOf(Math.max(...Ls));
    if (Ls[k] > 70) escolhas[k] = { mistura: [], dE: 0 };
  }
  const grupos = escolhas.map((e, k) => ({
    original: rgbHex(deLinear(medias[k])), obtida: corDaMistura(e.mistura, canetas), mistura: e.mistura,
    dE: +e.dE.toFixed(1), area: soma[k][3] / n, L: labDeLinear(medias[k])[0],
  })).filter((g) => g.area > 0);
  for (const g of grupos) if (g.area > 0.02 && g.dE > 20) avisos.push(`a cor ${g.original} (${Math.round(g.area * 100)} % da imagem) fica longe das canetas (ΔE ${String(g.dE).replace(".", ",")}): falta uma caneta parecida`);

  // contorno e a folga que ele abre nas hachuras
  const cc = op.contorno, canetaC = canetas[cc.caneta] ? cc.caneta : chaves.at(-1), espC = canetas[canetaC].espessura;
  let tracosC = [], livre = null;
  if (cc.ligado) {
    const r = contorno(rot, lab.L, w, h, pxmm, cc, espC);
    tracosC = r.tracos;
    const larg = (Math.max(1, cc.passadas) - 1) * 0.7 * espC / 2 + espC / 2 + cc.folga;
    livre = caixa(r.S, w, h, Math.round(larg * pxmm));
  }

  progresso(0.75);
  // demanda de cobertura por caneta, com a sombra local (tom do pixel ÷ tom médio do grupo)
  const dmax = op.sombrear ? Math.min(0.95, op.cobMax * 1.5) : op.cobMax;
  const camadas = [];
  const usadas = chaves.filter((k) => grupos.some((g) => g.mistura.some((m) => m.caneta === k)));
  usadas.forEach((k, idx) => {
    const cob = new Float32Array(K);
    escolhas.forEach((e, g) => { cob[g] = e.mistura.find((m) => m.caneta === k)?.c ?? 0; });
    const Lg = medias.map((m) => labDeLinear(m)[0]);
    const D = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const g = rot[i];
      if (!cob[g] || livre?.[i]) continue;
      const s = op.sombrear && Lg[g] < 98 ? Math.min(2, Math.max(0, (100 - lab.L[i]) / (100 - Lg[g]))) : 1;
      D[i] = Math.min(dmax, cob[g] * s);
    }
    const esp = canetas[k].espessura, angulo = op.angulo + (idx * 180) / usadas.length;
    let tr;
    if (op.tipo === 'cruzada') { // cada direção com a cobertura que, cruzada, dá a pedida
      const D2 = D.map((d) => 1 - Math.sqrt(1 - d)), dm2 = 1 - Math.sqrt(1 - dmax);
      tr = [...hachurar(D2, w, h, pxmm, { angulo, esp, dmax: dm2, tipo: 'paralela' }), ...hachurar(D2, w, h, pxmm, { angulo: angulo + 90, esp, dmax: dm2, tipo: 'paralela' })];
    } else tr = hachurar(D, w, h, pxmm, { angulo, esp, dmax, tipo: op.tipo });
    if (tr.length > 3000) avisos.push(`caneta ${canetas[k].nome}: ${tr.length} traços; otimizar e plotar demoram (use serpentina ou menos cobertura)`);
    camadas.push({ id: k, caneta: k, personagem: null, ordem: 'otimizada', tracos: tr, claro: labDeLinear(linear(hexRgb(canetas[k].cor)))[0] });
    progresso(0.75 + (0.25 * (idx + 1)) / usadas.length);
  });
  camadas.sort((a, b) => b.claro - a.claro); // claras primeiro: a escura por cima esconde o erro de registro
  if (tracosC.length) camadas.push({ id: 'contorno', caneta: canetaC, personagem: null, ordem: 'otimizada', tracos: tracosC });
  const mover = (t) => t.map(([x, y]) => [x + op.x, y + op.y]);
  return {
    camadas: camadas.map(({ claro, ...c }) => ({ ...c, tracos: c.tracos.map(mover) })),
    grupos, avisos, largura: w / pxmm, altura: h / pxmm,
  };
}

// Amostra para a prévia dos controles: retângulo de 24×14 mm com a hachura pedida (cob = cobertura).
export function amostra({ tipo = 'paralela', angulo = 45, cob = 0.3, esp = 0.4 } = {}) {
  const pxmm = 4, w = 96, h = 56, D = new Float32Array(w * h).fill(cob);
  if (tipo !== 'cruzada') return hachurar(D, w, h, pxmm, { angulo, esp, dmax: cob, tipo });
  const c2 = 1 - Math.sqrt(1 - cob);
  return [0, 90].flatMap((a) => hachurar(D.fill(c2), w, h, pxmm, { angulo: angulo + a, esp, dmax: c2, tipo: 'paralela' }));
}
