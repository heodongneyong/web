import { socket } from '../net/socket';

type Signal = { from: string; data: { sdp?: RTCSessionDescriptionInit; ice?: RTCIceCandidateInit } };

type RemoteNodes = {
  source: MediaStreamAudioSourceNode;
  input: AnalyserNode;
  gain: GainNode;
  output: AnalyserNode;
};

const SPEAKING_THRESHOLD = 0.02;

const peers = new Map<string, RTCPeerConnection>();
const makingOffer = new Map<string, boolean>();
const remoteAudio = new Map<string, HTMLAudioElement>();
const remoteNodes = new Map<string, RemoteNodes>();
const remoteGain = new Map<string, number>();
const remoteMute = new Map<string, boolean>();

let localStream: MediaStream | null = null;
let audioCtx: AudioContext | null = null;
let localAnalyser: AnalyserNode | null = null;
let myId = '';
let muted = true;
let ptt = false;
let pttHeld = false;
let started = false;
let failed = '';
let onChange: (() => void) | null = null;
let signalsIn = 0;
let signalsOut = 0;
let speakingTimer: ReturnType<typeof setInterval> | null = null;
let lastSent: { muted: boolean; speaking: boolean } | null = null;

function ctx() {
  if (!audioCtx) audioCtx = new AudioContext();
  if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => undefined);
  return audioCtx;
}

function notify() {
  onChange?.();
}

function levelOf(analyser: AnalyserNode | null | undefined) {
  if (!analyser) return 0;
  const data = new Uint8Array(analyser.fftSize);
  analyser.getByteTimeDomainData(data);
  let sum = 0;
  for (const v of data) {
    const n = (v - 128) / 128;
    sum += n * n;
  }
  return Math.sqrt(sum / data.length);
}

function transmitting() {
  return !muted && (!ptt || pttHeld) && Boolean(localStream);
}

export function speakingLevel(playerId: string) {
  if (playerId === myId) return transmitting() ? levelOf(localAnalyser) : 0;
  return levelOf(remoteNodes.get(playerId)?.input);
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

function pushVoiceState(force = false) {
  if (!started) return;
  const transmit = transmitting();
  const next = { muted: !transmit, speaking: transmit && levelOf(localAnalyser) > SPEAKING_THRESHOLD };
  if (!force && lastSent && lastSent.muted === next.muted && lastSent.speaking === next.speaking) return;
  lastSent = next;
  socket.emit('voice_state', next);
}

function attachRemote(peerId: string, stream: MediaStream) {
  let audio = remoteAudio.get(peerId);
  if (!audio) {
    audio = new Audio();
    audio.autoplay = true;
    remoteAudio.set(peerId, audio);
  }
  audio.srcObject = stream;
  const old = remoteNodes.get(peerId);
  if (old) {
    old.source.disconnect();
    old.gain.disconnect();
    old.output.disconnect();
    remoteNodes.delete(peerId);
  }
  try {
    // Chrome only feeds a remote WebRTC stream into Web Audio while a media element also
    // plays it, so the element stays attached but silent and playback goes through the gain node.
    const c = ctx();
    const source = c.createMediaStreamSource(stream);
    const input = c.createAnalyser();
    const gain = c.createGain();
    const output = c.createAnalyser();
    input.fftSize = 1024;
    output.fftSize = 1024;
    source.connect(input);
    source.connect(gain);
    gain.connect(output);
    output.connect(c.destination);
    remoteNodes.set(peerId, { source, input, gain, output });
    audio.muted = true;
  } catch {
    audio.muted = false;
  }
  applyRemoteVolume(peerId);
  audio.play().catch(() => undefined);
}

function makePeer(peerId: string, initiator: boolean) {
  if (peers.has(peerId) || peerId === myId) return peers.get(peerId)!;
  const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
  peers.set(peerId, pc);
  pc.onicecandidate = (ev) => {
    if (ev.candidate) sendSignal(peerId, { ice: ev.candidate.toJSON() });
  };
  pc.ontrack = (ev) => {
    attachRemote(peerId, ev.streams[0] || new MediaStream([ev.track]));
  };
  pc.onnegotiationneeded = async () => {
    try {
      makingOffer.set(peerId, true);
      await pc.setLocalDescription();
      if (pc.localDescription) sendSignal(peerId, { sdp: pc.localDescription });
    } catch (err) {
      failed = '음성 연결을 시작하지 못했습니다. 채팅은 그대로 됩니다.';
      console.warn(err);
      notify();
    } finally {
      makingOffer.set(peerId, false);
    }
  };
  pc.onconnectionstatechange = () => notify();
  if (localStream) {
    for (const track of localStream.getTracks()) pc.addTrack(track, localStream);
  } else if (initiator) {
    pc.addTransceiver('audio', { direction: 'recvonly' });
  }
  return pc;
}

function applyRemoteVolume(peerId: string) {
  const mutedPeer = remoteMute.get(peerId) || false;
  const gain = remoteGain.get(peerId) ?? 1;
  const nodes = remoteNodes.get(peerId);
  if (nodes) {
    nodes.gain.gain.value = mutedPeer ? 0 : gain;
    return;
  }
  const audio = remoteAudio.get(peerId);
  if (!audio) return;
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
  const transmit = transmitting();
  localStream?.getAudioTracks().forEach((t) => {
    t.enabled = transmit;
  });
  pushVoiceState();
  notify();
}

async function ensureMic() {
  if (localStream) return localStream;
  localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
  try {
    const c = ctx();
    const source = c.createMediaStreamSource(localStream);
    localAnalyser = c.createAnalyser();
    localAnalyser.fftSize = 1024;
    source.connect(localAnalyser);
  } catch {
    localAnalyser = null;
  }
  for (const pc of peers.values()) {
    const sender = pc.getSenders().find((s) => s.track?.kind === 'audio');
    const track = localStream.getAudioTracks()[0];
    if (!track) continue;
    if (sender) await sender.replaceTrack(track);
    else pc.addTrack(track, localStream);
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
  pttHeld = false;
  applyLocalMute();
}

export function isPushToTalk() {
  return ptt;
}

export function isPttHeld() {
  return pttHeld;
}

export function setPttHeld(held: boolean) {
  if (pttHeld === held) return;
  pttHeld = held;
  applyLocalMute();
}

export async function testMic(): Promise<string> {
  try {
    await ensureMic();
    applyLocalMute();
    return muted ? '마이크 입력을 확인했습니다. 기본은 음소거입니다.' : '마이크 입력을 확인했습니다.';
  } catch {
    failed = '마이크 시험에 실패했습니다. 채팅은 그대로 됩니다.';
    notify();
    return failed;
  }
}

async function onSignal(payload: Signal) {
  signalsIn += 1;
  const from = payload.from;
  try {
    const pc = makePeer(from, myId < from);
    const polite = myId > from;
    const { sdp, ice } = payload.data;
    if (sdp) {
      const collision = sdp.type === 'offer' && (makingOffer.get(from) || pc.signalingState !== 'stable');
      if (collision && !polite) return;
      await pc.setRemoteDescription(sdp);
      if (sdp.type === 'offer') {
        await pc.setLocalDescription();
        if (pc.localDescription) sendSignal(from, { sdp: pc.localDescription });
      }
    } else if (ice) {
      await pc.addIceCandidate(ice).catch(() => undefined);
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
    return;
  }
  if (started && myId === playerId) {
    syncVoicePeers(playerIds);
    return;
  }
  myId = playerId;
  muted = true;
  started = true;
  failed = '';
  lastSent = null;
  socket.off('voice_signal', onSignal);
  socket.on('voice_signal', onSignal);
  for (const id of playerIds) {
    if (id !== myId) makePeer(id, myId < id);
  }
  if (speakingTimer) clearInterval(speakingTimer);
  speakingTimer = setInterval(() => pushVoiceState(), 200);
  applyLocalMute();
  pushVoiceState(true);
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
}

function closePeer(id: string) {
  peers.get(id)?.close();
  peers.delete(id);
  makingOffer.delete(id);
  const audio = remoteAudio.get(id);
  if (audio) {
    audio.srcObject = null;
    remoteAudio.delete(id);
  }
  const nodes = remoteNodes.get(id);
  if (nodes) {
    nodes.source.disconnect();
    nodes.gain.disconnect();
    nodes.output.disconnect();
    remoteNodes.delete(id);
  }
}

export function stopVoice() {
  socket.off('voice_signal', onSignal);
  for (const id of [...peers.keys()]) closePeer(id);
  localStream?.getTracks().forEach((t) => t.stop());
  localStream = null;
  localAnalyser = null;
  if (speakingTimer) clearInterval(speakingTimer);
  speakingTimer = null;
  started = false;
  muted = true;
  lastSent = null;
  notify();
}

export function peerCount() {
  return peers.size;
}

export function voiceStats() {
  return {
    started,
    muted,
    ptt,
    pttHeld,
    transmitting: transmitting(),
    localLevel: levelOf(localAnalyser),
    audioContext: audioCtx?.state ?? 'none',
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

/** Per-peer received level (before local mute/volume), played level (after), and WebRTC inbound stats. */
export async function remoteAudioStats() {
  const out: Record<
    string,
    { inputLevel: number; outputLevel: number; gain: number; statsAudioLevel: number | null; totalAudioEnergy: number | null; packetsReceived: number | null; bytesReceived: number | null }
  > = {};
  for (const [id, pc] of peers) {
    let statsAudioLevel: number | null = null;
    let totalAudioEnergy: number | null = null;
    let packetsReceived: number | null = null;
    let bytesReceived: number | null = null;
    try {
      const report = await pc.getStats();
      report.forEach((s) => {
        if (s.type === 'inbound-rtp' && s.kind === 'audio') {
          statsAudioLevel = typeof s.audioLevel === 'number' ? s.audioLevel : statsAudioLevel;
          totalAudioEnergy = typeof s.totalAudioEnergy === 'number' ? s.totalAudioEnergy : totalAudioEnergy;
          packetsReceived = typeof s.packetsReceived === 'number' ? s.packetsReceived : packetsReceived;
          bytesReceived = typeof s.bytesReceived === 'number' ? s.bytesReceived : bytesReceived;
        }
      });
    } catch {
      /* stats unavailable */
    }
    const nodes = remoteNodes.get(id);
    out[id] = {
      inputLevel: levelOf(nodes?.input),
      outputLevel: levelOf(nodes?.output),
      gain: nodes ? nodes.gain.gain.value : remoteAudio.get(id)?.volume ?? 0,
      statsAudioLevel,
      totalAudioEnergy,
      packetsReceived,
      bytesReceived,
    };
  }
  return out;
}

export function connectedPeerCount() {
  return [...peers.values()].filter((p) => p.connectionState === 'connected' || p.iceConnectionState === 'connected' || p.iceConnectionState === 'completed').length;
}
