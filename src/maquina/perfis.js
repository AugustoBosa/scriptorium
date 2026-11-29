import { ROTULOS, AJUDA } from '../ajuda.js';
import { ret } from '../geo.js';
import { raioFolga } from './folga.js';
import { FOLGA_FONTES } from './folga-fontes.js';

const megaS = {
  nome: 'megaS', mesaX: 210, mesaY: 210,
  janela: { x0: 0, y0: 0, x1: 210, y1: 210 },
  zEscrita: 3, zLevantada: 6, zMin: 0,
  fDesenho: 2400, fViagem: 6000, fZ: 500,
  offsetX: 0, offsetY: 0,
  estaciona: { x: 0, y: 200, z: 15 },
  trocaCaneta: 'M0 Trocar caneta: {nome}',
  experimental: false,
  header: "G21\nG91\nG0 Z10 F500\nG90\nM412 S0\nG28 X Y\nG28 Z\nG0 Z6 F500\n",
  footer: "G0 Z15 F500\nG0 X0 Y200 F6000\nM84\n",
};

// ponytail: P2S nunca testada; header/footer montados pela descrição do fluxo (PESQUISA §1), sem M84
const p2s = {
  nome: 'p2s', mesaX: 256, mesaY: 256,
  janela: { x0: 48, y0: 55, x1: 255, y1: 255 },
  zEscrita: 17, zLevantada: 21, zMin: 16,
  fDesenho: 2400, fViagem: 6000, fZ: 500,
  offsetX: 0, offsetY: 0,
  estaciona: { x: 150, y: 60, z: 30 },
  trocaCaneta: '; Trocar caneta: {nome}\nM400 U1',
  experimental: true,
  header: "G21\nG90\nM106 S0\nG28\nG0 Z30 F500\nG0 X150 Y60 F6000\nM400 U1\n",
  footer: "G0 Z30 F500\nG0 X150 Y250 F6000\nM400 U1\n",
};

// Mega S com o porta-caneta de troca automática (hardware/pen_holder v4, branch hardware-pen-holder): 4 vagas na base, ímãs,
// doca D2 (munhões do suporte descem num trilho em "U" de postes de 40 mm). A caneta fica na frente do cabeçote ou do lado direito.
// ponytail: só `bico` foi medido (v5.1, suporte na frente); o resto é ESTIMATIVA do modelo 3D. Medir na máquina (cabeça à mão) antes do 1º uso e testar sem papel.
const PORTA = {
  bico: 70,        // eixo da caneta até o bico: medido numa plotagem real em 2026-11-28 (com 41,5 do modelo v4, tudo caiu ~28 mm para a frente; ±5 mm)
  vagas: [-65.4, -21.8, 21.8, 65.4], // XS: vagas a partir do centro da base (PASSO 43,6)
  pousada: 8.5,    // eixo da caneta pousada, fora da mesa, até a borda onde a base prende (BY0 + 5 = 3,5 + 5)
  livre: 16,       // da mesma borda até onde a caneta ativa escreve sem bater nas pousadas (3 na mesa + 10 da cunha + 3 de folga)
  lateral: 26.4,   // [lado] quanto o porta-caneta sai do lado do cabeçote (Y_CAB + 10 da cunha); no fim do X sobram 6 mm (FOLGA_X_FIM, MEDIR)
  assento: 6,      // bico com o suporte assentado na base, acima do Z de escrita: BASE_H 14 − ponta 8 abaixo do suporte
  subida: 46.5,    // do assento até o suporte passar sobre os postes da doca: POSTE_H 40,45 + 6
};
// troca: `eixo` = eixo em que as vagas se alinham; `base` = posição do bico no outro eixo, com o suporte na doca;
// `afasta` = quanto o bico se afasta da base para andar entre as vagas; `recuo` = curso lento que solta/pega pelos ímãs.
// Mudou o sentido na máquina? Troque o sinal de afasta e recuo.
const trocaMegaS = (eixo, base, afasta, recuo) => ({
  eixo, base, afasta, recuo,
  vagas: PORTA.vagas.map((v) => 105 + v), // base centrada na mesa de 210
  assento: PORTA.assento, // zAssento = zEscrita + assento (ou zAssento fixo, se medido)
  subida: PORTA.subida, // altura acima do assento para tirar os munhões do trilho dos postes
  fLento: 300,     // mm/min nos movimentos de encaixe
});
// caneta = posição da ponta em relação ao bico; janela = onde a ponta escreve, em coordenadas da mesa (onde o papel fica).
const megaSTroca = { // frente: base na borda da frente, a caneta não alcança o fundo da mesa
  ...structuredClone(megaS), nome: 'megaSTroca', experimental: true, folgaPonta: raioFolga(),
  caneta: { x: 0, y: -PORTA.bico },
  janela: { x0: 0, y0: PORTA.livre, x1: 210, y1: 210 - PORTA.bico },
  troca: trocaMegaS('X', PORTA.bico - PORTA.pousada, 40, 12),
};
const megaSTrocaLado = { // lado direito: base na borda direita; o X perde curso porque o suporte bate na estrutura
  ...structuredClone(megaS), nome: 'megaSTrocaLado', experimental: true, folgaPonta: raioFolga(),
  caneta: { x: PORTA.bico, y: 0 },
  janela: { x0: PORTA.bico, y0: 0, x1: Math.min(210 - PORTA.livre, 210 - PORTA.lateral + 6 + PORTA.bico), y1: 210 },
  troca: trocaMegaS('Y', 210 + PORTA.pousada - PORTA.bico, -40, -12),
};

// folgaPonta (mm): quanto a cabeça anda sem a ponta sair do lugar (src/maquina/folga.js). 0 ou ausente = sem limite de tamanho.
// Tamanho mínimo de letra legível com a folga do perfil, para as fontes da mão: { valor, sem } (sem = fontes que nem 15 mm salva).
// null quando o perfil não tem folga. ponytail: a tabela foi calculada com FOLGA_FONTES.r; outra folga pede rodar scripts/folga-ponta.mjs.
export function minimoTamanho(perfil, mao) {
  if (!(perfil?.folgaPonta > 0)) return null;
  const fontes = [...new Set((mao?.base ?? []).map((b) => b.fonte))].map((n) => [n, FOLGA_FONTES.fontes[n]]).filter(([, f]) => f);
  if (!fontes.length) return null;
  return { valor: Math.max(...fontes.map(([, f]) => f.minimo ?? 15)), sem: fontes.filter(([, f]) => f.minimo == null).map(([n]) => n) };
}

export const PERFIS = { megaS, megaSTroca, megaSTrocaLado, p2s, personalizado: { ...structuredClone(megaS), nome: 'personalizado' } };

// Perfil salvo (parcial, do localStorage) sobre os padrões do megaS; nunca compartilha objetos com PERFIS.
export function mesclarPerfil(salvo) {
  return { ...structuredClone(megaS), ...salvo, estaciona: { ...megaS.estaciona, ...salvo?.estaciona }, janela: salvo?.janela ?? null, nome: 'personalizado' };
}

export const janelaDe = (perfil) => perfil.janela ?? { x0: 0, y0: 0, x1: perfil.mesaX, y1: perfil.mesaY };

export function papelMaximo(perfil) {
  const j = janelaDe(perfil);
  return { largura: j.x1 - j.x0, altura: j.y1 - j.y0 };
}

export function cabeNaMaquina(papel, perfil) {
  const max = papelMaximo(perfil);
  if (papel.largura <= max.largura + 1e-6 && papel.altura <= max.altura + 1e-6) return { ok: true, motivo: '' };
  return {
    ok: false,
    motivo: `papel ${papel.largura}×${papel.altura} mm não cabe na janela útil ${max.largura}×${max.altura} mm do perfil ${perfil.nome}`,
  };
}

// Parâmetros editáveis. Prévia: desenhos esquemáticos em mm (semEscala nos que não são medidas reais).
const mesaEJanela = (p) => { const j = janelaDe(p); return { fundo: [ret(j.x0, j.y0, j.x1, j.y1)], foco: [ret(0, 0, p.mesaX, p.mesaY)] }; };
const cruz = (x, y) => [[[x - 3, y], [x + 3, y]], [[x, y - 3], [x, y + 3]]];
const haste = (v) => ({ fundo: [[[-15, 0], [15, 0]]], foco: [[[0, -v], [0, -v - 20]]] }); // linha do papel + caneta com a ponta a v mm acima
const vel = (v) => [[[0, 0], [v / 60 / 4, 0]]]; // percurso em 0,25 s
const num = (chave, min, max, passo, unidade, previa, extra = {}) => ({ chave, grupo: 'maquina', nivel: 'avancado', tipo: 'faixa', min, max, passo, padrao: megaS[chave], unidade, rotulo: ROTULOS[chave], ajuda: AJUDA[chave], previa, ...extra });
export const PARAMS = [
  { chave: 'perfil', grupo: 'maquina', nivel: 'basico', tipo: 'opcao', padrao: 'megaS', rotulo: 'máquina',
    ajuda: 'Escolhe a impressora que vai desenhar. Muda o tamanho da mesa, a janela útil para o papel e as alturas Z. A P2S ainda não foi testada.',
    opcoes: [{ valor: 'megaS', rotulo: 'Anycubic Mega S' }, { valor: 'megaSTroca', rotulo: 'Mega S + porta-caneta na frente (experimental)' }, { valor: 'megaSTrocaLado', rotulo: 'Mega S + porta-caneta no lado (experimental)' }, { valor: 'p2s', rotulo: 'Bambu P2S (experimental)' }, { valor: 'personalizado', rotulo: 'Personalizado' }],
    previa: (v) => { const m = mesaEJanela(PERFIS[v]); return [...m.fundo, ...m.foco]; } },
  num('zEscrita', 0, 30, 0.1, 'mm', haste, { semEscala: true }),
  num('zLevantada', 0, 30, 0.1, 'mm', haste, { semEscala: true }),
  num('fDesenho', 300, 6000, 100, 'mm/min', vel),
  num('fViagem', 600, 12000, 100, 'mm/min', vel),
  num('fZ', 100, 1500, 50, 'mm/min', vel),
  num('offsetX', -20, 20, 0.1, 'mm', (v) => ({ fundo: cruz(0, 0), foco: cruz(v, 0) })),
  num('offsetY', -20, 20, 0.1, 'mm', (v) => ({ fundo: cruz(0, 0), foco: cruz(0, v) })),
  num('mesaX', 100, 400, 1, 'mm', (v, ctx) => mesaEJanela({ ...ctx.perfil, mesaX: v })),
  num('mesaY', 100, 400, 1, 'mm', (v, ctx) => mesaEJanela({ ...ctx.perfil, mesaY: v })),
];
