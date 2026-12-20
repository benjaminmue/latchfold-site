// Canvas textures generated in code: surface grain, the paper sheet, the
// plate text, the fingerprint glyph and the contact shadow.
import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';

const SANS = '-apple-system, BlinkMacSystemFont, "Helvetica Neue", "Segoe UI", Arial, sans-serif';

function canvasTexture(width, height, paint, { color = true } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d'), width, height);
  const texture = new CanvasTexture(canvas);
  if (color) texture.colorSpace = SRGBColorSpace;
  return texture;
}

// Small deterministic generator, so stills render the same every time.
function seeded(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

// Tileable grey grain around `level`: fine speckle plus soft blotches.
// Used as roughness map (variation) and as a faint bump map (fibre).
export function grainTexture(seed, { level = 0.5, speckle = 0.16, blotch = 0.12, repeat = 2 } = {}) {
  const size = 256;
  const texture = canvasTexture(size, size, (ctx) => {
    const random = seeded(seed);
    // Low-resolution lattice, bilinear with wrap-around, for the blotches.
    const cells = 8;
    const lattice = Array.from({ length: cells * cells }, () => random());
    const at = (x, y) => lattice[((y + cells) % cells) * cells + ((x + cells) % cells)];
    const image = ctx.createImageData(size, size);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const fx = (x / size) * cells;
        const fy = (y / size) * cells;
        const x0 = Math.floor(fx);
        const y0 = Math.floor(fy);
        const ux = fx - x0;
        const uy = fy - y0;
        const sx = ux * ux * (3 - 2 * ux);
        const sy = uy * uy * (3 - 2 * uy);
        const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
        const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
        const soft = top + (bottom - top) * sy;
        const value = level + (soft - 0.5) * 2 * blotch + (random() - 0.5) * 2 * speckle;
        const byte = Math.round(Math.min(1, Math.max(0, value)) * 255);
        image.data.set([byte, byte, byte, 255], (y * size + x) * 4);
      }
    }
    ctx.putImageData(image, 0, 0);
  }, { color: false });
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  return texture;
}

// Paper sheet: a heading block and lines of grey "text".
export function paperTexture() {
  return canvasTexture(512, 384, (ctx, w, h) => {
    ctx.fillStyle = '#fbfbfa';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#b9c0ca';
    ctx.fillRect(44, 38, 150, 12);
    ctx.fillStyle = '#d3d8df';
    for (let i = 0; i < 9; i += 1) {
      ctx.fillRect(44, 78 + i * 30, i % 4 === 3 ? 230 : 424, 7);
    }
  });
}

// "AES-256" for the plate, light on transparent.
export function plateTextTexture(ink) {
  return canvasTexture(512, 160, (ctx, w, h) => {
    ctx.fillStyle = ink;
    ctx.font = `600 104px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('AES-256', w / 2, h / 2 + 6, w - 16);
  });
}

// Fingerprint glyph, own drawing: concentric open arcs with short tails.
export function fingerprintTexture() {
  return canvasTexture(512, 512, (ctx) => {
    const cx = 256;
    const cy = 244;
    const deg = (d) => (d * Math.PI) / 180;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 21;
    ctx.lineCap = 'round';
    // [radius, start angle, end angle, left tail, right tail] (canvas angles, clockwise)
    const ridges = [
      [184, 205, 335, 0, 0],
      [140, 170, 350, 0, 92],
      [96, 180, 372, 124, 0],
      [52, 180, 360, 88, 140],
    ];
    for (const [r, a0, a1, leftTail, rightTail] of ridges) {
      ctx.beginPath();
      if (leftTail) ctx.moveTo(cx - r, cy + leftTail);
      ctx.arc(cx, cy, r, deg(a0), deg(a1));
      if (rightTail) ctx.lineTo(cx + r, cy + rightTail);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx, cy + 8);
    ctx.lineTo(cx, cy + 168);
    ctx.stroke();
  });
}

// Soft contact shadow: a dark core under the folder that fades out.
export function contactShadowTexture() {
  return canvasTexture(256, 256, (ctx, w, h) => {
    const gradient = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gradient.addColorStop(0, 'rgba(0, 0, 0, 0.5)');
    gradient.addColorStop(0.45, 'rgba(0, 0, 0, 0.3)');
    gradient.addColorStop(0.8, 'rgba(0, 0, 0, 0.07)');
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
  });
}
