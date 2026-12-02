import { test } from 'node:test';
import assert from 'node:assert/strict';
import { converter, PADRAO } from '../src/imagem/motor.js';
import { paletaAtingivel, escolher, lab, dE, hexRgb, corDaMistura, niveis } from '../src/imagem/cor.js';
import { BASE_CANETAS, CANETAS, carregarEstojo, chaveCaneta } from '../src/materiais/documento.js';
import { comprimento } from '../src/geo.js';

// imagem w×h preenchida por cor(x, y) → [r, g, b]
const imagem = (w, h, cor) => {
  const dados = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { dados.set([...cor(x, y), 255], 4 * (y * w + x)); }
  return { largura: w, altura: h, dados };
};
const canetas = { ...BASE_CANETAS, amarela: { nome: 'amarela', cor: '#f2c500', espessura: 0.4 } };
const caixa = (tracos) => { const p = tracos.flat(); return [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))]; };

// 40×40 mm a 4 px/mm, quadrado de 20 mm no meio na cor que a vermelha dá num dos níveis de cobertura
const rosa = hexRgb(corDaMistura([{ caneta: 'vermelha', c: niveis(PADRAO.cobMax)[2] }], canetas));
const quadrado = imagem(160, 160, (x, y) => (x >= 40 && x < 120 && y >= 40 && y < 120 ? rosa : [255, 255, 255]));

test('quadrado vermelho: só a vermelha hachura, dentro do quadrado, e o contorno fecha em volta', () => {
  const r = converter(quadrado, { K: 2, canetas: ['preta', 'vermelha'], contorno: { caneta: 'preta' } }, canetas);
  const ids = r.camadas.map((c) => c.id);
  assert.deepEqual(ids, ['vermelha', 'contorno']);
  const [x0, y0, x1, y1] = caixa(r.camadas[0].tracos);
  assert.ok(x0 >= 10 && y0 >= 10 && x1 <= 30 && y1 <= 30, `hachura fora: ${[x0, y0, x1, y1]}`);
  const [c0, d0, c1, d1] = caixa(r.camadas[1].tracos);
  assert.ok(Math.abs(c0 - 10) < 1 && Math.abs(d0 - 10) < 1 && Math.abs(c1 - 30) < 1 && Math.abs(d1 - 30) < 1, `contorno: ${[c0, d0, c1, d1]}`);
  for (const c of r.camadas) for (const t of c.tracos) assert.ok(comprimento(t) >= 0.5 - 1e-9);
});

test('posição: x e y deslocam tudo no papel', () => {
  const r = converter(quadrado, { K: 2, canetas: ['vermelha'], x: 50, y: 7, contorno: { ligado: false } }, canetas);
  const [x0, y0] = caixa(r.camadas[0].tracos);
  assert.ok(x0 >= 60 && y0 >= 17);
});

test('laranja com vermelha + amarela: escolhe a mistura das duas, mais perto que cada uma sozinha', () => {
  const pal = paletaAtingivel(['vermelha', 'amarela'], canetas, { max: 2, cobMax: 0.6 });
  const [e] = escolher([lab([232, 140, 60])], pal);
  assert.deepEqual(e.mistura.map((m) => m.caneta).sort(), ['amarela', 'vermelha']);
  const so = (k) => escolher([lab([232, 140, 60])], paletaAtingivel([k], canetas, { max: 1, cobMax: 0.6 }))[0].dE;
  assert.ok(e.dE < so('vermelha') && e.dE < so('amarela'));
});

test('mistura: cobertura zero é papel e mais cobertura escurece', () => {
  assert.equal(corDaMistura([], canetas), '#ffffff');
  const L = (c) => lab(hexRgb(corDaMistura([{ caneta: 'azul', c }], canetas)))[0];
  assert.ok(L(0.2) > L(0.5));
  assert.ok(dE(lab([255, 255, 255]), lab(hexRgb(corDaMistura([{ caneta: 'azul', c: 1 }], canetas)))) > 50);
});

test('degradê com sombra: o lado escuro recebe mais tinta que o claro', () => {
  const g = imagem(200, 40, (x) => { const v = Math.round(230 - x); return [v, v, v]; });
  const r = converter(g, { K: 1, canetas: ['preta'], sombrear: true, contorno: { ligado: false } }, canetas);
  const tinta = (a, b) => r.camadas[0].tracos.flatMap((t) => t.slice(1).map((p, i) => [t[i], p])).filter(([p]) => p[0] >= a && p[0] < b).reduce((s, [p, q]) => s + Math.hypot(q[0] - p[0], q[1] - p[1]), 0);
  assert.ok(tinta(35, 50) > 1.5 * tinta(0, 15), `${tinta(35, 50)} vs ${tinta(0, 15)}`);
});

test('engrossar: 3 passadas triplicam o contorno; tipos de hachura rodam', () => {
  const um = converter(quadrado, { K: 2, canetas: ['vermelha'], contorno: { passadas: 1 } }, canetas);
  const tres = converter(quadrado, { K: 2, canetas: ['vermelha'], contorno: { passadas: 3 } }, canetas);
  const n = (r) => r.camadas.find((c) => c.id === 'contorno').tracos.length;
  assert.equal(n(tres), 3 * n(um));
  for (const tipo of ['cruzada', 'ondulada', 'pontilhado', 'serpentina']) {
    const r = converter(quadrado, { K: 2, canetas: ['vermelha'], tipo, contorno: { ligado: false } }, canetas);
    assert.ok(r.camadas[0].tracos.length > 0, tipo);
  }
  const par = converter(quadrado, { K: 2, canetas: ['vermelha'], tipo: 'paralela', contorno: { ligado: false } }, canetas);
  const ser = converter(quadrado, { K: 2, canetas: ['vermelha'], tipo: 'serpentina', contorno: { ligado: false } }, canetas);
  assert.ok(ser.camadas[0].tracos.length < par.camadas[0].tracos.length / 3, `serpentina junta as linhas: ${ser.camadas[0].tracos.length} vs ${par.camadas[0].tracos.length}`);
});

test('fundo claro vira papel; manchas pequenas somem na cor vizinha', () => {
  const ruido = imagem(160, 160, (x, y) => ((x * 7 + y * 13) % 97 === 0 ? [20, 20, 20] : [235, 230, 215])); // creme com pontinhos
  const r = converter(ruido, { K: 2, canetas: ['preta', 'sepia'] }, canetas);
  assert.equal(r.camadas.length, 0, `camadas: ${r.camadas.map((c) => c.id + ':' + c.tracos.length)}`);
  const sem = converter(ruido, { K: 2, canetas: ['preta', 'sepia'], fundo: false, mancha: 0, contorno: { ligado: false } }, canetas);
  assert.ok(sem.camadas.length > 0, 'sem as limpezas o creme leva hachura');
});

test('estojo: carrega canetas novas, ignora inválidas e mantém as 4 de base', () => {
  carregarEstojo({ verde: { nome: 'verde', cor: '#2a7a3b', espessura: 0.5 }, ruim: { nome: 'x', cor: 'verde', espessura: 1 }, preta: { nome: 'nanquim', cor: '#000000', espessura: 0.3 } });
  assert.deepEqual(Object.keys(CANETAS).sort(), ['azul', 'preta', 'sepia', 'verde', 'vermelha']);
  assert.equal(CANETAS.preta.nome, 'nanquim');
  assert.equal(chaveCaneta('Verde'), 'verde-2');
  assert.equal(chaveCaneta('Âmbar claro'), 'ambar-claro');
  carregarEstojo(null);
  assert.deepEqual(CANETAS, BASE_CANETAS);
});

test('8 px/mm: contornos fechados curtos não quebram; o progresso sobe até 1', () => {
  // anéis pretos pequenos: viram caminhos fechados com menos pontos que a janela de alisar
  const anel = (x, y) => { const d = Math.hypot((x % 12) - 6, (y % 12) - 6); return d > 2 && d < 3.5 ? [0, 0, 0] : [255, 255, 255]; };
  const fr = [];
  const r = converter(imagem(96, 96, anel), { pxmm: 8, mancha: 0, canetas: ['preta'], contorno: { caneta: 'preta', minimo: 0 } }, canetas, (f) => fr.push(f));
  assert.ok(r.camadas.length > 0);
  assert.ok(fr.every((f, i) => i === 0 || f >= fr[i - 1]) && fr.at(-1) === 1, `progresso: ${fr}`);
});

// ---- modo traço (desenho a tinta → linha central) ----
const traco = (img, extra = {}) => converter(img, { pxmm: 10, modo: 'traco', canetas: ['preta', 'vermelha', 'azul'], ...extra, traco: { hachura: false, ...extra.traco } }, canetas);
const todos = (r) => r.camadas.flatMap((c) => c.tracos);

test('traço: linha grossa vira um traço só, na linha central, aberto', () => {
  const r = traco(imagem(200, 100, (x, y) => (y >= 47 && y < 53 && x >= 20 && x < 180 ? [20, 20, 20] : [255, 255, 255])));
  const ts = todos(r);
  assert.equal(ts.length, 1);
  const [x0, y0, x1, y1] = caixa(ts);
  assert.ok(Math.abs(y0 - 5) < 0.2 && Math.abs(y1 - 5) < 0.2, `fora do centro: ${y0} ${y1}`);
  assert.ok(x0 < 3 && x1 > 17, `curto: ${x0} ${x1}`);
  assert.notDeepEqual(ts[0][0], ts[0].at(-1)); // não fecha um laço que não existe
});

test('traço: histerese emenda o trecho que clareou e ignora risco claro solto', () => {
  const cor = (x, y) => {
    if (y >= 28 && y < 34 && x >= 20 && x < 180) return x > 90 && x < 110 ? [76, 76, 76] : [20, 20, 20]; // forte com meio fraco
    if (y >= 68 && y < 74 && x >= 20 && x < 180) return [76, 76, 76]; // só fraco
    return [255, 255, 255];
  };
  const ts = todos(traco(imagem(200, 100, cor)));
  assert.equal(ts.length, 1);
  assert.ok(ts[0].every(([, y]) => y < 5));
});

test('traço: cor automática pela tinta e região pintada que corta o traço', () => {
  const duas = imagem(200, 100, (x, y) => (x >= 20 && x < 180 ? (y >= 28 && y < 32 ? [190, 30, 30] : y >= 68 && y < 72 ? [30, 60, 140] : [255, 255, 255]) : [255, 255, 255]));
  const r = traco(duas, { traco: { caneta: 'auto' } });
  assert.deepEqual(r.camadas.map((c) => c.caneta).sort(), ['azul', 'vermelha']);
  // região na metade direita, caneta preta: corta as duas linhas no meio
  const reg = traco(duas, { traco: { caneta: 'auto' }, regioes: [{ caneta: 'preta', mais: Array.from({ length: 30 }, (_, k) => [0.55 + (k % 6) * 0.1, 0.1 + Math.floor(k / 6) * 0.2, 0.12]) }] });
  const preta = reg.camadas.find((c) => c.caneta === 'preta').tracos, verm = reg.camadas.find((c) => c.caneta === 'vermelha').tracos;
  assert.equal(preta.length, 2);
  assert.ok(caixa(verm)[2] < 9.5 && caixa(preta)[0] > 8 && Math.abs(caixa(verm)[2] - caixa(preta)[0]) < 0.3, `corte: ${caixa(verm)} | ${caixa(preta)}`); // as duas se encontram na borda
});

test('traço: olho (furo pequeno cercado de tinta grossa) ganha contorno e pupila na caneta dos olhos', () => {
  const olho = (x, y) => { const d = Math.hypot(x - 50, y - 50), p = Math.hypot(x - 50, y - 41); return (d < 24 && d >= 8.5) || p < 3 ? [15, 15, 15] : [255, 255, 255]; };
  const r = traco(imagem(100, 100, olho), { traco: { caneta: 'preta', canetaOlhos: 'vermelha' } });
  const v = r.camadas.find((c) => c.caneta === 'vermelha');
  assert.ok(v && v.tracos.length >= 2, 'sem olho');
  const [x0, y0, x1, y1] = caixa(v.tracos);
  assert.ok(Math.abs((x0 + x1) / 2 - 5) < 0.5 && Math.abs((y0 + y1) / 2 - 5) < 0.6, `olho fora do lugar: ${[x0, y0, x1, y1]}`);
});

// ---- foto (preparo, níveis, bordas, gravura) ----
import { preparar, niveisDeTom, contornos, PADRAO_FOTO, APAGAR } from '../src/imagem/foto.js';
const gravura = (img, extra = {}) => converter(img, { pxmm: 6, modo: 'gravura', ...extra, gravura: { caneta: 'preta', ...extra.gravura } }, canetas);

test('foto: níveis automáticos deixam a fração pedida em papel e escurecem com o tom', () => {
  const deg = imagem(240, 60, (x, y) => { const v = Math.min(255, Math.round((250 * x) / 239) + (y % 2) * 5); return [v, v, v]; }); // listrinha: coluna lisa seria tarja
  const o = { ...PADRAO_FOTO, papel: 0.4, mancha: 0 }, { V, apagado } = preparar(deg, o, 6);
  const rot = niveisDeTom(V, 240, 60, o, 6, apagado), linha = Array.from({ length: 240 }, (_, x) => rot[30 * 240 + x]);
  const branco = linha.filter((k) => k === 0).length / 240;
  assert.ok(Math.abs(branco - 0.4) < 0.08, `papel ${branco}`);
  assert.ok(linha.every((k, x) => x === 0 || k <= linha[x - 1]), 'o nível não pode subir no lado claro');
  assert.equal(linha[0], 3);
});

test('foto: borda (Canny) cai em cima do degrau, e borda só de cor também conta', () => {
  const degrau = imagem(120, 60, (x) => (x < 60 ? [40, 40, 40] : [220, 220, 220]));
  const { V, A, B, apagado } = preparar(degrau, PADRAO_FOTO, 6);
  const ts = contornos(V, A, B, 120, 60, { ...PADRAO_FOTO, linhaMin: 2 }, 6, apagado);
  assert.ok(ts.length >= 1 && ts.every((t) => t.every(([x]) => Math.abs(x - 10) < 0.6)), `borda fora: ${ts.map((t) => caixa([t]))}`);
  // caramelo × cinza de mesma claridade: só a cor separa
  const cor = imagem(120, 60, (x) => (x < 60 ? [176, 140, 90] : [143, 143, 143]));
  const p = preparar(cor, PADRAO_FOTO, 6);
  assert.ok(contornos(p.V, p.A, p.B, 120, 60, { ...PADRAO_FOTO, linhaMin: 2 }, 6, p.apagado).length >= 1, 'borda de cor não achada');
});

test('foto: tarja preta nas bordas vira papel e "apagar" tira o que está dentro', () => {
  const tarja = imagem(120, 120, (x, y) => (y < 20 || y >= 100 ? [0, 0, 0] : x < 60 ? [60, 60, 60] : [200, 200, 200]));
  const { apagado } = preparar(tarja, PADRAO_FOTO, 6);
  assert.ok(apagado[5 * 120 + 60] && apagado[110 * 120 + 60] && !apagado[60 * 120 + 60]);
  const r = gravura(tarja);
  const ys = r.camadas.flatMap((c) => c.tracos).flat().map(([, y]) => y);
  assert.ok(ys.length && ys.every((y) => y > 3 && y < 17), 'traço na tarja');
  // apagar a metade esquerda (a escura): sobra pouca tinta lá
  const reg = [{ caneta: APAGAR, mais: Array.from({ length: 12 }, (_, k) => [0.2, 0.1 + k * 0.08, 0.3]) }];
  const r2 = gravura(tarja, { regioes: reg });
  assert.ok(r2.camadas.flatMap((c) => c.tracos).flat().every(([x]) => x > 9), 'traço dentro da área apagada');
});

test('traço: região "apagar" some com os traços de dentro', () => {
  const linhas = imagem(200, 100, (x, y) => (y >= 48 && y < 52 && x >= 20 && x < 180 ? [20, 20, 20] : [255, 255, 255]));
  const r = traco(linhas, { regioes: [{ caneta: APAGAR, mais: [[0.75, 0.5, 0.3]] }] });
  const ts = todos(r);
  assert.ok(ts.length && caixa(ts)[2] < 13, `sobrou traço na área apagada: ${caixa(ts)}`);
});

// ---- elementos (seleções) ----
import { mapaElementos, varinha, labRaster, separarFundo, recortarElementos } from '../src/imagem/selecao.js';

test('elementos: laço, círculo, varinha e "menos"; o último da lista ganha', () => {
  const img = imagem(100, 100, (x, y) => (x >= 20 && x < 50 && y >= 20 && y < 50 ? [200, 30, 30] : [240, 240, 240]));
  const els = [
    { formas: [{ p: [[0.6, 0.6], [0.9, 0.6], [0.9, 0.9], [0.6, 0.9]] }] }, // laço no canto
    { formas: [{ w: [0.3, 0.3, 15] }] }, // varinha pega o quadrado vermelho inteiro
    { formas: [{ c: [0.35, 0.35, 0.05] }] }, // círculo por cima do quadrado: ganha
  ];
  const m = mapaElementos(els, img), em = (x, y) => m[y * 100 + x];
  assert.equal(em(75, 75), 0); assert.equal(em(55, 55), -1);
  assert.equal(em(22, 22), 1); assert.equal(em(48, 48), 1); assert.equal(em(52, 30), -1);
  assert.equal(em(35, 35), 2);
  const furo = mapaElementos([{ formas: [{ c: [0.5, 0.5, 0.3] }], menos: [{ c: [0.5, 0.5, 0.1] }] }], img);
  assert.equal(furo[50 * 100 + 50], -1); assert.equal(furo[50 * 100 + 72], 0);
});

test('fundo sozinho: separa um disco escuro de um fundo claro com degradê', () => {
  const img = imagem(120, 90, (x, y) => (Math.hypot(x - 60, y - 45) < 25 ? [60, 50, 40] : [220 - x / 4, 225 - x / 4, 230 - y / 6]));
  const F = separarFundo(labRaster(img));
  assert.equal(F[45 * 120 + 60], 0); assert.equal(F[5 * 120 + 5], 1); assert.equal(F[80 * 120 + 110], 1);
  let erro = 0; for (let y = 0; y < 90; y++) for (let x = 0; x < 120; x++) if (F[y * 120 + x] !== +(Math.hypot(x - 60, y - 45) >= 25)) erro++;
  assert.ok(erro / (120 * 90) < 0.03, `erro ${erro}`);
  const v = varinha(labRaster(img), 0.5, 0.5, 10);
  assert.ok(v[45 * 120 + 60] && !v[5 * 120 + 5]);
});

test('recorte leva as formas de 0..1 da foto inteira para 0..1 do recorte', () => {
  const [e] = recortarElementos([{ formas: [{ c: [0.5, 0.5, 0.1] }, { p: [[0.25, 0.25], [0.75, 0.25], [0.5, 0.75]] }, { w: [0.5, 0.5, 9] }] }], { u0: 0.25, v0: 0.25, u1: 0.75, v1: 0.75 });
  assert.deepEqual(e.formas[0].c, [0.5, 0.5, 0.2]);
  assert.deepEqual(e.formas[1].p[0], [0, 0]);
  assert.deepEqual(e.formas[2].w, [0.5, 0.5, 9]);
});

test('gravura: elemento com estilo muda caneta e ângulo só dentro dele; o resto fica na caneta da foto', () => {
  const img = imagem(120, 60, (x, y) => { const v = 30 + y * 3; return [v, v, v]; }); // mesmo degradê dos dois lados
  const els = [{ formas: [{ p: [[0.5, 0], [1, 0], [1, 1], [0.5, 1]] }], estilo: { tipo: 'estilo', caneta: 'vermelha', angulo: 0, hachura: 'paralela' } }];
  const r = gravura(img, { elementos: els, gravura: { linhas: false, papel: 0.1, mancha: 0 } });
  const verm = r.camadas.filter((c) => c.caneta === 'vermelha').flatMap((c) => c.tracos), preta = r.camadas.filter((c) => c.caneta === 'preta').flatMap((c) => c.tracos);
  assert.ok(verm.length && preta.length, `camadas: ${r.camadas.map((c) => c.id)}`);
  assert.ok(verm.flat().every(([x]) => x >= 9.8), 'vermelha fora do elemento');
  assert.ok(preta.flat().every(([x]) => x <= 10.2), 'preta dentro do elemento');
  assert.ok(verm.some((t) => Math.abs(t.at(-1)[1] - t[0][1]) < 1e-6), 'ângulo 0° do elemento: linhas horizontais');
});

test('gravura: cor automática põe a caneta de matiz parecido onde a foto é colorida, e nada no cinza', () => {
  const img = imagem(120, 60, (x) => (x < 60 ? [200, 40, 40] : [128, 128, 128]));
  const r = gravura(img, { gravura: { corAuto: true, canetasCor: ['vermelha', 'azul'], linhas: false, mancha: 0 } });
  const verm = r.camadas.filter((c) => c.caneta === 'vermelha').flatMap((c) => c.tracos);
  assert.ok(verm.length && verm.flat().every(([x]) => x <= 10.3), 'vermelho só no lado vermelho');
  assert.ok(!r.camadas.some((c) => c.caneta === 'azul'));
});
