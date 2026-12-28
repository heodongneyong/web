import { Canvas, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { PACK_BY_ID, type VotePick } from '@pickside/shared';
import { cardBackTexture, cardFrontTexture } from '../scene/cardTexture';
import { socket } from '../net/socket';
import { useLocal } from '../store/local';
import { useRoom } from '../store/room';

function InspectCard({
  front,
  back,
  faceUp,
  tilt,
  zoom,
  fly,
}: {
  front: THREE.Texture;
  back: THREE.Texture;
  faceUp: boolean;
  tilt: { x: number; y: number };
  zoom: number;
  fly: number;
}) {
  const group = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!group.current) return;
    group.current.rotation.x = tilt.y - 0.1;
    group.current.rotation.y = tilt.x + (faceUp ? 0.12 : Math.PI);
    const s = THREE.MathUtils.lerp(0.35, zoom, fly);
    group.current.scale.setScalar(s);
    group.current.position.z = THREE.MathUtils.lerp(-1.4, 0, fly);
  });
  const edge = useMemo(() => new THREE.MeshStandardMaterial({ color: '#efe4d2', roughness: 0.45 }), []);
  const frontMat = useMemo(() => new THREE.MeshStandardMaterial({ map: front, roughness: 0.38 }), [front]);
  const backMat = useMemo(() => new THREE.MeshStandardMaterial({ map: back, roughness: 0.42 }), [back]);
  return (
    <group ref={group}>
      <mesh castShadow>
        <boxGeometry args={[1.55, 2.18, 0.045]} />
        <primitive object={edge} attach="material-0" />
        <primitive object={edge} attach="material-1" />
        <primitive object={edge} attach="material-2" />
        <primitive object={edge} attach="material-3" />
        <primitive object={frontMat} attach="material-4" />
        <primitive object={backMat} attach="material-5" />
      </mesh>
    </group>
  );
}

export function CardInspect({ temporary = false }: { temporary?: boolean }) {
  const detail = useLocal((s) => s.detail);
  const altZoom = useLocal((s) => s.altZoom);
  const hoveredId = useLocal((s) => s.hoveredId);
  const close = useLocal((s) => s.closeDetail);
  const room = useRoom((s) => s.room);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [fly, setFly] = useState(0);

  const objectId = temporary ? hoveredId : detail?.kind === 'card' ? detail.objectId : null;
  const obj = room?.objects.find((o) => o.id === objectId);
  const current = room?.currentCard;
  const isCurrent = Boolean(current && obj && current.objectId === obj.id);
  const revealed = Boolean(isCurrent && current?.revealed);
  const shown = revealed ? current : isCurrent ? undefined : obj?.face;
  const hidden = Boolean(obj && obj.kind === 'card' && (!obj.faceUp || !shown));
  const active = temporary ? Boolean(altZoom && obj?.kind === 'card') : Boolean(detail?.kind === 'card' && obj);

  useEffect(() => {
    setZoom(1);
    setTilt({ x: 0, y: 0 });
    setFly(0);
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      setFly(Math.min(1, (now - start) / 280));
      if (now - start < 280) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [objectId, temporary]);

  useEffect(() => {
    if (!temporary && (room?.phase === 'draw' || room?.phase === 'shuffle')) close();
  }, [room?.round, room?.phase, close, temporary]);

  useEffect(() => {
    if (temporary) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close, temporary]);

  if (!active || !obj) return null;

  const pack = obj.packId ? PACK_BY_ID[obj.packId] : undefined;
  const front = hidden || !shown
    ? cardFrontTexture({ title: '', optionA: '', optionB: '', packId: obj.packId || 'mild' }, true)
    : cardFrontTexture(shown);
  const canVote = !temporary && Boolean(revealed && (room?.phase === 'vote' || room?.phase === 'final_vote' || room?.phase === 'predict'));
  const sendChoice = (choice: VotePick) => {
    if (room?.phase === 'predict') socket.emit('predict', choice);
    else socket.emit('vote', { choice, final: room?.phase === 'final_vote' });
  };

  return (
    <div
      className="fixed inset-0 flex flex-col items-center justify-center"
      style={{
        zIndex: 100000,
        background: temporary ? 'rgba(8,10,18,0.28)' : 'rgba(8,10,18,0.58)',
        backdropFilter: 'blur(7px)',
        paddingLeft: 'min(300px, 32vw)',
        paddingRight: 16,
        paddingBottom: 8,
      }}
      onClick={temporary ? undefined : close}
      data-testid={temporary ? 'alt-zoom' : 'card-detail'}
      data-hidden={hidden ? 'true' : 'false'}
      data-face={hidden ? 'back' : 'front'}
    >
      <div
        className="relative"
        style={{ height: '74vh', width: 'min(52vh, 46vw)' }}
        onClick={(e) => e.stopPropagation()}
        onMouseMove={(e) => {
          const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
          setTilt({
            x: ((e.clientX - r.left) / r.width - 0.5) * 0.28,
            y: ((e.clientY - r.top) / r.height - 0.5) * -0.22,
          });
        }}
        onWheel={(e) => {
          e.preventDefault();
          setZoom((z) => Math.min(1.05, Math.max(0.9, z - e.deltaY * 0.0012)));
        }}
      >
        <Canvas camera={{ position: [0, 0, 3.2], fov: 38 }} gl={{ antialias: true, alpha: true }} style={{ width: '100%', height: '100%' }}>
          <ambientLight intensity={0.85} />
          <directionalLight position={[2.2, 2.4, 3]} intensity={1.15} />
          <InspectCard front={front} back={cardBackTexture()} faceUp={!hidden} tilt={tilt} zoom={zoom} fly={fly} />
        </Canvas>
      </div>
      {!temporary ? (
        <div className="mt-3 flex flex-wrap justify-center gap-2" onClick={(e) => e.stopPropagation()}>
          {canVote ? (
            <>
              <button className="pick-btn bg-[#4f7fe0] text-white" data-testid="detail-vote-a" onClick={() => sendChoice('A')}>{room?.phase === 'predict' ? 'A로 예측' : 'A 선택'}</button>
              <button className="pick-btn bg-[#e06b5c] text-white" data-testid="detail-vote-b" onClick={() => sendChoice('B')}>{room?.phase === 'predict' ? 'B로 예측' : 'B 선택'}</button>
              {room?.phase !== 'predict' ? (
                <button className="pick-btn bg-[#ddd3c4] text-[#1b1d27]" data-testid="detail-vote-pass" onClick={() => sendChoice('pass')}>패스</button>
              ) : null}
            </>
          ) : null}
          <button className="pick-btn bg-[#ddd3c4] text-[#1b1d27]" disabled title="즐겨찾기는 이후 단계에서 제공됩니다">즐겨찾기 · 준비 중</button>
          <button className="pick-btn bg-[#1b1d27] text-white" data-testid="detail-close" onClick={close}>닫기</button>
        </div>
      ) : (
        <div className="mt-2 text-sm text-[#f6efe2]">Alt를 놓으면 닫힙니다 · {pack?.shortName || '카드'}</div>
      )}
    </div>
  );
}
