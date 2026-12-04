// Converte um monstro no formato 5etools (dnd/data/bestiary) para a ficha em pt-BR usada pelo bestiário.
// A ficha (tipo, CA, PV, atributos, ND...) sai toda em pt-BR; nos traços e ações só as fórmulas são traduzidas.
import { limpar, DANOS, CONDICOES } from './magia.js';

export const TIPOS = { aberration: 'Aberração', beast: 'Fera', celestial: 'Celestial', construct: 'Constructo', dragon: 'Dragão', elemental: 'Elemental', fey: 'Fada', fiend: 'Ínfero', giant: 'Gigante', humanoid: 'Humanoide', monstrosity: 'Monstruosidade', ooze: 'Limo', plant: 'Planta', undead: 'Morto-vivo' };
const TAMANHOS = { T: 'Miúdo', S: 'Pequeno', M: 'Médio', L: 'Grande', H: 'Enorme', G: 'Imenso' };
const TAMANHOS_F = { T: 'Miúda', S: 'Pequena', M: 'Média', L: 'Grande', H: 'Enorme', G: 'Imensa' };
const FEMININOS = new Set(['aberration', 'beast', 'fey', 'monstrosity', 'plant']);
const ARMADURAS = { 'natural armor': 'armadura natural', 'leather armor': 'armadura de couro', 'studded leather armor': 'couro batido', 'hide armor': 'armadura de peles', 'padded armor': 'armadura acolchoada', 'chain shirt': 'camisão de malha', 'chain mail': 'cota de malha', 'scale mail': 'brunea', 'ring mail': 'cota de anéis', breastplate: 'peitoral', 'half plate armor': 'meia-armadura', 'half plate': 'meia-armadura', 'splint armor': 'armadura de talas', 'plate armor': 'armadura de placas', plate: 'armadura de placas', shield: 'escudo' };
const NOTAS = [[/from nonmagical attacks/g, 'de ataques não mágicos'], [/from nonmagical weapons/g, 'de armas não mágicas'], [/that aren't silvered/g, 'que não sejam de prata'], [/that aren't adamantine/g, 'que não sejam de adamante'], [/that is nonmagical/g, 'não mágico']];
const TENDENCIAS = { L: 'leal', N: 'neutro', C: 'caótico', G: 'bom', E: 'mau', U: 'sem tendência', A: 'qualquer tendência' };
const ATRIB = [['str', 'FOR', 'Força'], ['dex', 'DES', 'Destreza'], ['con', 'CON', 'Constituição'], ['int', 'INT', 'Inteligência'], ['wis', 'SAB', 'Sabedoria'], ['cha', 'CAR', 'Carisma']];
const PERICIAS = { acrobatics: 'Acrobacia', 'animal handling': 'Adestrar Animais', arcana: 'Arcanismo', athletics: 'Atletismo', deception: 'Enganação', history: 'História', insight: 'Intuição', intimidation: 'Intimidação', investigation: 'Investigação', medicine: 'Medicina', nature: 'Natureza', perception: 'Percepção', performance: 'Atuação', persuasion: 'Persuasão', religion: 'Religião', 'sleight of hand': 'Prestidigitação', stealth: 'Furtividade', survival: 'Sobrevivência' };
const SENTIDOS = { darkvision: 'visão no escuro', blindsight: 'percepção às cegas', tremorsense: 'sentido sísmico', truesight: 'visão verdadeira' };
const DESLOC = { walk: '', burrow: 'escavação', climb: 'escalada', fly: 'voo', swim: 'natação' };
const IDIOMAS = { Common: 'Comum', Draconic: 'Dracônico', Elvish: 'Élfico', Abyssal: 'Abissal', Giant: 'Gigante', Undercommon: 'Subcomum', Sylvan: 'Silvestre', Dwarvish: 'Anão', 'Deep Speech': 'Dialeto Subterrâneo', Gnomish: 'Gnômico', all: 'todos', Druidic: 'Druídico', "Thieves' cant": 'Gíria de Ladrão' };
const ATAQUES = { mw: 'Ataque corpo a corpo com arma:', rw: 'Ataque à distância com arma:', 'mw,rw': 'Ataque corpo a corpo ou à distância com arma:', ms: 'Ataque mágico corpo a corpo:', rs: 'Ataque mágico à distância:', 'ms,rs': 'Ataque mágico corpo a corpo ou à distância:', m: 'Jogada de ataque corpo a corpo:', r: 'Jogada de ataque à distância:', 'm,r': 'Jogada de ataque corpo a corpo ou à distância:' };
const ACAO = { actSaveFail: 'Falha:', actSaveSuccess: 'Sucesso:', actSaveSuccessOrFail: 'Falha ou sucesso:', actTrigger: 'Gatilho:', actResponse: 'Resposta:', h: 'Acerto:', hom: 'Acerto ou erro:' };
const NOME_ATRIB = Object.fromEntries(ATRIB.map(([k, , n]) => [k, n]));
const SECOES = [['trait', ''], ['action', 'Ações'], ['bonus', 'Ações bônus'], ['reaction', 'Reações'], ['legendary', 'Ações lendárias'], ['mythic', 'Ações míticas']];

const num = (n) => String(+n.toFixed(1)).replace('.', ',');
const metros = (pes) => `${num(pes * 0.3)} m`;
const sinal = (n) => (n >= 0 ? `+${n}` : `-${-n}`);
const sinalTxt = (v) => (typeof v === 'number' ? sinal(v) : v);

// Traduz as fórmulas das ações (ataque, acerto, alcance, dano, resistência) e passa pés para metros.
export function traduzir(s, magias = {}) {
  s = s.replace(/\{@atkr? ([^}]*)\}/g, (_, k) => ATAQUES[k] ?? 'Ataque:')
    .replace(/\{@(actSave\w*|actTrigger|actResponse|h|hom)\}/g, (_, k) => `${ACAO[k] ?? ''} `)
    .replace(/\{@actSave (\w+)\}/g, (_, a) => `Teste de resistência de ${NOME_ATRIB[a] ?? a}:`)
    .replace(/\{@recharge ?(\d?)[^}]*\}/g, (_, n) => (n && n !== '6' ? `(Recarga ${n}–6)` : '(Recarga 6)'))
    .replace(/\{@hitYourSpellAttack[^}]*\}/g, 'o seu bônus de ataque mágico')
    .replace(/\{@spell ([^|}]+)[^}]*\}/g, (_, n) => magias[n.toLowerCase()] ?? n);
  const danos = Object.keys(DANOS).join('|');
  return limpar(s)
    .replace(/ to hit/g, ' para acertar')
    .replace(/\breach (\d+) ft\./gi, (_, p) => `alcance ${metros(+p)}`)
    .replace(/\brange (\d+)\/(\d+) ft\./gi, (_, a, b) => `distância ${num(a * 0.3)}/${metros(+b)}`)
    .replace(/\brange (\d+) ft\./gi, (_, p) => `distância ${metros(+p)}`)
    .replace(/\bone target\b/g, 'um alvo').replace(/\bone creature\b/g, 'uma criatura')
    .replace(new RegExp(`\\b(${danos}) damage\\b`, 'gi'), (_, t) => `de dano ${DANOS[t.toLowerCase()]}`)
    .replace(/CD (\d+) (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw/g,
      (_, cd, a) => `teste de resistência de ${NOME_ATRIB[a.slice(0, 3).toLowerCase()]} CD ${cd}`)
    .replace(/\bplus (\d)/g, 'mais $1')
    .replace(/(\d+)-(?:foot|ft\.)/g, (_, p) => metros(+p))
    .replace(/(\d+) (?:feet|ft\.)/g, (_, p) => metros(+p))
    .replace(/ {2,}/g, ' ');
}

// "15 (natural armor)", "16 (armadura de couro, escudo)".
function ca(acs = []) {
  return acs.map((a) => {
    if (typeof a === 'number') return String(a);
    if (a.special) return limpar(a.special);
    const de = [...(a.from ?? []), ...(a.condition ? [a.condition] : [])].map((f) => { const t = limpar(f); return ARMADURAS[t.toLowerCase()] ?? t; });
    return de.length ? `${a.ac} (${de.join(', ')})` : String(a.ac);
  }).join(', ') || '—';
}

function tendencia(al = []) {
  if (!al.length) return '';
  if (al.some((a) => typeof a === 'object')) return al.map((a) => a.special ?? tendencia(a.alignment ?? [])).join(' ou ');
  const tem = (x) => al.includes(x);
  if (al.length > 2) return 'qualquer tendência' + (tem('E') && !tem('G') ? ' má' : tem('G') && !tem('E') ? ' boa' : tem('C') && !tem('L') ? ' caótica' : tem('L') && !tem('C') ? ' leal' : '');
  return al.map((a) => TENDENCIAS[a[0]] ?? a).join(' e '); // NX/NY = neutro
}

function tipo(t) {
  const base = typeof t === 'object' ? t.type : t;
  const nome = (k) => TIPOS[k] ?? k;
  const txt = typeof base === 'object' ? (base.choose ?? []).map(nome).join(' ou ') : nome(base);
  return { chave: typeof base === 'string' ? nome(base) : txt, txt, tags: (t?.tags ?? []).map((x) => (typeof x === 'string' ? x : x.tag)) };
}

function deslocamento(sp = {}) {
  const um = (v) => (typeof v === 'number' ? metros(v) : `${metros(v.number)} ${limpar(v.condition ?? '')}`.trim());
  const val = (v) => (v == null || v === true ? null : [v].flat().map(um).join(' ou '));
  return Object.entries(DESLOC).filter(([k]) => sp[k] != null).map(([k, rot]) => {
    const v = sp[k] === true ? val(sp.walk) : val(sp[k]);
    return [rot, v, k === 'fly' && sp.canHover ? '(pairar)' : ''].filter(Boolean).join(' ');
  }).join(', ') || '—';
}

// Resistências/imunidades: strings ou objetos { resist|immune|vulnerable|conditionImmune: [...], note, preNote } ou { special }.
function defesas(xs, mapa) {
  return (xs ?? []).map((x) => {
    if (typeof x === 'string') return mapa[x] ?? x;
    if (x.special) return limpar(x.special);
    const dentro = x.resist ?? x.immune ?? x.vulnerable ?? x.conditionImmune ?? [];
    return NOTAS.reduce((t, [re, pt]) => t.replace(re, pt), [x.preNote, defesas(dentro, mapa), x.note].filter(Boolean).map(limpar).join(' '));
  }).join(', ');
}

const fmtNd = (cr) => (cr == null ? '—' : { 0.125: '1/8', 0.25: '1/4', 0.5: '1/2' }[cr] ?? String(cr));

function paragrafos(entradas, magias) {
  const out = [];
  for (const e of entradas ?? []) {
    if (typeof e === 'string') out.push(traduzir(e, magias));
    else if (e.type === 'list') out.push(...paragrafos(e.items, magias).map((i) => '- ' + i));
    else if (e.type === 'item') out.push(...paragrafos([`${e.name ?? ''} ${e.entry ?? ''}`.trim(), ...(e.entries ?? [])], magias));
    else out.push(...paragrafos(e.entries ?? (e.entry ? [e.entry] : []), magias));
  }
  return out;
}

const item = (e, magias) => {
  const p = paragrafos(e.entries, magias);
  if (e.name && p.length) p[0] = `${traduzir(e.name, magias)}. ${p[0]}`;
  return p;
};

// Conjuração: cabeçalho + listas por frequência/nível.
function conjuracao(sc, magias) {
  const nomes = (xs) => xs.map((x) => (typeof x === 'string' ? traduzir(x, magias) : traduzir(x.entry ?? '', magias))).join(', ');
  const out = paragrafos(sc.headerEntries, magias);
  if (out.length) out[0] = `${traduzir(sc.name ?? 'Conjuração', magias)}. ${out[0]}`;
  if (sc.will) out.push(`À vontade: ${nomes(sc.will)}`);
  for (const [k, xs] of Object.entries(sc.daily ?? {})) out.push(`${k.replace('e', '')}/dia${k.endsWith('e') ? ' cada' : ''}: ${nomes(xs)}`);
  for (const [nivel, { spells = [], slots }] of Object.entries(sc.spells ?? {})) {
    out.push(`${nivel === '0' ? 'Truques' : `${nivel}º nível${slots ? ` (${slots} espaço${slots > 1 ? 's' : ''})` : ''}`}: ${nomes(spells)}`);
  }
  out.push(...paragrafos(sc.footerEntries, magias));
  return out;
}

const ehAtaque = (e) => /\{@(atkr?|damage|actSave)\b/.test(JSON.stringify(e.entries ?? [])) || /multiattack/i.test(e.name ?? '');

// `traducao` = { nome } opcional; `magias` = { 'nome em inglês minúsculo': 'nome pt' } para a conjuração.
export function normalizar(m, id, traducao = {}, magias = {}) {
  const t = tipo(m.type);
  const fem = FEMININOS.has(typeof m.type === 'object' ? m.type.type : m.type);
  const tam = [m.size ?? []].flat().map((s) => (fem ? TAMANHOS_F : TAMANHOS)[s] ?? s).join(' ou ');
  const enxame = m.type?.swarmSize ? `Enxame ${[m.size ?? []].flat().map((x) => TAMANHOS[x] ?? x).join(' ou ')} de criaturas ${TAMANHOS_F[m.type.swarmSize] ?? ''}s`.trim() : null;
  const tags = t.tags.length ? ` (${t.tags.join(', ')})` : '';
  const tend = tendencia(m.alignment);
  const pv = m.hp?.special ? limpar(m.hp.special) : (m.hp ? `${m.hp.average} (${m.hp.formula})` : '—');
  const atrib = ATRIB.map(([k, ab]) => `${ab} ${m[k] ?? 10} (${sinal(Math.floor(((m[k] ?? 10) - 10) / 2))})`).join(' ');
  const sentidos = [...Object.entries(m.senses ?? {}).map(([k, v]) => `${SENTIDOS[k] ?? k} ${metros(v)}`), m.passive != null && `Percepção passiva ${m.passive}`].filter(Boolean).join(', ');
  const extras = [
    m.save && `Testes de resistência: ${Object.entries(m.save).map(([k, v]) => `${ATRIB.find((a) => a[0] === k)?.[1] ?? k} ${sinalTxt(v)}`).join(', ')}`,
    m.skill && `Perícias: ${Object.entries(m.skill).filter(([k]) => k !== 'other').map(([k, v]) => `${PERICIAS[k] ?? k} ${sinalTxt(v)}`).join(', ')}`,
    m.vulnerable && `Vulnerável a dano: ${defesas(m.vulnerable, DANOS)}`,
    m.resist && `Resistente a dano: ${defesas(m.resist, DANOS)}`,
    m.immune && `Imune a dano: ${defesas(m.immune, DANOS)}`,
    m.conditionImmune && `Imune a condição: ${defesas(m.conditionImmune, CONDICOES)}`,
    sentidos && `Sentidos: ${sentidos}`,
    m.languages?.length && `Idiomas: ${traduzir(m.languages.map((l) => IDIOMAS[l] ?? l).join(', ')).replace(/telepathy/g, 'telepatia')}`,
  ].filter(Boolean);

  const secoes = Object.fromEntries(SECOES.map(([k]) => [k, (m[k] ?? []).map((e) => item(e, magias))]));
  for (const sc of m.spellcasting ?? []) {
    const onde = { action: 'action', bonus: 'bonus', reaction: 'reaction', legendary: 'legendary' }[sc.displayAs] ?? 'trait';
    secoes[onde].push(conjuracao(sc, magias));
  }
  const texto = [];
  for (const [k, titulo] of SECOES) {
    if (!secoes[k].length) continue;
    if (titulo) texto.push(titulo);
    if (k === 'legendary' && m.legendaryHeader) texto.push(...paragrafos(m.legendaryHeader, magias));
    for (const p of secoes[k]) texto.push(...p);
  }
  const ataques = ['action', 'bonus', 'legendary'].flatMap((k) => (m[k] ?? []).filter(ehAtaque).flatMap((e) => item(e, magias)));

  // As fontes de traço não têm o sinal de menos (U+2212) dos dados: vira hífen.
  const r = {
    id,
    nome: traducao.nome ?? m.name,
    nomeEn: m.name,
    fonte: m.source,
    nd: fmtNd(m.cr),
    ndNum: m.cr ?? -1,
    tipo: t.chave,
    linhaTipo: `${enxame ?? `${t.txt} ${tam}`}${tags}${tend ? `, ${tend}` : ''}`,
    ca: ca(m.ac),
    pv,
    desl: deslocamento(m.speed),
    atrib,
    extras: extras.join('\n'),
    ataques: ataques.join('\n'),
    texto: texto.join('\n'),
  };
  for (const k in r) if (typeof r[k] === 'string') r[k] = r[k].replace(/−/g, '-');
  return r;
}

// Monstro em branco para digitar à mão (página publicada, sem dados locais).
export function monstroVazio() {
  return { id: 'manual-' + Date.now(), nome: 'Novo monstro', nomeEn: '', fonte: '', nd: '1', ndNum: 1, tipo: 'Monstruosidade', linhaTipo: 'Monstruosidade Média, sem tendência', ca: '12', pv: '19 (3d8 + 6)', desl: '9 m', atrib: 'FOR 14 (+2) DES 12 (+1) CON 14 (+2) INT 6 (-2) SAB 10 (+0) CAR 6 (-2)', extras: '', ataques: '', texto: '' };
}

// Textos dos três blocos do pergaminho. `completo` troca o resumo (só ataques) pelos traços e ações inteiros.
export function blocos(m, completo) {
  const ficha = [m.linhaTipo, `CA ${m.ca} · PV ${m.pv}`, `Deslocamento: ${m.desl}`, m.atrib, m.extras, `ND ${m.nd}`].filter(Boolean).join('\n');
  const curto = m.ataques || m.texto.split('\n')[0] || '';
  return { nome: m.nome, ficha, efeito: completo && m.texto ? m.texto : curto };
}
