import * as THREE from 'three';
import { Rng } from '../core/rng';

/** Procedurally drawn canvas textures. Everything visual is generated at runtime (see docs/CREDITS.md). */

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function toTexture(c: HTMLCanvasElement, srgb = true, repeat = false): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function speckle(
  g: CanvasRenderingContext2D,
  rng: Rng,
  w: number,
  h: number,
  n: number,
  dark: number,
  light = 0,
): void {
  for (let i = 0; i < n; i++) {
    const s = rng.range(1, 3);
    g.fillStyle = rng.chance(0.5)
      ? `rgba(0,0,0,${rng.range(0, dark)})`
      : `rgba(255,255,255,${rng.range(0, light)})`;
    g.fillRect(rng.range(0, w), rng.range(0, h), s, s);
  }
}

export type FacadeStyle = 'house' | 'office' | 'tower';

/** Facade atlas: 8 columns × 8 floors. Row 0 (bottom) is the ground floor. Alpha marks glass (0.5) vs wall (1). */
export function facadeTextures(
  style: FacadeStyle,
  seed: number,
): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  const cell = 64;
  const size = cell * 8;
  const [c, g] = canvas(size, size);
  const [ec, eg] = canvas(size, size);
  const rng = new Rng(seed);
  g.fillStyle = '#f4f2ee';
  g.fillRect(0, 0, size, size);
  speckle(g, rng, size, size, 5000, 0.08, 0.05);
  eg.fillStyle = '#000';
  eg.fillRect(0, 0, size, size);
  const warm = ['#e8b060', '#f0c47e', '#d9963f', '#f2d49a', '#9fb8d8'];

  for (let row = 0; row < 8; row++) {
    const y = size - (row + 1) * cell; // canvas y of this floor (row 0 at bottom)
    // Floor slab line.
    g.fillStyle = 'rgba(0,0,0,0.12)';
    g.fillRect(0, y + cell - 4, size, 4);
    for (let col = 0; col < 8; col++) {
      const x = col * cell;
      let wx: number, wy: number, ww: number, wh: number;
      if (row === 0) {
        if (style === 'house') {
          const door = col % 4 === 1;
          [wx, wy, ww, wh] = door ? [22, 18, 20, 44] : [16, 18, 32, 26];
          if (door) {
            g.fillStyle = '#6b4a33';
            g.fillRect(x + wx, y + wy, ww, wh);
            continue;
          }
        } else {
          // Storefront glass with an awning band above.
          [wx, wy, ww, wh] = [4, 20, 56, 40];
          g.fillStyle = ['#8f3b32', '#2f5b7a', '#3e6b3e', '#7a6a2f'][(col + seed) % 4];
          g.fillRect(x, y + 8, cell, 9);
        }
      } else if (style === 'house') [wx, wy, ww, wh] = [18, 16, 28, 32];
      else if (style === 'office') [wx, wy, ww, wh] = [10, 12, 44, 38];
      else [wx, wy, ww, wh] = [2, 10, 60, 44];

      // Frame / sill.
      if (style !== 'tower') {
        g.fillStyle = 'rgba(255,255,255,0.9)';
        g.fillRect(x + wx - 3, y + wy - 3, ww + 6, wh + 6);
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.fillRect(x + wx - 4, y + wy + wh + 2, ww + 8, 3);
      }
      // Glass: dark with a soft reflection streak. Alpha 0.5 = glass mask.
      const grad = g.createLinearGradient(x + wx, y + wy, x + wx + ww, y + wy + wh);
      grad.addColorStop(0, 'rgba(120,146,170,0.5)');
      grad.addColorStop(0.42, 'rgba(176,198,214,0.5)');
      grad.addColorStop(0.5, 'rgba(104,128,150,0.5)');
      grad.addColorStop(1, 'rgba(78,96,116,0.5)');
      g.clearRect(x + wx, y + wy, ww, wh);
      g.fillStyle = grad;
      g.fillRect(x + wx, y + wy, ww, wh);
      if (style !== 'house') {
        // Mullions.
        g.fillStyle = 'rgba(30,34,40,0.5)';
        g.clearRect(x + wx + ww / 2 - 1, y + wy, 2, wh);
        g.fillRect(x + wx + ww / 2 - 1, y + wy, 2, wh);
      }
      // Lit windows in the emissive atlas.
      const lit = row === 0 ? rng.chance(0.75) : rng.chance(0.38);
      if (lit) {
        eg.fillStyle = rng.pick(warm);
        eg.globalAlpha = rng.range(0.6, 1);
        eg.fillRect(x + wx, y + wy, ww, wh);
        eg.globalAlpha = 1;
      }
    }
  }
  return { map: toTexture(c, true, true), emissive: toTexture(ec, true, true) };
}

/** Light concrete with panel seams and stains; multiplied by a material/instance colour. */
export function concreteTexture(seed: number, panels = 4): THREE.CanvasTexture {
  const s = 256;
  const [c, g] = canvas(s, s);
  const rng = new Rng(seed);
  g.fillStyle = '#e9e7e2';
  g.fillRect(0, 0, s, s);
  speckle(g, rng, s, s, 3000, 0.12, 0.08);
  for (let i = 0; i < 6; i++) {
    const x = rng.range(0, s);
    const grad = g.createLinearGradient(x, 0, x, s);
    grad.addColorStop(0, 'rgba(60,50,40,0)');
    grad.addColorStop(1, 'rgba(60,50,40,0.18)');
    g.fillStyle = grad;
    g.fillRect(x, rng.range(0, s / 2), rng.range(4, 14), s);
  }
  g.strokeStyle = 'rgba(0,0,0,0.22)';
  g.lineWidth = 2;
  for (let i = 1; i < panels; i++) {
    g.beginPath();
    g.moveTo((i * s) / panels, 0);
    g.lineTo((i * s) / panels, s);
    g.stroke();
  }
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillRect(0, 0, s, 6);
  return toTexture(c, true, true);
}

/** Riveted steel plate with a hazard band. */
export function steelTexture(): THREE.CanvasTexture {
  const s = 256;
  const [c, g] = canvas(s, s);
  const rng = new Rng(77);
  g.fillStyle = '#d5dade';
  g.fillRect(0, 0, s, s);
  speckle(g, rng, s, s, 2500, 0.15, 0.1);
  g.strokeStyle = 'rgba(0,0,0,0.35)';
  g.lineWidth = 3;
  g.strokeRect(6, 6, s / 2 - 12, s - 60);
  g.strokeRect(s / 2 + 6, 6, s / 2 - 12, s - 60);
  g.fillStyle = 'rgba(30,30,30,0.6)';
  for (let x = 16; x < s; x += 28)
    for (const y of [14, s - 66]) {
      g.beginPath();
      g.arc(x, y, 3, 0, Math.PI * 2);
      g.fill();
    }
  for (let i = -4; i < 12; i++) {
    g.fillStyle = i % 2 ? '#e3b632' : '#2a2a2a';
    g.beginPath();
    g.moveTo(i * 32, s);
    g.lineTo(i * 32 + 32, s);
    g.lineTo(i * 32 + 72, s - 44);
    g.lineTo(i * 32 + 40, s - 44);
    g.fill();
  }
  return toTexture(c);
}

/** Panel lines and grime for tank paint (multiplied by the paint colour). */
export function grimeTexture(): THREE.CanvasTexture {
  const s = 256;
  const [c, g] = canvas(s, s);
  const rng = new Rng(5);
  g.fillStyle = '#efefef';
  g.fillRect(0, 0, s, s);
  speckle(g, rng, s, s, 2500, 0.15, 0.1);
  g.strokeStyle = 'rgba(0,0,0,0.3)';
  g.lineWidth = 2;
  g.strokeRect(12, 12, s - 24, s - 24);
  g.beginPath();
  g.moveTo(s / 2, 12);
  g.lineTo(s / 2, s - 12);
  g.stroke();
  const grad = g.createLinearGradient(0, 0, 0, s);
  grad.addColorStop(0, 'rgba(70,55,40,0)');
  grad.addColorStop(1, 'rgba(70,55,40,0.35)');
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  return toTexture(c);
}

/** Olive camouflage for the player tank (used with a white paint colour). */
export function camoTexture(): THREE.CanvasTexture {
  const s = 256;
  const [c, g] = canvas(s, s);
  const rng = new Rng(9);
  g.fillStyle = '#5f6e32';
  g.fillRect(0, 0, s, s);
  for (const color of ['#4a5627', '#7a8445', '#3b3f22']) {
    g.fillStyle = color;
    for (let i = 0; i < 9; i++) {
      g.beginPath();
      const x = rng.range(0, s);
      const y = rng.range(0, s);
      for (let a = 0; a < Math.PI * 2; a += 0.6) {
        const r = rng.range(14, 34);
        g.lineTo(x + Math.cos(a) * r * 1.4, y + Math.sin(a) * r);
      }
      g.fill();
    }
  }
  speckle(g, rng, s, s, 2000, 0.15, 0.08);
  return toTexture(c);
}

/** Rubber track with tread bars running across U; scroll offset.x to animate. */
export function trackTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 32);
  g.fillStyle = '#1c1c1c';
  g.fillRect(0, 0, 128, 32);
  for (let x = 0; x < 128; x += 16) {
    g.fillStyle = '#3a3a3a';
    g.fillRect(x + 2, 0, 9, 32);
    g.fillStyle = '#4c4c4c';
    g.fillRect(x + 3, 0, 3, 32);
  }
  const t = toTexture(c, true, true);
  t.repeat.set(4, 1);
  return t;
}

/** Soft radial gradient (scorch marks, light pools, contact shadows). */
export function radialTexture(inner: string, outer: string, irregular = false): THREE.CanvasTexture {
  const s = 128;
  const [c, g] = canvas(s, s);
  const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0, inner);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  if (irregular) {
    const rng = new Rng(3);
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 40; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = rng.range(s * 0.3, s * 0.5);
      g.fillStyle = `rgba(0,0,0,${rng.range(0.2, 0.6)})`;
      g.beginPath();
      g.arc(s / 2 + Math.cos(a) * r, s / 2 + Math.sin(a) * r, rng.range(6, 16), 0, Math.PI * 2);
      g.fill();
    }
  }
  return toTexture(c);
}

/** Puffy cloud sprite for smoke and dust (alpha in the red channel is not needed: uses alpha). */
export function puffTexture(): THREE.CanvasTexture {
  const s = 64;
  const [c, g] = canvas(s, s);
  const rng = new Rng(21);
  for (let i = 0; i < 14; i++) {
    const x = s / 2 + rng.range(-12, 12);
    const y = s / 2 + rng.range(-12, 12);
    const r = rng.range(8, 18);
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(255,255,255,0.35)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }
  return toTexture(c, false);
}

/** Tileable ripple normal map for water. */
export function waterNormalTexture(): THREE.CanvasTexture {
  const s = 128;
  const [c, g] = canvas(s, s);
  const img = g.createImageData(s, s);
  const waves = [
    [3, 1, 0.6],
    [-2, 4, 0.45],
    [5, -3, 0.3],
    [1, 7, 0.2],
  ];
  const height = (x: number, y: number): number =>
    waves.reduce((h, [kx, ky, a]) => h + a * Math.sin(((kx * x + ky * y) / s) * Math.PI * 2), 0);
  for (let y = 0; y < s; y++)
    for (let x = 0; x < s; x++) {
      const dx = height(x + 1, y) - height(x - 1, y);
      const dy = height(x, y + 1) - height(x, y - 1);
      const n = new THREE.Vector3(-dx * 2, -dy * 2, 1).normalize();
      const i = (y * s + x) * 4;
      img.data[i] = (n.x * 0.5 + 0.5) * 255;
      img.data[i + 1] = (n.y * 0.5 + 0.5) * 255;
      img.data[i + 2] = (n.z * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  return toTexture(c, false, true);
}
