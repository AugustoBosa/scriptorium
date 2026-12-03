import '@fontsource/eb-garamond/400.css';
import '@fontsource/eb-garamond/500.css';
import '@fontsource/eb-garamond/400-italic.css';
import './tema.css';
import { parseFonte, FONTES } from '../fonte.js';
import { PERFIS } from '../maquina/perfis.js';
import { papel, deTracos } from '../materiais/documento.js';
import { novoPersonagem } from '../personagem.js';
import { EXEMPLOS, trocarExemplo, aplicarVisual } from '../materiais/exemplos.js';
import { AJUDA } from '../ajuda.js';
import { dica } from './controle.js';
import { desenhar, listar } from './previa.js';
import { ligarArrasto } from './arrastar.js';
import { posicionarNota } from '../materiais/notas.js';
import * as pPersonagem from './personagem.js';
import * as pTexto from './texto.js';
import * as pExportar from './exportar.js';
import { criar as criarGrimorio } from './grimorio.js';
import { criar as criarSimbolos } from './simbolos.js';
import { criar as criarImagem } from './imagem.js';
import * as pMat from './materiais.js';
import { montar as montarMesa, desenharMesa, mesaLigada } from './mesa.js';
import { montar as montarInicio } from './inicio.js';
import { montar as montarPersonagens } from './personagens.js';
import { montar as montarFicha } from './ficha.js';
import { montar as montarBiblioteca, gravarMaterial, novoId } from './biblioteca.js';
import { montarColeta, comporDeColeta, coleta0 } from './letra.js';
import * as trabalho from './trabalho.js';
import { NOMES_OFICINA } from './util.js';

const OFICINAS = { carta: 'escrita', livro: 'escrita', magias: 'grimorio', simbolos: 'simbolos', letra: 'coleta', imagem: 'imagem' };
const ANTIGAS = { scroll: true, grimorio: false }; // rota antiga → porPagina em #magias
const PAGINAS = { inicio: montarInicio, personagens: montarPersonagens, biblioteca: montarBiblioteca, ficha: montarFicha };
const NOMES = { inicio: 'Início', personagens: 'Personagens', biblioteca: 'Biblioteca', ficha: 'Criar personagem', ...NOMES_OFICINA };
const VAZIO = { magias: 'Escolha uma magia na lista.', carta: 'Escreva o texto no painel Texto.', livro: 'Escreva o texto no painel Texto.', simbolos: 'Sem magias de amostra: importe um magias.json na oficina Magias.', letra: 'Nada para plotar.', imagem: 'Escolha uma imagem no painel Imagem e clique em Converter.' };
const COMPARTILHADAS = ['fontes', 'nomesFontes', 'personagem', 'perfilNome', 'perfil', 'otimizar', 'trajeto', 'mesa'];
const $ = (id) => document.getElementById(id);

const lerJSON = (chave) => { try { return JSON.parse(localStorage.getItem(chave)); } catch { return null; } };
const ui = lerJSON('writer.ui') ?? {};
const salvarUi = () => { try { localStorage.setItem('writer.ui', JSON.stringify(ui)); } catch { /* sem storage: segue */ } };

async function baixar(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`não foi possível carregar ${url} (HTTP ${r.status})`);
  return r;
}

// ---- instâncias ----
function criarEscrita() {
  const estado = {
    fontes: {}, nomesFontes: FONTES, personagem: novoPersonagem(), variacao: 'normal', comparar: false, variacaoB: 'normal',
    texto: EXEMPLOS.anotacao, exemplo: 'anotacao',
    paginaNome: 'A5', pagina: papel('A5'), opcoes: { escala: 1, alinhamento: 'esquerda', colunas: 1 },
    perfil: structuredClone(PERFIS.megaS), perfilNome: 'megaS', otimizar: true, trajeto: false, paginaAtual: 0,
    carta: pMat.carta0(), livro: pMat.livro0(),
  };
  try { pPersonagem.restaurar(estado); } catch { /* usa personagem novo */ }
  trabalho.restaurar('escrita', estado);
  Object.assign(estado, pExportar.maquinaSalva()); // última máquina escolhida
  return {
    estado,
    grupos: [
      { titulo: 'Personagem', montar: pPersonagem.montar },
      { titulo: 'Texto', montar: pTexto.montar },
      { titulo: 'Papel e aparência', montar: pTexto.montarPapel },
      { titulo: 'Notas', aberto: true, montar: pMat.montarCarta },
      { titulo: 'Livro', so: 'livro', aberto: true, montar: pMat.montarLivro },
      { titulo: 'Máquina', nivel: 'avancado', montar: pExportar.montar },
    ],
    entrar(oficina) {
      estado.opcoes.colunas = oficina === 'livro' ? (estado.colunasLivro ?? 2) : 1;
      const tipo = oficina === 'livro' ? 'livro' : estado.carta.tipo;
      estado.texto = trocarExemplo(estado.texto, estado.exemplo, tipo);
      estado.exemplo = tipo;
      aplicarVisual(estado, tipo);
      if (oficina === 'livro') estado.colunasLivro ??= 2;
    },
    compor: () => pMat.comporEscrita(estado, estado.variacao),
    composB: () => pMat.comporEscrita(estado, estado.variacaoB),
    barra: pExportar.montarBarra,
  };
}

function criarColeta() {
  const estado = {
    paginaNome: 'A5', variacao: 'normal', col: coleta0(),
    personagem: novoPersonagem(), fontes: {}, perfil: structuredClone(PERFIS.megaS), perfilNome: 'megaS', otimizar: true, trajeto: false, paginaAtual: 0,
  };
  Object.assign(estado, pExportar.maquinaSalva()); // última máquina escolhida
  estado.pagina = papel('A5'); // A5 cabe na mesa da Mega S (210×210)
  trabalho.restaurar('coleta', estado);
  return {
    estado,
    grupos: [
      { titulo: 'Folhas de coleta', montar: montarColeta },
      { titulo: 'Papel', montar: pTexto.montarSoPapel },
      { titulo: 'Máquina', nivel: 'avancado', montar: pExportar.montar },
    ],
    entrar() {},
    compor: () => comporDeColeta(estado),
    barra: pExportar.montarBarra,
  };
}

const FABRICAS = { escrita: criarEscrita, grimorio: criarGrimorio, simbolos: criarSimbolos, coleta: criarColeta, imagem: criarImagem };
const insts = {}; // nome → instância
const vistas = new Map(); // instância → { detalhes, barra, atualizar: [] }
let atual = null, fontesCarregadas = null, ticket = 0, vindoDePagina = false, porPaginaPedido = null, materialAberto = false;
const paginasAtualizar = {}; // id → atualizar() da página, montada uma vez

// Quem escreve este material: o personagem é escolhido no painel Personagem e editado na aba Personagens.
function escritoPor(e) {
  const p = $('escrito-por');
  if (!e.personagem || e.oficina === 'letra' || e.oficina === 'imagem') { p.hidden = true; return; }
  const editar = document.createElement('a');
  editar.href = '#personagens';
  editar.textContent = 'Editar personagem ›';
  const nome = document.createElement('strong');
  nome.textContent = e.personagem.nome || 'sem nome';
  p.hidden = false;
  p.replaceChildren('Escrito por ', nome, e.variacao ? ` · perfil ${e.variacao}` : '', ' ', editar);
}

// ---- render ----
function renderizar() {
  const inst = atual;
  if (!inst) return;
  const e = inst.estado, escrita = inst.composB && ['carta', 'livro'].includes(e.oficina);
  let r, rB = null;
  try {
    r = inst.compor();
    if (escrita && e.comparar) rB = inst.composB();
    $('erro').textContent = '';
  } catch (err) {
    $('erro').textContent = `Erro: ${err.message}`;
    return;
  }
  const emDoc = (x) => (x.paginas[0]?.camadas ? x : deTracos(x.paginas.length ? x.paginas : [[]], e.pagina, { avisos: x.avisos }));
  e.doc = emDoc(r);
  const docB = rB && emDoc(rB);

  escritoPor(e);
  const total = Math.max(1, r.paginas.length, rB?.paginas.length ?? 0);
  e.paginaAtual = Math.min(Math.max(0, e.paginaAtual), total - 1);
  $('pag-info').textContent = `Página ${e.paginaAtual + 1} de ${total}`;
  $('pag-ant').disabled = e.paginaAtual <= 0;
  $('pag-prox').disabled = e.paginaAtual >= total - 1;

  const opc = { pagina: e.paginaAtual, trajeto: e.trajeto, otimizar: e.otimizar };
  const foto = ui.vista === 'foto' && !!inst.vista, mesa = ui.vista === 'mesa' || foto; // foto: vista própria da oficina (Imagem)
  document.querySelector('.paginas').hidden = foto || (ui.vista === 'mesa' && mesaLigada(e)); // sem imposição, a mesa mostra a página atual
  $('vista-foto').hidden = !inst.vista;
  for (const v of ['pagina', 'mesa', 'foto']) $('vista-' + v).setAttribute('aria-pressed', String(v === (foto ? 'foto' : ui.vista === 'mesa' ? 'mesa' : 'pagina')));
  aplicarZoom();
  if (foto) inst.vista($('previa'), e); else if (mesa) desenharMesa($('previa'), e); else desenhar($('previa'), e.doc, opc);
  if (!mesa && typeof e.texto === 'string') ligarArrasto($('previa'), e.doc.paginas[e.paginaAtual]?.notas, (k, pos) => { e.texto = posicionarNota(e.texto, k, pos); aoMudar(); });
  if (!mesa && e.doc.paginas.every((p) => p.camadas.every((c) => !c.tracos.length))) $('previa').insertAdjacentHTML('beforeend', `<p class="vazio">${VAZIO[e.oficina] ?? 'Nada para desenhar ainda.'}</p>`);
  $('rotulo-a').hidden = !escrita;
  $('rotulo-a').textContent = escrita ? `Variação: ${e.variacao || 'mão base'}` : '';
  $('previa-b-bloco').hidden = !docB || mesa;
  $('previas').classList.toggle('comparando', !!docB);
  { const mw = parseFloat($('previa').style.maxWidth); if (mw) $('previa').style.maxWidth = `${mw * zoom()}px`; } // a largura máxima da página cresce com o zoom
  if (docB && !mesa) {
    desenhar($('previa-b'), docB, opc);
    const mw = parseFloat($('previa-b').style.maxWidth); if (mw) $('previa-b').style.maxWidth = `${mw * zoom()}px`;
    $('rotulo-b').textContent = `Variação: ${e.variacaoB || 'mão base'}`;
  }

  const chaves = Object.keys(e.personagem?.variacoes ?? {});
  if (escrita) {
    if (!chaves.includes(e.variacaoB)) e.variacaoB = chaves.find((k) => k !== e.variacao) ?? chaves[0] ?? '';
    const selB = $('variacao-b'), assinatura = chaves.join('|');
    if (selB.dataset.chaves !== assinatura) { selB.replaceChildren(...chaves.map((k) => new Option(k, k))); selB.dataset.chaves = assinatura; }
    selB.value = e.variacaoB;
  }
  $('variacao-b').hidden = !docB;

  const sem = (a) => !String(a).startsWith('tolerancia de limites');
  listar($('avisos'), [...r.avisos.filter(sem), ...(rB ? rB.avisos.filter(sem).map((a) => `B: ${a}`) : [])]);
  if (inst.nome !== 'grimorio') trabalho.salvar(inst.nome, e); // o grimório salva o dele ao compor
  const v = vistas.get(inst);
  v.atualizar.forEach((f) => f());
  v.atualizarBarra();
}

let agendado = false;
function aoMudar() {
  if (agendado) return;
  agendado = true;
  requestAnimationFrame(() => { agendado = false; renderizar(); });
}

// ---- roteamento ----
function montarVista(inst) {
  const v = { detalhes: [], atualizar: [], barra: document.createElement('div') };
  inst.grupos.flatMap((g) => (g.titulo === 'Máquina' ? [{ titulo: 'Mesa e folha', nivel: 'basico', montar: montarMesa }, g] : [g])).forEach((g) => {
    if (g.fixo) { // fora do acordeão: sempre à vista no topo da barra lateral
      const d = document.createElement('div'); d.className = 'grupo-fixo'; d.setAttribute('aria-label', g.titulo); d.setAttribute('role', 'group');
      $('grupos').append(d); v.detalhes.push(d); v.atualizar.push(g.montar(d, inst.estado, aoMudar)); return;
    }
    const d = document.createElement('details'), s = document.createElement('summary'), corpo = document.createElement('div');
    s.textContent = g.titulo;
    d.append(s, corpo);
    d.name = 'grupos-' + inst.nome; // acordeão nativo: abrir uma seção fecha as outras
    if (g.aberto) d.dataset.aberto = '';
    if (g.nivel === 'avancado') d.dataset.nivel = 'avancado';
    if (g.so) d.dataset.so = g.so;
    $('grupos').append(d);
    v.detalhes.push(d);
    v.atualizar.push(g.montar(corpo, inst.estado, aoMudar));
  });
  $('exportar').append(v.barra);
  v.atualizarBarra = inst.barra(v.barra, inst.estado, aoMudar);
  vistas.set(inst, v);
}

async function rotear() {
  if (!fontesCarregadas) return;
  const id = location.hash.slice(1), minha = ++ticket;
  if (id === 'sigilos') { location.replace('#simbolos'); return; } // oficina fundida em Símbolos (frases livres)
  if (id in ANTIGAS) { porPaginaPedido = ANTIGAS[id]; location.replace('#magias'); return; }
  if (!OFICINAS[id] && !PAGINAS[id]) { location.replace('#inicio'); return; }
  const marcar = () => {
    const secao = ['letra', 'ficha'].includes(id) ? 'personagens' : id; // criar letra e ficha são parte de Personagens
    document.querySelectorAll('nav.oficinas a').forEach((a) => (a.getAttribute('href') === '#' + secao ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
    document.title = `Scriptorium — ${NOMES[id]}`;
    if ($('nav-oficinas').matches(':popover-open')) $('nav-oficinas').hidePopover();
  };
  document.querySelector('main').hidden = !!PAGINAS[id];
  for (const p in PAGINAS) $('vista-' + p).hidden = p !== id;
  if (PAGINAS[id]) {
    paginasAtualizar[id] ??= PAGINAS[id]($('vista-' + id), { fontes: fontesCarregadas, abrir: abrirMaterial });
    paginasAtualizar[id]();
    marcar();
    vindoDePagina = true;
    return;
  }
  const nome = OFICINAS[id];
  const inst = obter(nome);
  if (atual && atual !== inst) for (const c of COMPARTILHADAS) if (c in atual.estado && !(materialAberto && c === 'personagem')) inst.estado[c] = atual.estado[c]; // ponytail: cópia na troca; store único se duas oficinas ficarem visíveis juntas
  materialAberto = false;
  if (vindoDePagina) { try { pPersonagem.restaurar(inst.estado); } catch { /* mantém o personagem atual */ } vindoDePagina = false; }
  if (!atual) { inst.estado.fontes = fontesCarregadas; inst.estado.nomesFontes = FONTES; }
  inst.estado.oficina = id;
  if (porPaginaPedido != null && inst.estado.cfg) { inst.estado.cfg.porPagina = porPaginaPedido; porPaginaPedido = null; }
  await inst.entrar(id);
  if (minha !== ticket) return;
  if (!vistas.has(inst)) montarVista(inst);
  for (const [i, v] of vistas) {
    v.barra.hidden = i !== inst;
    v.detalhes.forEach((d) => { d.hidden = i !== inst || (!!d.dataset.so && d.dataset.so !== id); });
  }
  const visiveis = vistas.get(inst).detalhes.filter((d) => !d.hidden && d.tagName === 'DETAILS');
  if (!visiveis.some((d) => d.open)) (visiveis.findLast((d) => 'aberto' in d.dataset) ?? visiveis[0]).open = true;
  atual = inst;
  marcar();
  $('rotulo-comparar').hidden = nome !== 'escrita';
  inst.estado.paginaAtual = 0;
  if (inst.vista && !inst.viuVista) { inst.viuVista = true; ui.vista = 'foto'; } // a Imagem abre na vista Foto
  if (nome !== 'escrita') inst.estado.comparar = false;
  $('comparar').checked = !!inst.estado.comparar;
  renderizar();
}

// ---- biblioteca ----
function obter(nome) { return (insts[nome] ??= Object.assign(FABRICAS[nome](), { nome })); }

// Abre um material salvo: põe o trabalho na instância da oficina e vai até ela.
function abrirMaterial(m) {
  const inst = obter(OFICINAS[m.oficina]);
  trabalho.aplicar(inst.nome, inst.estado, m.estado);
  if (inst.nome === 'escrita') inst.estado.vistos = [...new Set([...(inst.estado.vistos ?? []), 'carta', 'anotacao', 'diario', 'livro'])]; // não sobrescreve o visual do material
  vindoDePagina = false; materialAberto = true; // o personagem do material vale, não o da aba nem o da oficina anterior
  if (location.hash === '#' + m.oficina) rotear(); else location.hash = '#' + m.oficina;
}

$('salvar-material').addEventListener('click', async () => {
  const e = atual?.estado;
  if (!e) return;
  const sugestao = `${NOMES[e.oficina]} — ${new Date().toLocaleDateString('pt-BR')}`;
  const nome = prompt('Nome do material na biblioteca', sugestao)?.trim();
  if (!nome) return;
  try {
    await gravarMaterial({ id: novoId(), nome, oficina: e.oficina, quando: Date.now(), estado: trabalho.instantaneo(atual.nome, e, { comPersonagem: true }) });
    $('salvo').textContent = `Salvo na biblioteca: ${nome}`;
  } catch (err) { $('erro').textContent = `Não foi possível salvar no navegador: ${err.message}`; }
});

// ---- zoom da prévia (página, mesa e foto): botões e Ctrl + roda, no ponto do mouse ----
const ZOOMS = [1, 1.5, 2, 3, 4, 6, 8];
const zoom = () => (ZOOMS.includes(ui.zoom) ? ui.zoom : 1);
function aplicarZoom() {
  const z = zoom();
  $('previas').style.setProperty('--zoom', z); $('previas').classList.toggle('com-zoom', z > 1);
  $('zoom-valor').textContent = `${Math.round(z * 100)} %`;
  $('zoom-menos').disabled = z <= ZOOMS[0]; $('zoom-mais').disabled = z >= ZOOMS.at(-1);
}
function mudarZoom(passo, ponto) {
  const box = $('previas'), z0 = zoom(), z = passo === 0 ? 1 : ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(z0) + passo))];
  if (z === z0) return;
  const r = box.getBoundingClientRect(), px = ponto ? ponto.x - r.left : box.clientWidth / 2, py = ponto ? ponto.y - r.top : box.clientHeight / 2;
  const ux = (box.scrollLeft + px) / z0, uy = (box.scrollTop + py) / z0; // ponto sob o mouse, em unidades de zoom 1
  ui.zoom = z; salvarUi(); renderizar();
  box.scrollLeft = ux * z - px; box.scrollTop = uy * z - py;
}
$('zoom-menos').addEventListener('click', () => mudarZoom(-1));
$('zoom-mais').addEventListener('click', () => mudarZoom(1));
$('zoom-valor').addEventListener('click', () => mudarZoom(0));
$('previas').addEventListener('wheel', (ev) => { if (!ev.ctrlKey) return; ev.preventDefault(); mudarZoom(ev.deltaY < 0 ? 1 : -1, { x: ev.clientX, y: ev.clientY }); }, { passive: false });
for (const v of ['pagina', 'mesa', 'foto']) $('vista-' + v).addEventListener('click', () => { ui.vista = v; salvarUi(); aoMudar(); });

// ---- nível e tema ----
const temaEfetivo = () => document.documentElement.dataset.tema ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'vela' : 'claro');
function pintarTema() {
  const vela = temaEfetivo() === 'vela';
  $('tema').textContent = vela ? 'Claro' : 'Vela';
  $('tema').setAttribute('aria-label', `Mudar para tema ${vela ? 'claro' : 'vela'}`);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(document.querySelector('header')).backgroundColor); // = --pergaminho do tema em uso
}
if (ui.tema) document.documentElement.dataset.tema = ui.tema;
document.body.dataset.nivel = ui.nivel === 'avancado' ? 'avancado' : 'basico';
document.querySelector(`input[name=nivel][value=${document.body.dataset.nivel}]`).checked = true;
pintarTema();
$('tema').addEventListener('click', () => {
  ui.tema = temaEfetivo() === 'vela' ? 'claro' : 'vela';
  document.documentElement.dataset.tema = ui.tema;
  pintarTema();
  salvarUi();
});
document.querySelectorAll('input[name=nivel]').forEach((i) => i.addEventListener('change', () => {
  if (!i.checked) return;
  document.body.dataset.nivel = ui.nivel = i.value;
  salvarUi();
}));

$('rotulo-comparar').append(' ', dica(AJUDA.comparar, 'comparar'));
$('comparar').addEventListener('change', (ev) => { atual.estado.comparar = ev.target.checked; aoMudar(); });
$('variacao-b').addEventListener('change', (ev) => { atual.estado.variacaoB = ev.target.value; aoMudar(); });
$('pag-ant').addEventListener('click', () => { atual.estado.paginaAtual -= 1; aoMudar(); });
$('pag-prox').addEventListener('click', () => { atual.estado.paginaAtual += 1; aoMudar(); });
window.addEventListener('hashchange', () => rotear().catch((e) => { $('erro').textContent = `Erro: ${e.message}`; }));

(async () => {
  try {
    const lidas = await Promise.all(FONTES.map(async (nome) => parseFonte(await (await baixar(`fontes/${nome}.svg`)).text(), nome)));
    fontesCarregadas = Object.fromEntries(FONTES.map((nome, i) => [nome, lidas[i]]));
  } catch (e) {
    $('erro').textContent = `Erro ao carregar: ${e.message}`;
    return;
  }
  await rotear();
})();
