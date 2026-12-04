// Gera dados/bestiario.json (fora do git) a partir dos JSON de monstros tratados (dnd/data/bestiary).
// Uso: node scripts/gerar-bestiario.mjs [pasta-dos-monstros]
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizar } from '../src/monstro.js';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const origem = process.argv[2] ?? join(raiz, '..', '..', 'dnd', 'data', 'bestiary');
const ler = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');

// dados/traducao-monstros.txt: uma linha por monstro, `id|Nome`.
const trad = {};
for (const linha of ler(join(raiz, 'dados', 'traducao-monstros.txt')).split(/\r?\n/)) {
  if (!linha.trim() || linha.startsWith('#')) continue;
  const [id, nome] = linha.split('|');
  trad[id] = { nome: nome.trim() };
}
// Nomes pt-BR das magias (conjuração), de dados/magias.json já gerado.
const magias = {};
for (const m of JSON.parse(ler(join(raiz, 'dados', 'magias.json')) || '[]')) magias[m.nomeEn.toLowerCase()] = m.nome;

const monstros = readdirSync(origem).filter((f) => f.endsWith('.json')).map((f) => {
  const id = f.slice(0, -5);
  return normalizar(JSON.parse(readFileSync(join(origem, f), 'utf8')), id, trad[id], magias);
}).sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));

mkdirSync(join(raiz, 'dados'), { recursive: true });
writeFileSync(join(raiz, 'dados', 'bestiario.json'), JSON.stringify(monstros));
console.log(`${monstros.length} monstros em dados/bestiario.json (${monstros.filter((m) => m.nome !== m.nomeEn).length} com nome em pt-BR)`);
