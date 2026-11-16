/**
 * Limpieza de una foto de cuaderno antes del OCR. Funciones puras sobre píxeles (sin DOM) para poder probarlas.
 * Una foto de móvil tiene sombras, papel grisáceo y letra del reverso que se transparenta; Tesseract lee mucho mejor
 * si antes se iguala la iluminación: cada píxel se divide por el «papel» de su zona (la media local) y lo que queda
 * es tinta oscura sobre blanco.
 */

/** RGBA (canvas / sharp) → gris 0-255. */
export function toGray(rgba: Uint8ClampedArray | Uint8Array, channels = 4): Uint8ClampedArray {
  const n = Math.floor(rgba.length / channels);
  const out = new Uint8ClampedArray(n);
  for (let i = 0, p = 0; i < n; i++, p += channels) out[i] = channels >= 3 ? (rgba[p] * 299 + rgba[p + 1] * 587 + rgba[p + 2] * 114) / 1000 : rgba[p];
  return out;
}

/**
 * Iguala la iluminación: gris / media local (ventana cuadrada de `2·radius+1`, con imagen integral) y un poco de
 * contraste. `ink` < 1 oscurece la tinta; lo más claro que `paper` × fondo pasa a blanco puro (se va el reverso).
 */
export function flattenLighting(gray: Uint8ClampedArray, width: number, height: number, opts: { radius?: number; paper?: number; ink?: number } = {}): Uint8ClampedArray {
  const radius = opts.radius ?? Math.max(12, Math.round(width / 40));
  const paper = opts.paper ?? 0.88;
  const ink = opts.ink ?? 0.55;
  const W = width + 1;
  const integral = new Float64Array(W * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += gray[y * width + x];
      integral[(y + 1) * W + x + 1] = integral[y * W + x + 1] + row;
    }
  }
  const out = new Uint8ClampedArray(gray.length);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height, y + radius + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width, x + radius + 1);
      const sum = integral[y1 * W + x1] - integral[y0 * W + x1] - integral[y1 * W + x0] + integral[y0 * W + x0];
      const mean = sum / ((x1 - x0) * (y1 - y0)) || 1;
      const ratio = gray[y * width + x] / mean; // 1 = papel; < 1 = tinta
      // de [ink, paper] a [0, 255]
      out[y * width + x] = ratio >= paper ? 255 : ratio <= ink ? 0 : ((ratio - ink) / (paper - ink)) * 255;
    }
  }
  return out;
}
