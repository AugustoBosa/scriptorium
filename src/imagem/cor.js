// Cores para a oficina Imagem: sRGB ↔ Lab e a mistura óptica de hachuras.
// Modelo: hachura de cobertura c (fração do papel tinta) com caneta de refletância P deixa, por canal linear,
// R = 1 − c·(1 − P). Canetas em ângulos diferentes se cruzam ao acaso, então as refletâncias se multiplicam
// (Demichel/Neugebauer simplificado; papel branco = 1).

const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const gam = (v) => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)));
const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);

export const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const rgbHex = (rgb) => '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');
export const linear = (rgb) => rgb.map(lin);
export const deLinear = (l) => l.map(gam);

// linear RGB (0..1) → Lab (D65)
export function labDeLinear([r, g, b]) {
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
export const lab = (rgb) => labDeLinear(linear(rgb));
export const dE = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); // CIE76: basta para escolher

// mistura = [{ caneta, c }] com canetas { chave: { cor } } → refletância linear por canal
export function refletancia(mistura, canetas) {
  const R = [1, 1, 1];
  for (const { caneta, c } of mistura) {
    const P = linear(hexRgb(canetas[caneta].cor));
    for (let k = 0; k < 3; k++) R[k] *= 1 - c * (1 - P[k]);
  }
  return R;
}
export const corDaMistura = (mistura, canetas) => rgbHex(deLinear(refletancia(mistura, canetas)));

// Níveis de cobertura entre ~8 % e cobMax.
export const niveis = (cobMax, n = 6) => Array.from({ length: n }, (_, i) => +(cobMax * (i + 1) / n).toFixed(3));

// Todas as misturas de 0 a `max` canetas (de `chaves`) × níveis. Cada uma: { mistura, lab }.
export function paletaAtingivel(chaves, canetas, { max = 2, cobMax = 0.6 } = {}) {
  const nv = niveis(cobMax), out = [{ mistura: [], lab: [100, 0, 0] }];
  const P = Object.fromEntries(chaves.map((k) => [k, linear(hexRgb(canetas[k].cor))]));
  const rec = (ini, atual, R) => {
    if (atual.length) out.push({ mistura: atual, lab: labDeLinear(R) });
    if (atual.length >= max) return;
    for (let i = ini; i < chaves.length; i++) {
      for (const c of nv) rec(i + 1, [...atual, { caneta: chaves[i], c }], R.map((r, k) => r * (1 - c * (1 - P[chaves[i]][k]))));
    }
  };
  rec(0, [], [1, 1, 1]);
  return out;
}

// Mistura mais próxima (ΔE) de cada cor Lab.
export function escolher(labs, paleta) {
  return labs.map((alvo) => {
    let melhor = paleta[0], d = Infinity;
    for (const p of paleta) { const e = dE(alvo, p.lab); if (e < d) { d = e; melhor = p; } }
    return { mistura: melhor.mistura, dE: d };
  });
}
