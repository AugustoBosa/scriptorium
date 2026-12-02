// Onde a imagem cai na mesa: giro livre, auto giro (o que der o maior desenho), área útil da folha (janela da máquina,
// que já desconta o recuo do porta-caneta, ∩ papel, em pé ou deitado, menos a margem) e divisão em N folhas iguais
// (emenda seca). Puro. Coordenadas em mm, y para baixo; ângulo em graus, horário na tela.
import { janelaDe } from '../maquina/perfis.js';
import { recortarCaixa } from '../geo.js';

const rad = (g) => (g * Math.PI) / 180;
// caixa do retângulo l×a girado de g graus
export const caixaGirada = (l, a, g) => { const c = Math.abs(Math.cos(rad(g))), s = Math.abs(Math.sin(rad(g))); return { l: l * c + a * s, a: l * s + a * c }; };

// área útil de uma folha nas duas orientações do papel (só as que cabem com algo útil)
export function areasUteis(perfil, papel, margem = 3) {
  const j = janelaDe(perfil), jl = j.x1 - j.x0, ja = j.y1 - j.y0, out = [];
  for (const [pl, pa, deitado] of [[papel.largura, papel.altura, false], [papel.altura, papel.largura, true]]) {
    const l = Math.min(jl, pl) - 2 * margem, a = Math.min(ja, pa) - 2 * margem;
    if (l > 5 && a > 5) out.push({ l, a, deitado });
  }
  return out;
}

// plano: { giro, largura (do desenho sem giro), nx, ny, cel {l,a,deitado}, caixa {l,a} (desenho girado), total {l,a} }
// prop = altura/largura da imagem (já recortada). Com maximizar, cabe no maior tamanho em `folhas` folhas; sem, usa
// `largura` e acha quantas folhas precisa.
export function planejar({ prop, giro = 0, autoGiro = true, folhas = 1, maximizar = true, largura = 100, perfil, papel, margem = 3 }) {
  const areas = areasUteis(perfil, papel, margem);
  if (!areas.length) throw new Error('o papel não cabe na janela útil da máquina');
  const giros = autoGiro ? [giro, giro + 90] : [giro];
  let melhor = null;
  for (const g of giros) for (const cel of areas) {
    const um = caixaGirada(1, prop, g); // caixa por mm de largura
    if (maximizar) {
      for (let nx = 1; nx <= folhas; nx++) for (let ny = 1; nx * ny <= folhas; ny++) {
        const L = Math.min((nx * cel.l) / um.l, (ny * cel.a) / um.a), n = nx * ny;
        if (!melhor || L > melhor.largura + 1e-6 || (Math.abs(L - melhor.largura) < 1e-6 && n < melhor.nx * melhor.ny)) melhor = { giro: g, largura: L, nx, ny, cel };
      }
    } else {
      const nx = Math.max(1, Math.ceil((largura * um.l) / cel.l - 1e-9)), ny = Math.max(1, Math.ceil((largura * um.a) / cel.a - 1e-9));
      if (!melhor || nx * ny < melhor.nx * melhor.ny || (nx * ny === melhor.nx * melhor.ny && g === giro)) melhor = { giro: g, largura, nx, ny, cel };
    }
  }
  const caixa = caixaGirada(melhor.largura, melhor.largura * prop, melhor.giro);
  return { ...melhor, giro: ((melhor.giro % 360) + 360) % 360, caixa, total: { l: melhor.nx * melhor.cel.l, a: melhor.ny * melhor.cel.a }, margem };
}

// ponto da imagem (mm, sem giro, largura plano.largura) → ponto no total das folhas (desenho girado e centrado)
export function transformador(plano, prop) {
  const L = plano.largura, A = L * prop, c = Math.cos(rad(plano.giro)), s = Math.sin(rad(plano.giro));
  const cx = plano.total.l / 2, cy = plano.total.a / 2;
  return ([x, y]) => { const dx = x - L / 2, dy = y - A / 2; return [cx + dx * c - dy * s, cy + dx * s + dy * c]; };
}
// o inverso: ponto no total das folhas → ponto da imagem (para as ferramentas da vista)
export function inverso(plano, prop) {
  const L = plano.largura, A = L * prop, c = Math.cos(rad(plano.giro)), s = Math.sin(rad(plano.giro));
  const cx = plano.total.l / 2, cy = plano.total.a / 2;
  return ([X, Y]) => { const dx = X - cx, dy = Y - cy; return [L / 2 + dx * c + dy * s, A / 2 - dx * s + dy * c]; };
}

// camadas da imagem → uma página por folha (corte seco na borda da célula; coordenadas da folha com a margem)
export function distribuir(camadas, plano, prop) {
  const t = transformador(plano, prop), { l, a } = plano.cel, m = plano.margem, paginas = [];
  const giradas = camadas.map((k) => ({ ...k, tracos: k.tracos.map((tr) => tr.map(t)) }));
  for (let j = 0; j < plano.ny; j++) for (let i = 0; i < plano.nx; i++) {
    const caixa = { x: i * l, y: j * a, l, a };
    const cs = giradas.map((k) => ({ ...k, tracos: recortarCaixa(k.tracos, caixa).map((tr) => tr.map(([x, y]) => [x - caixa.x + m, y - caixa.y + m])) }));
    paginas.push({ camadas: cs, folha: { i, j, n: plano.nx * plano.ny } });
  }
  return paginas;
}
