import { useFrame } from '@react-three/fiber';
import { CuboidCollider, CylinderCollider, RigidBody, type RapierRigidBody } from '@react-three/rapier';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { CARD_Y, TABLE_RADIUS, type Quat, type TableObject, type Vec3 } from '@pickside/shared';
import { socket } from '../net/socket';
import { useRoom } from '../store/room';
import { useSession } from '../store/session';
import { heldTarget, lastPoseSend, localAuthority, registerBody, snapBody, throwBody } from './physics';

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

  useEffect(() => {
    registerBody(obj.id, ref.current);
    return () => registerBody(obj.id, null);
  }, [obj.id]);

  useEffect(() => {
    const body = ref.current;
    if (!body || !dynamic || !obj.linvel) return;
    const key = `${obj.linvel.x},${obj.linvel.y},${obj.linvel.z},${obj.angvel?.x || 0}`;
    if (key === lastVel.current) return;
    lastVel.current = key;
    const speed = Math.hypot(obj.linvel.x, obj.linvel.y, obj.linvel.z);
    if (speed < 0.12) return;
    const simulate = localAuthority.has(obj.id) || hostId === me;
    if (!simulate) return;
    body.setBodyType(0, true);
    body.setLinvel(obj.linvel, true);
    if (obj.angvel) body.setAngvel(obj.angvel, true);
    localAuthority.add(obj.id);
  }, [obj.linvel, obj.angvel, obj.id, dynamic, hostId, me]);

  useFrame((_, dt) => {
    const body = ref.current;
    if (!body) return;
    registerBody(obj.id, body);
    const heldByMe = obj.ownerId === me || heldTarget.id === obj.id;
    const heldByOther = Boolean(obj.ownerId && obj.ownerId !== me);
    const pose = patch?.position || obj.position;
    const rot = patch?.rotation || obj.rotation;
    const simulate = dynamic && !heldByMe && !heldByOther && (localAuthority.has(obj.id) || hostId === me);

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
      socket.emit('pose', {
        objectId: obj.id,
        position: { x: p.x, y: p.y, z: p.z },
        rotation: { x: q.x, y: q.y, z: q.z, w: q.w },
        linvel: { x: v.x, y: v.y, z: v.z },
        angvel: { x: w.x, y: w.y, z: w.z },
      });
      const sleeping = Math.hypot(v.x, v.y, v.z) < 0.04 && Math.hypot(w.x, w.y, w.z) < 0.08 && p.y < CARD_Y + 0.08;
      if (sleeping && hostId !== me) localAuthority.delete(obj.id);
    }
  });

  return (
    <RigidBody
      ref={ref}
      type={dynamic ? 'dynamic' : 'kinematicPosition'}
      colliders={false}
      position={[obj.position.x, obj.position.y, obj.position.z]}
      quaternion={[obj.rotation.x, obj.rotation.y, obj.rotation.z, obj.rotation.w]}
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

export function applyLocalThrow(id: string, linvel: Vec3, angvel?: Vec3) {
  localAuthority.add(id);
  throwBody(id, linvel, angvel);
}
