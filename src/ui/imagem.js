// Oficina Imagem: uma imagem (desenho ou foto) vira hachuras por caneta + contorno. A versão final roda num Web Worker no
// botão Converter (estimativa e barra de progresso); a vista Foto mostra uma prévia rápida ao vivo, noutro worker.
// O desenho é girado e posto na área útil da mesa (janela da máquina ∩ papel); maior que ela, vira várias folhas.
import { PERFIS } from '../maquina/perfis.js';
import { papel, CANETAS, BASE_CANETAS, chaveCaneta } from '../materiais/documento.js';
import { PADRAO, TIPOS_HACHURA, amostra } from '../imagem/motor.js';
import { PADRAO_TRACO } from '../imagem/traco.js';
import { PADRAO_FOTO, APAGAR } from '../imagem/foto.js';
import { planejar, distribuir } from '../imagem/layout.js';
import { migrarRegioes, recortarElementos } from '../imagem/selecao.js';
import { criarVistaFoto } from './fotovista.js';
import { corDaMistura, niveis } from '../imagem/cor.js';
import { ret } from '../geo.js';
import { caixaDaTinta } from '../imagem/raster.js';
import * as pExportar from './exportar.js';
import { montarSoPapel } from './texto.js';
import * as trabalho from './trabalho.js';
import { controle, ligar } from './controle.js';
import { el, botao, gravarEstojo } from './util.js';

const $ = (id) => document.getElementById(id);
const LADO_MAX = 1600; // px: a imagem guardada no navegador (e no material) é reduzida a isto
const pct = (c) => `${Math.round(c * 100)} %`;
const receita = (m) => (m.length ? m.map((x) => `${CANETAS[x.caneta]?.nome ?? x.caneta} ${pct(x.c)}`).join(' + ') : 'papel');
const caixaAmostra = [ret(0, 0, 24, 14)];

export const conv0 = () => {
  const { pxmm, x, y, contorno, ...resto } = structuredClone(PADRAO);
  return { ...resto, largura: 100, contorno, modo: 'cores', traco: { ...PADRAO_TRACO }, gravura: { ...PADRAO_FOTO }, elementos: [], recorte: { esq: 0, dir: 0, topo: 0, base: 0 },
    layout: { giro: 0, autoGiro: true, folhas: 1, maximizar: true, margem: 3 } };
};
const pxmmDe = (cv) => cv.pxmm ?? ({ traco: 10, gravura: 6 }[cv.modo] ?? 4); // traço pede mais pontos para a linha central
const ehFoto = (cv) => cv.modo === 'gravura' || (cv.modo === 'cores' && cv.foto);

const ROTULO_TIPO = { paralela: 'paralelas', cruzada: 'cruzada', ondulada: 'ondulada', pontilhado: 'tracejada', serpentina: 'serpentina (menos levantadas)' };
const P = {
  largura: { chave: 'largura', nivel: 'basico', tipo: 'faixa', min: 20, max: 280, passo: 1, padrao: 100, unidade: 'mm', rotulo: 'largura do desenho',
    ajuda: 'Largura da imagem no papel. A altura segue a proporção. O desenho fica centralizado dentro das margens.' },
  foto: { chave: 'foto', nivel: 'basico', tipo: 'marca', rotulo: 'é uma foto',
    ajuda: 'Para fotos: borra um pouco antes de separar as cores e limpa mais as manchas. Desenhos e ilustrações ficam melhores desligado.' },
  pxmm: { chave: 'pxmm', nivel: 'avancado', tipo: 'opcao', rotulo: 'resolução', padrao: 4,
    ajuda: 'Pontos por milímetro usados na conversão. Mais pontos pegam detalhe fino, mas demoram mais. Acima de 10 px/mm o ganho é pequeno (o limite é a ponta da caneta) e demora 2 a 3 vezes mais. No desenho a traço, sem escolha, vale a resolução da própria imagem (10 a 24 px/mm). Desenho grande fica no máximo em 6 Mpx.',
    opcoes: [3, 4, 6, 8, 10, 12, 16].map((v) => ({ valor: v, rotulo: `${v} px/mm` })) },
  fundo: { chave: 'fundo', nivel: 'basico', tipo: 'marca', rotulo: 'fundo claro vira papel',
    ajuda: 'A cor mais clara da imagem (se for clara) fica sem hachura: o papel faz o papel dela. Desligue se o fundo tem uma cor que importa.' },
  mancha: { chave: 'mancha', nivel: 'basico', tipo: 'faixa', min: 0, max: 40, passo: 1, padrao: 4, unidade: 'mm²', rotulo: 'detalhe mínimo',
    ajuda: 'Manchas de cor menores que isto passam para a cor vizinha. Mais alto limpa textura e granulação; mais baixo guarda detalhe fino.' },
  K: { chave: 'K', nivel: 'basico', tipo: 'faixa', min: 2, max: 16, passo: 1, padrao: 6, rotulo: 'número de cores',
    ajuda: 'Em quantas cores a imagem é separada (o papel conta como uma). Cada cor vira uma mistura de canetas. Fotos pedem 6 a 10.' },
  maxMistura: { chave: 'maxMistura', nivel: 'basico', tipo: 'faixa', min: 1, max: 3, passo: 1, padrao: 2, rotulo: 'canetas por mistura',
    ajuda: 'Quantas canetas podem se cruzar para formar uma cor. Com 2 ou 3, vermelha + amarela dá laranja, azul + preta dá azul escuro.' },
  cobMax: { chave: 'cobMax', nivel: 'basico', tipo: 'faixa', min: 0.15, max: 0.8, passo: 0.05, padrao: 0.6, rotulo: 'densidade máxima',
    ajuda: 'Quanto do papel a hachura mais densa cobre. Mais densidade dá cores mais fortes, mas a caneta encharca papel fino e demora mais.',
    previa: (v) => ({ fundo: caixaAmostra, foco: amostra({ cob: v }) }) },
  tipo: { chave: 'tipo', nivel: 'basico', tipo: 'opcao', rotulo: 'tipo de hachura',
    ajuda: 'Como as áreas são preenchidas. Serpentina liga as linhas: a caneta levanta muito menos e a plotagem fica mais rápida.',
    opcoes: TIPOS_HACHURA.map((t) => ({ valor: t, rotulo: ROTULO_TIPO[t] })),
    previa: (v) => ({ fundo: caixaAmostra, foco: amostra({ tipo: v }) }) },
  angulo: { chave: 'angulo', nivel: 'basico', tipo: 'faixa', min: 0, max: 180, passo: 5, padrao: 45, unidade: '°', rotulo: 'ângulo',
    ajuda: 'Ângulo da hachura da primeira caneta. As outras canetas giram a partir dele, para as cores se cruzarem em vez de se cobrirem.',
    previa: (v) => ({ fundo: caixaAmostra, foco: amostra({ angulo: v }) }) },
  sombrear: { chave: 'sombrear', nivel: 'basico', tipo: 'marca', rotulo: 'sombra',
    ajuda: 'Dentro de cada cor, partes mais escuras recebem hachura mais densa. Dá volume e degradê; desligado, cada cor fica chapada.' },
  ligado: { chave: 'ligado', nivel: 'basico', tipo: 'marca', rotulo: 'desenhar contorno',
    ajuda: 'Traça as bordas por cima das hachuras, com a caneta escolhida, por último.' },
  regioes: { chave: 'regioes', nivel: 'basico', tipo: 'marca', rotulo: 'borda entre cores',
    ajuda: 'Contorna onde uma cor encontra outra. Bom para ilustrações e cores chapadas.' },
  linhas: { chave: 'linhas', nivel: 'basico', tipo: 'marca', rotulo: 'linhas escuras',
    ajuda: 'Segue as linhas finas e escuras do desenho original (o traço do artista).' },
  bordas: { chave: 'bordas', nivel: 'basico', tipo: 'marca', rotulo: 'bordas da foto',
    ajuda: 'Acha bordas pela mudança de claro para escuro. Para fotos; em desenhos repete o que as outras duas já pegam.' },
  limiar: { chave: 'limiar', nivel: 'basico', tipo: 'faixa', min: 10, max: 80, passo: 1, padrao: 45, rotulo: 'escuro das linhas',
    ajuda: 'Até que claridade (0 = preto, 100 = branco) um pixel conta como linha escura.' },
  sensib: { chave: 'sensib', nivel: 'avancado', tipo: 'faixa', min: 5, max: 60, passo: 1, padrao: 20, rotulo: 'força das bordas',
    ajuda: 'Diferença de claridade mínima para virar borda na foto. Menos = mais bordas (e mais ruído).' },
  passadas: { chave: 'passadas', nivel: 'basico', tipo: 'faixa', min: 1, max: 4, passo: 1, padrao: 1, rotulo: 'grossura (passadas)',
    ajuda: 'Engrossa o contorno com passadas lado a lado. 2 passadas ≈ 1,5× a largura da caneta.',
    previa: (v) => { const t = [[0, 7], [8, 2], [16, 12], [24, 7]]; return { fundo: caixaAmostra, foco: Array.from({ length: v }, (_, k) => t.map(([x, y]) => [x, y + (k - (v - 1) / 2) * 0.28])) }; } },
  folga: { chave: 'folga', nivel: 'basico', tipo: 'faixa', min: 0, max: 2, passo: 0.1, padrao: 0.4, unidade: 'mm', rotulo: 'folga em volta',
    ajuda: 'Espaço em branco entre o contorno e as hachuras. Destaca o contorno e esconde pequenos erros de registro entre as cores.' },
  modo: { chave: 'modo', nivel: 'basico', tipo: 'opcao', rotulo: 'tipo de imagem', padrao: 'cores',
    ajuda: 'Desenho a traço: segue a linha central da tinta (bico de pena, caneta), uma linha por cor da tinta, na caneta mais parecida. Foto em gravura: contornos e tom em camadas de hachura, numa caneta (o mais legível para foto). Cores e foto: separa as cores e preenche cada uma com a mistura de canetas.',
    opcoes: [{ valor: 'traco', rotulo: 'desenho a traço' }, { valor: 'gravura', rotulo: 'foto em gravura' }, { valor: 'cores', rotulo: 'cores e foto' }] },
  brilho: { chave: 'brilho', nivel: 'basico', tipo: 'faixa', min: -1, max: 1, passo: 0.05, padrao: 0, rotulo: 'brilho',
    ajuda: 'Clareia ou escurece os tons do meio da foto, sem estourar o branco nem o preto.' },
  contraste: { chave: 'contraste', nivel: 'basico', tipo: 'faixa', min: -1, max: 1, passo: 0.05, padrao: 0, rotulo: 'contraste',
    ajuda: 'Afasta os claros dos escuros. Foto apagada ou de noite pede mais contraste.' },
  papel: { chave: 'papel', nivel: 'basico', tipo: 'faixa', min: 0.1, max: 0.8, passo: 0.05, padrao: PADRAO_FOTO.papel, rotulo: 'quanto fica branco',
    ajuda: 'Parte da foto que fica papel, sem hachura. Mais branco deixa o desenho leve e legível; menos dá mais tom.' },
  realce: { chave: 'realce', nivel: 'basico', tipo: 'faixa', min: 0, max: 1.5, passo: 0.05, padrao: PADRAO_FOTO.realce, rotulo: 'clarear cores',
    ajuda: 'Como o filtro amarelo da foto em preto e branco: cores fortes (pelo caramelo, pele) ficam mais claras que o cinza do fundo.' },
  suavizar: { chave: 'suavizar', nivel: 'avancado', tipo: 'faixa', min: 0, max: 1.5, passo: 0.05, padrao: PADRAO_FOTO.suavizar, unidade: 'mm', rotulo: 'suavizar',
    ajuda: 'Tira grão e textura antes de converter, sem borrar as bordas. Mais alto limpa mais, mas some detalhe pequeno.' },
  contornosFoto: { chave: 'linhas', nivel: 'basico', tipo: 'marca', rotulo: 'contornos',
    ajuda: 'Desenha as bordas principais da foto (onde muda a claridade ou a cor).' },
  forteFoto: { chave: 'forte', nivel: 'basico', tipo: 'faixa', min: 0.05, max: 0.6, passo: 0.01, padrao: PADRAO_FOTO.forte, rotulo: 'só bordas fortes',
    ajuda: 'Mais alto: só as bordas mais marcadas viram contorno (desenho limpo). Mais baixo: mais detalhe, e mais sujeira.' },
  detalhe: { chave: 'detalhe', nivel: 'avancado', tipo: 'faixa', min: 0.15, max: 1.2, passo: 0.05, padrao: PADRAO_FOTO.detalhe, unidade: 'mm', rotulo: 'escala das bordas',
    ajuda: 'Tamanho das bordas procuradas. Maior ignora detalhe fino e acha as formas grandes.' },
  linhaMin: { chave: 'linhaMin', nivel: 'avancado', tipo: 'faixa', min: 0, max: 10, passo: 0.5, padrao: PADRAO_FOTO.linhaMin, unidade: 'mm', rotulo: 'contorno mínimo',
    ajuda: 'Pedaço de contorno menor que isto sai (fio de cabelo, grão).' },
  espaco: { chave: 'espaco', nivel: 'basico', tipo: 'faixa', min: 0.6, max: 3, passo: 0.1, padrao: PADRAO_FOTO.espaco, unidade: 'mm', rotulo: 'espaço da hachura',
    ajuda: 'Distância entre as linhas de cada camada de tom. Maior = mais leve e mais rápido.' },
  giro: { chave: 'giro', nivel: 'basico', tipo: 'faixa', min: -180, max: 180, passo: 1, padrao: 0, unidade: '°', rotulo: 'girar',
    ajuda: 'Gira o desenho em qualquer ângulo (endireita foto torta). Com o giro automático, o app ainda testa +90° e fica com o que der o desenho maior.' },
  autoGiro: { chave: 'autoGiro', nivel: 'basico', tipo: 'marca', rotulo: 'girar sozinho para caber melhor',
    ajuda: 'Testa o giro escolhido e ele +90°, e o papel em pé e deitado, e fica com o que aproveita mais a área útil da mesa.' },
  maximizar: { chave: 'maximizar', nivel: 'basico', tipo: 'marca', rotulo: 'maximizar',
    ajuda: 'O desenho fica do maior tamanho que cabe nas folhas. Desligado, você escolhe a largura e o app calcula quantas folhas precisa.' },
  folhas: { chave: 'folhas', nivel: 'basico', tipo: 'faixa', min: 1, max: 16, passo: 1, padrao: 1, rotulo: 'folhas',
    ajuda: 'Em quantas folhas o desenho pode se dividir (emenda seca: cada folha é um pedaço, para montar lado a lado). O app escolhe a grade e o tamanho.' },
  margem: { chave: 'margem', nivel: 'avancado', tipo: 'faixa', min: 0, max: 15, passo: 1, padrao: 3, unidade: 'mm', rotulo: 'margem da folha',
    ajuda: 'Espaço sem desenho em volta de cada folha, dentro da área útil.' },
  gama: { chave: 'gama', nivel: 'basico', tipo: 'faixa', min: 0.4, max: 2.5, passo: 0.05, padrao: 1, rotulo: 'gama (meios-tons)',
    ajuda: 'Abaixo de 1 clareia os meios-tons; acima, escurece. Não mexe no branco nem no preto.' },
  local: { chave: 'local', nivel: 'basico', tipo: 'faixa', min: 0, max: 1, passo: 0.05, padrao: 0, rotulo: 'detalhe local',
    ajuda: 'Puxa o detalhe dentro das sombras e das luzes (cada parte comparada com o que tem em volta). Bom para foto com sol forte ou contraluz.' },
  nitidez: { chave: 'nitidez', nivel: 'basico', tipo: 'faixa', min: 0, max: 1, passo: 0.05, padrao: 0, rotulo: 'nitidez',
    ajuda: 'Realça bordas finas. Muito alto acentua grão.' },
  saturacao: { chave: 'saturacao', nivel: 'basico', tipo: 'faixa', min: 0, max: 2, passo: 0.05, padrao: 1, rotulo: 'saturação',
    ajuda: 'Força das cores: pesa nas bordas de cor, no "clarear cores" e na cor automática.' },
  inverter: { chave: 'inverter', nivel: 'avancado', tipo: 'marca', rotulo: 'inverter tons', ajuda: 'O claro vira escuro (negativo).' },
  auto: { chave: 'auto', nivel: 'basico', tipo: 'marca', rotulo: 'tons automáticos',
    ajuda: 'Divide os tons pela própria foto (quanto fica branco + 3 camadas). Desligado, você escolhe o limite de cada camada.' },
  degrade: { chave: 'degrade', nivel: 'basico', tipo: 'faixa', min: 0, max: 1, passo: 0.05, padrao: 0, rotulo: 'degradê',
    ajuda: '0 = camadas de tom chapadas, com borda marcada. Acima de 0, cada camada entra aos poucos e o tom vira um degradê suave.' },
  folgaFoto: { chave: 'folga', nivel: 'avancado', tipo: 'faixa', min: 0, max: 2, passo: 0.1, padrao: PADRAO_FOTO.folga, unidade: 'mm', rotulo: 'folga do contorno',
    ajuda: 'Espaço branco entre o contorno e a hachura, para a linha aparecer dentro das áreas escuras.' },
  corAuto: { chave: 'corAuto', nivel: 'basico', tipo: 'marca', rotulo: 'cor automática',
    ajuda: 'Onde a foto é colorida, entra uma hachura leve na caneta de cor mais parecida (marque as canetas abaixo). O cinza fica só na caneta principal.' },
  corMin: { chave: 'corMin', nivel: 'avancado', tipo: 'faixa', min: 4, max: 40, passo: 1, padrao: PADRAO_FOTO.corMin, rotulo: 'cor mínima',
    ajuda: 'Quão colorida a área precisa ser para ganhar cor. Mais alto: só as cores fortes.' },
  esq: { chave: 'esq', nivel: 'basico', tipo: 'faixa', min: 0, max: 45, passo: 1, padrao: 0, unidade: '%', rotulo: 'cortar à esquerda', ajuda: 'Corta a foto para o assunto ocupar mais a folha.' },
  dir: { chave: 'dir', nivel: 'basico', tipo: 'faixa', min: 0, max: 45, passo: 1, padrao: 0, unidade: '%', rotulo: 'cortar à direita', ajuda: 'Corta a foto para o assunto ocupar mais a folha.' },
  topo: { chave: 'topo', nivel: 'basico', tipo: 'faixa', min: 0, max: 45, passo: 1, padrao: 0, unidade: '%', rotulo: 'cortar em cima', ajuda: 'Corta a foto para o assunto ocupar mais a folha.' },
  base: { chave: 'base', nivel: 'basico', tipo: 'faixa', min: 0, max: 45, passo: 1, padrao: 0, unidade: '%', rotulo: 'cortar embaixo', ajuda: 'Corta a foto para o assunto ocupar mais a folha.' },
  forte: { chave: 'forte', nivel: 'basico', tipo: 'faixa', min: 0.05, max: 0.8, passo: 0.01, padrao: PADRAO_TRACO.forte, rotulo: 'escuro da linha',
    ajuda: 'Até que cinza (0 = a cor mais forte daquela tinta, 1 = papel) a tinta sempre vira linha. Mais alto pega linhas mais claras. Em desenho de linhas finas e separadas o app já aceita linhas mais claras sozinho.' },
  fraco: { chave: 'fraco', nivel: 'avancado', tipo: 'faixa', min: 0.05, max: 0.9, passo: 0.01, padrao: PADRAO_TRACO.fraco, rotulo: 'linha que clareou',
    ajuda: 'Tinta até este cinza entra só se encostar numa linha escura: emenda o traço que clareou sem pegar sujeira solta.' },
  emenda: { chave: 'emenda', nivel: 'avancado', tipo: 'faixa', min: 0, max: 2, passo: 0.1, padrao: PADRAO_TRACO.emenda, unidade: 'mm', rotulo: 'emendar falhas',
    ajuda: 'Falha menor que isto no meio de uma linha é fechada, e pontas da mesma cor que seguem na mesma direção são ligadas. Em desenho de linhas finas e separadas, linhas vizinhas nunca são coladas.' },
  minTraco: { chave: 'minimo', nivel: 'basico', tipo: 'faixa', min: 0, max: 5, passo: 0.1, padrao: PADRAO_TRACO.minimo, unidade: 'mm', rotulo: 'traço mínimo',
    ajuda: 'Traço mais curto que isto é sujeira ou hachura picada, e sai.' },
  alisa: { chave: 'alisa', nivel: 'avancado', tipo: 'faixa', min: 0, max: 2, passo: 0.1, padrao: PADRAO_TRACO.alisa, unidade: 'mm', rotulo: 'alisar',
    ajuda: 'Tira o tremor da linha. Mais alto deixa as curvas mais suaves e perde detalhe pequeno.' },
  hachura: { chave: 'hachura', nivel: 'basico', tipo: 'marca', rotulo: 'riscos de sombra',
    ajuda: 'Copia os riscos claros do original (a hachura de sombra do desenho), só onde há sombra e sem encostar nas linhas.' },
  hachCinza: { chave: 'hachCinza', nivel: 'avancado', tipo: 'faixa', min: 0.3, max: 0.95, passo: 0.01, padrao: PADRAO_TRACO.hachCinza, rotulo: 'claro dos riscos',
    ajuda: 'Até que cinza um risco claro conta como hachura de sombra.' },
  olhos: { chave: 'olhos', nivel: 'basico', tipo: 'marca', rotulo: 'refazer olhos',
    ajuda: 'Acha olhos (furo branco pequeno cercado de tinta grossa) e desenha o contorno e a pupila, que a linha central apagaria.' },
  minimo: { chave: 'minimo', nivel: 'avancado', tipo: 'faixa', min: 0.5, max: 10, passo: 0.5, padrao: 3, unidade: 'mm', rotulo: 'contorno mínimo',
    ajuda: 'Pedaços de contorno menores que isto são descartados (sujeira, granulação).' },
};

// <select> de caneta que acompanha o estojo (o controle() padrão fixa as opções ao montar)
function seletorCaneta(rotulo, ler, gravar, aoMudar, extra = []) {
  const l = el('label', 'linha-campo', rotulo + ' '), s = el('select');
  s.addEventListener('change', () => { gravar(s.value); aoMudar(); });
  l.append(s);
  return { el: l, atualizar() {
    const ks = Object.keys(CANETAS), sig = ks.map((k) => k + CANETAS[k].nome).join('|');
    if (s.dataset.sig !== sig) { s.replaceChildren(...extra.map(([v, r]) => new Option(r, v)), ...ks.map((k) => new Option(CANETAS[k].nome, k))); s.dataset.sig = sig; }
    s.value = ler();
  } };
}
const amostraCor = (cor, titulo) => { const s = el('span', 'im-cor'); s.style.background = cor; s.title = titulo; return s; };

export function criar() {
  const estado = {
    conv: conv0(), img: null, paginaNome: 'A5', fontes: {},
    perfil: structuredClone(PERFIS.megaS), perfilNome: 'megaS', otimizar: true, trajeto: false, paginaAtual: 0,
  };
  Object.assign(estado, pExportar.maquinaSalva());
  estado.pagina = papel('A5');
  trabalho.restaurar('imagem', estado);
  estado.conv = { ...conv0(), ...estado.conv, contorno: { ...conv0().contorno, ...estado.conv.contorno }, traco: { ...conv0().traco, ...estado.conv.traco }, gravura: { ...conv0().gravura, ...estado.conv.gravura }, recorte: { ...conv0().recorte, ...estado.conv.recorte }, layout: { ...conv0().layout, ...estado.conv.layout } };
  if (estado.conv.regioes?.length && !estado.conv.elementos?.length) estado.conv.elementos = migrarRegioes(estado.conv.regioes, APAGAR); // regiões pintadas antes viram elementos
  delete estado.conv.regioes;

  // ---- conversão no worker: só roda quando a pessoa clica em Converter ----
  let worker = null, pedido = 0, chaveFeita = null, resultado = null, erro = null, calculando = false, progresso = 0, t0 = 0, pxFeito = 0, pxmmFeito = 0;
  let bitmap = null, bitmapDe = null, lendo = null, avisar = () => {};
  const lerBitmap = async () => {
    if (bitmapDe !== estado.img.url) { bitmap = await createImageBitmap(await (await fetch(estado.img.url)).blob()); bitmapDe = estado.img.url; }
    return bitmap;
  };
  // recorte (em % de cada lado) → retângulo da foto que entra na conversão
  const fonte = (b) => { const r = estado.conv.recorte, u0 = r.esq / 100, v0 = r.topo / 100, u1 = 1 - r.dir / 100, v1 = 1 - r.base / 100; return { u0, v0, u1, v1, sx: u0 * b.width, sy: v0 * b.height, sw: Math.max(1, (u1 - u0) * b.width), sh: Math.max(1, (v1 - v0) * b.height) }; };
  const propDe = (b) => { const f = fonte(b); return f.sh / f.sw; };
  // onde o desenho cai: giro, tamanho e folhas na área útil (janela da máquina ∩ papel); null se não dá
  let erroPlano = '';
  const planoDe = (b) => {
    const L = estado.conv.layout;
    try { erroPlano = ''; return planejar({ prop: propDe(b), ...L, largura: estado.conv.largura, perfil: estado.perfil, papel: estado.pagina }); } catch (e) { erroPlano = e.message; return null; }
  };
  const grade = (b, px) => { const pl = planoDe(b), l = pl?.largura ?? estado.conv.largura, a = l * propDe(b);
    // traço sem resolução escolhida: a da própria foto (sw/l), entre 10 e 24 px/mm (menos que 10 picota a linha central), reduzida se passar de 6 Mpx
    // escolhida também para em 6 Mpx: 16 px/mm a 270 mm passaria de 15 Mpx e estoura o worker
    const nativo = estado.conv.modo === 'traco' && estado.conv.pxmm == null && px == null, teto = Math.sqrt(6e6 / (l * a));
    const pxmm = nativo ? Math.min(Math.max(fonte(b).sw / l, 10), 24, teto) : (px ?? Math.min(pxmmDe(estado.conv), teto));
    return { pl, pxmm, l, w: Math.max(8, Math.round(l * pxmm)), h: Math.max(8, Math.round(a * pxmm)) }; };
  const chaveAtual = () => JSON.stringify([estado.img?.url.length, estado.img?.nome, estado.conv, estado.pagina, estado.perfil, CANETAS]);
  // imagem crua (recortada) no tamanho da conversão
  const crua = (b, w, h) => { const cv = new OffscreenCanvas(w, h), g = cv.getContext('2d'), f = fonte(b); g.drawImage(b, f.sx, f.sy, f.sw, f.sh, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; };
  const opDe = (b, pxmm) => ({ ...estado.conv, elementos: recortarElementos(estado.conv.elementos, fonte(b)), pxmm, x: 0, y: 0 });
  let planoFeito = null, propFeita = 1;

  // estimativa: tempo fixo + µs por pixel, aprendido das conversões feitas neste navegador
  const FIXO = 300, CHAVE_VEL = 'writer.imagem.uspx';
  let usPx = 2;
  try { usPx = Number(localStorage.getItem(CHAVE_VEL)) || usPx; } catch { /* sem armazenamento: fica o padrão */ }
  const msPrevisto = (px) => FIXO + (px * usPx) / 1000;
  const fmtTempo = (ms) => { const s = Math.round(ms / 1000); return s < 1 ? 'menos de 1 s' : s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`; };
  function estimativa() {
    if (!estado.img) return null;
    if (bitmapDe !== estado.img.url) { lendo ??= lerBitmap().then(() => { lendo = null; avisar(); }, () => { lendo = null; }); return null; }
    const { w, h } = grade(bitmap);
    return msPrevisto(w * h);
  }

  async function calcular() {
    const id = ++pedido;
    try {
      const b = await lerBitmap(), { pl, pxmm, w, h } = grade(b);
      if (!pl) throw new Error(erroPlano || 'o desenho não cabe na mesa');
      const data = crua(b, w, h);
      if (id !== pedido) return;
      planoFeito = pl; propFeita = propDe(b);
      pxFeito = w * h; pxmmFeito = pxmm;
      worker ??= new Worker(new URL('../imagem/worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data: m }) => {
        if (m.id !== pedido) return;
        if ('progresso' in m) { progresso = m.progresso; avisar(); return; }
        calculando = false;
        if (m.erro) erro = m.erro;
        else {
          resultado = m.r; erro = null;
          const v = ((performance.now() - t0 - FIXO) * 1000) / pxFeito; // aprende a velocidade desta máquina
          if (v > 0) { usPx = (usPx + v) / 2; try { localStorage.setItem(CHAVE_VEL, usPx.toFixed(3)); } catch { /* sem armazenamento */ } }
        }
        avisar();
      };
      worker.postMessage({ id, img: { largura: w, altura: h, dados: data }, op: opDe(b, pxmm), canetas: structuredClone(CANETAS) }, [data.buffer]);
    } catch (e) { if (id === pedido) { calculando = false; erro = e.message; avisar(); } }
  }

  // ---- prévia ao vivo (vista Foto): o mesmo motor em resolução baixa, noutro worker; só o pedido mais novo vale ----
  const previa = { worker: null, ocupado: false, pendente: false, timer: 0, resultado: null, largura: 1, chave: '' };
  const chavePrevia = () => JSON.stringify([estado.img?.url.length, estado.conv, estado.pagina, estado.perfil, CANETAS]);
  function pedirPrevia() {
    if (!estado.img || bitmapDe !== estado.img.url || previa.chave === chavePrevia()) return;
    clearTimeout(previa.timer);
    previa.timer = setTimeout(rodarPrevia, 80);
  }
  function rodarPrevia() {
    if (previa.ocupado) { previa.pendente = true; return; }
    const pl = planoDe(bitmap);
    if (!pl) return;
    const a = pl.largura * propDe(bitmap), px = Math.min(pxmmDe(estado.conv), Math.sqrt(90000 / (pl.largura * a)), 6);
    const w = Math.max(8, Math.round(pl.largura * px)), h = Math.max(8, Math.round(a * px)), data = crua(bitmap, w, h), chave = chavePrevia();
    previa.worker ??= new Worker(new URL('../imagem/worker.js', import.meta.url), { type: 'module' });
    previa.ocupado = true;
    previa.worker.onmessage = ({ data: m }) => {
      if ('progresso' in m) return;
      previa.ocupado = false;
      if (!m.erro) { previa.resultado = m.r; previa.largura = pl.largura; previa.chave = chave; }
      if (previa.pendente || chave !== chavePrevia()) { previa.pendente = false; rodarPrevia(); }
      avisar();
    };
    previa.worker.postMessage({ id: 1, img: { largura: w, altura: h, dados: data }, op: opDe(bitmap, px), canetas: structuredClone(CANETAS) }, [data.buffer]);
  }
  function converter() {
    if (!estado.img || calculando) return;
    chaveFeita = chaveAtual(); calculando = true; progresso = 0; t0 = performance.now();
    avisar();
    calcular();
  }
  // uma página por folha: papel = área útil + margem; o desenho girado e cortado na emenda
  const folhaDe = (pl) => { const m = pl.margem; return { largura: pl.cel.l + 2 * m, altura: pl.cel.a + 2 * m, margens: { topo: m, dir: m, base: m, esq: m } }; };
  function compor() {
    const pl = bitmap && estado.img && bitmapDe === estado.img.url ? planoDe(bitmap) : null;
    const doc = (paginas, avisos, p = pl) => ({ papel: p ? folhaDe(p) : estado.pagina, canetas: { ...CANETAS }, paginas, avisos });
    if (!estado.img) return doc([{ camadas: [] }], []);
    const avisos = [...(erro ? [`Erro na conversão: ${erro}`] : []), ...(erroPlano ? [erroPlano] : []), ...(resultado?.avisos ?? [])];
    if (resultado && !calculando && chaveAtual() !== chaveFeita) avisos.unshift('Os ajustes mudaram: clique em Converter para a versão final (a vista Foto já mostra a prévia).');
    if (!resultado || !planoFeito) return doc([{ camadas: [] }], avisos);
    const paginas = distribuir(resultado.camadas, planoFeito, propFeita);
    if (estado.conv.pxmm > pxmmFeito + 0.05) avisos.push(`Resolução reduzida de ${estado.conv.pxmm} para ${pxmmFeito.toFixed(1).replace('.', ',')} px/mm: o desenho passaria de 6 Mpx.`);
    if (paginas.length > 1) avisos.push(`${paginas.length} folhas (${planoFeito.nx}×${planoFeito.ny}), emenda seca: a página k é a folha k, da esquerda para a direita e de cima para baixo.`);
    return doc(paginas, avisos, planoFeito);
  }

  // botão Converter + estimativa + barra de progresso, na barra de baixo (sempre visível), antes da exportação
  function montarBarra(elemento, est, aoMudar) {
    avisar = aoMudar;
    const linha = el('div', 'im-converter'), bt = botao('Converter', converter);
    bt.classList.add('primario');
    const info = el('span', 'controle-nota'), barra = el('progress'); barra.max = 1; barra.setAttribute('aria-label', 'Progresso da conversão');
    linha.append(bt, info, barra);
    const atualizarExport = pExportar.montarBarra(elemento, est, aoMudar);
    elemento.prepend(linha);
    return () => {
      atualizarExport();
      bt.disabled = !estado.img || calculando;
      barra.hidden = !calculando;
      if (calculando) {
        barra.value = progresso;
        const resta = Math.max(0, msPrevisto(pxFeito || 0) - (performance.now() - t0));
        info.textContent = `${Math.round(progresso * 100)} %` + (resta > 1000 ? ` · faltam ≈ ${fmtTempo(resta)}` : '');
      } else {
        const ms = estimativa();
        info.textContent = !estado.img ? 'Escolha uma imagem primeiro.' : ms == null ? '' : `leva ≈ ${fmtTempo(ms)}`;
      }
    };
  }

  // ---- painéis ----
  const ctx = () => ({});
  const c = () => estado.conv, cc = () => estado.conv.contorno;
  const ctrl = (def, alvo, aoMudar) => controle(def, ligar(alvo, def.chave, ctx), aoMudar);

  const gv = () => estado.conv.gravura, rc = () => estado.conv.recorte;
  // ajustes de tom da foto: o botão "Restaurar tons" e cada imagem nova voltam ao padrão
  const TONS = ['brilho', 'contraste', 'gama', 'local', 'nitidez', 'saturacao', 'realce', 'suavizar', 'inverter', 'auto', 'papel', 'niveis', 'degrade'];
  const restaurarTons = () => { for (const k of TONS) gv()[k] = structuredClone(PADRAO_FOTO[k]); };
  async function abrirArquivo(f) {
    try {
      // corta a margem de papel ANTES de reduzir: a redução não gasta pixels no branco (linhas finas sobrevivem)
      const b = await createImageBitmap(f), cheia = new OffscreenCanvas(b.width, b.height), gc = cheia.getContext('2d');
      gc.drawImage(b, 0, 0);
      const r = caixaDaTinta(gc.getImageData(0, 0, b.width, b.height).data, b.width, b.height), k = Math.min(1, LADO_MAX / Math.max(r.w, r.h));
      const cv = new OffscreenCanvas(Math.round(r.w * k), Math.round(r.h * k)), g = cv.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(b, r.x, r.y, r.w, r.h, 0, 0, cv.width, cv.height); // transparente = papel
      const blob = await cv.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
      const url = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); });
      estado.img = { nome: f.name, url };
      restaurarTons();
      resultado = null;
      avisar();
    } catch (e) { $('erro').textContent = `Não foi possível abrir a imagem: ${e.message}`; }
  }
  // giro escolhido à mão (botões de 90° ou alça na vista Foto): desliga o giro automático para ele não desfazer
  const girar = (g) => { const L = estado.conv.layout; L.giro = Math.round((((g % 360) + 540) % 360) - 180); L.autoGiro = false; avisar(); };
  // entrada: arquivo e a original, fixos no topo da barra lateral (fora do acordeão, sempre à vista)
  function montarEntrada(div) {
    const arquivo = el('input'); arquivo.type = 'file'; arquivo.accept = 'image/*'; arquivo.setAttribute('aria-label', 'Arquivo de imagem');
    const nome = el('p', 'controle-nota'), mini = el('img', 'im-original'); mini.alt = 'Imagem original';
    arquivo.addEventListener('change', () => { if (arquivo.files[0]) abrirArquivo(arquivo.files[0]); });
    div.append(arquivo, nome, mini);
    return () => {
      nome.textContent = estado.img ? estado.img.nome : 'Nenhuma imagem. Escolha um desenho, emblema ou foto (PNG, JPG…).';
      mini.hidden = !estado.img;
      if (estado.img && mini.src !== estado.img.url) mini.src = estado.img.url;
    };
  }
  function montarImagem(div, _e, aoMudar) {
    const itens = [ctrl(P.modo, c, aoMudar), ctrl(P.largura, c, aoMudar), ctrl(P.foto, c, aoMudar), controle(P.pxmm, { ler: () => pxmmDe(c()), gravar: (v) => { c().pxmm = v; }, ctx }, aoMudar)];
    const lay = () => estado.conv.layout, mesa = ['giro', 'autoGiro', 'maximizar', 'folhas', 'margem'].map((k) => ctrl(P[k], lay, aoMudar));
    const corte = ['esq', 'dir', 'topo', 'base'].map((k) => ctrl(P[k], rc, aoMudar)), resumo = el('p', 'controle-nota im-resumo-mesa');
    div.append(itens[0].el, el('h3', null, 'Na mesa'), resumo, mesa[0].el, mesa[1].el, mesa[2].el, mesa[3].el, itens[1].el, mesa[4].el, itens[2].el, itens[3].el, el('h3', null, 'Recorte'), ...corte.map((i) => i.el));
    return () => {
      itens.forEach((i) => i.atualizar()); mesa.forEach((i) => i.atualizar()); corte.forEach((i) => i.atualizar());
      itens[1].el.hidden = lay().maximizar; // com maximizar, o tamanho sai das folhas
      const pl = bitmap && estado.img && bitmapDe === estado.img.url ? planoDe(bitmap) : null;
      resumo.textContent = !estado.img ? '' : erroPlano || (pl ? `${pl.nx * pl.ny > 1 ? `${pl.nx}×${pl.ny} folhas` : '1 folha'} · desenho ${pl.caixa.l.toFixed(0)}×${pl.caixa.a.toFixed(0)} mm · giro ${Math.round(pl.giro)}° · área útil ${pl.cel.l.toFixed(0)}×${pl.cel.a.toFixed(0)} mm por folha (${estado.perfil?.nome ?? ''})` : '');
      itens[2].el.hidden = c().modo !== 'cores'; // "é uma foto" só vale para cores
    };
  }

  // painéis que só fazem sentido num dos modos (o motor ignora o outro)
  const soNoModo = (div, modo) => { div.parentElement.hidden = c().modo !== modo; };

  // Foto: preparo (gravura e foto colorida); o resultado aparece ao vivo na vista Foto
  function montarFoto(div, _e, aoMudar) {
    const dicas = el('details', 'im-dicas'), sd = el('summary', null, 'Dicas para uma foto legível');
    dicas.append(sd, ...['Assunto grande e perto: rosto ou bicho ocupando boa parte da foto.', 'Fundo cheio (multidão, móveis): "Separar fundo" na vista Foto, ou pinte o fundo num elemento com estilo "apagar".',
      'Luz de lado dá volume; luz de frente achata. Foto escura: suba o brilho, o contraste e o detalhe local.', 'Corte o que sobra nas bordas (Recorte, no painel Imagem): o desenho fica maior e mais nítido.'].map((t) => el('p', 'controle-nota', t)));
    const tons = ['brilho', 'contraste', 'gama', 'local', 'nitidez', 'saturacao', 'realce', 'suavizar', 'inverter'].map((k) => ctrl(P[k], gv, aoMudar));
    const auto = ctrl(P.auto, gv, aoMudar), papelC = ctrl(P.papel, gv, aoMudar);
    const nivel = (k) => controle({ chave: `nivel${k}`, nivel: 'basico', tipo: 'faixa', min: 5, max: 95, passo: 1, padrao: PADRAO_FOTO.niveis[k], rotulo: `camada ${3 - k}`, ajuda: `Abaixo desta claridade (0 = preto, 100 = branco) entra a camada ${3 - k} de hachura.` },
      { ler: () => gv().niveis[k], gravar: (v) => { gv().niveis = gv().niveis.map((x, q) => (q === k ? v : x)); }, ctx }, aoMudar);
    const niveisM = [2, 1, 0].map(nivel), degrade = ctrl(P.degrade, gv, aoMudar);
    const linhas = ['contornosFoto', 'forteFoto', 'detalhe', 'linhaMin', 'folgaFoto'].map((k) => ctrl(P[k], gv, aoMudar));
    const espaco = ctrl(P.espaco, gv, aoMudar);
    const caneta = seletorCaneta('caneta principal', () => gv().caneta, (v) => { gv().caneta = v; }, aoMudar);
    const corAuto = ctrl(P.corAuto, gv, aoMudar), corMin = ctrl(P.corMin, gv, aoMudar), cores = el('div', 'im-cores-auto');
    const bReset = botao('Restaurar tons', () => { restaurarTons(); aoMudar(); });
    bReset.title = 'Volta brilho, contraste, gama, detalhe, níveis e o resto dos tons ao padrão (acontece sozinho a cada imagem nova)';
    div.append(dicas, el('h3', null, 'Tons'), bReset, ...tons.map((i) => i.el), auto.el, papelC.el, ...niveisM.map((i) => i.el), degrade.el,
      el('h3', null, 'Contorno'), ...linhas.map((i) => i.el), el('h3', null, 'Hachura e cor'), espaco.el, caneta.el, corAuto.el, cores, corMin.el);
    let sigCores = '';
    return () => {
      div.parentElement.hidden = !ehFoto(c());
      [...tons, auto, papelC, ...niveisM, degrade, ...linhas, espaco, corAuto, corMin].forEach((i) => i.atualizar()); caneta.atualizar();
      const gr = c().modo === 'gravura';
      espaco.el.hidden = caneta.el.hidden = corAuto.el.hidden = degrade.el.hidden = !gr; // na foto colorida a hachura e as canetas vêm dos outros painéis
      papelC.el.hidden = !gv().auto && gr; niveisM.forEach((i) => { i.el.hidden = gv().auto || !gr; });
      cores.hidden = corMin.el.hidden = !gr || !gv().corAuto;
      linhas.slice(1).forEach((i) => { i.el.hidden = !gv().linhas; });
      const sg = JSON.stringify([Object.keys(CANETAS), gv().canetasCor, gv().caneta]);
      if (sg !== sigCores) {
        sigCores = sg;
        cores.replaceChildren(el('span', 'controle-nota', 'canetas de cor:'), ...Object.entries(CANETAS).filter(([k]) => k !== gv().caneta).map(([k, p]) => {
          const l = el('label', 'im-cor-auto'), x = el('input'); x.type = 'checkbox'; x.checked = (gv().canetasCor ?? []).includes(k);
          x.addEventListener('change', () => { gv().canetasCor = x.checked ? [...(gv().canetasCor ?? []), k] : (gv().canetasCor ?? []).filter((q) => q !== k); aoMudar(); });
          l.append(x, amostraCor(p.cor, p.nome), ' ' + p.nome); return l;
        }));
      }
    };
  }
  const tr = () => estado.conv.traco;

  function montarTraco(div, _e, aoMudar) {
    const itens = ['forte', 'fraco', 'emenda', 'minTraco', 'alisa', 'hachura', 'hachCinza', 'olhos'].map((k) => ctrl(P[k], tr, aoMudar));
    const AUTO = [['auto', 'pela cor da tinta']], IGUAL = [['', 'igual às linhas']];
    const linhas = seletorCaneta('caneta das linhas', () => tr().caneta, (v) => { tr().caneta = v; }, aoMudar, AUTO);
    const hach = seletorCaneta('caneta dos riscos', () => tr().canetaHachura, (v) => { tr().canetaHachura = v; }, aoMudar, IGUAL);
    const olho = seletorCaneta('caneta dos olhos', () => tr().canetaOlhos, (v) => { tr().canetaOlhos = v; }, aoMudar, IGUAL);
    div.append(el('p', 'controle-nota', 'Segue a linha central da tinta. As regiões pintadas mandam na caneta; fora delas valem as escolhas abaixo.'),
      ...itens.map((i) => i.el), linhas.el, hach.el, olho.el);
    return () => {
      soNoModo(div, 'traco');
      itens.forEach((i) => i.atualizar()); linhas.atualizar(); hach.atualizar(); olho.atualizar();
      itens[6].el.hidden = hach.el.hidden = !tr().hachura;
      olho.el.hidden = !tr().olhos;
    };
  }

  // Elementos: áreas separadas na vista Foto (pincel, laço, varinha, fundo automático), cada uma com estilo próprio
  const sel = { ativo: 0, ferramenta: 'pincel', tirar: false, raio: 4, tol: 12, foto: 0.35, verFoto: true, plot: true, imaLigado: true, ima: 15 };
  const els = () => (c().elementos ??= []);
  const estiloNovo = () => (c().modo === 'cores' ? { tipo: 'apagar' } : { tipo: 'estilo', caneta: Object.keys(CANETAS)[(els().length + 1) % Object.keys(CANETAS).length], hachura: 'paralela', contorno: true });
  const novoElemento = () => { els().push({ nome: `Elemento ${els().length + 1}`, formas: [], menos: [], estilo: estiloNovo() }); sel.ativo = els().length - 1; return els()[sel.ativo]; };
  const separarFundo = () => { els().push({ nome: 'Fundo', formas: [{ f: 1 }], menos: [], estilo: { tipo: 'apagar' } }); sel.ativo = els().length - 1; avisar(); };
  function montarElementos(div, _e, aoMudar) {
    const lista = el('div', 'im-lista-regioes'), editor = el('div', 'im-editor-el');
    const nova = botao('Novo elemento', () => { novoElemento(); aoMudar(); }), fundo = botao('Separar fundo', separarFundo);
    div.append(el('p', 'controle-nota', 'Separe partes da imagem na vista Foto (pincel, laço, varinha ou "Separar fundo") e dê a cada uma um estilo: apagar, outra caneta, outro tipo, ângulo e espaço de hachura, mais claro ou mais escuro. Onde dois se cruzam, ganha o de baixo na lista.'),
      lista, el('div', 'im-ferramentas', nova, fundo), editor);
    const TIPOS_EL = [{ valor: 'estilo', rotulo: 'estilo próprio' }, { valor: 'apagar', rotulo: 'apagar (vira papel)' }];
    const e = () => els()[sel.ativo] ?? { estilo: {} }, es = () => (e().estilo ??= { tipo: 'estilo' });
    const tipo = controle({ chave: 'tipoEl', nivel: 'basico', tipo: 'opcao', rotulo: 'estilo', ajuda: 'Apagar: nada sai dentro do elemento. Estilo próprio: caneta e hachura deste elemento.', opcoes: TIPOS_EL },
      { ler: () => es().tipo, gravar: (v) => { es().tipo = v; }, ctx }, aoMudar);
    const canetaEl = seletorCaneta('caneta', () => es().caneta, (v) => { es().caneta = v; }, aoMudar);
    const hach = controle({ ...P.tipo, chave: 'hachuraEl' }, { ler: () => es().hachura ?? 'paralela', gravar: (v) => { es().hachura = v; }, ctx }, aoMudar);
    const angP = controle({ chave: 'angEl', nivel: 'basico', tipo: 'marca', rotulo: 'ângulo próprio', ajuda: 'Desligado, as camadas seguem os ângulos da foto (45°, 135°, 90°).' },
      { ler: () => es().angulo != null, gravar: (v) => { es().angulo = v ? 0 : null; }, ctx }, aoMudar);
    const ang = controle({ ...P.angulo, chave: 'anguloEl', min: -90, max: 90 }, { ler: () => es().angulo ?? 0, gravar: (v) => { es().angulo = v; }, ctx }, aoMudar);
    const esp = controle({ ...P.espaco, chave: 'espacoEl' }, { ler: () => es().espaco ?? gv().espaco, gravar: (v) => { es().espaco = v; }, ctx }, aoMudar);
    const clarear = controle({ chave: 'clarearEl', nivel: 'basico', tipo: 'faixa', min: -1, max: 1, passo: 0.05, padrao: 0, rotulo: 'mais claro / escuro', ajuda: 'Desloca os tons só deste elemento: positivo clareia (menos hachura), negativo escurece.' },
      { ler: () => es().clarear ?? 0, gravar: (v) => { es().clarear = v; }, ctx }, aoMudar);
    const cont = controle({ chave: 'contEl', nivel: 'basico', tipo: 'marca', rotulo: 'contorno', ajuda: 'Desenha o contorno dentro deste elemento.' }, { ler: () => es().contorno !== false, gravar: (v) => { es().contorno = v; }, ctx }, aoMudar);
    const canetaC = seletorCaneta('caneta do contorno', () => es().canetaContorno ?? '', (v) => { es().canetaContorno = v; }, aoMudar, [['', 'a mesma']]);
    const campos = [hach, angP, ang, esp, clarear, cont];
    editor.append(tipo.el, canetaEl.el, ...campos.map((i) => i.el), canetaC.el);
    let sig = '';
    return () => {
      div.parentElement.hidden = !(c().modo === 'traco' || ehFoto(c()));
      sel.ativo = Math.min(sel.ativo, Math.max(0, els().length - 1));
      const s2 = JSON.stringify([els().map((x) => [x.nome, x.estilo]), sel.ativo, Object.keys(CANETAS)]);
      if (s2 !== sig) {
        sig = s2;
        lista.replaceChildren(...els().map((x, k) => {
          const linha = el('div', 'im-regiao');
          const r = el('input'); r.type = 'radio'; r.name = 'elemento-ativo'; r.checked = k === sel.ativo; r.setAttribute('aria-label', `Editar ${x.nome}`);
          r.addEventListener('change', () => { sel.ativo = k; aoMudar(); });
          const nm = el('input'); nm.value = x.nome; nm.maxLength = 40; nm.setAttribute('aria-label', 'Nome do elemento');
          nm.addEventListener('change', () => { x.nome = nm.value.trim() || x.nome; aoMudar(); });
          linha.append(r, amostraCor(x.estilo?.tipo === 'apagar' ? '#ffffff' : CANETAS[x.estilo?.caneta]?.cor ?? '#888', x.estilo?.tipo === 'apagar' ? 'apagar' : 'caneta'), nm,
            botao('×', () => { els().splice(k, 1); aoMudar(); }, `Apagar ${x.nome}`));
          return linha;
        }));
      }
      editor.hidden = !els().length;
      tipo.atualizar(); canetaEl.atualizar(); canetaC.atualizar(); campos.forEach((i) => i.atualizar());
      const estilo = es().tipo === 'estilo', gr = c().modo === 'gravura';
      canetaEl.el.hidden = !estilo || c().modo === 'cores';
      campos.forEach((i) => { i.el.hidden = !estilo || !gr; });
      ang.el.hidden = !estilo || !gr || es().angulo == null;
      canetaC.el.hidden = !estilo || !gr || es().contorno === false;
    };
  }

  function montarCanetas(div, _e, aoMudar) {
    const lista = el('div', 'im-estojo'), nota = el('p', 'controle-nota', 'Marque as canetas que esta imagem pode usar. O estojo (nome, cor e espessura) vale para o app todo.');
    const salvar = () => { try { gravarEstojo(); } catch (e) { $('erro').textContent = `Não foi possível salvar o estojo: ${e.message}`; } aoMudar(); };
    const nova = botao('Nova caneta', () => {
      const n = prompt('Nome da caneta', 'amarela')?.trim();
      if (!n) return;
      const k = chaveCaneta(n);
      CANETAS[k] = { nome: n.slice(0, 40), cor: '#d4a017', espessura: 0.4 };
      c().canetas = [...c().canetas, k];
      salvar();
    });
    div.append(nota, lista, nova);
    let sig = '';
    return () => {
      const s = JSON.stringify([CANETAS, c().canetas]);
      if (s === sig) return; // refazer a lista a cada mudança tiraria o foco de quem está digitando
      sig = s;
      const usadas = new Set(c().canetas);
      lista.replaceChildren(...Object.entries(CANETAS).map(([k, p]) => {
        const linha = el('div', 'im-caneta');
        const usa = el('input'); usa.type = 'checkbox'; usa.checked = usadas.has(k); usa.setAttribute('aria-label', `Usar ${p.nome}`);
        usa.addEventListener('change', () => { c().canetas = usa.checked ? [...c().canetas, k] : c().canetas.filter((x) => x !== k); aoMudar(); });
        const cor = el('input'); cor.type = 'color'; cor.value = p.cor; cor.setAttribute('aria-label', `Cor de ${p.nome}`);
        cor.addEventListener('change', () => { p.cor = cor.value; salvar(); });
        const nm = el('input'); nm.value = p.nome; nm.maxLength = 40; nm.setAttribute('aria-label', 'Nome da caneta');
        nm.addEventListener('change', () => { if (nm.value.trim()) { p.nome = nm.value.trim(); salvar(); } });
        const esp = el('input'); esp.type = 'number'; esp.min = 0.1; esp.max = 3; esp.step = 0.05; esp.value = p.espessura; esp.setAttribute('aria-label', `Espessura de ${p.nome} em mm`);
        esp.addEventListener('change', () => { const v = Number(esp.value); if (v > 0 && v <= 3) { p.espessura = v; salvar(); } });
        linha.append(usa, cor, nm, esp, el('span', null, 'mm'));
        if (!BASE_CANETAS[k]) linha.append(botao('×', () => { delete CANETAS[k]; c().canetas = c().canetas.filter((x) => x !== k); salvar(); }, `Tirar ${p.nome} do estojo`));
        return linha;
      }));
    };
  }

  function montarCores(div, _e, aoMudar) {
    const itens = ['K', 'maxMistura', 'cobMax', 'fundo', 'mancha'].map((k) => ctrl(P[k], c, aoMudar));
    const tabela = el('div', 'im-grupos'), paleta = el('details', 'im-paleta'), sum = el('summary', null, 'Paleta atingível'), grade = el('div', 'im-grade');
    paleta.append(sum, el('p', 'controle-nota', 'Cores que as canetas marcadas alcançam sozinhas e de duas em duas, da hachura mais clara à mais densa.'), grade);
    div.append(...itens.map((i) => i.el), el('h3', null, 'Cores da imagem'), tabela, paleta);
    let sigPaleta = '';
    return () => {
      soNoModo(div, 'cores');
      itens.forEach((i) => i.atualizar());
      const gs = (resultado?.grupos ?? []).slice().sort((a, b) => b.area - a.area);
      tabela.replaceChildren(...(gs.length ? gs.map((g) => {
        const l = el('div', 'im-grupo');
        l.append(amostraCor(g.original, 'original'), '→', amostraCor(g.obtida, 'com as canetas'),
          el('span', null, `${receita(g.mistura)} · ${pct(g.area)} da imagem · ΔE ${String(g.dE).replace('.', ',')}`));
        if (g.dE > 20) l.classList.add('longe');
        return l;
      }) : [el('p', 'controle-nota', !estado.img ? 'Carregue uma imagem.' : calculando ? 'Convertendo…' : 'Clique em Converter.')]));
      const ks = c().canetas.filter((k) => CANETAS[k]), sig = JSON.stringify([ks.map((k) => CANETAS[k]), c().cobMax]);
      if (sig === sigPaleta) return;
      sigPaleta = sig;
      const nv = niveis(c().cobMax), linhas = [];
      ks.forEach((a, i) => { linhas.push([a]); ks.slice(i + 1).forEach((b) => linhas.push([a, b])); });
      grade.replaceChildren(...linhas.map((ps) => {
        const l = el('div', 'im-linha-paleta');
        l.append(el('span', null, ps.map((k) => CANETAS[k].nome).join(' + ')));
        for (const cob of nv) {
          const m = ps.map((k) => ({ caneta: k, c: cob }));
          l.append(amostraCor(corDaMistura(m, CANETAS), receita(m)));
        }
        return l;
      }));
    };
  }

  function montarHachura(div, _e, aoMudar) {
    const itens = [ctrl(P.tipo, c, aoMudar), ctrl(P.angulo, c, aoMudar), ctrl(P.sombrear, c, aoMudar)];
    div.append(...itens.map((i) => i.el));
    return () => { soNoModo(div, 'cores'); itens.forEach((i) => i.atualizar()); };
  }

  function montarContorno(div, _e, aoMudar) {
    const lig = ctrl(P.ligado, cc, aoMudar);
    const caneta = seletorCaneta('caneta do contorno', () => cc().caneta, (v) => { cc().caneta = v; }, aoMudar);
    const resto = ['regioes', 'linhas', 'bordas', 'passadas', 'folga', 'limiar', 'sensib', 'minimo'].map((k) => ctrl(P[k], cc, aoMudar));
    div.append(lig.el, caneta.el, ...resto.map((i) => i.el));
    return () => {
      soNoModo(div, 'cores');
      lig.atualizar(); caneta.atualizar(); resto.forEach((i) => i.atualizar());
      caneta.el.hidden = !cc().ligado;
      resto.forEach((i) => { i.el.hidden = !cc().ligado; });
    };
  }

  const vistaFoto = criarVistaFoto({
    estado, sel, aoMudar: () => avisar(), separarFundo, canetas: () => CANETAS, girar,
    bitmap: () => (estado.img && bitmapDe === estado.img.url ? bitmap : (estado.img && (lendo ??= lerBitmap().then(() => { lendo = null; avisar(); }, () => { lendo = null; })), null)),
    fonte, prop: () => propDe(bitmap), plano: () => (bitmap && estado.img && bitmapDe === estado.img.url ? planoDe(bitmap) : null),
    // traço: a prévia ao vivo (~2 px/mm) picota a linha central e parece falha; a vista mostra a última conversão de verdade
    previa: () => (estado.conv.modo !== 'traco' ? previa : resultado && planoFeito ? { resultado, largura: planoFeito.largura, chave: chaveAtual() === chaveFeita ? chavePrevia() : '' } : null),
    pedirPrevia: () => { if (estado.conv.modo !== 'traco') pedirPrevia(); }, chavePrevia, ativo: () => els()[sel.ativo], novo: novoElemento,
  });

  return {
    estado,
    grupos: [
      { titulo: 'Arquivo', fixo: true, montar: montarEntrada },
      { titulo: 'Imagem', aberto: true, montar: montarImagem },
      { titulo: 'Canetas', montar: montarCanetas },
      { titulo: 'Foto', montar: montarFoto },
      { titulo: 'Traço', montar: montarTraco },
      { titulo: 'Elementos', montar: montarElementos },
      { titulo: 'Cores e paleta', montar: montarCores },
      { titulo: 'Hachura', montar: montarHachura },
      { titulo: 'Contorno', montar: montarContorno },
      { titulo: 'Papel', montar: montarSoPapel },
      { titulo: 'Máquina', nivel: 'avancado', montar: pExportar.montar },
    ],
    entrar() {},
    vista: (elemento) => vistaFoto.render(elemento),
    compor,
    barra: montarBarra,
  };
}
