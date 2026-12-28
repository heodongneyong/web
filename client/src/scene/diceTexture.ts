import * as THREE from 'three';

const cache = new Map<number, THREE.CanvasTexture>();

export function diceFaceTexture(n: number) {
  const hit = cache.get(n);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f6efe2';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#1b1d27';
  const pips: Record<number, [number, number][]> = {
    1: [[64, 64]],
    2: [[36, 36], [92, 92]],
    3: [[36, 36], [64, 64], [92, 92]],
    4: [[36, 36], [92, 36], [36, 92], [92, 92]],
    5: [[36, 36], [92, 36], [64, 64], [36, 92], [92, 92]],
    6: [[36, 32], [92, 32], [36, 64], [92, 64], [36, 96], [92, 96]],
  };
  for (const [x, y] of pips[n] || pips[1]) {
    ctx.beginPath();
    ctx.arc(x, y, 10, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cache.set(n, tex);
  return tex;
}

export const DICE_FACE_ORDER = [3, 4, 1, 6, 2, 5];
