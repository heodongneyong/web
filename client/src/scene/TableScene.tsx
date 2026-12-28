import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { CuboidCollider, Physics, RigidBody } from '@react-three/rapier';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import {
  ACCESSORY_LABELS,
  BALLOT_HOME,
  CARD_Y,
  HAIR_COLORS,
  PACK_BY_ID,
  PACK_SIZE,
  SKIN_COLORS,
  TABLE_RADIUS,
  TABLE_TOP_Y,
  normalizeAvatar,
  seatWorld,
  type AvatarLook,
  type TableObject,
} from '@pickside/shared';
import { cardBackTexture, cardFrontTexture, packTexture } from './cardTexture';
import { DICE_FACE_ORDER, diceFaceTexture } from './diceTexture';
import { PhysicsBody } from './bodies';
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
      <mesh position={[BALLOT_HOME.x, CARD_Y + 0.004, BALLOT_HOME.z]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.16, 24]} />
        <meshStandardMaterial color="#2a241c" roughness={0.8} />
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
  const crowded = useRoom((s) => (s.room?.selectedPacks.length || 0) > 3);
  const pack = obj.packId ? PACK_BY_ID[obj.packId] : null;
  const tex = pack ? packTexture(pack, Boolean(obj.selected)) : null;
  if (!pack || !tex) return null;
  return (
    <group ref={group} userData={{ objectId: obj.id }}>
      <mesh castShadow position={[0, hovered ? 0.06 : 0.03, 0]} userData={{ objectId: obj.id }}>
        <boxGeometry args={[PACK_SIZE.w, PACK_SIZE.h, PACK_SIZE.d]} />
        <meshStandardMaterial attach="material-0" color={pack.color} roughness={0.5} />
        <meshStandardMaterial attach="material-1" color={pack.color} roughness={0.5} />
        <meshStandardMaterial attach="material-2" map={tex} roughness={0.42} />
        <meshStandardMaterial attach="material-3" color={pack.color} roughness={0.55} />
        <meshStandardMaterial attach="material-4" color={pack.color} roughness={0.5} />
        <meshStandardMaterial attach="material-5" color={pack.color} roughness={0.5} />
      </mesh>
      {!inspecting && (hovered || !(obj.selected && crowded)) ? (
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

function CardVisual({ obj }: { obj: TableObject }) {
  const room = useRoom((s) => s.room);
  const current = room?.currentCard;
  const isQuestion = Boolean(current && current.objectId === obj.id);
  const revealed = Boolean(isQuestion && current?.revealed);
  const shown = revealed ? current : !isQuestion && !obj.locked ? obj.face : undefined;
  const face = obj.faceUp && shown ? cardFrontTexture(shown) : cardBackTexture();
  return (
    <mesh castShadow userData={{ objectId: obj.id }}>
      <boxGeometry args={isQuestion ? [0.38, 0.016, 0.54] : [0.2, 0.012, 0.28]} />
      <meshStandardMaterial map={face} roughness={0.4} />
    </mesh>
  );
}

function CardMesh({ obj }: { obj: TableObject }) {
  const room = useRoom((s) => s.room);
  const isQuestion = Boolean(room?.currentCard && room.currentCard.objectId === obj.id);
  const dynamic = !obj.locked && !obj.used && !isQuestion;
  if (!dynamic) {
    return (
      <PhysicsBody obj={obj} dynamic={false} collider={{ kind: 'box', args: isQuestion ? [0.19, 0.008, 0.27] : [0.1, 0.006, 0.14] }}>
        <group userData={{ objectId: obj.id }}>
          <CardVisual obj={obj} />
        </group>
      </PhysicsBody>
    );
  }
  return (
    <PhysicsBody obj={obj} dynamic collider={{ kind: 'box', args: [0.1, 0.006, 0.14] }}>
      <group userData={{ objectId: obj.id }}>
        <CardVisual obj={obj} />
      </group>
    </PhysicsBody>
  );
}

function DiceMesh({ obj }: { obj: TableObject }) {
  const mats = DICE_FACE_ORDER.map((n) => diceFaceTexture(n));
  return (
    <PhysicsBody obj={obj} dynamic={!obj.locked} collider={{ kind: 'box', args: [0.045, 0.045, 0.045] }}>
      <mesh castShadow userData={{ objectId: obj.id }}>
        <boxGeometry args={[0.09, 0.09, 0.09]} />
        {mats.map((map, i) => (
          <meshStandardMaterial key={i} attach={`material-${i}`} map={map} roughness={0.35} />
        ))}
      </mesh>
    </PhysicsBody>
  );
}

function ChipMesh({ obj }: { obj: TableObject }) {
  const vote = obj.kind === 'votechip';
  const color = vote ? (obj.chipSide === 'A' ? '#4f7fe0' : obj.chipSide === 'B' ? '#e06b5c' : '#efe4c8') : obj.chipSide === 'B' ? '#e06b5c' : '#4f7fe0';
  const canMove = !obj.locked;
  return (
    <PhysicsBody obj={obj} dynamic={canMove} collider={{ kind: 'cyl', args: [0.01, 0.06] }}>
      <mesh castShadow userData={{ objectId: obj.id }}>
        <cylinderGeometry args={[0.06, 0.06, 0.016, 20]} />
        <meshStandardMaterial color={color} roughness={0.4} />
      </mesh>
    </PhysicsBody>
  );
}

function StaticProp({ obj }: { obj: TableObject }) {
  const group = useObjectPose(obj);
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

function AvatarFigure({ look, color }: { look: AvatarLook; color: string }) {
  const hair = HAIR_COLORS[look.hair] || HAIR_COLORS[0];
  const skin = SKIN_COLORS[look.skin] || SKIN_COLORS[0];
  const bodyColor = look.body === 1 ? '#3d4a63' : look.body === 2 ? '#efe4d2' : look.body === 3 ? '#7a4b3a' : color;
  return (
    <group>
      <mesh position={[0, 0.42, 0]} castShadow>
        <capsuleGeometry args={[0.16, 0.28, 6, 12]} />
        <meshStandardMaterial color={bodyColor} />
      </mesh>
      <mesh position={[0, 0.78, 0]} castShadow>
        <sphereGeometry args={[0.14, 16, 16]} />
        <meshStandardMaterial color={skin} />
      </mesh>
      {look.hair > 0 ? (
        <mesh position={[0, 0.88, 0]} castShadow>
          <sphereGeometry args={[0.145, 12, 12]} />
          <meshStandardMaterial color={hair} />
        </mesh>
      ) : (
        <mesh position={[0, 0.9, -0.02]} castShadow>
          <sphereGeometry args={[0.1, 10, 10]} />
          <meshStandardMaterial color={hair} />
        </mesh>
      )}
      {look.hat === 1 ? (
        <mesh position={[0, 0.94, 0.02]} castShadow>
          <cylinderGeometry args={[0.15, 0.16, 0.05, 12]} />
          <meshStandardMaterial color="#2c3348" />
        </mesh>
      ) : null}
      {look.hat === 2 ? (
        <mesh position={[0, 0.93, 0]} castShadow>
          <sphereGeometry args={[0.15, 12, 10]} />
          <meshStandardMaterial color="#6b3a4a" />
        </mesh>
      ) : null}
      {look.hat === 3 ? (
        <mesh position={[0.08, 0.9, 0]} rotation={[0, 0, 0.4]}>
          <torusGeometry args={[0.05, 0.015, 8, 12]} />
          <meshStandardMaterial color="#e07a5f" />
        </mesh>
      ) : null}
      {look.accessory === 1 ? (
        <mesh position={[0, 0.78, 0.145]}>
          <boxGeometry args={[0.2, 0.055, 0.03]} />
          <meshStandardMaterial color="#111318" />
        </mesh>
      ) : null}
      {look.accessory === 2 ? (
        <mesh position={[0, 0.62, 0.02]}>
          <torusGeometry args={[0.13, 0.03, 8, 16]} />
          <meshStandardMaterial color="#d4b15a" />
        </mesh>
      ) : null}
      {look.accessory === 3 ? (
        <mesh position={[0.13, 0.76, 0]}>
          <sphereGeometry args={[0.02, 8, 8]} />
          <meshStandardMaterial color="#f2cc8f" />
        </mesh>
      ) : null}
      <Html position={[0.22, 0.55, 0]} center distanceFactor={10} style={{ pointerEvents: 'none' }} zIndexRange={[0, 0]}>
        <span style={{ display: 'none' }}>{ACCESSORY_LABELS[look.accessory]}</span>
      </Html>
    </group>
  );
}

function Avatar({
  id,
  nickname,
  color,
  seat,
  maxPlayers,
  ready,
  voted,
  speech,
  lobby,
  local,
  look,
  muted,
  speaking,
  reaction,
}: {
  id: string;
  nickname: string;
  color: string;
  seat: number;
  maxPlayers: number;
  ready: boolean;
  voted: boolean;
  speech?: string;
  lobby: boolean;
  local: boolean;
  look: AvatarLook;
  muted: boolean;
  speaking: boolean;
  reaction?: string;
}) {
  const hideLabels = useLocal((s) => Boolean(s.detail) || s.altZoom);
  const { position, yaw } = seatWorld(seat, maxPlayers);
  const scale = local ? 0.72 : 1;
  const live = useRoom((s) => s.voicePeers[id]);
  const liveMuted = live ? live.muted : muted;
  const liveSpeak = !liveMuted && (live ? live.speaking : speaking);
  return (
    <group position={[position.x, 0, position.z]} rotation={[0, yaw, 0]} scale={scale}>
      <AvatarFigure look={look} color={color} />
      {liveSpeak ? (
        <mesh position={[0, 0.5, 0]}>
          <torusGeometry args={[0.28, 0.015, 8, 20]} />
          <meshStandardMaterial color="#d4b15a" emissive="#d4b15a" emissiveIntensity={0.8} />
        </mesh>
      ) : null}
      {reaction ? (
        <Html position={[0, 1.28, 0]} center distanceFactor={7} style={{ pointerEvents: 'none' }}>
          <div className="text-2xl" data-testid={`reaction-${id}`}>{reaction}</div>
        </Html>
      ) : null}
      {!hideLabels ? (
        <Html position={[0, 1.08, 0]} center distanceFactor={8} zIndexRange={[1, 0]} style={{ pointerEvents: 'none' }}>
          <div className="rounded-full px-2 py-1 text-xs font-bold" style={{ background: 'rgba(10,12,20,0.7)', color, whiteSpace: 'nowrap' }}>
            {nickname}
            {voted ? ' · 투표 완료' : lobby && ready ? ' · 준비' : ''}
            {liveMuted ? ' · 음소거' : liveSpeak ? ' · 말하는 중' : ''}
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

function ReactionBits() {
  const reactions = useRoom((s) => s.reactions);
  const shake = useRoom((s) => s.shakeUntil > Date.now());
  const room = useRoom((s) => s.room);
  return (
    <>
      {shake ? (
        <Html position={[0, 1.6, 0]} center>
          <div className="rounded-full bg-black/50 px-3 py-1 text-sm" data-testid="prank-shake">테이블이 흔들립니다</div>
        </Html>
      ) : null}
      {reactions.filter((r) => r.prank && r.kind !== 'shake').map((r) => (
        <mesh key={r.id} position={[0.1, 1.1, 0.1]}>
          <sphereGeometry args={[0.03, 8, 8]} />
          <meshStandardMaterial color="#f2cc8f" />
        </mesh>
      ))}
      {room ? null : null}
    </>
  );
}

export function TableScene() {
  const room = useRoom((s) => s.room);
  const speech = useRoom((s) => s.speech);
  const reactions = useRoom((s) => s.reactions);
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
        <RigidBody type="fixed" colliders={false}>
          <CuboidCollider args={[3.2, 0.04, 3.2]} position={[0, 0.02, 0]} />
        </RigidBody>
        <WoodTable />
        {objects.map((obj) => {
          if (obj.kind === 'pack') return <PackMesh key={obj.id} obj={obj} />;
          if (obj.kind === 'card') return <CardMesh key={obj.id} obj={obj} />;
          if (obj.kind === 'dice') return <DiceMesh key={obj.id} obj={obj} />;
          if (obj.kind === 'chip' || obj.kind === 'votechip') return <ChipMesh key={obj.id} obj={obj} />;
          return <StaticProp key={obj.id} obj={obj} />;
        })}
        {inspecting
          ? null
          : (room?.players || []).map((p) => {
              const bubble = speech[p.id] && Date.now() - speech[p.id].at < 4000 ? speech[p.id].text : undefined;
              const rx = [...reactions].reverse().find((r) => r.playerId === p.id && Date.now() - r.at < 2200);
              return (
                <Avatar
                  key={p.id}
                  id={p.id}
                  nickname={p.nickname}
                  color={p.color}
                  seat={p.seat}
                  maxPlayers={room?.maxPlayers || 4}
                  ready={p.ready}
                  voted={p.voted}
                  lobby={room?.phase === 'lobby'}
                  local={p.id === playerId}
                  speech={bubble}
                  look={normalizeAvatar(p.avatar)}
                  muted={p.muted}
                  speaking={p.speaking}
                  reaction={rx ? rx.emoji : undefined}
                />
              );
            })}
        <Cursors />
        <ReactionBits />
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
        if (obj.kind === 'dice') {
          return (
            <group key={obj.id} position={[obj.position.x, obj.position.y, obj.position.z]}>
              <mesh>
                <boxGeometry args={[0.09, 0.09, 0.09]} />
                <meshStandardMaterial color="#f6efe2" />
              </mesh>
            </group>
          );
        }
        return (
          <group key={obj.id} position={[obj.position.x, obj.position.y, obj.position.z]}>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.045, 0.045, 0.012, 20]} />
              <meshStandardMaterial color="#4f7fe0" />
            </mesh>
          </group>
        );
      })}
    </>
  );
}
