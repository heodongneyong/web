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
import { CardInspect } from './ui/CardInspect';
import { playSfx, setMusicVolume, setSfxVolume, startMusic, tryMissingAudio, unlockAudio } from './audio/sfx';
import { startVoice, stopVoice, syncVoicePeers } from './voice/rtc';
import type { ReactionEvent } from '@pickside/shared';

export default function App() {
  const screen = useSession((s) => s.screen);
  const room = useRoom((s) => s.room);
  const inspectingCard = useLocal((s) => s.detail?.kind === 'card' || s.altZoom);
  const inTable = screen === 'table' && Boolean(room);
  const sfxVolume = useSession((s) => s.sfxVolume);
  const musicVolume = useSession((s) => s.musicVolume);
  const playerId = useSession((s) => s.playerId);

  useEffect(() => {
    setSfxVolume(sfxVolume);
    setMusicVolume(musicVolume);
  }, [sfxVolume, musicVolume]);

  useEffect(() => {
    tryMissingAudio();
    const unlock = () => unlockAudio();
    window.addEventListener('pointerdown', unlock);
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);

  useEffect(() => {
    if (inTable) startMusic();
    else startMusic();
  }, [inTable]);

  useEffect(() => {
    const onState = (next: typeof room) => {
      const prev = useRoom.getState().room;
      useRoom.getState().setRoom(next);
      if (next && prev && next.phase !== prev.phase) {
        if (next.phase === 'reveal' || next.phase === 'discuss') playSfx('reveal');
        if (next.phase === 'vote' || next.phase === 'final_vote') playSfx('vote');
      }
      if (next && playerId) {
        const ids = next.players.filter((p) => !p.practice).map((p) => p.id);
        if (next.voiceEnabled && !next.solo) {
          startVoice(playerId, ids, true);
          syncVoicePeers(ids);
        } else {
          stopVoice();
        }
      }
    };
    const onCursor = (c: { playerId: string; x: number; y: number; z: number }) => useRoom.getState().setCursor(c);
    const onPatch = (p: { id: string; position?: { x: number; y: number; z: number }; rotation?: { x: number; y: number; z: number; w: number }; ownerId?: string | null }) =>
      useRoom.getState().patchObject(p);
    const onSpeech = (p: { playerId: string; text: string }) => useRoom.getState().setSpeech(p.playerId, p.text);
    const onError = (msg: string) => useRoom.getState().setError(msg);
    const onReaction = (event: ReactionEvent) => {
      useRoom.getState().pushReaction(event);
      playSfx('react');
    };
    const onVoice = (p: { playerId: string; muted: boolean; speaking: boolean }) => useRoom.getState().setVoicePeer(p.playerId, p.muted, p.speaking);
    socket.on('room_state', onState);
    socket.on('cursor', onCursor);
    socket.on('object_patch', onPatch);
    socket.on('speech', onSpeech);
    socket.on('error_message', onError);
    socket.on('reaction', onReaction);
    socket.on('voice_state', onVoice);

    const params = new URLSearchParams(location.search);
    const join = params.get('join');
    if (join) useSession.getState().setScreen('join');

    const restore = () => {
      const code = useSession.getState().roomCode;
      const id = useSession.getState().playerId;
      if (!code || !id) return;
      emitAck<AckRoom>('reconnect_room', { code, playerId: id }).then((res) => {
        if (res.ok) {
          useRoom.getState().setRoom(res.room);
          useSession.getState().setPlayer(res.playerId, res.room.code);
        }
      }).catch(() => undefined);
    };
    restore();
    socket.on('connect', restore);

    return () => {
      socket.off('room_state', onState);
      socket.off('cursor', onCursor);
      socket.off('object_patch', onPatch);
      socket.off('speech', onSpeech);
      socket.off('error_message', onError);
      socket.off('reaction', onReaction);
      socket.off('voice_state', onVoice);
      socket.off('connect', restore);
    };
  }, [playerId]);

  useEffect(() => {
    const phase = room?.phase;
    if (phase && phase !== 'lobby') useLocal.getState().closeDetail();
  }, [room?.round]);

  useEffect(() => {
    if (!room || !playerId) {
      stopVoice();
      return;
    }
    const ids = room.players.filter((p) => !p.practice).map((p) => p.id);
    if (room.voiceEnabled && !room.solo) startVoice(playerId, ids, true);
    else stopVoice();
  }, [room, playerId]);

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
          {inspectingCard ? null : <Hud />}
          <AnimateLayer />
          <CardInspect />
          <CardInspect temporary />
          <ChatPanel />
          <AdultModals />
        </>
      ) : null}
      <HelpModals />
      <Toast />
    </div>
  );
}
