import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PERFIS } from '../src/maquina/perfis.js';
import { papel } from '../src/materiais/documento.js';
import { areasUteis, planejar, transformador, inverso, distribuir, caixaGirada } from '../src/imagem/layout.js';

// janela útil menor que a mesa (210 × 124), como uma máquina que não alcança toda a folha
const frente = { ...PERFIS.megaS, janela: { x0: 0, y0: 16, x1: 210, y1: 140 } }, A4 = papel('A4');

test('área útil respeita a janela do perfil: 210×124 menos a margem', () => {
  const as = areasUteis(frente, A4, 3);
  const deitado = as.find((a) => a.deitado);
  assert.deepEqual([deitado.l, deitado.a], [204, 118]);
  assert.ok(as.every((a) => a.a <= 118 + 1e-9), 'nenhuma área passa da janela no Y');
});

test('auto giro deita a foto em pé quando o desenho fica maior', () => {
  const p0 = planejar({ prop: 1.5, autoGiro: false, perfil: frente, papel: A4 });
  const p1 = planejar({ prop: 1.5, autoGiro: true, perfil: frente, papel: A4 });
  assert.equal(p1.giro, 90);
  assert.ok(p1.largura > p0.largura * 1.3, `${p1.largura} × ${p0.largura}`);
  assert.ok(p1.caixa.l <= p1.cel.l + 1e-6 && p1.caixa.a <= p1.cel.a + 1e-6);
});

test('4 folhas: escolhe a grade que dá o maior desenho e ele cabe nela', () => {
  const qd = planejar({ prop: 1, folhas: 4, autoGiro: false, perfil: frente, papel: A4 });
  assert.ok(qd.nx * qd.ny <= 4);
  const uma = planejar({ prop: 1, folhas: 1, autoGiro: false, perfil: frente, papel: A4 });
  assert.ok(qd.largura > 1.6 * uma.largura, `${qd.largura} × ${uma.largura}`);
  assert.ok(qd.caixa.l <= qd.total.l + 1e-6 && qd.caixa.a <= qd.total.a + 1e-6);
  const panorama = planejar({ prop: 0.2, folhas: 4, autoGiro: false, perfil: frente, papel: A4 });
  assert.ok(panorama.nx > panorama.ny, `panorama vai em linha: ${panorama.nx}×${panorama.ny}`);
});

test('sem maximizar, desenho maior que a mesa pede as folhas que precisar', () => {
  const p = planejar({ prop: 1, maximizar: false, largura: 300, autoGiro: false, perfil: frente, papel: A4 });
  assert.ok(p.nx * p.ny >= 4 && p.total.l >= 300 && p.total.a >= 300);
});

test('giro livre: transformador e inverso se desfazem; comprimento se mantém', () => {
  const p = planejar({ prop: 0.7, giro: 17, autoGiro: false, perfil: frente, papel: A4 });
  const t = transformador(p, 0.7), v = inverso(p, 0.7);
  for (const q of [[0, 0], [p.largura, p.largura * 0.7], [12.3, 4.5]]) {
    const r = v(t(q)); assert.ok(Math.hypot(r[0] - q[0], r[1] - q[1]) < 1e-9);
  }
  const a = t([0, 0]), b = t([10, 0]); assert.ok(Math.abs(Math.hypot(b[0] - a[0], b[1] - a[1]) - 10) < 1e-9);
  const cg = caixaGirada(p.largura, p.largura * 0.7, 17);
  assert.ok(Math.abs(cg.l - p.caixa.l) < 1e-9);
});

test('emenda seca: cada folha recebe só o pedaço dela, dentro da área útil, e nada some', () => {
  const p = planejar({ prop: 1, folhas: 4, autoGiro: false, perfil: frente, papel: A4 });
  const L = p.largura, linhas = Array.from({ length: 9 }, (_, k) => [[0, ((k + 0.37) * L) / 9.5], [L, ((k + 0.37) * L) / 9.5]]);
  const pags = distribuir([{ id: 'x', caneta: 'preta', tracos: linhas }], p, 1);
  assert.equal(pags.length, p.nx * p.ny);
  let total = 0;
  for (const pg of pags) for (const t of pg.camadas[0].tracos) {
    for (const [x, y] of t) assert.ok(x >= p.margem - 1e-6 && x <= p.margem + p.cel.l + 1e-6 && y >= p.margem - 1e-6 && y <= p.margem + p.cel.a + 1e-6);
    total += Math.hypot(t.at(-1)[0] - t[0][0], t.at(-1)[1] - t[0][1]);
  }
  assert.ok(Math.abs(total - 9 * L) < 1e-6, `${total} × ${9 * L}`);
});
