// Oficina Imagem: imagem (RGBA) → traços de caneta. Cores chapadas e sombra viram hachura de uma ou mais canetas
// (mistura óptica, ver cor.js); bordas viram contorno, que pode ser engrossado com passadas paralelas.
// Puro (sem DOM): roda no Web Worker e nos testes. Coordenadas de saída em mm no papel, y para baixo.
import { rng } from '../rng.js';
import { VAO, deslocar } from '../geo.js';
import { labDeLinear, linear, deLinear, rgbHex, hexRgb, paletaAtingivel, escolher, corDaMistura } from './cor.js';
import { caixa, afinar, caminhos, alisar, simplificar, compr, fundirManchas, hachurar } from './raster.js';
import { converterTraco, APAGAR } from './traco.js';
import { migrarRegioes } from './selecao.js';
import { converterGravura, preparar, contornos, PADRAO_FOTO } from './foto.js';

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

// foto: contorno pelas bordas de Canny (claridade e cor) em vez das bordas das manchas, que em foto saem picadas
// ponytail: roda o Canny duas vezes (traços e máscara); juntar se o tempo pesar
function contornoFoto(prep, w, h, pxmm, pf, c, esp) {
  const base = contornos(prep.V, prep.A, prep.B, w, h, pf, pxmm, prep.apagado), S = contornos(prep.V, prep.A, prep.B, w, h, { ...pf, soMascara: true }, pxmm, prep.apagado);
  const n = Math.max(1, Math.round(c.passadas)), tracos = [];
  for (const t of base) for (let k = 0; k < n; k++) { const d = (k - (n - 1) / 2) * 0.7 * esp; tracos.push(d ? deslocar(t, d) : t); }
  return { S, tracos };
}

// ---- tudo junto ----
// img = { largura, altura, dados: RGBA } já na resolução pxmm; canetas = estojo { chave: { nome, cor, espessura } }.
// progresso(f) recebe a fração feita (0..1) entre as etapas.
export function converter(img, opcoes, canetas, progresso = () => {}) {
  const op = { ...PADRAO, ...opcoes, contorno: { ...PADRAO.contorno, ...opcoes.contorno } };
  op.elementos ??= migrarRegioes(opcoes.regioes, APAGAR); // regiões antigas (pinceladas por caneta) viram elementos
  if (op.modo === 'traco' || op.modo === 'gravura') { // desenho a tinta: linha central (traco.js); foto em gravura (foto.js)
    const r = (op.modo === 'traco' ? converterTraco : converterGravura)(img, op, canetas, progresso);
    return { ...r, camadas: r.camadas.map((c) => ({ ...c, tracos: c.tracos.map((t) => t.map(([x, y]) => [x + op.x, y + op.y])) })) };
  }
  const { largura: w, altura: h } = img, n = w * h, pxmm = op.pxmm, avisos = [];
  const chaves = op.canetas.filter((k) => canetas[k]);
  if (!chaves.length) throw new Error('escolha ao menos uma caneta');
  // foto: o mesmo preparo da gravura (níveis, suavização que guarda borda, fundo apagado vira papel) antes de separar as cores
  const pf = { ...PADRAO_FOTO, ...op.gravura }, prep = op.foto ? preparar(img, pf, pxmm, op.elementos, true) : null;
  let lab = paraLab(prep ? { ...img, dados: prep.dados } : img);
  progresso(0.07);
  let { rot, K } = agrupar(lab, Math.max(1, Math.min(32, op.K | 0)));
  progresso(0.25);
  rot = moda(rot, w, h, K);
  if (op.foto) rot = moda(rot, w, h, K);
  const mancha = op.foto ? Math.max(op.mancha, 8) : op.mancha; // foto: mancha pequena é grão, não desenho
  if (mancha > 0) rot = fundirManchas(rot, w, h, Math.round(mancha * pxmm * pxmm));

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
    if (op.foto) Ls.forEach((L, j) => { if (L > 88) escolhas[j] = { mistura: [], dE: 0 }; }); // foto clareada: todo o quase branco é papel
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
    const r = prep ? contornoFoto(prep, w, h, pxmm, pf, cc, espC) : contorno(rot, lab.L, w, h, pxmm, cc, espC);
    tracosC = r.tracos;
    const larg = (Math.max(1, cc.passadas) - 1) * 0.7 * espC / 2 + espC / 2 + (prep ? 0 : cc.folga); // foto: folga em volta vira halo branco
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
    if (prep) tr = tr.filter((t) => compr(t) >= 1.5); // foto: pedacinho na borda da mancha é sujeira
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
