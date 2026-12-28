import { Canvas } from '@react-three/fiber';
import { Suspense, useEffect } from 'react';
import { CameraRig } from './scene/CameraRig';
import { Interaction } from './scene/Interaction';
import { MenuTable, TableScene } from './scene/TableScene';
import { emitAck, socket, type AckRoom } from './net/socket';
import { useLocal } from './store/local';
import { useRoom } from './store/room';
import { useSession } from './store/session';
import { HelpModals, Menu } from './ui/Menu';
import { AdultModals, AnimateLayer, ChatPanel, Hud, Toast } from './ui/Overlays';

export default function App() {
  const screen = useSession((s) => s.screen);
  const room = useRoom((s) => s.room);
  const inTable = screen === 'table' && Boolean(room);

  useEffect(() => {
    const onState = (next: typeof room) => useRoom.getState().setRoom(next);
    const onCursor = (c: { playerId: string; x: number; y: number; z: number }) => useRoom.getState().setCursor(c);
    const onPatch = (p: { id: string; position?: { x: number; y: number; z: number }; rotation?: { x: number; y: number; z: number; w: number }; ownerId?: string | null }) =>
      useRoom.getState().patchObject(p);
    const onSpeech = (p: { playerId: string; text: string }) => useRoom.getState().setSpeech(p.playerId, p.text);
    const onError = (msg: string) => useRoom.getState().setError(msg);
    socket.on('room_state', onState);
    socket.on('cursor', onCursor);
    socket.on('object_patch', onPatch);
    socket.on('speech', onSpeech);
    socket.on('error_message', onError);

    const params = new URLSearchParams(location.search);
    const join = params.get('join');
    if (join) useSession.getState().setScreen('join');

    const code = useSession.getState().roomCode;
    const playerId = useSession.getState().playerId;
    if (code && playerId) {
      emitAck<AckRoom>('reconnect_room', { code, playerId }).then((res) => {
        if (res.ok) {
          useRoom.getState().setRoom(res.room);
          useSession.getState().setPlayer(res.playerId, res.room.code);
        }
      }).catch(() => undefined);
    }

    return () => {
      socket.off('room_state', onState);
      socket.off('cursor', onCursor);
      socket.off('object_patch', onPatch);
      socket.off('speech', onSpeech);
      socket.off('error_message', onError);
    };
  }, []);

  useEffect(() => {
    const phase = room?.phase;
    if (phase && phase !== 'lobby') useLocal.getState().closeDetail();
  }, [room?.round]);

  return (
    <div className="relative h-full w-full">
      <Canvas shadows camera={{ position: [0, 2.6, 4.2], fov: 42 }} gl={{ antialias: true }}>
        <Suspense fallback={null}>
          <CameraRig living={!inTable} />
          {inTable ? (
            <>
              <TableScene />
              <Interaction />
            </>
          ) : (
            <MenuTable />
          )}
        </Suspense>
      </Canvas>
      {!inTable ? <Menu /> : null}
      {inTable ? (
        <>
          <Hud />
          <ChatPanel />
          <AnimateLayer />
          <AdultModals />
        </>
      ) : null}
      <HelpModals />
      <Toast />
    </div>
  );
}
