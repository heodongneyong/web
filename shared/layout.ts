import type { PackId, Quat, Vec3 } from './types';
import { PACKS } from './packs';

export const TABLE_RADIUS = 1.55;
export const TABLE_TOP_Y = 0.78;
export const CARD_Y = TABLE_TOP_Y + 0.012;

export const IDENTITY_QUAT: Quat = { x: 0, y: 0, z: 0, w: 1 };

export function vec3(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}

/** 13개 팩이 한 바퀴에 겹치지 않고 들어가는 크기. */
export const PACK_SIZE = { w: 0.32, h: 0.06, d: 0.42 };

export function packHome(index: number, total = PACKS.length): Vec3 {
  const angle = (index / total) * Math.PI * 2 - Math.PI / 2;
  const r = 1.18;
  return vec3(Math.cos(angle) * r, CARD_Y + 0.04, Math.sin(angle) * r);
}

/** 고른 팩을 중앙에 부채꼴로 펼친다. 팩이 많아져도 선택 영역을 벗어나지 않는다. */
export function selectedPackPose(index: number, total: number): Vec3 {
  const step = total > 1 ? Math.min(0.34, 0.8 / (total - 1)) : 0;
  return vec3((index - (total - 1) / 2) * step, CARD_Y + 0.05 + index * 0.006, 0.02);
}

export function packHomeById(id: PackId): Vec3 {
  const index = PACKS.findIndex((p) => p.id === id);
  return packHome(Math.max(0, index));
}

export function seatWorld(seat: number, maxPlayers: number): { position: Vec3; yaw: number } {
  const count = Math.max(2, maxPlayers);
  const angle = (seat / count) * Math.PI * 2 + Math.PI / 2;
  const r = 2.15;
  return {
    position: vec3(Math.cos(angle) * r, 0, Math.sin(angle) * r),
    yaw: angle + Math.PI,
  };
}

export function personalArea(seat: number, maxPlayers: number): Vec3 {
  const { position } = seatWorld(seat, maxPlayers);
  const len = Math.hypot(position.x, position.z) || 1;
  const r = 1.05;
  return vec3((position.x / len) * r, CARD_Y, (position.z / len) * r);
}

export const CENTER = vec3(0, CARD_Y, 0);
export const DECK_HOME = vec3(0.28, CARD_Y + 0.02, -0.08);
export const DISCARD_HOME = vec3(0.72, CARD_Y, 0.22);
export const DICE_HOME = vec3(-0.62, CARD_Y + 0.04, 0.38);
export const CHIP_STACK = vec3(-0.78, CARD_Y, -0.28);
export const BALLOT_HOME = vec3(0.02, CARD_Y + 0.03, -0.42);
export const SIDE_A_HOME = vec3(-0.42, CARD_Y + 0.02, -0.02);
export const SIDE_B_HOME = vec3(0.42, CARD_Y + 0.02, -0.02);

export function voteChipHome(seat: number, maxPlayers: number): Vec3 {
  const area = personalArea(seat, maxPlayers);
  return vec3(area.x, CARD_Y + 0.02, area.z);
}

export const PACK_SELECT_RADIUS = 0.48;

export function dist2(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return dx * dx + dz * dz;
}

export function clampToTable(p: Vec3, y = CARD_Y): Vec3 {
  const r = Math.hypot(p.x, p.z);
  const max = TABLE_RADIUS - 0.12;
  if (r <= max) return { x: p.x, y, z: p.z };
  const s = max / r;
  return { x: p.x * s, y, z: p.z * s };
}

export function yawQuat(yaw: number, faceUp: boolean): Quat {
  const flip = faceUp ? 0 : Math.PI;
  const cy = Math.cos(yaw / 2);
  const sy = Math.sin(yaw / 2);
  const cx = Math.cos(flip / 2);
  const sx = Math.sin(flip / 2);
  return {
    x: sx * cy,
    y: cx * sy,
    z: -sx * sy,
    w: cx * cy,
  };
}
