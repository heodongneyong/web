import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { CuboidCollider, Physics, RigidBody } from '@react-three/rapier';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import {
  CARD_Y,
  PACK_BY_ID,
  TABLE_RADIUS,
  TABLE_TOP_Y,
  questionById,
  seatWorld,
  type TableObject,
} from '@pickside/shared';
import { cardBackTexture, cardFrontTexture, packTexture } from './cardTexture';
import { useLocal } from '../store/local';
import { useRoom } from '../store/room';
import { useSession } from '../store/session';

function WoodTable() {
  return (
    <group>
      <mesh position={[0, TABLE_TOP_Y - 0.06, 0]} receiveShadow castShadow>
        <cylinderGeometry args={[TABLE_RADIUS + 0.12, TABLE_RADIUS + 0.18, 0.12, 64]} />
        <meshStandardMaterial color="#6b4226" roughness={0.55} metalness={0.05} />
      </mesh>
      <mesh position={[0, TABLE_TOP_Y + 0.002, 0]} receiveShadow>
        <cylinderGeometry args={[TABLE_RADIUS - 0.08, TABLE_RADIUS - 0.08, 0.02, 64]} />
        <meshStandardMaterial color="#1d4a38" roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.28, 0]} castShadow>
        <cylinderGeometry args={[0.18, 0.28, 0.56, 24]} />
        <meshStandardMaterial color="#4a2d1a" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.02, 0]} receiveShadow>
        <cylinderGeometry args={[2.8, 2.8, 0.04, 48]} />
        <meshStandardMaterial color="#1a1c28" roughness={1} />
      </mesh>
    </group>
  );
}

function useObjectPose(obj: TableObject) {
  const patch = useRoom((s) => s.patches[obj.id]);
  const pos = useRef(new THREE.Vector3(obj.position.x, obj.position.y, obj.position.z));
  const quat = useRef(new THREE.Quaternion(obj.rotation.x, obj.rotation.y, obj.rotation.z, obj.rotation.w));
  const group = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    const p = patch?.position || obj.position;
    const r = patch?.rotation || obj.rotation;
    pos.current.lerp(new THREE.Vector3(p.x, p.y, p.z), 1 - Math.exp(-dt * 12));
    quat.current.slerp(new THREE.Quaternion(r.x, r.y, r.z, r.w), 1 - Math.exp(-dt * 12));
    if (group.current) {
      group.current.position.copy(pos.current);
      group.current.quaternion.copy(quat.current);
    }
  });
  return group;
}

function PackMesh({ obj }: { obj: TableObject }) {
  const group = useObjectPose(obj);
  const hovered = useLocal((s) => s.hoveredId === obj.id);
  const inspecting = useLocal((s) => Boolean(s.detail) || s.altZoom);
  const pack = obj.packId ? PACK_BY_ID[obj.packId] : null;
  const tex = pack ? packTexture(pack, Boolean(obj.selected)) : null;
  if (!pack || !tex) return null;
  return (
    <group ref={group} userData={{ objectId: obj.id }}>
      <mesh castShadow position={[0, hovered ? 0.06 : 0.03, 0]} userData={{ objectId: obj.id }}>
        <boxGeometry args={[0.38, 0.06, 0.5]} />
        <meshStandardMaterial attach="material-0" color={pack.color} roughness={0.5} />
        <meshStandardMaterial attach="material-1" color={pack.color} roughness={0.5} />
        <meshStandardMaterial attach="material-2" map={tex} roughness={0.42} />
        <meshStandardMaterial attach="material-3" color={pack.color} roughness={0.55} />
        <meshStandardMaterial attach="material-4" color={pack.color} roughness={0.5} />
        <meshStandardMaterial attach="material-5" color={pack.color} roughness={0.5} />
      </mesh>
      {!inspecting ? (
        <Html position={[0, 0.14, 0]} center distanceFactor={3.4} zIndexRange={[1, 0]} style={{ pointerEvents: 'none' }}>
          <div
            className="rounded-md px-2 py-0.5 text-[15px] font-bold leading-tight"
            style={{ background: 'rgba(18,16,14,0.82)', color: '#f6efe2', whiteSpace: 'nowrap', fontFamily: '"Noto Sans KR", sans-serif' }}
          >
            {pack.shortName}
          </div>
        </Html>
      ) : null}
    </group>
  );
}

function CardMesh({ obj }: { obj: TableObject }) {
  const group = useObjectPose(obj);
  const room = useRoom((s) => s.room);
  const current = room?.currentCard;
  const isQuestion = Boolean(current && current.objectId === obj.id);
  const revealed = Boolean(isQuestion && current?.revealed);
  const q = obj.cardId ? questionById(obj.cardId) : undefined;
  const canShowFront = Boolean(obj.faceUp && (revealed || (!isQuestion && q && !obj.locked)));
  const face = canShowFront
    ? cardFrontTexture(revealed && current ? current : q!)
    : cardBackTexture();
  return (
    <group ref={group} userData={{ objectId: obj.id }}>
      <mesh castShadow userData={{ objectId: obj.id }}>
        <boxGeometry args={isQuestion ? [0.38, 0.016, 0.54] : [0.2, 0.012, 0.28]} />
        <meshStandardMaterial map={face} roughness={0.4} />
      </mesh>
    </group>
  );
}

function PropMesh({ obj }: { obj: TableObject }) {
  const group = useObjectPose(obj);
  if (obj.kind === 'dice') {
    return (
      <group ref={group} userData={{ objectId: obj.id }}>
        <mesh castShadow userData={{ objectId: obj.id }}>
          <boxGeometry args={[0.09, 0.09, 0.09]} />
          <meshStandardMaterial color="#f6efe2" />
        </mesh>
      </group>
    );
  }
  if (obj.kind === 'chip') {
    return (
      <group ref={group} userData={{ objectId: obj.id }}>
        <mesh castShadow rotation={[Math.PI / 2, 0, 0]} userData={{ objectId: obj.id }}>
          <cylinderGeometry args={[0.045, 0.045, 0.012, 20]} />
          <meshStandardMaterial color={obj.id.endsWith('1') || obj.id.endsWith('3') || obj.id.endsWith('5') ? '#e06b5c' : '#4f7fe0'} />
        </mesh>
      </group>
    );
  }
  if (obj.kind === 'deck' || obj.kind === 'discard') {
    return (
      <group ref={group} userData={{ objectId: obj.id }}>
        <mesh castShadow userData={{ objectId: obj.id }}>
          <boxGeometry args={[0.22, 0.05, 0.3]} />
          <meshStandardMaterial map={cardBackTexture()} />
        </mesh>
      </group>
    );
  }
  return (
    <group ref={group} userData={{ objectId: obj.id }}>
      <mesh castShadow position={[0, 0.06, 0]} userData={{ objectId: obj.id }}>
        <cylinderGeometry args={[0.04, 0.05, 0.12, 12]} />
        <meshStandardMaterial color="#d4b15a" emissive="#6b4a12" emissiveIntensity={0.3} />
      </mesh>
    </group>
  );
}

function Avatar({
  nickname,
  color,
  seat,
  maxPlayers,
  ready,
  voted,
  speech,
  lobby,
  local,
}: {
  nickname: string;
  color: string;
  seat: number;
  maxPlayers: number;
  ready: boolean;
  voted: boolean;
  speech?: string;
  lobby: boolean;
  local: boolean;
}) {
  const hideLabels = useLocal((s) => Boolean(s.detail) || s.altZoom);
  const { position, yaw } = seatWorld(seat, maxPlayers);
  const scale = local ? 0.72 : 1;
  return (
    <group position={[position.x, 0, position.z]} rotation={[0, yaw, 0]} scale={scale}>
      <mesh position={[0, 0.42, 0]} castShadow>
        <capsuleGeometry args={[0.16, 0.28, 6, 12]} />
        <meshStandardMaterial color={color} />
      </mesh>
      <mesh position={[0, 0.78, 0]} castShadow>
        <sphereGeometry args={[0.14, 16, 16]} />
        <meshStandardMaterial color="#f3d7c4" />
      </mesh>
      {!hideLabels ? (
      <Html position={[0, 1.08, 0]} center distanceFactor={8} zIndexRange={[1, 0]} style={{ pointerEvents: 'none' }}>
        <div className="rounded-full px-2 py-1 text-xs font-bold" style={{ background: 'rgba(10,12,20,0.7)', color, whiteSpace: 'nowrap' }}>
          {nickname}
          {voted ? ' · 투표 완료' : lobby && ready ? ' · 준비' : ''}
        </div>
        {speech ? (
          <div
            className="mt-1 rounded-xl bg-white/90 px-2 py-1 text-left text-xs leading-snug text-slate-900"
            style={{ width: 168, whiteSpace: 'normal', overflowWrap: 'anywhere', wordBreak: 'break-word' }}
          >
            {speech}
          </div>
        ) : null}
      </Html>
      ) : null}
    </group>
  );
}

function Cursors() {
  const cursors = useRoom((s) => s.cursors);
  const room = useRoom((s) => s.room);
  return (
    <>
      {Object.values(cursors).map((c) => {
        const p = room?.players.find((x) => x.id === c.playerId);
        return (
          <mesh key={c.playerId} position={[c.x, CARD_Y + 0.04, c.z]}>
            <sphereGeometry args={[0.025, 10, 10]} />
            <meshStandardMaterial color={p?.color || '#fff'} emissive={p?.color || '#fff'} emissiveIntensity={0.6} />
          </mesh>
        );
      })}
    </>
  );
}

export function TableScene() {
  const room = useRoom((s) => s.room);
  const speech = useRoom((s) => s.speech);
  const playerId = useSession((s) => s.playerId);
  const inspecting = useLocal((s) => s.detail?.kind === 'card' || s.altZoom);
  const objects = room?.objects || [];
  const physicsReady = useMemo(() => true, []);

  return (
    <>
      <color attach="background" args={['#12141f']} />
      <fog attach="fog" args={['#12141f', 8, 16]} />
      <ambientLight intensity={0.55} />
      <directionalLight position={[3, 6, 2]} intensity={1.15} castShadow shadow-mapSize-width={1024} shadow-mapSize-height={1024} />
      <pointLight position={[-2, 2.4, -1]} intensity={0.4} color="#f2cc8f" />
      <Physics gravity={[0, -9.81, 0]} paused={!physicsReady}>
        <RigidBody type="fixed" colliders={false}>
          <CuboidCollider args={[TABLE_RADIUS, 0.06, TABLE_RADIUS]} position={[0, TABLE_TOP_Y - 0.06, 0]} />
        </RigidBody>
        <WoodTable />
        {objects.map((obj) => {
          if (obj.kind === 'pack') return <PackMesh key={obj.id} obj={obj} />;
          if (obj.kind === 'card') return <CardMesh key={obj.id} obj={obj} />;
          return <PropMesh key={obj.id} obj={obj} />;
        })}
        {inspecting
          ? null
          : (room?.players || []).map((p) => {
              const bubble = speech[p.id] && Date.now() - speech[p.id].at < 4000 ? speech[p.id].text : undefined;
              return (
                <Avatar
                  key={p.id}
                  nickname={p.nickname}
                  color={p.color}
                  seat={p.seat}
                  maxPlayers={room?.maxPlayers || 4}
                  ready={p.ready}
                  voted={p.voted}
                  lobby={room?.phase === 'lobby'}
                  local={p.id === playerId}
                  speech={bubble}
                />
              );
            })}
        <Cursors />
      </Physics>
    </>
  );
}

export function MenuTable() {
  const fake = useMemo(() => {
    return {
      objects: [
        ...(['mild', 'romance', 'friends', 'money'] as const).map((id, i) => ({
          id: `pack-${id}`,
          kind: 'pack' as const,
          packId: id,
          position: { x: Math.cos(i) * 0.9, y: CARD_Y + 0.04, z: Math.sin(i) * 0.7 },
          rotation: { x: 0, y: 0, z: 0, w: 1 },
          faceUp: true,
          ownerId: null,
          locked: true,
          home: { x: 0, y: 0, z: 0 },
        })),
        {
          id: 'dice-1',
          kind: 'dice' as const,
          position: { x: -0.4, y: CARD_Y + 0.04, z: 0.2 },
          rotation: { x: 0, y: 0, z: 0, w: 1 },
          faceUp: true,
          ownerId: null,
          locked: true,
          home: { x: 0, y: 0, z: 0 },
        },
        {
          id: 'chip-0',
          kind: 'chip' as const,
          position: { x: 0.35, y: CARD_Y, z: 0.15 },
          rotation: { x: 0, y: 0, z: 0, w: 1 },
          faceUp: true,
          ownerId: null,
          locked: true,
          home: { x: 0, y: 0, z: 0 },
        },
      ],
    };
  }, []);
  return (
    <>
      <color attach="background" args={['#12141f']} />
      <ambientLight intensity={0.55} />
      <directionalLight position={[3, 6, 2]} intensity={1.1} castShadow />
      <WoodTable />
      {fake.objects.map((obj) => {
        if (obj.kind === 'pack') return <PackMesh key={obj.id} obj={obj as TableObject} />;
        return <PropMesh key={obj.id} obj={obj as TableObject} />;
      })}
    </>
  );
}
