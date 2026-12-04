// Oficinas Magias e Bestiário (pergaminho avulso ou livro corrido): estado, painéis e composição. O shell (app.js) monta os grupos e chama compor().
import { resolver, novoPersonagem, escritaDe } from '../personagem.js';
import { NEUTRA } from '../motor/mao.js';
import { PERFIS } from '../maquina/perfis.js';
import { magiaVazia } from '../magia.js';
import { monstroVazio, blocos as blocosMonstro } from '../monstro.js';
import { gerarAlfabeto, sigilo, LETRAS, CAIXA, PARAMS as PARAMS_ARCANO } from '../arcano/alfabeto.js';
import { comporGrimorio, CFG_PADRAO, PARAMS as PARAMS_SCROLL } from '../materiais/scroll.js';
import { papel } from '../materiais/documento.js';
import * as pPersonagem from './personagem.js';
import { montarSoPapel, construir } from './texto.js';
import { amostra } from '../layout.js';
import * as pExportar from './exportar.js';
import * as armazem from './armazem.js';
import { controle, dica, ligar } from './controle.js';
import { baixarJson } from './util.js';
import { sistemaDe } from '../ficha/simbolos.js';

const $ = (id) => document.getElementById(id);
const SALVOS = ['selecionadas', 'atual', 'papelCfg', 'cfg', 'estilo', 'simbolos', 'variacao'];
const NIVEIS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [String(n), n === 0 ? 'Truques' : `${n}º nível`]);
const unicos = (xs) => [...new Set(xs)].sort((a, b) => a.localeCompare(b, 'pt')).map((x) => [x, x]);

// O que muda entre as duas oficinas. `arquivo` = dados/<arquivo>.json e chave no armazém do navegador.
const TIPOS = {
  magias: {
    chave: 'grimorio.estado', arquivo: 'magias', item: 'magia', itens: 'magias', titulo: 'Magias', vazio: magiaVazia, sigilo: true, valido: (x) => 'nivel' in x,
    rotulo: (m) => `${m.nome} (${m.nivel})`, branco: 'Magia em branco', escolha: 'uma magia',
    filtros: [
      { aria: 'Nível', todos: 'Todos os níveis', valores: () => NIVEIS, ok: (m, v) => m.nivel === Number(v) },
      { aria: 'Classe', todos: 'Todas as classes', valores: (xs) => unicos(xs.flatMap((m) => m.classes)), ok: (m, v) => m.classes.includes(v) },
    ],
    campos: [
      ['nome', 'Nome'], ['linhaNivel', 'Linha de nível'], ['tempo', 'Tempo'], ['alcance', 'Alcance'], ['comp', 'Componentes'], ['duracao', 'Duração'],
      ['mec', 'Mecânica', 2], ['resumo', 'Resumo', 3], ['texto', 'Texto completo', 6], ['superior', 'Níveis superiores', 2],
    ],
  },
  bestiario: {
    chave: 'bestiario.estado', arquivo: 'bestiario', item: 'monstro', itens: 'monstros', titulo: 'Monstros', vazio: monstroVazio, sigilo: false, blocos: blocosMonstro, valido: (x) => 'ndNum' in x,
    rotulo: (m) => `${m.nome} (ND ${m.nd})`, branco: 'Monstro em branco', escolha: 'um monstro',
    filtros: [
      { aria: 'Nível de desafio', todos: 'Todo ND', valores: (xs) => [...new Map([...xs].filter((m) => m.ndNum >= 0).sort((a, b) => a.ndNum - b.ndNum).map((m) => [m.nd, [m.nd, `ND ${m.nd}`]])).values()], ok: (m, v) => m.nd === v },
      { aria: 'Tipo', todos: 'Todos os tipos', valores: (xs) => unicos(xs.map((m) => m.tipo)), ok: (m, v) => m.tipo === v },
    ],
    campos: [
      ['nome', 'Nome'], ['linhaTipo', 'Tipo, tamanho e tendência'], ['ca', 'Classe de armadura'], ['pv', 'Pontos de vida'], ['desl', 'Deslocamento'], ['nd', 'Nível de desafio'],
      ['atrib', 'Atributos', 2], ['extras', 'Perícias, sentidos, idiomas…', 4], ['ataques', 'Resumo (ataques)', 4], ['texto', 'Traços e ações', 8],
    ],
  },
};

// Os textos dos parâmetros falam de magia; no bestiário viram monstro.
const TROCAS = [[' O sigilo codifica nível, escola e componentes.', ''], ['(nível, tempo, alcance)', '(tipo, CA, PV, atributos)'], [/(uma|cada) magia/g, (_, a) => `${a === 'uma' ? 'um' : a} monstro`],
  [/da magia/g, 'do monstro'], [/ a magia/g, ' o monstro'], ['uma depois da outra', 'um depois do outro'], ['e a seguinte', 'e o seguinte'], ['mais compacta', 'mais compacto'], [/as magias/g, 'os monstros'], [/magias/g, 'monstros'], [/magia/g, 'monstro'], [/grimório/g, 'bestiário']];
const trocarTexto = (s) => TROCAS.reduce((t, [de, para]) => t.replace(de, para), s);
const PA = Object.fromEntries(PARAMS_ARCANO.map((p) => [p.chave, p]));

// el('label', { className: 'x' }, 'texto', filho...) cria o elemento, aplica as propriedades e anexa os filhos.
function el(tag, props = {}, ...filhos) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...filhos.filter((f) => f != null));
  return e;
}

export function criar(tipo = 'magias') {
  const T = TIPOS[tipo];
  const CHAVE = T.chave;
  const PS = Object.fromEntries(PARAMS_SCROLL.map((p) => [p.chave, T.sigilo ? p : { ...p, rotulo: trocarTexto(p.rotulo), ajuda: trocarTexto(p.ajuda) }]));
  const estado = {
    magias: [],            // catálogo carregado de dados/<arquivo>.json ou importado (magias ou monstros)
    selecionadas: [],      // cópias editáveis dos itens escolhidos
    atual: 0,              // índice do item em edição
    paginaNome: 'A6', papelCfg: undefined,
    cfg: structuredClone(CFG_PADRAO),
    estilo: { seed: 1, curva: 0.4, complexidade: 0.5 },
    simbolos: { letras: {}, sigilos: {} },
    personagem: null, variacao: 'normal',
    fontes: {},
    // usados pelos painéis de exportação (ui/exportar.js) e pelo shell
    perfil: structuredClone(PERFIS.megaS), perfilNome: 'megaS', otimizar: true, trajeto: false,
    paginaAtual: 0, resultado: null, pagina: null, oficina: tipo, doc: null,
  };

  try {
    Object.assign(estado, JSON.parse(localStorage.getItem(CHAVE)) ?? {});
    estado.cfg = { ...structuredClone(CFG_PADRAO), ...estado.cfg };
  } catch { /* estado salvo ilegível: começa do zero */ }
  Object.assign(estado, pExportar.maquinaSalva()); // última máquina escolhida
  estado.personagem = novoPersonagem();
  const variacaoSalva = estado.variacao;
  try { pPersonagem.restaurar(estado); } catch { /* usa personagem novo */ }
  if (variacaoSalva === '' || variacaoSalva in (estado.personagem.variacoes ?? {})) estado.variacao = variacaoSalva;
  // folhaNome/paisagem/margem: formato salvo antes da padronização do papel
  if (estado.papelCfg) { estado.pagina = construir(estado.papelCfg); estado.paginaNome = estado.papelCfg.papel; }
  else { estado.paginaNome = estado.folhaNome ?? 'A6'; estado.pagina = papel(estado.paginaNome, { paisagem: estado.paisagem, margem: estado.margem }); }

  function salvar() {
    try {
      localStorage.setItem(CHAVE, JSON.stringify(Object.fromEntries(SALVOS.map((k) => [k, estado[k]]))));
    } catch (e) { $('erro').textContent = `Não foi possível salvar no navegador: ${e.message}`; }
  }

  function contexto() {
    const arcano = gerarAlfabeto(estado.estilo, estado.simbolos.letras);
    return {
      fontes: { ...estado.fontes, arcano },
      mao: resolver(estado.personagem, estado.variacao || null),
      maoArcana: { ...NEUTRA, base: [{ fonte: 'arcano', peso: 1 }], seed: estado.estilo.seed },
      sigilos: estado.simbolos.sigilos,
      seed: estado.estilo.seed,
      sistema: sistemaDe(estado.personagem), // sistema de símbolos do personagem (oficina Símbolos)
      blocos: T.blocos,
    };
  }

  // Contexto das prévias dos controles.
  const ctx = () => ({
    ...contexto(),
    papel: estado.pagina,
    estilo: estado.estilo,
    magia: (T.sigilo && estado.selecionadas[estado.atual]) || magiaVazia(),
    escrever: (m, t, o) => amostra({ ...estado.fontes, arcano: gerarAlfabeto(estado.estilo, estado.simbolos.letras) }, m, t, o),
    perfil: estado.perfil,
  });

  // ---------- painel da lista (magias ou monstros) ----------
  function painelLista(raiz, aoMudar) {
    const busca = el('input', { type: 'search', placeholder: 'Buscar por nome (pt ou en)…', ariaLabel: `Buscar ${T.item}` });
    const filtros = T.filtros.map((f) => ({ ...f, sel: el('select', { ariaLabel: f.aria }, new Option(f.todos, '')) }));
    const achados = el('div', { className: 'achados' });
    const lista = el('ol', { className: 'selecionadas' });
    const semDados = el('p', { hidden: true }, `Sem dados de ${T.itens} nesta cópia da página. Importe um ${T.arquivo}.json (gerado por scripts/gerar-${T.arquivo}.mjs) ou crie ${T.itens} em branco. `);
    const arquivo = el('input', { type: 'file', accept: '.json', ariaLabel: `Arquivo ${T.arquivo}.json` });
    arquivo.addEventListener('change', async () => {
      const f = arquivo.files[0]; arquivo.value = '';
      if (!f) return;
      try {
        const dados = JSON.parse(await f.text());
        if (!Array.isArray(dados) || !dados[0]?.nome || !T.valido(dados[0])) throw new Error(`não é um ${T.arquivo}.json`);
        estado.magias = dados;
        aoMudar();
        // fica guardado neste navegador: na próxima visita a lista já está carregada
        try { await armazem.gravar(T.arquivo, dados); } catch (e) { $('erro').textContent = `Os dados foram carregados, mas não ficaram salvos no navegador: ${e.message}`; }
      } catch (e) { $('erro').textContent = `Importação falhou: ${e.message}`; }
    });
    semDados.append(arquivo);

    const adicionar = (m) => {
      const copia = structuredClone(m);
      if (estado.selecionadas.some((s) => s.id === copia.id)) copia.id += '-' + Date.now();
      estado.selecionadas.push(copia);
      estado.atual = estado.selecionadas.length - 1;
      aoMudar();
    };
    const filtrar = () => {
      const q = busca.value.trim().toLowerCase();
      const ok = estado.magias.filter((m) =>
        (!q || m.nome.toLowerCase().includes(q) || m.nomeEn.toLowerCase().includes(q))
        && filtros.every((f) => f.sel.value === '' || f.ok(m, f.sel.value)));
      achados.replaceChildren(...ok.slice(0, 40).map((m) =>
        el('button', { type: 'button', title: m.nomeEn, onclick: () => adicionar(m) }, T.rotulo(m))));
      if (ok.length > 40) achados.append(el('small', {}, ` +${ok.length - 40}: refine a busca`));
    };
    for (const c of [busca, ...filtros.map((f) => f.sel)]) c.addEventListener('input', filtrar);

    raiz.append(semDados, busca, el('div', { className: 'linha-botoes' }, ...filtros.map((f) => f.sel)), achados,
      el('h3', {}, 'Escolhidas'), lista,
      el('div', { className: 'linha-botoes' },
        el('button', { type: 'button', onclick: () => adicionar(T.vazio()) }, T.branco),
        el('button', { type: 'button', onclick: () => { if (!confirm(`Limpar os ${estado.selecionadas.length} itens da lista?`)) return; estado.selecionadas = []; estado.atual = 0; aoMudar(); } }, 'Limpar lista')));

    let nItens = -1;
    return () => {
      semDados.hidden = estado.magias.length > 0;
      if (nItens !== estado.magias.length) {
        nItens = estado.magias.length;
        for (const f of filtros) f.sel.replaceChildren(new Option(f.todos, ''), ...f.valores(estado.magias).map(([v, r]) => new Option(r, v)));
        filtrar();
      }
      lista.replaceChildren(...estado.selecionadas.map((m, i) => {
        const mover = (d) => () => {
          const [x] = estado.selecionadas.splice(i, 1);
          estado.selecionadas.splice(i + d, 0, x);
          estado.atual = i + d;
          aoMudar();
        };
        return el('li', { className: i === estado.atual ? 'atual' : '' },
          el('button', { type: 'button', className: 'nome', onclick: () => { estado.atual = i; aoMudar(); } }, m.nome),
          el('button', { type: 'button', title: 'Subir', ariaLabel: `Subir ${m.nome}`, disabled: i === 0, onclick: mover(-1) }, '↑'),
          el('button', { type: 'button', title: 'Descer', ariaLabel: `Descer ${m.nome}`, disabled: i === estado.selecionadas.length - 1, onclick: mover(1) }, '↓'),
          el('button', { type: 'button', title: 'Remover', ariaLabel: `Remover ${m.nome}`, onclick: () => { estado.selecionadas.splice(i, 1); estado.atual = Math.max(0, Math.min(estado.atual, estado.selecionadas.length - 1)); aoMudar(); } }, '✕'));
      }));
    };
  }

  // ---------- painel Editar (magia ou monstro) ----------
  function painelEditar(raiz, aoMudar) {
    const vazio = el('p', {}, `Escolha ${T.escolha} na lista acima.`);
    const form = el('div');
    const sincs = [];
    const m = () => estado.selecionadas[estado.atual];
    for (const [chave, rotulo, linhas] of T.campos) {
      const c = linhas ? el('textarea', { rows: linhas }) : el('input', { type: 'text' });
      c.addEventListener('input', () => { m()[chave] = c.value; aoMudar(); });
      form.append(el('label', {}, rotulo + ' ', c));
      sincs.push(() => { if (c.value !== (m()[chave] ?? '')) c.value = m()[chave] ?? ''; });
    }
    raiz.append(vazio, form);
    const pronto = () => {
      vazio.hidden = !!m();
      form.hidden = !m();
      if (m()) sincs.forEach((s) => s());
    };
    if (!T.sigilo) return pronto;
    // O controle só existe com magia escolhida; sem ela, ler() devolve o padrão.
    const ctrls = ['nivel', 'escola', 'conc', 'ritual'].map((chave) =>
      controle(PA[chave], { ler: () => m()?.[chave] ?? PA[chave].padrao, gravar: (v) => { if (m()) m()[chave] = v; }, ctx }, aoMudar));
    form.append(
      el('h3', {}, 'Sigilo ', dica('O sigilo codifica a magia: pontas = nível + 2, miolo = escola, anel duplo = concentração, dentes no anel = ritual, marcas no anel = componentes V, S e M.', 'Sigilo')),
      ...ctrls.map((c) => c.el));
    sincs.push(...ctrls.map((c) => c.atualizar));
    return pronto;
  }

  // ---------- painel Folha ----------
  function painelFolha(raiz, aoMudar) {
    const cfg = () => estado.cfg;
    const ctrls = [
      ...['porPagina', 'separador', 'completo', 'escala', 'minimo', ...(T.sigilo ? ['sigilo'] : []), 'moldura'].map((c) => controle(PS[c], ligar(cfg, c, ctx), aoMudar)),
    ];
    raiz.append(...ctrls.map((c) => c.el));
    const sep = ctrls.find((c) => c.el.dataset.chave === 'separador');
    return () => { ctrls.forEach((c) => c.atualizar()); sep.el.hidden = estado.cfg.porPagina; };
  }

  // ---------- painel Escrita ----------
  function painelEscrita(raiz, aoMudar) {
    const cifrar = (chave, campo) => controle(PS[chave], { ler: () => estado.cfg.cifrar[campo], gravar: (v) => { estado.cfg.cifrar[campo] = v; }, ctx }, aoMudar);
    const estilo = () => estado.estilo;
    const ctrls = [
      cifrar('cifrarNome', 'nome'), cifrar('cifrarFicha', 'ficha'), cifrar('cifrarEfeito', 'efeito'),
      controle(PS.chave, ligar(() => estado.cfg, 'chave', ctx), aoMudar),
      ...['seed', 'curva', 'complexidade'].map((c) => controle(PA[c], ligar(estilo, c, ctx), aoMudar)),
    ];
    raiz.append(
      el('h3', {}, 'Escrever em alfabeto arcano ', dica('O bloco marcado sai no alfabeto inventado, sem acentos e em minúsculas. Plote também a chave para os jogadores decifrarem.', 'Alfabeto arcano')),
      ...ctrls.map((c) => c.el));
    const importar = el('input', { type: 'file', accept: '.json', hidden: true });
    importar.addEventListener('change', async () => {
      const f = importar.files[0]; importar.value = '';
      if (!f) return;
      try {
        const d = JSON.parse(await f.text());
        if (!d.estilo || !d.simbolos?.letras || !d.simbolos?.sigilos) throw new Error('arquivo sem estilo/simbolos');
        estado.estilo = d.estilo;
        estado.simbolos = d.simbolos;
        aoMudar();
      } catch (e) { $('erro').textContent = `Importação falhou: ${e.message}`; }
    });
    raiz.append(el('div', { className: 'linha-botoes' },
      el('button', { type: 'button', onclick: () => { estado.estilo.seed = Math.floor(Math.random() * 100000); aoMudar(); } }, 'Sortear tradição'),
      el('button', { type: 'button', onclick: () => abrirEditor(aoMudar) }, 'Desenhar símbolos…'),
      el('button', { type: 'button', onclick: () => {
        baixarJson(`tradicao-${estado.estilo.seed}.json`, { estilo: estado.estilo, simbolos: estado.simbolos });
      } }, 'Exportar tradição'),
      el('button', { type: 'button', onclick: () => importar.click() }, 'Importar tradição'), importar));
    if (T.sigilo) raiz.append(el('p', {}, 'O desenho dos sigilos segue o sistema de símbolos do personagem. ', el('a', { href: '#simbolos' }, 'Editar sistema de símbolos ›')));

    return () => ctrls.forEach((c) => c.atualizar());
  }

  // ---------- editor de símbolos (letras do alfabeto e sigilo da magia atual) ----------
  function abrirEditor(aoMudar) {
    const dlg = $('editor');
    const magia = T.sigilo ? estado.selecionadas[estado.atual] : null; // monstro não tem sigilo
    const alvo = el('select', { ariaLabel: 'Símbolo a desenhar' },
      ...(magia ? [new Option(`Sigilo: ${magia.nome}`, 'sigilo')] : []),
      ...[...LETRAS].map((ch) => new Option(`Letra ${ch.toUpperCase()}`, ch)));
    const NS = 'http://www.w3.org/2000/svg';
    const tela = document.createElementNS(NS, 'svg');
    tela.classList.add('tela');
    const estadoEd = el('span');
    let tracos = [], ehSigilo = false, desenhando = null;

    // Letras vivem em unidades da fonte com y para cima; na tela o y desce.
    const paraTela = ([x, y]) => (ehSigilo ? [x, y] : [x, CAIXA.altura - y]);
    const daTela = paraTela; // a mesma conta desfaz a inversão
    const gerado = () => (ehSigilo ? sigilo(magia, estado.estilo.seed) : gerarAlfabeto(estado.estilo).glifos[alvo.value].tracos);
    const salvo = () => (ehSigilo ? estado.simbolos.sigilos[magia.id] : estado.simbolos.letras[alvo.value]);

    const desenhar = () => {
      const guia = ehSigilo
        ? '<circle cx="0" cy="0" r="1" class="guia"/><circle cx="0" cy="0" r="0.02" class="guia"/>'
        : `<rect x="0" y="0" width="${CAIXA.largura}" height="${CAIXA.altura}" class="guia"/>`;
      tela.setAttribute('viewBox', ehSigilo ? '-1.1 -1.1 2.2 2.2' : `-80 -80 ${CAIXA.largura + 160} ${CAIXA.altura + 160}`);
      tela.innerHTML = guia; // guia é fixo; os traços (vindos de arquivo importado) entram só por setAttribute
      for (const t of tracos) {
        const pl = document.createElementNS(NS, 'polyline');
        pl.setAttribute('points', t.map((p) => paraTela(p).map(Number).join(',')).join(' '));
        tela.append(pl);
      }
      tela.style.setProperty('--traco', ehSigilo ? '0.02' : '10');
      estadoEd.textContent = salvo() ? 'desenhado à mão' : 'gerado';
    };
    const carregar = () => {
      ehSigilo = alvo.value === 'sigilo';
      tracos = structuredClone(salvo() ?? gerado());
      desenhar();
    };
    const ponto = (ev) => {
      const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(tela.getScreenCTM().inverse());
      const casas = ehSigilo ? 1000 : 1;
      return daTela([p.x, p.y]).map((v) => Math.round(v * casas) / casas);
    };
    tela.addEventListener('pointerdown', (ev) => {
      tela.setPointerCapture(ev.pointerId);
      desenhando = [ponto(ev)];
      tracos.push(desenhando);
    });
    tela.addEventListener('pointermove', (ev) => {
      if (!desenhando) return;
      const p = ponto(ev), u = desenhando[desenhando.length - 1];
      if (Math.hypot(p[0] - u[0], p[1] - u[1]) < (ehSigilo ? 0.03 : 15)) return; // ignora tremidas do mouse
      desenhando.push(p);
      desenhar();
    });
    const soltar = () => {
      if (desenhando && desenhando.length < 2) tracos.pop();
      desenhando = null;
      desenhar();
    };
    tela.addEventListener('pointerup', soltar);
    tela.addEventListener('pointercancel', soltar);
    alvo.addEventListener('change', carregar);

    const gravar = () => {
      if (ehSigilo) estado.simbolos.sigilos[magia.id] = tracos; else estado.simbolos.letras[alvo.value] = tracos;
      tracos = structuredClone(tracos);
      desenhar();
      aoMudar();
    };
    const reverter = () => {
      if (ehSigilo) delete estado.simbolos.sigilos[magia.id]; else delete estado.simbolos.letras[alvo.value];
      carregar();
      aoMudar();
    };
    dlg.replaceChildren(
      el('div', { className: 'linha-botoes' }, alvo, estadoEd),
      tela,
      el('p', {}, 'Arraste para desenhar. Cada arrastada é um traço da caneta.'),
      el('div', { className: 'linha-botoes' },
        el('button', { type: 'button', onclick: () => { tracos.pop(); desenhar(); } }, 'Desfazer traço'),
        el('button', { type: 'button', onclick: () => { tracos = []; desenhar(); } }, 'Limpar'),
        el('button', { type: 'button', onclick: gravar }, 'Salvar símbolo'),
        el('button', { type: 'button', onclick: reverter }, 'Voltar ao gerado'),
        el('button', { type: 'button', onclick: () => dlg.close() }, 'Fechar')));
    carregar();
    dlg.showModal();
  }

  let primeira = true;
  async function entrar(oficina) {
    estado.oficina = oficina;
    if (!primeira) return;
    primeira = false;
    try {
      const r = await fetch(`dados/${T.arquivo}.json`);
      if (r.ok) estado.magias = await r.json();
    } catch { /* sem dados no servidor (Pages): usa os dados importados antes */ }
    if (!estado.magias.length) estado.magias = (await armazem.ler(T.arquivo)) ?? [];
  }

  // erro sobe para app.renderizar, que mostra (antes ficava escrito aqui e era apagado logo depois)
  function compor() {
    const ctx = contexto();
    const r = comporGrimorio(estado.selecionadas, ctx, { ...estado.cfg, ...(T.sigilo ? {} : { sigilo: 0 }), ...escritaDe(ctx.mao, estado.cfg.escala ?? CFG_PADRAO.escala), papel: estado.pagina });
    estado.resultado = r;
    salvar();
    const linhas = estado.selecionadas.map((m) => {
      const modo = r.modos[m.id];
      return `${m.nome}: ${modo.completo ? 'texto completo' : 'resumo'}, letra de ${modo.tamanho} mm`;
    });
    return { ...r, avisos: [...linhas, ...r.avisos.map((a) => 'Aviso: ' + a)] };
  }

  const grupo = (titulo, painel, extra) => ({ titulo, ...extra, montar: (raiz, _estado, aoMudar) => painel(raiz, aoMudar) });
  return {
    estado,
    grupos: [
      { titulo: 'Personagem', montar: pPersonagem.montar },
      grupo(T.titulo, painelLista),
      grupo(`Editar ${T.item}`, painelEditar),
      { titulo: 'Papel', montar: montarSoPapel },
      grupo(`${T.item[0].toUpperCase()}${T.item.slice(1)} na folha`, painelFolha, { aberto: true }),
      grupo('Arcano', painelEscrita),
      { titulo: 'Máquina', nivel: 'avancado', montar: pExportar.montar },
    ],
    entrar,
    compor,
    barra: pExportar.montarBarra,
  };
}
