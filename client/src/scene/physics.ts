import type { RapierRigidBody } from '@react-three/rapier';
import type { Quat, Vec3 } from '@pickside/shared';

export const bodies = new Map<string, RapierRigidBody>();
export const localAuthority = new Set<string>();
export const lastPoseSend = new Map<string, number>();
/** Velocity key of the last throw this client started per object, so the server's echo is not replayed. */
export const localThrowKey = new Map<string, string>();

const sentPositions = new Map<string, Vec3[]>();

/** Positions this client sent for an object (drag moves, release, poses); their echoes are not server placements. */
export function rememberSent(id: string, p: Vec3) {
  const list = sentPositions.get(id) || [];
  list.push({ x: p.x, y: p.y, z: p.z });
  if (list.length > 60) list.splice(0, list.length - 60);
  sentPositions.set(id, list);
}

export function wasSent(id: string, p: Vec3, tolerance = 0.01) {
  return (sentPositions.get(id) || []).some((s) => Math.hypot(s.x - p.x, s.y - p.y, s.z - p.z) < tolerance);
}

export function velocityKey(linvel: Vec3, angvel?: Vec3) {
  return `${linvel.x},${linvel.y},${linvel.z},${angvel?.x || 0}`;
}
export const heldTarget = {
  id: null as string | null,
  position: { x: 0, y: 0.82, z: 0 } as Vec3,
};

export function registerBody(id: string, body: RapierRigidBody | null) {
  if (!body) bodies.delete(id);
  else bodies.set(id, body);
}

export function readPose(id: string): { position: Vec3; rotation: Quat; linvel: Vec3; angvel: Vec3 } | null {
  const body = bodies.get(id);
  if (!body) return null;
  const p = body.translation();
  const r = body.rotation();
  const v = body.linvel();
  const w = body.angvel();
  return {
    position: { x: p.x, y: p.y, z: p.z },
    rotation: { x: r.x, y: r.y, z: r.z, w: r.w },
    linvel: { x: v.x, y: v.y, z: v.z },
    angvel: { x: w.x, y: w.y, z: w.z },
  };
}

export function setKinematic(id: string, position: Vec3, rotation?: Quat) {
  const body = bodies.get(id);
  if (!body) return;
  body.setNextKinematicTranslation(position);
  if (rotation) body.setNextKinematicRotation(rotation);
}

export function throwBody(id: string, linvel: Vec3, angvel?: Vec3) {
  const body = bodies.get(id);
  if (!body) return;
  body.setBodyType(0, true);
  body.setLinvel(linvel, true);
  if (angvel) body.setAngvel(angvel, true);
  body.wakeUp();
}

export function snapBody(id: string, position: Vec3, rotation: Quat) {
  const body = bodies.get(id);
  if (!body) return;
  body.setTranslation(position, true);
  body.setRotation(rotation, true);
  body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  body.setAngvel({ x: 0, y: 0, z: 0 }, true);
}

export function diceValueFromQuat(q: Quat): number {
  const x = q.x;
  const y = q.y;
  const z = q.z;
  const w = q.w;
  const up = {
    x: 2 * (x * y + w * z),
    y: 1 - 2 * (x * x + z * z),
    z: 2 * (y * z - w * x),
  };
  // world up in local space is inverse rotation of (0,1,0)
  const ix = -x;
  const iy = -y;
  const iz = -z;
  const lx = 2 * (ix * iy + w * iz);
  const ly = 1 - 2 * (ix * ix + iz * iz);
  const lz = 2 * (iy * iz - w * ix);
  void up;
  const ax = Math.abs(lx);
  const ay = Math.abs(ly);
  const az = Math.abs(lz);
  if (ay >= ax && ay >= az) return ly > 0 ? 1 : 6;
  if (ax >= ay && ax >= az) return lx > 0 ? 3 : 4;
  return lz > 0 ? 2 : 5;
}
