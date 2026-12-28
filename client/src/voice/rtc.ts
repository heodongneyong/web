import { socket } from '../net/socket';

type Signal = { from: string; data: { sdp?: RTCSessionDescriptionInit; ice?: RTCIceCandidateInit } };

const peers = new Map<string, RTCPeerConnection>();
const remoteAudio = new Map<string, HTMLAudioElement>();
const remoteGain = new Map<string, number>();
const remoteMute = new Map<string, boolean>();
const analysers = new Map<string, AnalyserNode>();

let localStream: MediaStream | null = null;
let audioCtx: AudioContext | null = null;
let localAnalyser: AnalyserNode | null = null;
let myId = '';
let roomPlayers: string[] = [];
let muted = true;
let ptt = false;
let pttHeld = false;
let started = false;
let failed = '';
let onChange: (() => void) | null = null;
let signalsIn = 0;
let signalsOut = 0;

function ctx() {
  if (!audioCtx) audioCtx = new AudioContext();
  return audioCtx;
}

function notify() {
  onChange?.();
}

function attachAnalyser(id: string, stream: MediaStream) {
  try {
    const source = ctx().createMediaStreamSource(stream);
    const analyser = ctx().createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    analysers.set(id, analyser);
  } catch {
    /* ignore */
  }
}

function levelOf(analyser: AnalyserNode | null | undefined) {
  if (!analyser) return 0;
  const data = new Uint8Array(analyser.frequencyBinCount);
  analyser.getByteTimeDomainData(data);
  let sum = 0;
  for (const v of data) {
    const n = (v - 128) / 128;
    sum += n * n;
  }
  return Math.sqrt(sum / data.length);
}

export function speakingLevel(playerId: string) {
  if (playerId === myId) return muted || (ptt && !pttHeld) ? 0 : levelOf(localAnalyser);
  return levelOf(analysers.get(playerId));
}

export function voiceFailed() {
  return failed;
}

export function isVoiceStarted() {
  return started;
}

export function setVoiceListener(fn: (() => void) | null) {
  onChange = fn;
}

function sendSignal(to: string, data: unknown) {
  signalsOut += 1;
  socket.emit('voice_signal', { to, data });
}

function makePeer(peerId: string, initiator: boolean) {
  if (peers.has(peerId) || peerId === myId) return peers.get(peerId)!;
  const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
  peers.set(peerId, pc);
  pc.onicecandidate = (ev) => {
    if (ev.candidate) sendSignal(peerId, { ice: ev.candidate.toJSON() });
  };
  pc.ontrack = (ev) => {
    const stream = ev.streams[0] || new MediaStream([ev.track]);
    let audio = remoteAudio.get(peerId);
    if (!audio) {
      audio = new Audio();
      audio.autoplay = true;
      remoteAudio.set(peerId, audio);
    }
    audio.srcObject = stream;
    applyRemoteVolume(peerId);
    attachAnalyser(peerId, stream);
    audio.play().catch(() => undefined);
  };
  pc.onconnectionstatechange = () => notify();
  if (localStream) {
    for (const track of localStream.getTracks()) pc.addTrack(track, localStream);
  } else {
    pc.addTransceiver('audio', { direction: 'recvonly' });
  }
  if (initiator) {
    pc.createOffer()
      .then((offer) => pc.setLocalDescription(offer).then(() => sendSignal(peerId, { sdp: pc.localDescription || offer })))
      .catch((err) => {
        failed = '음성 연결을 시작하지 못했습니다. 채팅은 그대로 됩니다.';
        console.warn(err);
        notify();
      });
  }
  return pc;
}

function applyRemoteVolume(peerId: string) {
  const audio = remoteAudio.get(peerId);
  if (!audio) return;
  const mutedPeer = remoteMute.get(peerId) || false;
  const gain = remoteGain.get(peerId) ?? 1;
  audio.muted = mutedPeer;
  audio.volume = mutedPeer ? 0 : gain;
}

export function setPeerMute(peerId: string, value: boolean) {
  remoteMute.set(peerId, value);
  applyRemoteVolume(peerId);
  notify();
}

export function setPeerVolume(peerId: string, value: number) {
  remoteGain.set(peerId, Math.max(0, Math.min(1, value)));
  applyRemoteVolume(peerId);
  notify();
}

export function getPeerMute(peerId: string) {
  return Boolean(remoteMute.get(peerId));
}

export function getPeerVolume(peerId: string) {
  return remoteGain.get(peerId) ?? 1;
}

function applyLocalMute() {
  const transmit = !muted && (!ptt || pttHeld);
  localStream?.getAudioTracks().forEach((t) => {
    t.enabled = transmit;
  });
  socket.emit('voice_state', { muted: !transmit, speaking: transmit && speakingLevel(myId) > 0.04 });
  notify();
}

async function ensureMic() {
  if (localStream) return localStream;
  localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
  attachAnalyser(myId, localStream);
  localAnalyser = analysers.get(myId) || null;
  applyLocalMute();
  for (const [peerId, pc] of peers) {
    const senders = pc.getSenders().filter((s) => s.track?.kind === 'audio');
    if (!senders.length) {
      for (const track of localStream.getTracks()) pc.addTrack(track, localStream);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      sendSignal(peerId, { sdp: pc.localDescription || offer });
    } else {
      for (const track of localStream.getAudioTracks()) {
        await senders[0].replaceTrack(track);
      }
    }
  }
  return localStream;
}

export async function setMicMuted(next: boolean) {
  muted = next;
  try {
    if (!muted) await ensureMic();
    failed = '';
  } catch {
    muted = true;
    failed = '마이크를 켤 수 없습니다. 채팅은 그대로 사용할 수 있습니다.';
  }
  applyLocalMute();
}

export function isMicMuted() {
  return muted;
}

export function setPushToTalk(on: boolean) {
  ptt = on;
  applyLocalMute();
}

export function isPushToTalk() {
  return ptt;
}

export function setPttHeld(held: boolean) {
  pttHeld = held;
  applyLocalMute();
}

export async function testMic(): Promise<string> {
  try {
    await ensureMic();
    muted = true;
    applyLocalMute();
    return '마이크 입력을 확인했습니다. 기본은 음소거입니다.';
  } catch {
    failed = '마이크 시험에 실패했습니다. 채팅은 그대로 됩니다.';
    notify();
    return failed;
  }
}

async function onSignal(payload: Signal) {
  signalsIn += 1;
  try {
    const pc = makePeer(payload.from, false);
    if (payload.data.sdp) {
      await pc.setRemoteDescription(payload.data.sdp);
      if (payload.data.sdp.type === 'offer') {
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendSignal(payload.from, { sdp: pc.localDescription || answer });
      }
    } else if (payload.data.ice) {
      await pc.addIceCandidate(payload.data.ice);
    }
  } catch (err) {
    failed = '음성 연결에 실패했습니다. 채팅은 그대로 됩니다.';
    console.warn(err);
    notify();
  }
}

export function startVoice(playerId: string, playerIds: string[], enabled: boolean) {
  if (!enabled) {
    stopVoice();
    started = false;
    notify();
    return;
  }
  if (started && myId === playerId) {
    syncVoicePeers(playerIds);
    return;
  }
  myId = playerId;
  roomPlayers = playerIds.filter((id) => id !== playerId);
  muted = true;
  started = enabled;
  failed = '';
  socket.off('voice_signal', onSignal);
  socket.on('voice_signal', onSignal);
  for (const id of roomPlayers) {
    const initiator = myId < id;
    makePeer(id, initiator);
  }
  applyLocalMute();
  notify();
}

export function syncVoicePeers(playerIds: string[]) {
  if (!started) return;
  const next = playerIds.filter((id) => id !== myId);
  for (const id of next) {
    if (!peers.has(id)) makePeer(id, myId < id);
  }
  for (const id of [...peers.keys()]) {
    if (!next.includes(id)) closePeer(id);
  }
  roomPlayers = next;
}

function closePeer(id: string) {
  peers.get(id)?.close();
  peers.delete(id);
  const audio = remoteAudio.get(id);
  if (audio) {
    audio.srcObject = null;
    remoteAudio.delete(id);
  }
  analysers.delete(id);
}

export function stopVoice() {
  socket.off('voice_signal', onSignal);
  for (const id of [...peers.keys()]) closePeer(id);
  localStream?.getTracks().forEach((t) => t.stop());
  localStream = null;
  localAnalyser = null;
  started = false;
  muted = true;
  notify();
}

export function peerCount() {
  return peers.size;
}

export function voiceStats() {
  return {
    started,
    muted,
    peers: peers.size,
    connected: connectedPeerCount(),
    signalsIn,
    signalsOut,
    failed,
    states: [...peers.entries()].map(([id, pc]) => ({
      id,
      connection: pc.connectionState,
      ice: pc.iceConnectionState,
      signaling: pc.signalingState,
    })),
  };
}

export function connectedPeerCount() {
  return [...peers.values()].filter((p) => p.connectionState === 'connected' || p.iceConnectionState === 'connected' || p.iceConnectionState === 'completed').length;
}
