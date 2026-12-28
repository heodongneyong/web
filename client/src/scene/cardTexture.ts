import * as THREE from 'three';
import type { PackMeta, PublicCard, Question } from '@pickside/shared';
import { PACK_BY_ID } from '@pickside/shared';

const cache = new Map<string, THREE.CanvasTexture>();
let fontEpoch = 0;

export function bumpFontEpoch() {
  fontEpoch += 1;
  cache.clear();
}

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
  const key = `pack:${fontEpoch}:${pack.id}:${selected}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const tex = makeCanvas((ctx, w, h) => {
    ctx.fillStyle = pack.color;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = pack.accent;
    ctx.fillRect(22, 22, w - 44, h - 44);
    ctx.fillStyle = pack.color;
    roundRect(ctx, 48, 56, w - 96, 70, 16);
    ctx.fill();
    ctx.fillStyle = '#f6efe2';
    ctx.font = '700 28px "Noto Sans KR", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(pack.heat, w / 2, 102);
    ctx.fillStyle = '#1b1d27';
    ctx.font = '700 96px "Noto Sans KR", sans-serif';
    const lines = wrapText(ctx, pack.shortName, w - 56);
    lines.forEach((line, i) => ctx.fillText(line, w / 2, 280 + i * 100));
    ctx.font = '500 28px "Noto Sans KR", sans-serif';
    ctx.fillStyle = '#3a3140';
    wrapText(ctx, pack.name, w - 72).slice(0, 2).forEach((line, i) => ctx.fillText(line, w / 2, 470 + i * 36));
    if (selected) {
      ctx.strokeStyle = '#d4b15a';
      ctx.lineWidth = 18;
      ctx.strokeRect(16, 16, w - 32, h - 32);
    }
  }, 512, 640);
  cache.set(key, tex);
  return tex;
}

export function cardBackTexture() {
  const key = `card-back:${fontEpoch}`;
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
  }, 512, 720);
  cache.set(key, tex);
  return tex;
}

export function cardFrontTexture(
  card: Pick<PublicCard, 'title' | 'optionA' | 'optionB' | 'packId' | 'packName' | 'extra' | 'difficulty' | 'index'> | Question,
  hidden = false,
) {
  const packId = 'packId' in card ? card.packId : 'mild';
  const pack = PACK_BY_ID[packId as keyof typeof PACK_BY_ID];
  const title = hidden ? '아직 공개되지 않은 카드' : card.title || '';
  const a = hidden ? '뒷면만 보입니다' : card.optionA || '';
  const b = hidden ? '내용을 볼 수 없습니다' : card.optionB || '';
  const extra = hidden ? '' : ('extra' in card ? card.extra || '' : '');
  const key = `front:${fontEpoch}:${hidden}:${packId}:${title}:${a}:${b}:${extra}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const tex = makeCanvas((ctx, w, h) => {
    ctx.fillStyle = '#f7f1e6';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = pack?.color || '#3d4f8a';
    ctx.fillRect(0, 0, w, 92);
    ctx.fillStyle = '#f6efe2';
    ctx.font = '700 30px "Noto Sans KR", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(pack?.name || '카드', w / 2, 58);
    ctx.fillStyle = '#1b1d27';
    ctx.font = '700 36px "Noto Sans KR", sans-serif';
    wrapText(ctx, title, w - 72).slice(0, 3).forEach((line, i) => ctx.fillText(line, w / 2, 160 + i * 46));
    ctx.fillStyle = '#4f7fe0';
    roundRect(ctx, 40, 300, w - 80, 150, 18);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '700 30px "Noto Sans KR", sans-serif';
    wrapText(ctx, `A  ${a}`, w - 120).slice(0, 3).forEach((line, i) => ctx.fillText(line, w / 2, 355 + i * 36));
    ctx.fillStyle = '#6b4226';
    ctx.font = '700 24px "Noto Sans KR", sans-serif';
    ctx.fillText('VS', w / 2, 485);
    ctx.fillStyle = '#e06b5c';
    roundRect(ctx, 40, 510, w - 80, 150, 18);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '700 30px "Noto Sans KR", sans-serif';
    wrapText(ctx, `B  ${b}`, w - 120).slice(0, 3).forEach((line, i) => ctx.fillText(line, w / 2, 565 + i * 36));
    if (extra) {
      ctx.fillStyle = '#5a4636';
      ctx.font = '500 22px "Noto Sans KR", sans-serif';
      wrapText(ctx, `추가 조건 · ${extra}`, w - 80).slice(0, 2).forEach((line, i) => ctx.fillText(line, w / 2, 700 + i * 28));
    }
  }, 640, 900);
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
