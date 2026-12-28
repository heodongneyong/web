import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { seatWorld } from '@pickside/shared';
import { useLocal } from '../store/local';
import { useRoom } from '../store/room';
import { useSession } from '../store/session';

export function CameraRig({ living }: { living: boolean }) {
  const { camera, gl } = useThree();
  const mode = useLocal((s) => s.cameraMode);
  const room = useRoom((s) => s.room);
  const playerId = useSession((s) => s.playerId);
  const target = useRef(new THREE.Vector3(0, 0.8, 0));
  const desired = useRef(new THREE.Vector3(0, 3.2, 4.2));
  const spherical = useRef({ theta: 0, phi: 1.05, radius: 4.4 });
  const pan = useRef(new THREE.Vector3());
  const drag = useRef<{ btn: number; x: number; y: number } | null>(null);

  useEffect(() => {
    const el = gl.domElement;
    const onDown = (e: PointerEvent) => {
      if (e.button === 1 || e.button === 2) drag.current = { btn: e.button, x: e.clientX, y: e.clientY };
    };
    const onMove = (e: PointerEvent) => {
      if (!drag.current) return;
      const dx = e.clientX - drag.current.x;
      const dy = e.clientY - drag.current.y;
      drag.current.x = e.clientX;
      drag.current.y = e.clientY;
      if (drag.current.btn === 2) {
        spherical.current.theta -= dx * 0.005;
        spherical.current.phi = THREE.MathUtils.clamp(spherical.current.phi + dy * 0.005, 0.35, 1.35);
      } else {
        pan.current.x -= dx * 0.004;
        pan.current.z -= dy * 0.004;
      }
    };
    const onUp = () => {
      drag.current = null;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      spherical.current.radius = THREE.MathUtils.clamp(spherical.current.radius + e.deltaY * 0.003, 2.2, 7.2);
    };
    const onContext = (e: Event) => e.preventDefault();
    el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('contextmenu', onContext);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('contextmenu', onContext);
    };
  }, [gl]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        spherical.current = { theta: 0, phi: 1.05, radius: 4.4 };
        pan.current.set(0, 0, 0);
        useLocal.getState().setCameraMode('player');
      }
      if (e.key === 'v' || e.key === 'V') useLocal.getState().cycleCamera();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useFrame((state, dt) => {
    const me = room?.players.find((p) => p.id === playerId);
    const seat = me ? seatWorld(me.seat, room?.maxPlayers || 4) : seatWorld(0, 4);
    if (living) {
      const t = state.clock.elapsedTime * 0.12;
      desired.current.set(Math.sin(t) * 3.6, 2.6, Math.cos(t) * 3.6);
      target.current.set(0, 0.75, 0);
    } else if (mode === 'top') {
      desired.current.set(0.01, 5.4, 0.01);
      target.current.set(0, 0.7, 0);
    } else if (mode === 'center') {
      desired.current.set(0, 2.1, 2.4);
      target.current.set(0, 0.8, 0);
    } else if (mode === 'free') {
      const { theta, phi, radius } = spherical.current;
      desired.current.set(
        pan.current.x + radius * Math.sin(phi) * Math.sin(theta),
        Math.max(1.15, radius * Math.cos(phi) + 0.6),
        pan.current.z + radius * Math.sin(phi) * Math.cos(theta),
      );
      target.current.set(pan.current.x, 0.75, pan.current.z);
    } else {
      const back = seat.position;
      const dir = new THREE.Vector3(back.x, 0, back.z).normalize();
      const radius = spherical.current.radius;
      desired.current.set(dir.x * (radius + 0.15), 3.15, dir.z * (radius + 0.15));
      target.current.set(-dir.x * 0.05, 0.58, -dir.z * 0.05);
      if (Math.abs(spherical.current.theta) > 0.02) {
        desired.current.x += Math.sin(spherical.current.theta) * 0.9;
        desired.current.z += Math.cos(spherical.current.theta) * 0.35;
      }
    }
    desired.current.y = Math.max(desired.current.y, 1.12);
    const r = Math.hypot(desired.current.x, desired.current.z);
    if (r < 0.35) {
      desired.current.x *= 0.35 / (r || 1);
      desired.current.z *= 0.35 / (r || 1);
    }
    camera.position.lerp(desired.current, 1 - Math.exp(-dt * 4.2));
    if (useRoom.getState().shakeUntil > Date.now()) {
      camera.position.x += Math.sin(state.clock.elapsedTime * 42) * 0.035;
      camera.position.y += Math.cos(state.clock.elapsedTime * 37) * 0.02;
    }
    camera.lookAt(target.current);
  });

  return null;
}
