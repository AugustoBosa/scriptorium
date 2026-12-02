// Vista "Foto" da oficina Imagem, na área principal: as folhas com a área útil da mesa (janela da máquina, já sem o que o
// porta-caneta perde), a foto girada por baixo, os elementos separados por cima e a plotagem ao vivo (prévia rápida do
// motor). Ferramentas: pincel, laço e varinha (somar ou tirar do elemento ativo) e separar o fundo sozinho.
import { inverso, transformador } from '../imagem/layout.js';
import { mapaElementos, recortarElementos } from '../imagem/selecao.js';
import { el, botao } from './util.js';

const FERRAMENTAS = [['pincel', 'Pincel'], ['laco', 'Laço'], ['varinha', 'Varinha']];
const corDe = (e, canetas) => (e.estilo?.tipo === 'apagar' ? '#9a9a9a' : canetas[e.estilo?.caneta]?.cor ?? '#c8102e');

// api: { estado, bitmap(), fonte(b), plano(), prop(), previa(), pedirPrevia(), sel, ativo(), novo(), separarFundo(), canetas(), aoMudar }
export function criarVistaFoto(api) {
  const raiz = el('div', 'fv'), barra = el('div', 'fv-barra'), tela = el('canvas', 'fv-tela'), nota = el('p', 'fv-nota controle-nota');
  tela.setAttribute('aria-label', 'Vista da foto: folhas, área útil da mesa e plotagem');
  const sel = api.sel, g = tela.getContext('2d');
  const bts = FERRAMENTAS.map(([k, r]) => { const b = botao(r, () => { sel.ferramenta = k; atualizarBarra(); }); b.dataset.f = k; return b; });
  const bSomar = botao('Somar', () => { sel.tirar = false; atualizarBarra(); }), bTirar = botao('Tirar', () => { sel.tirar = true; atualizarBarra(); });
  const faixa = (rot, min, max, passo, ler, gravar) => {
    const l = el('label', 'fv-faixa', rot + ' '), i = el('input'); i.type = 'range'; i.min = min; i.max = max; i.step = passo; i.value = ler();
    i.addEventListener('input', () => { gravar(Number(i.value)); desenhar(); }); i.setAttribute('aria-label', rot); l.append(i); return l;
  };
  const tam = faixa('tamanho', 1, 30, 0.5, () => sel.raio, (v) => { sel.raio = v; });
  const tol = faixa('tolerância', 3, 40, 1, () => sel.tol, (v) => { sel.tol = v; });
  const foto = faixa('foto', 0, 1, 0.05, () => sel.foto, (v) => { sel.foto = v; });
  const plot = el('label', 'fv-marca'), cPlot = el('input'); cPlot.type = 'checkbox'; cPlot.checked = sel.plot; cPlot.addEventListener('change', () => { sel.plot = cPlot.checked; desenhar(); });
  plot.append(cPlot, ' plotagem');
  const fundo = botao('Separar fundo', () => api.separarFundo());
  barra.append(...bts, el('span', 'fv-sep'), bSomar, bTirar, el('span', 'fv-sep'), tam, tol, el('span', 'fv-sep'), fundo, el('span', 'fv-sep'), foto, plot);
  raiz.append(barra, tela, nota);
  function atualizarBarra() {
    bts.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.f === sel.ferramenta)));
    bSomar.setAttribute('aria-pressed', String(!sel.tirar)); bTirar.setAttribute('aria-pressed', String(sel.tirar));
    tam.hidden = sel.ferramenta !== 'pincel'; tol.hidden = sel.ferramenta !== 'varinha';
  }
  atualizarBarra();

  // geometria da tela: total das folhas (mm) → px
  let geo = null, laco = null, pintando = false, ultimo = null;
  const PAD = 14;
  function medir(p) {
    const cw = Math.max(320, raiz.clientWidth || 800), s = (cw - 2 * PAD) / p.total.l, ch = Math.round(p.total.a * s + 2 * PAD);
    if (tela.width !== cw || tela.height !== ch) { tela.width = cw; tela.height = ch; }
    return { s, ox: PAD, oy: PAD };
  }

  // sobreposição dos elementos: máscara em baixa resolução, colorida, desenhada com a mesma transformação da foto
  let mascara = null, mascaraChave = '';
  function camadaElementos(b, f) {
    const els = api.estado.conv.elementos ?? [], chave = JSON.stringify([els, f.u0, f.v0, f.u1, f.v1, b.width]);
    if (chave === mascaraChave) return mascara;
    mascaraChave = chave; mascara = null;
    if (!els.length) return null;
    const W = Math.min(320, Math.round(f.sw)), H = Math.max(1, Math.round((W * f.sh) / f.sw));
    const oc = new OffscreenCanvas(W, H), q = oc.getContext('2d');
    q.drawImage(b, f.sx, f.sy, f.sw, f.sh, 0, 0, W, H);
    const dados = q.getImageData(0, 0, W, H), mapa = mapaElementos(recortarElementos(els, f), { largura: W, altura: H, dados: dados.data });
    const cores = els.map((e) => { const h = corDe(e, api.canetas()); return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); });
    for (let i = 0; i < mapa.length; i++) {
      const k = mapa[i];
      if (k < 0) { dados.data[4 * i + 3] = 0; continue; }
      [dados.data[4 * i], dados.data[4 * i + 1], dados.data[4 * i + 2]] = cores[k]; dados.data[4 * i + 3] = k === sel.ativo ? 80 : 50;
    }
    q.putImageData(dados, 0, 0);
    mascara = oc;
    return mascara;
  }

  function desenhar() {
    const p = api.plano(), b = api.bitmap();
    if (!p || !b) { g.clearRect(0, 0, tela.width, tela.height); nota.textContent = 'Escolha uma imagem no painel Imagem.'; return; }
    const f = api.fonte(b), prop = api.prop(), { s, ox, oy } = (geo = medir(p)), L = p.largura, A = L * prop, cel = p.cel, m = p.margem;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, tela.width, tela.height);
    g.setTransform(s, 0, 0, s, ox, oy);
    // folhas: papel (com a margem) e a área útil tracejada
    for (let j = 0; j < p.ny; j++) for (let i = 0; i < p.nx; i++) {
      g.fillStyle = '#fffdf8'; g.fillRect(i * cel.l, j * cel.a, cel.l, cel.a);
    }
    // foto girada por baixo e elementos por cima, com a mesma transformação
    const rad = (p.giro * Math.PI) / 180;
    g.save(); g.beginPath(); g.rect(0, 0, p.total.l, p.total.a); g.clip();
    g.translate(p.total.l / 2, p.total.a / 2); g.rotate(rad); g.translate(-L / 2, -A / 2);
    if (sel.foto > 0) { g.globalAlpha = sel.foto; g.drawImage(b, f.sx, f.sy, f.sw, f.sh, 0, 0, L, A); }
    const me = camadaElementos(b, f);
    if (me) { g.globalAlpha = 1; g.imageSmoothingEnabled = false; g.drawImage(me, 0, 0, L, A); g.imageSmoothingEnabled = true; }
    g.restore(); g.globalAlpha = 1;
    // plotagem ao vivo
    const pv = api.previa();
    if (sel.plot && pv?.resultado) {
      const t = transformador(p, prop), k = L / pv.largura; // a prévia pode ter sido feita numa largura anterior: reescala
      for (const c of pv.resultado.camadas) {
        const caneta = api.canetas()[c.caneta] ?? { cor: '#222', espessura: 0.4 };
        g.strokeStyle = caneta.cor; g.lineWidth = Math.max(caneta.espessura, 0.8 / s); g.lineCap = 'round'; g.lineJoin = 'round';
        g.beginPath();
        for (const tr of c.tracos) tr.forEach(([x, y], q) => { const [X, Y] = t([x * k, y * k]); if (q) g.lineTo(X, Y); else g.moveTo(X, Y); });
        g.stroke();
      }
    }
    // área útil por cima de tudo (sempre visível): borda da folha e número
    g.setLineDash([3, 2]); g.lineWidth = 1.2 / s; g.strokeStyle = '#c8102e';
    for (let j = 0; j < p.ny; j++) for (let i = 0; i < p.nx; i++) {
      g.strokeRect(i * cel.l, j * cel.a, cel.l, cel.a);
      if (p.nx * p.ny > 1) { g.fillStyle = '#c8102e'; g.font = `${12 / s}px sans-serif`; g.fillText(`folha ${j * p.nx + i + 1}`, i * cel.l + 3 / s, j * cel.a + 14 / s); }
    }
    g.setLineDash([]);
    if (laco?.length > 1) { g.strokeStyle = '#1f6feb'; g.lineWidth = 1.5 / s; g.beginPath(); laco.forEach(([X, Y], q) => (q ? g.lineTo(X, Y) : g.moveTo(X, Y))); g.stroke(); }
    const pc = pv?.resultado && pv.chave !== api.chavePrevia() ? ' · atualizando…' : '';
    nota.textContent = `${p.nx * p.ny > 1 ? `${p.nx}×${p.ny} folhas` : '1 folha'} · área útil ${cel.l.toFixed(0)}×${cel.a.toFixed(0)} mm por folha (margem ${m} mm) · desenho ${p.caixa.l.toFixed(0)}×${p.caixa.a.toFixed(0)} mm · giro ${Math.round(p.giro)}°${pc}`;
  }

  // ponteiro → ponto na foto inteira (0..1), com o recorte
  function naFoto(ev) {
    const p = api.plano(), b = api.bitmap();
    if (!p || !b || !geo) return null;
    const r = tela.getBoundingClientRect(), kx = tela.width / r.width, X = ((ev.clientX - r.left) * kx - geo.ox) / geo.s, Y = ((ev.clientY - r.top) * kx - geo.oy) / geo.s;
    const f = api.fonte(b), prop = api.prop(), [x, y] = inverso(p, prop)([X, Y]), uc = x / p.largura, vc = y / (p.largura * prop);
    return { X, Y, u: f.u0 + uc * (f.u1 - f.u0), v: f.v0 + vc * (f.v1 - f.v0), fora: uc < 0 || vc < 0 || uc > 1 || vc > 1, su: f.u1 - f.u0, L: p.largura };
  }
  const alvo = () => api.ativo() ?? api.novo();
  const lista = (e) => (sel.tirar ? (e.menos ??= []) : (e.formas ??= []));
  tela.addEventListener('pointerdown', (ev) => {
    const q = naFoto(ev);
    if (!q) return;
    tela.setPointerCapture?.(ev.pointerId);
    if (sel.ferramenta === 'varinha') { if (!q.fora) { lista(alvo()).push({ w: [+q.u.toFixed(4), +q.v.toFixed(4), sel.tol] }); api.aoMudar(); } return; }
    if (sel.ferramenta === 'laco') { laco = [[q.X, q.Y]]; sel.lacoFoto = [[q.u, q.v]]; return; }
    pintando = true; ultimo = null; pincel(q);
  });
  const pincel = (q) => {
    const r = (sel.raio * q.su) / q.L; // raio em fração da largura da foto inteira
    if (ultimo && Math.hypot(q.u - ultimo[0], q.v - ultimo[1]) < r / 3) return;
    ultimo = [q.u, q.v];
    lista(alvo()).push({ c: [+q.u.toFixed(4), +q.v.toFixed(4), +r.toFixed(4)] });
    mascaraChave = ''; desenhar();
  };
  tela.addEventListener('pointermove', (ev) => {
    if (!laco && !pintando) return;
    const q = naFoto(ev);
    if (!q) return;
    if (laco) { laco.push([q.X, q.Y]); sel.lacoFoto.push([q.u, q.v]); desenhar(); } else pincel(q);
  });
  const soltar = () => {
    if (laco) {
      if (sel.lacoFoto.length >= 3) lista(alvo()).push({ p: sel.lacoFoto.map(([u, v]) => [+u.toFixed(4), +v.toFixed(4)]) });
      laco = null; sel.lacoFoto = null; api.aoMudar();
    } else if (pintando) { pintando = false; api.aoMudar(); }
  };
  tela.addEventListener('pointerup', soltar); tela.addEventListener('pointercancel', soltar);

  return {
    render(container) {
      if (raiz.parentElement !== container) container.replaceChildren(raiz);
      container.style.maxWidth = '';
      api.pedirPrevia();
      desenhar();
    },
    redesenhar: desenhar,
  };
}
