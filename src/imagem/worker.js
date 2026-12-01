// Web Worker da oficina Imagem: a conversão leva segundos e não pode travar a tela.
import { converter } from './motor.js';

globalThis.onmessage = ({ data: { id, img, op, canetas } }) => {
  try { postMessage({ id, r: converter(img, op, canetas, (f) => postMessage({ id, progresso: f })) }); } catch (e) { postMessage({ id, erro: e.message }); }
};
