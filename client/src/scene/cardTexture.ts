import * as THREE from 'three';
import type { PackMeta, PublicCard } from '@pickside/shared';
import { PACK_BY_ID } from '@pickside/shared';

const cache = new Map<string, THREE.CanvasTexture>();
let fontEpoch = 0;

export function bumpFontEpoch() {
  fontEpoch += 1;
  cache.clear();
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const joined = line ? `${line} ${word}` : word;
    if (ctx.measureText(joined).width <= maxWidth) {
      line = joined;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    // 한 단어가 줄보다 길면 글자 단위로 나눈다.
    for (const ch of word) {
      if (line && ctx.measureText(line + ch).width > maxWidth) {
        lines.push(line);
        line = ch;
      } else line += ch;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** 상자 안에 다 들어갈 때까지 글자를 줄여 가운데에 그린다. 글자를 잘라 내지 않는다. */
function drawFitted(
  ctx: CanvasRenderingContext2D,
  text: string,
  box: { x: number; y: number; w: number; h: number },
  maxSize: number,
  weight = 700,
) {
  let size = maxSize;
  let lines: string[] = [];
  for (; size >= 12; size -= 2) {
    ctx.font = `${weight} ${size}px "Noto Sans KR", sans-serif`;
    lines = wrapText(ctx, text, box.w);
    if (lines.length * size * 1.28 <= box.h) break;
  }
  const lineHeight = size * 1.28;
  const top = box.y + (box.h - lines.length * lineHeight) / 2;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((line, i) => ctx.fillText(line, box.x + box.w / 2, top + (i + 0.5) * lineHeight));
  ctx.textBaseline = 'alphabetic';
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
    drawFitted(ctx, pack.shortName, { x: 36, y: 160, w: w - 72, h: 260 }, 96);
    ctx.fillStyle = '#3a3140';
    drawFitted(ctx, pack.name, { x: 36, y: 440, w: w - 72, h: 100 }, 30, 500);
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
  card: Pick<PublicCard, 'title' | 'optionA' | 'optionB' | 'packId' | 'extra' | 'twist'>,
  hidden = false,
) {
  const packId = card.packId;
  const pack = PACK_BY_ID[packId];
  const title = hidden ? '아직 공개되지 않은 카드' : card.title || '';
  const a = hidden ? '뒷면만 보입니다' : card.optionA || '';
  const b = hidden ? '내용을 볼 수 없습니다' : card.optionB || '';
  const extra = hidden ? '' : card.extra || '';
  const twist = hidden ? '' : card.twist || '';
  const key = `front:${fontEpoch}:${hidden}:${packId}:${title}:${a}:${b}:${extra}:${twist}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const tex = makeCanvas((ctx, w, h) => {
    ctx.fillStyle = '#f7f1e6';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = pack?.color || '#3d4f8a';
    ctx.fillRect(0, 0, w, 92);
    ctx.fillStyle = '#f6efe2';
    drawFitted(ctx, pack?.name || '카드', { x: 30, y: 12, w: w - 60, h: 68 }, 34);
    ctx.fillStyle = '#1b1d27';
    drawFitted(ctx, title, { x: 40, y: 104, w: w - 80, h: 184 }, 46);
    ctx.fillStyle = '#4f7fe0';
    roundRect(ctx, 40, 300, w - 80, 160, 18);
    ctx.fill();
    ctx.fillStyle = '#fff';
    drawFitted(ctx, `A  ${a}`, { x: 60, y: 312, w: w - 120, h: 136 }, 38);
    ctx.fillStyle = '#6b4226';
    ctx.font = '700 24px "Noto Sans KR", sans-serif';
    ctx.fillText('VS', w / 2, 494);
    ctx.fillStyle = '#e06b5c';
    roundRect(ctx, 40, 516, w - 80, 160, 18);
    ctx.fill();
    ctx.fillStyle = '#fff';
    drawFitted(ctx, `B  ${b}`, { x: 60, y: 528, w: w - 120, h: 136 }, 38);
    if (twist) {
      ctx.fillStyle = '#f3dfa6';
      roundRect(ctx, 40, 700, w - 80, 164, 18);
      ctx.fill();
      ctx.fillStyle = '#6b4226';
      ctx.font = '700 24px "Noto Sans KR", sans-serif';
      ctx.fillText('반전', w / 2, 736);
      drawFitted(ctx, twist, { x: 60, y: 748, w: w - 120, h: 104 }, 34);
    } else if (extra) {
      ctx.fillStyle = '#5a4636';
      drawFitted(ctx, `추가 조건 · ${extra}`, { x: 48, y: 700, w: w - 96, h: 150 }, 30, 500);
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
