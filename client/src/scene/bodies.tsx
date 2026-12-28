import { useFrame } from '@react-three/fiber';
import { CuboidCollider, CylinderCollider, RigidBody, type RapierRigidBody } from '@react-three/rapier';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { CARD_Y, TABLE_RADIUS, type Quat, type TableObject, type Vec3 } from '@pickside/shared';
import { socket } from '../net/socket';
import { useRoom } from '../store/room';
import { useSession } from '../store/session';
import {
  bodies,
  heldTarget,
  lastPoseSend,
  localAuthority,
  localThrowKey,
  registerBody,
  rememberSent,
  snapBody,
  throwBody,
  velocityKey,
  wasSent,
} from './physics';

function quatOf(r: Quat) {
  return new THREE.Quaternion(r.x, r.y, r.z, r.w);
}

export function PhysicsBody({
  obj,
  dynamic,
  collider,
  children,
}: {
  obj: TableObject;
  dynamic: boolean;
  collider: { kind: 'box'; args: [number, number, number] } | { kind: 'cyl'; args: [number, number] };
  children: React.ReactNode;
}) {
  const ref = useRef<RapierRigidBody>(null);
  const me = useSession((s) => s.playerId);
  const hostId = useRoom((s) => s.room?.hostId);
  const patch = useRoom((s) => s.patches[obj.id]);
  const targetPos = useRef(new THREE.Vector3(obj.position.x, obj.position.y, obj.position.z));
  const targetQuat = useRef(quatOf(obj.rotation));
  const lastVel = useRef('');
  // The rigid body re-applies a changed position prop to the live body, so only the mount pose is
  // passed; later server positions arrive through the kinematic follow or the placement snap below.
  const initialPose = useRef({
    position: [obj.position.x, obj.position.y, obj.position.z] as [number, number, number],
    quaternion: [obj.rotation.x, obj.rotation.y, obj.rotation.z, obj.rotation.w] as [number, number, number, number],
  });
  const lastPose = useRef<{ x: number; y: number; z: number; qx: number; qy: number; qz: number; qw: number } | null>(null);

  useEffect(() => {
    registerBody(obj.id, ref.current);
    return () => registerBody(obj.id, null);
  }, [obj.id]);

  // Server-started impulses (shuffle, dice, scatter) are simulated by the player named in simBy.
  // A local throw is already running under localAuthority, so its echo from the server is skipped.
  useEffect(() => {
    const body = ref.current;
    if (!body || !dynamic || !obj.linvel) return;
    const key = velocityKey(obj.linvel, obj.angvel);
    if (key === lastVel.current) return;
    lastVel.current = key;
    const speed = Math.hypot(obj.linvel.x, obj.linvel.y, obj.linvel.z);
    if (speed < 0.12 || obj.simBy !== me || localAuthority.has(obj.id) || localThrowKey.get(obj.id) === key) return;
    snapBody(obj.id, obj.position, obj.rotation);
    throwBody(obj.id, obj.linvel, obj.angvel);
    localAuthority.add(obj.id);
  }, [obj.linvel, obj.angvel, obj.id, obj.simBy, obj.position, obj.rotation, dynamic, me]);

  // Positions the server sets itself (tidy, gather, off-table return, ballot snap) must override the
  // local simulation; echoes of poses this client already sent must not.
  useEffect(() => {
    const body = ref.current;
    if (!body || !dynamic || obj.ownerId || heldTarget.id === obj.id || localAuthority.has(obj.id)) return;
    if ((obj.simBy || hostId) !== me) return;
    const p = body.translation();
    const target = obj.position;
    if (Math.hypot(p.x - target.x, p.y - target.y, p.z - target.z) < 0.03) return;
    if (wasSent(obj.id, target)) return;
    snapBody(obj.id, target, obj.rotation);
    lastPose.current = null;
  }, [obj.position.x, obj.position.y, obj.position.z, dynamic, me, hostId]);

  useFrame((_, dt) => {
    const body = ref.current;
    if (!body) return;
    registerBody(obj.id, body);
    const thrownByMe = localAuthority.has(obj.id);
    const heldByMe = heldTarget.id === obj.id || (obj.ownerId === me && !thrownByMe);
    const heldByOther = Boolean(obj.ownerId && obj.ownerId !== me);
    const pose = patch?.position || obj.position;
    const rot = patch?.rotation || obj.rotation;
    const owner = obj.simBy || hostId;
    const simulate = dynamic && !heldByMe && !heldByOther && (thrownByMe || owner === me);

    if (!simulate) {
      body.setBodyType(2, true);
      if (heldByMe && heldTarget.id === obj.id) {
        body.setNextKinematicTranslation(heldTarget.position);
      } else {
        targetPos.current.lerp(new THREE.Vector3(pose.x, pose.y, pose.z), 1 - Math.exp(-dt * 14));
        targetQuat.current.slerp(quatOf(rot), 1 - Math.exp(-dt * 14));
        body.setNextKinematicTranslation({ x: targetPos.current.x, y: targetPos.current.y, z: targetPos.current.z });
        body.setNextKinematicRotation({
          x: targetQuat.current.x,
          y: targetQuat.current.y,
          z: targetQuat.current.z,
          w: targetQuat.current.w,
        });
      }
      return;
    }

    body.setBodyType(0, true);
    const p = body.translation();
    const r = Math.hypot(p.x, p.z);
    if (r > TABLE_RADIUS + 0.05 || p.y < CARD_Y - 0.4) {
      snapBody(obj.id, obj.home, obj.rotation);
      socket.emit('pose', {
        objectId: obj.id,
        position: obj.home,
        rotation: obj.rotation,
        linvel: { x: 0, y: 0, z: 0 },
        angvel: { x: 0, y: 0, z: 0 },
      });
      localAuthority.delete(obj.id);
      return;
    }
    const now = performance.now();
    if (now - (lastPoseSend.get(obj.id) || 0) > 50) {
      lastPoseSend.set(obj.id, now);
      const q = body.rotation();
      const v = body.linvel();
      const w = body.angvel();
      const sent = lastPose.current;
      const moved =
        !sent ||
        Math.hypot(p.x - sent.x, p.y - sent.y, p.z - sent.z) > 0.001 ||
        Math.abs(q.x - sent.qx) + Math.abs(q.y - sent.qy) + Math.abs(q.z - sent.qz) + Math.abs(q.w - sent.qw) > 0.002;
      if (!moved) {
        if (thrownByMe) localAuthority.delete(obj.id);
        return;
      }
      lastPose.current = { x: p.x, y: p.y, z: p.z, qx: q.x, qy: q.y, qz: q.z, qw: q.w };
      rememberSent(obj.id, p);
      socket.emit('pose', {
        objectId: obj.id,
        position: { x: p.x, y: p.y, z: p.z },
        rotation: { x: q.x, y: q.y, z: q.z, w: q.w },
        linvel: { x: v.x, y: v.y, z: v.z },
        angvel: { x: w.x, y: w.y, z: w.z },
      });
      const sleeping = Math.hypot(v.x, v.y, v.z) < 0.04 && Math.hypot(w.x, w.y, w.z) < 0.08 && p.y < CARD_Y + 0.08;
      if (sleeping) localAuthority.delete(obj.id);
    }
  });

  return (
    <RigidBody
      ref={ref}
      type={dynamic ? 'dynamic' : 'kinematicPosition'}
      colliders={false}
      position={initialPose.current.position}
      quaternion={initialPose.current.quaternion}
      linearDamping={0.55}
      angularDamping={0.7}
      friction={0.9}
      restitution={0.18}
      canSleep
    >
      {collider.kind === 'box' ? <CuboidCollider args={collider.args} /> : <CylinderCollider args={collider.args} />}
      {children}
    </RigidBody>
  );
}

/** Starts a throw on this client. `from` moves the body to where the pointer let go, since a dragged
 *  kinematic body trails its target by a frame. */
export function applyLocalThrow(id: string, linvel: Vec3, angvel?: Vec3, from?: Vec3) {
  localAuthority.add(id);
  localThrowKey.set(id, velocityKey(linvel, angvel));
  if (from) {
    bodies.get(id)?.setTranslation(from, true);
    rememberSent(id, from);
  }
  throwBody(id, linvel, angvel);
}
