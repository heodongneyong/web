import * as THREE from 'three';
import type { PackMeta, PublicCard, Question } from '@pickside/shared';
import { PACK_BY_ID } from '@pickside/shared';

const cache = new Map<string, THREE.CanvasTexture>();

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const chars = [...text];
  const lines: string[] = [];
  let line = '';
  for (const ch of chars) {
    const next = line + ch;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = ch;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function makeCanvas(draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, w = 512, h = 720) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

export function packTexture(pack: PackMeta, selected: boolean) {
  const key = `pack:${pack.id}:${selected}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const tex = makeCanvas((ctx, w, h) => {
    ctx.fillStyle = pack.color;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    for (let i = 0; i < 8; i++) ctx.fillRect(24, 40 + i * 28, w - 48, 8);
    ctx.fillStyle = pack.accent;
    ctx.fillRect(28, 28, w - 56, h - 56);
    ctx.fillStyle = pack.color;
    ctx.font = '700 42px "Noto Sans KR", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(pack.icon, w / 2, 180);
    ctx.font = '700 36px "Noto Sans KR", sans-serif';
    const lines = wrapText(ctx, pack.shortName, w - 120);
    lines.forEach((line, i) => ctx.fillText(line, w / 2, 280 + i * 46));
    ctx.font = '500 22px "Noto Sans KR", sans-serif';
    ctx.fillText(pack.heat, w / 2, 430);
    if (selected) {
      ctx.strokeStyle = '#f2cc8f';
      ctx.lineWidth = 16;
      ctx.strokeRect(18, 18, w - 36, h - 36);
    }
  }, 384, 512);
  cache.set(key, tex);
  return tex;
}

export function cardBackTexture() {
  const key = 'card-back';
  const hit = cache.get(key);
  if (hit) return hit;
  const tex = makeCanvas((ctx, w, h) => {
    ctx.fillStyle = '#2a1c14';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#6b4226';
    ctx.fillRect(18, 18, w - 36, h - 36);
    ctx.strokeStyle = '#d4b15a';
    ctx.lineWidth = 6;
    ctx.strokeRect(36, 36, w - 72, h - 72);
    ctx.fillStyle = '#f6efe2';
    ctx.font = '700 48px "Noto Sans KR", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('PickSide', w / 2, h / 2);
  }, 384, 536);
  cache.set(key, tex);
  return tex;
}

export function cardFrontTexture(card: Pick<PublicCard, 'title' | 'optionA' | 'optionB' | 'packId' | 'packName'> | Question) {
  const packId = 'packId' in card ? card.packId : 'mild';
  const pack = PACK_BY_ID[packId as keyof typeof PACK_BY_ID];
  const title = card.title || '';
  const a = card.optionA || '';
  const b = card.optionB || '';
  const key = `front:${packId}:${title}:${a}:${b}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const tex = makeCanvas((ctx, w, h) => {
    ctx.fillStyle = '#f6efe2';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = pack?.color || '#3d4f8a';
    ctx.fillRect(0, 0, w, 78);
    ctx.fillStyle = '#f6efe2';
    ctx.font = '700 26px "Noto Sans KR", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(pack?.shortName || '카드', w / 2, 50);
    ctx.fillStyle = '#1b1d27';
    ctx.font = '700 30px "Noto Sans KR", sans-serif';
    wrapText(ctx, title, w - 64).slice(0, 2).forEach((line, i) => ctx.fillText(line, w / 2, 130 + i * 38));
    ctx.fillStyle = '#4f7fe0';
    roundRect(ctx, 36, 230, w - 72, 150, 18);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '700 26px "Noto Sans KR", sans-serif';
    wrapText(ctx, `A  ${a}`, w - 110).slice(0, 3).forEach((line, i) => ctx.fillText(line, w / 2, 285 + i * 34));
    ctx.fillStyle = '#e06b5c';
    roundRect(ctx, 36, 410, w - 72, 150, 18);
    ctx.fill();
    ctx.fillStyle = '#fff';
    wrapText(ctx, `B  ${b}`, w - 110).slice(0, 3).forEach((line, i) => ctx.fillText(line, w / 2, 465 + i * 34));
  }, 384, 536);
  cache.set(key, tex);
  return tex;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
