import fs from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFonte } from '../src/fonte.js';
import { NEUTRA } from '../src/motor/mao.js';
import { normalizar, blocos, traduzir } from '../src/monstro.js';
import { gerarAlfabeto } from '../src/arcano/alfabeto.js';
import { comporGrimorio } from '../src/materiais/scroll.js';
import { validarDocumento, papel as folha } from '../src/materiais/documento.js';

const goblin = normalizar({
  name: 'Goblin', source: 'MM', size: ['S'], type: { type: 'humanoid', tags: ['goblinoid'] }, alignment: ['N', 'E'],
  ac: [{ ac: 15, from: ['{@item leather armor|phb}', '{@item shield|phb}'] }], hp: { average: 7, formula: '2d6' }, speed: { walk: 30, fly: 60, canHover: true },
  str: 8, dex: 14, con: 10, int: 10, wis: 8, cha: 8, skill: { stealth: '+6' }, passive: 9, senses: { darkvision: 60 }, languages: ['Common', 'Goblin'],
  trait: [{ name: 'Nimble Escape', entries: ['The goblin can take the {@action Disengage} action.'] }],
  action: [{ name: 'Scimitar', entries: ['{@atk mw} {@hit 4} to hit, reach 5 ft., one target. {@h}5 ({@damage 1d6 + 2}) slashing damage.'] }],
  spellcasting: [{ name: 'Spellcasting', headerEntries: ['It casts:'], will: ['{@spell fireball}'], daily: { '1e': ['{@spell shield}'] }, spells: { 1: { slots: 1, spells: ['{@spell shield}'] } } }],
  cr: 0.25,
}, 'goblin-mm', { nome: 'Goblin' }, { fireball: 'Bola de Fogo', shield: 'Escudo Arcano' });

test('normalizar gera a ficha do monstro em português', () => {
  assert.equal(goblin.linhaTipo, 'Humanoide Pequeno (goblinoid), neutro e mau');
  assert.equal(goblin.ca, '15 (armadura de couro, escudo)');
  assert.equal(goblin.pv, '7 (2d6)');
  assert.equal(goblin.desl, '9 m, voo 18 m (pairar)');
  assert.equal(goblin.atrib, 'FOR 8 (-1) DES 14 (+2) CON 10 (+0) INT 10 (+0) SAB 8 (-1) CAR 8 (-1)');
  assert.match(goblin.extras, /Furtividade \+6/);
  assert.match(goblin.extras, /visão no escuro 18 m, Percepção passiva 9/);
  assert.match(goblin.extras, /Idiomas: Comum, Goblin/);
  assert.equal(goblin.nd, '1/4');
  assert.equal(goblin.tipo, 'Humanoide');
});

test('traduzir passa as fórmulas de ataque para pt-BR e pés para metros', () => {
  assert.equal(goblin.ataques, 'Scimitar. Ataque corpo a corpo com arma: +4 para acertar, alcance 1,5 m, um alvo. Acerto: 5 (1d6 + 2) de dano cortante.');
  assert.equal(traduzir('{@atkr r} {@hit 4}, range 80/320 ft. {@h}2 ({@damage 1d4}) Fire damage {@recharge 5}'), 'Jogada de ataque à distância: +4, distância 24/96 m Acerto: 2 (1d4) de dano fogo (Recarga 5–6)');
  assert.equal(traduzir('a {@dc 14} Constitution saving throw within 10 feet'), 'a teste de resistência de Constituição CD 14 within 3 m');
});

test('conjuração lista as magias com nome em pt-BR', () => {
  assert.match(goblin.texto, /À vontade: Bola de Fogo/);
  assert.match(goblin.texto, /1\/dia cada: Escudo Arcano/);
  assert.match(goblin.texto, /1º nível \(1 espaço\): Escudo Arcano/);
  assert.match(goblin.texto, /^Nimble Escape\. /);
  assert.match(goblin.texto, /\nAções\nScimitar\. /);
});

test('blocos: resumo só com ataques, completo com traços e ações', () => {
  const b = blocos(goblin, false);
  assert.equal(b.nome, 'Goblin');
  assert.match(b.ficha, /^Humanoide Pequeno.*\nCA 15 \(armadura de couro, escudo\) · PV 7 \(2d6\)\n/);
  assert.match(b.ficha, /ND 1\/4$/);
  assert.equal(b.efeito, goblin.ataques);
  assert.equal(blocos(goblin, true).efeito, goblin.texto);
});

test('bestiário compõe pergaminho válido sem sigilo', () => {
  const raiz = new URL('../', import.meta.url);
  const EMSBird = parseFonte(fs.readFileSync(new URL('fontes/EMSBird.svg', raiz), 'utf8'), 'EMSBird');
  const ctx = { fontes: { EMSBird, arcano: gerarAlfabeto({ seed: 3 }) }, mao: { ...NEUTRA, base: [{ fonte: 'EMSBird', peso: 1 }] },
    maoArcana: { ...NEUTRA, base: [{ fonte: 'arcano', peso: 1 }] }, seed: 1, blocos };
  const doc = comporGrimorio([goblin, { ...goblin, id: 'outro' }], ctx, { papel: folha('A6'), sigilo: 0, tamanho: 3 });
  assert.deepEqual(validarDocumento(doc), []);
  assert.equal(doc.paginas.length, 2);
  assert.ok(doc.paginas.every((p) => p.camadas[2].tracos.length === 0));
  assert.ok(doc.paginas[0].camadas[0].tracos.length > 0);
  assert.deepEqual(doc.avisos, []);
});
