import { useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { CARD_Y, PACK_BY_ID, PACK_SELECT_RADIUS } from '@pickside/shared';
import { playSfx } from '../audio/sfx';
import { socket } from '../net/socket';
import { useLocal } from '../store/local';
import { useRoom } from '../store/room';
import { useSession } from '../store/session';
import { applyLocalThrow } from './bodies';
import { diceValueFromQuat, heldTarget, readPose, rememberSent } from './physics';
import { setPttHeld } from '../voice/rtc';

const DRAG_PX = 5;

let lastRelease: unknown = null;

export function Interaction() {
  const { camera, gl, scene } = useThree();
  const raycaster = useRef(new THREE.Raycaster());
  const pointer = useRef(new THREE.Vector2());
  const plane = useRef(new THREE.Plane(new THREE.Vector3(0, 1, 0), -(CARD_Y + 0.05)));
  const hitPoint = useRef(new THREE.Vector3());
  const down = useRef<{ x: number; y: number; id: string | null; dragged: boolean } | null>(null);
  const lastSend = useRef(0);
  const trail = useRef<{ t: number; x: number; y: number; z: number }[]>([]);

  useEffect(() => {
    const el = gl.domElement;

    const setPointer = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      pointer.current.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.current.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const pick = () => {
      raycaster.current.setFromCamera(pointer.current, camera);
      const hits = raycaster.current.intersectObjects(scene.children, true);
      for (const hit of hits) {
        let obj: THREE.Object3D | null = hit.object;
        while (obj) {
          if (obj.userData?.objectId) return obj.userData.objectId as string;
          obj = obj.parent;
        }
      }
      return null;
    };

    const tablePoint = () => {
      raycaster.current.setFromCamera(pointer.current, camera);
      if (raycaster.current.ray.intersectPlane(plane.current, hitPoint.current)) {
        return { x: hitPoint.current.x, y: CARD_Y + 0.06, z: hitPoint.current.z };
      }
      return null;
    };

    const onMove = (e: PointerEvent) => {
      setPointer(e);
      const room = useRoom.getState().room;
      if (!room) return;
      const pt = tablePoint();
      if (pt && Date.now() - lastSend.current > 50) {
        socket.emit('cursor', pt);
        lastSend.current = Date.now();
      }
      if (!down.current) {
        const id = pick();
        useLocal.getState().setHovered(id);
        return;
      }
      const dx = e.clientX - down.current.x;
      const dy = e.clientY - down.current.y;
      if (!down.current.dragged && Math.hypot(dx, dy) >= DRAG_PX && down.current.id) {
        down.current.dragged = true;
        useLocal.getState().closeDetail();
        useLocal.getState().setDragging(down.current.id);
        socket.emit('grab', down.current.id);
        heldTarget.id = down.current.id;
      }
      if (down.current.dragged && down.current.id && pt) {
        heldTarget.id = down.current.id;
        heldTarget.position = pt;
        // Browsers merge pointer moves into one event per frame, so the per-move samples (with their
        // own timestamps) are needed to measure release speed at low frame rates.
        const samples = e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e];
        for (const s of samples) {
          setPointer(s);
          const sp = tablePoint();
          if (sp) trail.current.push({ t: s.timeStamp, ...sp });
        }
        setPointer(e);
        if (trail.current.length > 24) trail.current.splice(0, trail.current.length - 24);
        socket.emit('move', { objectId: down.current.id, position: pt });
        rememberSent(down.current.id, pt);
        useRoom.getState().patchObject({ id: down.current.id, position: pt });
      }
    };

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      setPointer(e);
      const id = pick();
      down.current = { x: e.clientX, y: e.clientY, id, dragged: false };
      trail.current = [];
    };

    const onUp = (e: PointerEvent) => {
      if (!down.current) return;
      setPointer(e);
      const state = down.current;
      down.current = null;
      const pt = tablePoint();
      if (state.dragged && state.id) {
        const now = e.timeStamp;
        const recent = trail.current.filter((p) => now - p.t < 100);
        const kind = useRoom.getState().room?.objects.find((o) => o.id === state.id)?.kind;
        const last = trail.current[trail.current.length - 1];
        const heldStill = !last || now - last.t > 80;
        const anchor = recent.length >= 2 ? recent[0] : trail.current[trail.current.length - 2];
        let linvel = { x: 0, y: 0, z: 0 };
        if (anchor && last && anchor !== last && !heldStill && kind !== 'votechip' && kind !== 'pack') {
          const a = anchor;
          const b = last;
          const dt = Math.max(0.016, (b.t - a.t) / 1000);
          linvel = {
            x: THREE.MathUtils.clamp((b.x - a.x) / dt, -3, 3),
            y: 0.25,
            z: THREE.MathUtils.clamp((b.z - a.z) / dt, -3, 3),
          };
        }
        const angvel = { x: linvel.z * 0.6, y: linvel.x * 0.3, z: -linvel.x * 0.6 };
        lastRelease = { id: state.id, samples: trail.current.length, recent: recent.length, heldStill, msSinceLastMove: last ? now - last.t : null, linvel };
        const throwable = kind !== 'votechip' && kind !== 'pack';
        const releaseAt = heldTarget.id === state.id ? { ...heldTarget.position } : undefined;
        if (throwable) applyLocalThrow(state.id, linvel, angvel, releaseAt);
        const pose = readPose(state.id);
        socket.emit('release', {
          objectId: state.id,
          position: (throwable && releaseAt) || pose?.position || pt || undefined,
          rotation: pose?.rotation,
          linvel,
          angvel,
        });
        playSfx(Math.hypot(linvel.x, linvel.z) > 1.2 ? 'throw' : 'chip');
        heldTarget.id = null;
        useLocal.getState().setDragging(null);
        const room = useRoom.getState().room;
        const packId = room?.objects.find((o) => o.id === state.id)?.packId;
        if (
          room?.phase === 'lobby' && packId && state.id.startsWith('pack-') && PACK_BY_ID[packId].adult && pt &&
          Math.hypot(pt.x, pt.z) <= PACK_SELECT_RADIUS && !room.adultConfirmed[useSession.getState().playerId]
        ) {
          useLocal.getState().setAdultAsk(true);
        }
        return;
      }
      if (state.id) {
        const room = useRoom.getState().room;
        const obj = room?.objects.find((o) => o.id === state.id);
        if (!obj) return;
        if (obj.kind === 'dice') {
          const pose = readPose(obj.id);
          const value = pose ? diceValueFromQuat(pose.rotation) : undefined;
          socket.emit('roll_dice', value);
          playSfx('dice');
          return;
        }
        if (obj.kind === 'chip' || obj.kind === 'votechip') {
          playSfx('chip');
          return;
        }
        if (obj.kind === 'pack' || obj.kind === 'card') {
          useLocal.getState().openDetail({
            kind: obj.kind === 'pack' ? 'pack' : 'card',
            objectId: obj.id,
            origin: { x: e.clientX, y: e.clientY },
          });
        }
      }
    };

    window.addEventListener('pointermove', onMove);
    el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
    };
  }, [camera, gl, scene]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const local = useLocal.getState();
      const room = useRoom.getState().room;
      if (e.key === 'Escape') {
        if (local.detail) local.closeDetail();
        else local.setMenuOpen(!local.menuOpen);
        return;
      }
      if (e.code === 'KeyT') setPttHeld(true);
      const id = local.draggingId || local.hoveredId;
      if (!id || !room) return;
      if (e.key === 'f' || e.key === 'F') {
        socket.emit('flip', id);
        playSfx('card');
      }
      if (e.key === 'r' || e.key === 'R') socket.emit('rotate', { objectId: id, delta: Math.PI / 8 });
      if (e.key === 'q' || e.key === 'Q') socket.emit('rotate', { objectId: id, delta: -Math.PI / 8 });
      if (e.key === 'e' || e.key === 'E') socket.emit('rotate', { objectId: id, delta: Math.PI / 8 });
      if (e.key === 's' || e.key === 'S') {
        socket.emit('shuffle');
        playSfx('card');
      }
      if (e.key === 'g' || e.key === 'G') socket.emit('gather');
      if (e.key === 'Alt') {
        e.preventDefault();
        useLocal.getState().setAltZoom(true);
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') useLocal.getState().setAltZoom(false);
      if (e.code === 'KeyT') setPttHeld(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onUp);
    };
  }, []);

  useEffect(() => {
    (window as unknown as { __pickside?: unknown }).__pickside = {
      dragPx: DRAG_PX,
      getRoom: () => useRoom.getState().room,
      getLocal: () => useLocal.getState(),
      getSession: () => useSession.getState(),
      project: (x: number, y: number, z: number) => {
        const v = new THREE.Vector3(x, y, z).project(camera);
        const rect = gl.domElement.getBoundingClientRect();
        return {
          x: rect.left + ((v.x + 1) / 2) * rect.width,
          y: rect.top + ((-v.y + 1) / 2) * rect.height,
        };
      },
      readPose,
      socket,
      lastRelease: () => lastRelease,
      held: () => ({ id: heldTarget.id, position: { ...heldTarget.position } }),
      voiceStats: () => (window as unknown as { __voiceStats?: () => unknown }).__voiceStats?.(),
      remoteAudioStats: () => (window as unknown as { __remoteAudioStats?: () => unknown }).__remoteAudioStats?.(),
    };
    void import('../voice/rtc').then((m) => {
      const w = window as unknown as { __voiceStats?: () => unknown; __remoteAudioStats?: () => unknown };
      w.__voiceStats = m.voiceStats;
      w.__remoteAudioStats = m.remoteAudioStats;
    });
  }, [camera, gl]);

  return null;
}
