// Oficina Imagem: uma imagem (desenho ou foto) vira hachuras por caneta + contorno. A conversão roda num Web Worker;
// só roda no botão Converter (com estimativa de tempo e barra de progresso). Saída: uma camada por caneta (um G-code por cor).
import { PERFIS } from '../maquina/perfis.js';
import { papel, CANETAS, BASE_CANETAS, chaveCaneta } from '../materiais/documento.js';
import { PADRAO, TIPOS_HACHURA, amostra } from '../imagem/motor.js';
import { corDaMistura, niveis } from '../imagem/cor.js';
import { ret } from '../geo.js';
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
  return { ...resto, largura: 100, contorno };
};

const ROTULO_TIPO = { paralela: 'paralelas', cruzada: 'cruzada', ondulada: 'ondulada', pontilhado: 'tracejada', serpentina: 'serpentina (menos levantadas)' };
const P = {
  largura: { chave: 'largura', nivel: 'basico', tipo: 'faixa', min: 20, max: 280, passo: 1, padrao: 100, unidade: 'mm', rotulo: 'largura do desenho',
    ajuda: 'Largura da imagem no papel. A altura segue a proporção. O desenho fica centralizado dentro das margens.' },
  foto: { chave: 'foto', nivel: 'basico', tipo: 'marca', rotulo: 'é uma foto',
    ajuda: 'Para fotos: borra um pouco antes de separar as cores e limpa mais as manchas. Desenhos e ilustrações ficam melhores desligado.' },
  pxmm: { chave: 'pxmm', nivel: 'avancado', tipo: 'opcao', rotulo: 'resolução', padrao: 4,
    ajuda: 'Pontos por milímetro usados na conversão. Mais pontos pegam detalhe fino, mas demoram mais.',
    opcoes: [3, 4, 6, 8].map((v) => ({ valor: v, rotulo: `${v} px/mm` })) },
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
  minimo: { chave: 'minimo', nivel: 'avancado', tipo: 'faixa', min: 0.5, max: 10, passo: 0.5, padrao: 3, unidade: 'mm', rotulo: 'contorno mínimo',
    ajuda: 'Pedaços de contorno menores que isto são descartados (sujeira, granulação).' },
};

// <select> de caneta que acompanha o estojo (o controle() padrão fixa as opções ao montar)
function seletorCaneta(rotulo, ler, gravar, aoMudar) {
  const l = el('label', 'linha-campo', rotulo + ' '), s = el('select');
  s.addEventListener('change', () => { gravar(s.value); aoMudar(); });
  l.append(s);
  return { el: l, atualizar() {
    const ks = Object.keys(CANETAS), sig = ks.map((k) => k + CANETAS[k].nome).join('|');
    if (s.dataset.sig !== sig) { s.replaceChildren(...ks.map((k) => new Option(CANETAS[k].nome, k))); s.dataset.sig = sig; }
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
  estado.conv = { ...conv0(), ...estado.conv, contorno: { ...conv0().contorno, ...estado.conv.contorno } };

  // ---- conversão no worker: só roda quando a pessoa clica em Converter ----
  let worker = null, pedido = 0, chaveFeita = null, resultado = null, erro = null, calculando = false, progresso = 0, t0 = 0, pxFeito = 0;
  let bitmap = null, bitmapDe = null, lendo = null, avisar = () => {};
  const lerBitmap = async () => {
    if (bitmapDe !== estado.img.url) { bitmap = await createImageBitmap(await (await fetch(estado.img.url)).blob()); bitmapDe = estado.img.url; }
    return bitmap;
  };
  const caixaDesenho = (b) => {
    const pg = estado.pagina, m = pg.margens, l = estado.conv.largura, a = (l * b.height) / b.width;
    return { x: m.esq + (pg.largura - m.esq - m.dir - l) / 2, y: m.topo + (pg.altura - m.topo - m.base - a) / 2, l, a };
  };
  const grade = (b) => { const c = caixaDesenho(b), pxmm = estado.conv.pxmm ?? 4; return { c, pxmm, w: Math.max(8, Math.round(c.l * pxmm)), h: Math.max(8, Math.round(c.a * pxmm)) }; };
  const chaveAtual = () => JSON.stringify([estado.img?.url.length, estado.img?.nome, estado.conv, estado.pagina, CANETAS]);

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
      const b = await lerBitmap(), { c, pxmm, w, h } = grade(b);
      const cv = new OffscreenCanvas(w, h), g = cv.getContext('2d');
      g.drawImage(b, 0, 0, w, h);
      const { data } = g.getImageData(0, 0, w, h);
      if (id !== pedido) return;
      pxFeito = w * h;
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
      worker.postMessage({ id, img: { largura: w, altura: h, dados: data }, op: { ...estado.conv, pxmm, x: c.x, y: c.y }, canetas: structuredClone(CANETAS) }, [data.buffer]);
    } catch (e) { if (id === pedido) { calculando = false; erro = e.message; avisar(); } }
  }
  function converter() {
    if (!estado.img || calculando) return;
    chaveFeita = chaveAtual(); calculando = true; progresso = 0; t0 = performance.now();
    avisar();
    calcular();
  }
  function compor() {
    const doc = (camadas, avisos) => ({ papel: estado.pagina, canetas: { ...CANETAS }, paginas: [{ camadas }], avisos });
    if (!estado.img) return doc([], []);
    const avisos = [...(erro ? [`Erro na conversão: ${erro}`] : []), ...(resultado?.avisos ?? [])];
    if (resultado && !calculando && chaveAtual() !== chaveFeita) avisos.unshift('Os ajustes mudaram: clique em Converter para atualizar a prévia.');
    if (resultado && estado.conv.largura > estado.pagina.largura - estado.pagina.margens.esq - estado.pagina.margens.dir) avisos.push('o desenho é mais largo que o espaço entre as margens');
    return doc(resultado?.camadas ?? [], avisos);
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

  function montarImagem(div, _e, aoMudar) {
    const arquivo = el('input'); arquivo.type = 'file'; arquivo.accept = 'image/*'; arquivo.setAttribute('aria-label', 'Arquivo de imagem');
    const nome = el('p', 'controle-nota'), mini = el('img', 'im-original'); mini.alt = 'Imagem original';
    arquivo.addEventListener('change', async () => {
      const f = arquivo.files[0];
      if (!f) return;
      try {
        const b = await createImageBitmap(f), k = Math.min(1, LADO_MAX / Math.max(b.width, b.height));
        const cv = new OffscreenCanvas(Math.round(b.width * k), Math.round(b.height * k)), g = cv.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(b, 0, 0, cv.width, cv.height); // transparente = papel
        const blob = await cv.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
        const url = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); });
        estado.img = { nome: f.name, url };
        resultado = null;
        aoMudar();
      } catch (e) { $('erro').textContent = `Não foi possível abrir a imagem: ${e.message}`; }
    });
    const itens = [ctrl(P.largura, c, aoMudar), ctrl(P.foto, c, aoMudar), controle(P.pxmm, { ler: () => c().pxmm ?? 4, gravar: (v) => { c().pxmm = v; }, ctx }, aoMudar)];
    div.append(arquivo, nome, mini, ...itens.map((i) => i.el));
    return () => {
      itens.forEach((i) => i.atualizar());
      nome.textContent = estado.img ? estado.img.nome : 'Nenhuma imagem. Escolha um desenho, emblema ou foto (PNG, JPG…).';
      mini.hidden = !estado.img;
      if (estado.img && mini.src !== estado.img.url) mini.src = estado.img.url;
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
    return () => itens.forEach((i) => i.atualizar());
  }

  function montarContorno(div, _e, aoMudar) {
    const lig = ctrl(P.ligado, cc, aoMudar);
    const caneta = seletorCaneta('caneta do contorno', () => cc().caneta, (v) => { cc().caneta = v; }, aoMudar);
    const resto = ['regioes', 'linhas', 'bordas', 'passadas', 'folga', 'limiar', 'sensib', 'minimo'].map((k) => ctrl(P[k], cc, aoMudar));
    div.append(lig.el, caneta.el, ...resto.map((i) => i.el));
    return () => {
      lig.atualizar(); caneta.atualizar(); resto.forEach((i) => i.atualizar());
      caneta.el.hidden = !cc().ligado;
      resto.forEach((i) => { i.el.hidden = !cc().ligado; });
    };
  }

  return {
    estado,
    grupos: [
      { titulo: 'Imagem', aberto: true, montar: montarImagem },
      { titulo: 'Canetas', montar: montarCanetas },
      { titulo: 'Cores e paleta', montar: montarCores },
      { titulo: 'Hachura', montar: montarHachura },
      { titulo: 'Contorno', montar: montarContorno },
      { titulo: 'Papel', montar: montarSoPapel },
      { titulo: 'Máquina', nivel: 'avancado', montar: pExportar.montar },
    ],
    entrar() {},
    compor,
    barra: montarBarra,
  };
}
