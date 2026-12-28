import { PACK_BY_ID } from './packs';
import { questionsForPacks, questionById } from './questions';
import { nextClockwiseSeat } from './seats';
import { pickCondition } from './conditions';
import {
  BALLOT_HOME,
  CARD_Y,
  CENTER,
  DECK_HOME,
  DISCARD_HOME,
  DICE_HOME,
  IDENTITY_QUAT,
  PACK_SELECT_RADIUS,
  SIDE_A_HOME,
  SIDE_B_HOME,
  TABLE_RADIUS,
  clampToTable,
  dist2,
  packHomeById,
  personalArea,
  selectedPackPose,
  vec3,
  voteChipHome,
  yawQuat,
} from './layout';
import { PACKS } from './packs';
import {
  DEFAULT_AVATAR,
  isGameMode,
  normalizeAvatar,
  type AvatarLook,
  type CardFace,
  type ChatMessage,
  type DiceResult,
  type FinalReveal,
  type GameMode,
  type GamePhase,
  type PackId,
  type PackInfo,
  type PlayerPublic,
  type PublicCard,
  type Question,
  type RoomPublic,
  type TableObject,
  type Vec3,
  type VoteChoice,
  type VotePick,
  type VoteReveal,
} from './types';

export interface InternalPlayer extends PlayerPublic {
  passwordOk?: boolean;
}

export interface InternalRoom {
  id: string;
  name: string;
  code: string;
  hostId: string;
  maxPlayers: number;
  visibility: 'public' | 'private';
  password: string;
  phase: GamePhase;
  round: number;
  selectedPacks: PackId[];
  adultConfirmed: Record<string, boolean>;
  adultConsent: Record<string, boolean>;
  players: InternalPlayer[];
  objects: TableObject[];
  currentCard: (PublicCard & { question?: Question }) | null;
  voteTimeLimit: number;
  discussTimeLimit: number;
  phaseEndsAt: number | null;
  reveal: VoteReveal | null;
  finalReveal: FinalReveal | null;
  drawerSeat: number;
  chat: ChatMessage[];
  deck: string[];
  discard: string[];
  /** 이 방에서 이미 쓴 카드. 같은 방에서는 다시 나오지 않는다. */
  usedCards: Set<string>;
  firstVotes: Record<string, VotePick>;
  finalVotes: Record<string, VotePick>;
  predictions: Record<string, VoteChoice>;
  debateSpoke: Record<string, boolean>;
  mode: GameMode;
  theme: 'cafe';
  solo: boolean;
  nextId: number;
  voiceEnabled: boolean;
  pranksEnabled: boolean;
  dice: DiceResult | null;
  condition: string | null;
  twistShown: boolean;
  unanimousTries: number;
  lastReactionAt: Record<string, number>;
}

let msgSeq = 1;

export function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function makeCode(existing: Set<string>): string {
  for (let i = 0; i < 40; i++) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    if (!existing.has(code)) return code;
  }
  return String(Date.now()).slice(-6);
}

function systemChat(room: InternalRoom, text: string) {
  room.chat.push({
    id: `sys-${msgSeq++}`,
    playerId: null,
    nickname: '시스템',
    color: '#f2cc8f',
    text,
    at: Date.now(),
    system: true,
  });
  if (room.chat.length > 200) room.chat.splice(0, room.chat.length - 200);
}

function cloneObject(o: TableObject): TableObject {
  return {
    ...o,
    position: { ...o.position },
    rotation: { ...o.rotation },
    home: { ...o.home },
    linvel: o.linvel ? { ...o.linvel } : undefined,
    angvel: o.angvel ? { ...o.angvel } : undefined,
  };
}

export function createLobbyObjects(): TableObject[] {
  const objects: TableObject[] = PACKS.map((pack) => {
    const home = packHomeById(pack.id);
    return {
      id: `pack-${pack.id}`,
      kind: 'pack',
      packId: pack.id,
      position: { ...home },
      rotation: { ...IDENTITY_QUAT },
      faceUp: true,
      ownerId: null,
      locked: false,
      home,
      selected: false,
    };
  });
  objects.push({
    id: 'dice-1',
    kind: 'dice',
    position: { ...DICE_HOME },
    rotation: { ...IDENTITY_QUAT },
    faceUp: true,
    ownerId: null,
    locked: false,
    home: { ...DICE_HOME },
    diceValue: 1,
  });
  objects.push({
    id: 'prop-candle',
    kind: 'prop',
    position: { x: -0.95, y: CARD_Y, z: 0.05 },
    rotation: { ...IDENTITY_QUAT },
    faceUp: true,
    ownerId: null,
    locked: true,
    home: { x: -0.95, y: CARD_Y, z: 0.05 },
  });
  objects.push({
    id: 'deck',
    kind: 'deck',
    position: { ...DECK_HOME },
    rotation: { ...IDENTITY_QUAT },
    faceUp: false,
    ownerId: null,
    locked: true,
    home: { ...DECK_HOME },
  });
  objects.push({
    id: 'discard',
    kind: 'discard',
    position: { ...DISCARD_HOME },
    rotation: { ...IDENTITY_QUAT },
    faceUp: false,
    ownerId: null,
    locked: true,
    home: { ...DISCARD_HOME },
  });
  for (let i = 0; i < 6; i++) {
    objects.push({
      id: `chip-${i}`,
      kind: 'chip',
      position: { x: -0.78 + (i % 3) * 0.08, y: CARD_Y + 0.02 + 0.014 * Math.floor(i / 3), z: -0.28 },
      rotation: { ...IDENTITY_QUAT },
      faceUp: true,
      ownerId: null,
      locked: false,
      home: { x: -0.78 + (i % 3) * 0.08, y: CARD_Y + 0.02, z: -0.28 },
      chipSide: i % 2 === 0 ? 'A' : 'B',
    });
  }
  return objects;
}

export function createRoom(opts: {
  name: string;
  maxPlayers: number;
  visibility: 'public' | 'private';
  password: string;
  voteTimeLimit: number;
  discussTimeLimit: number;
  host: InternalPlayer;
  code: string;
  solo?: boolean;
  mode?: GameMode;
  voiceEnabled?: boolean;
  pranksEnabled?: boolean;
}): InternalRoom {
  const mode = isGameMode(opts.mode) ? opts.mode : 'normal';
  const room: InternalRoom = {
    id: uid('room'),
    name: opts.name.slice(0, 24) || '새 테이블',
    code: opts.code,
    hostId: opts.host.id,
    maxPlayers: Math.min(4, Math.max(2, opts.maxPlayers)),
    visibility: opts.visibility,
    password: opts.password,
    phase: 'lobby',
    round: 0,
    selectedPacks: [],
    adultConfirmed: {},
    adultConsent: {},
    players: [opts.host],
    objects: createLobbyObjects(),
    currentCard: null,
    voteTimeLimit: opts.voteTimeLimit,
    discussTimeLimit: opts.discussTimeLimit,
    phaseEndsAt: null,
    reveal: null,
    finalReveal: null,
    drawerSeat: 0,
    chat: [],
    deck: [],
    discard: [],
    usedCards: new Set(),
    firstVotes: {},
    finalVotes: {},
    predictions: {},
    debateSpoke: {},
    mode,
    theme: 'cafe',
    solo: Boolean(opts.solo),
    nextId: 1,
    voiceEnabled: opts.voiceEnabled !== false,
    pranksEnabled: opts.pranksEnabled !== false,
    dice: null,
    condition: null,
    twistShown: false,
    unanimousTries: 0,
    lastReactionAt: {},
  };
  systemChat(room, `${opts.host.nickname} 님이 방을 만들었습니다.`);
  if (mode !== 'normal') systemChat(room, `게임 모드: ${modeLabel(mode)}`);
  return room;
}

function modeLabel(mode: GameMode): string {
  const labels: Record<GameMode, string> = {
    normal: '일반',
    persuade: '설득',
    minority: '소수결',
    majority: '다수결',
    predict: '친구 예측',
    forced: '강제 변론',
    unanimous: '만장일치',
    condition: '조건 추가',
  };
  return labels[mode];
}

function publicVoteChip(obj: TableObject, room: InternalRoom): TableObject {
  const cloned = cloneObject(obj);
  if (obj.kind !== 'votechip') return cloned;
  const revealed = room.phase === 'reveal' || room.phase === 'discuss' || room.phase === 'final_vote' || room.phase === 'round_end';
  if (!revealed) {
    cloned.chipSide = null;
    cloned.faceUp = false;
  }
  return cloned;
}

function publicObject(obj: TableObject, room: InternalRoom): TableObject {
  const cloned = publicVoteChip(obj, room);
  if (obj.kind === 'card' && obj.faceUp && obj.cardId && obj.id !== room.currentCard?.objectId) {
    cloned.face = cardFace(room, obj.cardId);
  }
  return cloned;
}

/** 질문과 선택지만 담는다. 반전과 추가 조건은 넣지 않는다. */
function cardFace(room: InternalRoom, cardId: string): CardFace | undefined {
  const q = questionById(cardId);
  if (!q || !isEligible(room, q)) return undefined;
  return { packId: q.packId, title: q.title, optionA: q.optionA, optionB: q.optionB };
}

export function packInfo(room: InternalRoom, packId: PackId): PackInfo | null {
  if (!PACK_BY_ID[packId]) return null;
  const all = questionsForPacks([packId]);
  const open = all.filter((q) => isEligible(room, q));
  const step = Math.max(1, Math.floor(open.length / 3));
  return {
    packId,
    count: packId === 'random' ? open.length : all.length,
    locked: open.length === 0,
    samples: open
      .filter((_, i) => i % step === 0)
      .slice(0, 3)
      .map((q) => ({ id: q.id, packId: q.packId, title: q.title, optionA: q.optionA, optionB: q.optionB })),
  };
}

export function publicRoom(room: InternalRoom): RoomPublic {
  const current = room.currentCard
    ? {
        objectId: room.currentCard.objectId,
        cardId: room.currentCard.cardId,
        packId: room.currentCard.packId,
        revealed: room.currentCard.revealed,
        title: room.currentCard.revealed ? room.currentCard.title : undefined,
        optionA: room.currentCard.revealed ? room.currentCard.optionA : undefined,
        optionB: room.currentCard.revealed ? room.currentCard.optionB : undefined,
        extra: room.currentCard.revealed ? room.currentCard.extra : undefined,
        twist: room.currentCard.revealed && room.twistShown ? room.currentCard.question?.twist : undefined,
        difficulty: room.currentCard.revealed ? room.currentCard.difficulty : undefined,
        index: room.currentCard.revealed ? room.currentCard.index : undefined,
        packName: room.currentCard.revealed ? room.currentCard.packName : undefined,
      }
    : null;
  return {
    id: room.id,
    name: room.name,
    code: room.code,
    hostId: room.hostId,
    maxPlayers: room.maxPlayers,
    visibility: room.visibility,
    hasPassword: Boolean(room.password),
    phase: room.phase,
    round: room.round,
    selectedPacks: [...room.selectedPacks],
    adultConfirmed: { ...room.adultConfirmed },
    adultConsent: { ...room.adultConsent },
    players: room.players.map((p) => ({
      id: p.id,
      nickname: p.nickname,
      color: p.color,
      seat: p.seat,
      ready: p.ready,
      connected: p.connected,
      voted: p.voted,
      avatar: normalizeAvatar(p.avatar),
      isHost: p.id === room.hostId,
      practice: p.practice,
      muted: p.muted !== false,
      speaking: Boolean(p.speaking) && p.muted === false,
    })),
    objects: room.objects.map((o) => publicObject(o, room)),
    currentCard: current,
    voteTimeLimit: room.voteTimeLimit,
    discussTimeLimit: room.discussTimeLimit,
    phaseEndsAt: room.phaseEndsAt,
    reveal: room.reveal,
    finalReveal: room.finalReveal,
    drawerSeat: room.drawerSeat,
    chat: room.chat.slice(-80),
    deckCount: room.deck.length,
    discardCount: room.discard.length,
    mode: room.mode,
    theme: 'cafe',
    solo: room.solo,
    voiceEnabled: room.voiceEnabled,
    pranksEnabled: room.pranksEnabled,
    dice: room.dice,
    condition: room.currentCard?.revealed ? room.condition : null,
    debateReady: { ...room.debateSpoke },
    unanimousTries: room.unanimousTries,
  };
}

export function findPlayer(room: InternalRoom, id: string) {
  return room.players.find((p) => p.id === id);
}

export function nextSeat(room: InternalRoom): number {
  const used = new Set(room.players.map((p) => p.seat));
  for (let i = 0; i < room.maxPlayers; i++) if (!used.has(i)) return i;
  return -1;
}

export function addPlayer(room: InternalRoom, player: InternalPlayer): string | null {
  if (room.players.length >= room.maxPlayers) return '방이 가득 찼습니다.';
  if (room.phase !== 'lobby' && room.phase !== 'pack_select') return '이미 게임이 시작되었습니다.';
  if (room.players.some((p) => p.nickname === player.nickname)) return '같은 닉네임이 있습니다.';
  const seat = player.seat >= 0 && !room.players.some((p) => p.seat === player.seat) ? player.seat : nextSeat(room);
  if (seat < 0) return '빈 좌석이 없습니다.';
  player.seat = seat;
  player.muted = true;
  player.speaking = false;
  room.players.push(player);
  systemChat(room, `${player.nickname} 님이 입장했습니다.`);
  return null;
}

export function transferHost(room: InternalRoom) {
  const next = room.players.find((p) => p.connected && !p.practice) || room.players.find((p) => p.connected);
  if (next) {
    room.hostId = next.id;
    next.isHost = true;
    systemChat(room, `${next.nickname} 님에게 방장이 넘어갔습니다.`);
  }
}

export function removePlayer(room: InternalRoom, playerId: string) {
  const player = findPlayer(room, playerId);
  if (!player) return;
  room.players = room.players.filter((p) => p.id !== playerId);
  for (const obj of room.objects) if (obj.ownerId === playerId) obj.ownerId = null;
  room.objects = room.objects.filter((o) => o.voteOwnerId !== playerId);
  systemChat(room, `${player.nickname} 님이 나갔습니다.`);
  if (room.hostId === playerId) transferHost(room);
}

export function setReady(room: InternalRoom, playerId: string, ready: boolean) {
  const p = findPlayer(room, playerId);
  if (!p || room.phase !== 'lobby') return;
  p.ready = ready;
}

export function sit(room: InternalRoom, playerId: string, seat: number) {
  if (room.phase !== 'lobby') return '게임 중에는 자리를 옮길 수 없습니다.';
  if (seat < 0 || seat >= room.maxPlayers) return '없는 좌석입니다.';
  if (room.players.some((p) => p.seat === seat && p.id !== playerId)) return '이미 앉은 좌석입니다.';
  const p = findPlayer(room, playerId);
  if (!p) return '플레이어가 없습니다.';
  p.seat = seat;
  return null;
}

export function setAvatar(room: InternalRoom, playerId: string, avatar: AvatarLook | number) {
  const p = findPlayer(room, playerId);
  if (!p) return;
  p.avatar = normalizeAvatar(avatar);
}

export function setVoiceState(room: InternalRoom, playerId: string, muted: boolean, speaking: boolean) {
  const p = findPlayer(room, playerId);
  if (!p) return;
  p.muted = muted;
  p.speaking = speaking && !muted;
}

export function setRoomFlags(room: InternalRoom, playerId: string, flags: { voiceEnabled?: boolean; pranksEnabled?: boolean; mode?: GameMode }) {
  if (playerId !== room.hostId) return '방장만 바꿀 수 있습니다.';
  if (room.phase !== 'lobby') return '대기실에서만 바꿀 수 있습니다.';
  if (typeof flags.voiceEnabled === 'boolean') room.voiceEnabled = flags.voiceEnabled;
  if (typeof flags.pranksEnabled === 'boolean') {
    room.pranksEnabled = flags.pranksEnabled;
    systemChat(room, flags.pranksEnabled ? '장난이 허용되었습니다.' : '방장이 장난을 껐습니다.');
  }
  if (flags.mode && isGameMode(flags.mode)) {
    room.mode = flags.mode;
    systemChat(room, `게임 모드를 ${modeLabel(flags.mode)}(으)로 바꿨습니다.`);
  }
  return null;
}

export function addChat(room: InternalRoom, playerId: string, text: string) {
  const p = findPlayer(room, playerId);
  const clean = text.replace(/\s+/g, ' ').trim().slice(0, 160);
  if (!p || !clean) return;
  room.chat.push({
    id: `chat-${msgSeq++}`,
    playerId: p.id,
    nickname: p.nickname,
    color: p.color,
    text: clean,
    at: Date.now(),
  });
  if (room.chat.length > 200) room.chat.splice(0, room.chat.length - 200);
  if (room.phase === 'discuss') room.debateSpoke[playerId] = true;
}

function isProtected(room: InternalRoom, obj: TableObject) {
  if (obj.kind === 'deck' || obj.kind === 'discard' || obj.kind === 'prop') return true;
  if (room.currentCard && obj.id === room.currentCard.objectId) return true;
  if (obj.used) return true;
  if (obj.kind === 'votechip' && (room.phase === 'vote' || room.phase === 'final_vote' || room.phase === 'predict')) {
    return false;
  }
  return obj.locked && obj.kind !== 'pack';
}

export function grabObject(room: InternalRoom, playerId: string, objectId: string): string | null {
  const obj = room.objects.find((o) => o.id === objectId);
  if (!obj) return '물건이 없습니다.';
  if (obj.kind === 'votechip') {
    if (obj.voteOwnerId !== playerId) return '다른 사람의 투표 칩입니다.';
    if (room.phase !== 'vote' && room.phase !== 'final_vote') return '지금은 투표 칩을 들 수 없습니다.';
  } else if (isProtected(room, obj) && obj.kind !== 'pack') {
    return '이 물건은 지금은 옮길 수 없습니다.';
  }
  if (obj.locked && obj.kind !== 'pack' && obj.kind !== 'votechip' && obj.id !== room.currentCard?.objectId) {
    return '이 물건은 지금은 옮길 수 없습니다.';
  }
  if (room.currentCard && obj.id === room.currentCard.objectId) {
    return '진행 중인 질문 카드는 보호됩니다.';
  }
  if (obj.ownerId && obj.ownerId !== playerId) return '다른 플레이어가 잡고 있습니다.';
  obj.ownerId = playerId;
  return null;
}

function applyPose(obj: TableObject, position: Vec3, rotation?: TableObject['rotation'], linvel?: Vec3, angvel?: Vec3) {
  const y = Math.max(CARD_Y, position.y);
  obj.position = { x: position.x, y, z: position.z };
  if (rotation) obj.rotation = rotation;
  if (linvel) obj.linvel = linvel;
  if (angvel) obj.angvel = angvel;
}

export function moveObject(
  room: InternalRoom,
  playerId: string,
  objectId: string,
  position: { x: number; y: number; z: number },
  rotation?: TableObject['rotation'],
  linvel?: Vec3,
  angvel?: Vec3,
) {
  const obj = room.objects.find((o) => o.id === objectId);
  if (!obj || obj.ownerId !== playerId) return;
  applyPose(obj, position, rotation, linvel, angvel);
}

export function poseObject(
  room: InternalRoom,
  playerId: string,
  objectId: string,
  position: { x: number; y: number; z: number },
  rotation?: TableObject['rotation'],
  linvel?: Vec3,
  angvel?: Vec3,
) {
  const obj = room.objects.find((o) => o.id === objectId);
  if (!obj) return;
  if (obj.ownerId && obj.ownerId !== playerId) return;
  if (obj.simBy && obj.simBy !== playerId) return;
  if (!obj.simBy && room.hostId !== playerId) return;
  if (isProtected(room, obj) && obj.kind !== 'votechip') return;
  applyPose(obj, position, rotation, linvel, angvel);
}

function returnIfOffTable(obj: TableObject) {
  const r = Math.hypot(obj.position.x, obj.position.z);
  if (r > TABLE_RADIUS + 0.08 || obj.position.y < CARD_Y - 0.35) {
    obj.position = { ...obj.home };
    obj.rotation = obj.kind === 'card' ? yawQuat(0, obj.faceUp) : { ...IDENTITY_QUAT };
    obj.linvel = { x: 0, y: 0, z: 0 };
    obj.angvel = { x: 0, y: 0, z: 0 };
    obj.simBy = null;
    return true;
  }
  return false;
}

export function releaseObject(
  room: InternalRoom,
  playerId: string,
  objectId: string,
  position?: { x: number; y: number; z: number },
  rotation?: TableObject['rotation'],
  linvel?: Vec3,
  angvel?: Vec3,
) {
  const obj = room.objects.find((o) => o.id === objectId);
  if (!obj || obj.ownerId !== playerId) return;
  if (position) applyPose(obj, position, rotation, linvel, angvel);
  obj.ownerId = null;
  obj.simBy = obj.kind === 'votechip' ? null : playerId;
  if (obj.kind === 'pack' && obj.packId) {
    const selected = dist2(obj.position, CENTER) <= PACK_SELECT_RADIUS * PACK_SELECT_RADIUS;
    if (setPackSelected(room, obj.packId, selected, playerId)) obj.position = { ...obj.home };
    obj.position = clampToTable(obj.position, obj.position.y);
  }
  if (obj.kind === 'votechip') {
    settleVoteChip(room, playerId, obj);
  }
  returnIfOffTable(obj);
}

function settleVoteChip(room: InternalRoom, playerId: string, obj: TableObject) {
  const choice = room.phase === 'final_vote' ? room.finalVotes[playerId] : room.firstVotes[playerId];
  if (choice && dist2(obj.position, BALLOT_HOME) < 0.22 * 0.22) {
    obj.position = { ...BALLOT_HOME, y: CARD_Y + 0.03 };
    obj.chipSide = chipSideOf(choice);
    obj.faceUp = false;
    return;
  }
  const p = findPlayer(room, playerId);
  obj.position = voteChipHome(p?.seat ?? 0, room.maxPlayers);
  obj.chipSide = chipSideOf(choice);
  obj.faceUp = false;
}

function separateCards(room: InternalRoom, movedId: string) {
  const moved = room.objects.find((o) => o.id === movedId);
  if (!moved) return;
  for (const other of room.objects) {
    if (other.id === movedId || other.kind !== 'card' || other.locked) continue;
    const dx = moved.position.x - other.position.x;
    const dz = moved.position.z - other.position.z;
    const dist = Math.hypot(dx, dz);
    const stacked = Math.abs(moved.position.y - other.position.y) > 0.01;
    if (stacked) continue;
    if (dist > 0 && dist < 0.2) {
      const push = (0.2 - dist) / 2;
      const nx = dx / dist;
      const nz = dz / dist;
      moved.position = clampToTable({ x: moved.position.x + nx * push, y: moved.position.y, z: moved.position.z + nz * push });
      other.position = clampToTable({ x: other.position.x - nx * push, y: other.position.y, z: other.position.z - nz * push });
    } else if (dist === 0) {
      other.position = clampToTable({ x: other.position.x + 0.12, y: other.position.y, z: other.position.z });
    }
  }
}

export function flipObject(room: InternalRoom, playerId: string, objectId: string): string | null {
  const obj = room.objects.find((o) => o.id === objectId);
  if (!obj) return '카드가 없습니다.';
  if (obj.kind !== 'card' && obj.kind !== 'pack') return '뒤집을 수 없습니다.';
  if (obj.locked && obj.id !== room.currentCard?.objectId) return '지금은 뒤집을 수 없습니다.';
  obj.faceUp = !obj.faceUp;
  obj.rotation = yawQuat(0, obj.faceUp);
  obj.position = { ...obj.position, y: Math.max(obj.position.y, CARD_Y + 0.04) };
  if (room.currentCard && obj.id === room.currentCard.objectId && obj.faceUp && !room.currentCard.revealed) {
    revealCurrentCard(room);
  }
  return null;
}

export function rotateObject(room: InternalRoom, playerId: string, objectId: string, delta: number) {
  const obj = room.objects.find((o) => o.id === objectId);
  if (!obj) return;
  if (obj.locked && obj.kind !== 'pack' && obj.id !== room.currentCard?.objectId) return;
  if (obj.ownerId && obj.ownerId !== playerId) return;
  if (room.currentCard && obj.id === room.currentCard.objectId) return;
  const yaw = Math.atan2(2 * (obj.rotation.w * obj.rotation.y + obj.rotation.x * obj.rotation.z), 1 - 2 * (obj.rotation.y ** 2 + obj.rotation.z ** 2));
  obj.rotation = yawQuat(yaw + delta, obj.faceUp);
}

function arrangeSelectedPacks(room: InternalRoom) {
  room.selectedPacks.forEach((id, i) => {
    const obj = room.objects.find((o) => o.packId === id && o.kind === 'pack');
    if (obj && !obj.ownerId) obj.position = selectedPackPose(i, room.selectedPacks.length);
  });
}

export function setPackSelected(room: InternalRoom, packId: PackId, selected: boolean, playerId: string): string | null {
  if (room.phase !== 'lobby' && room.phase !== 'pack_select') return '지금은 카드팩을 고를 수 없습니다.';
  const pack = PACK_BY_ID[packId];
  if (!pack?.selectable) return '선택할 수 없는 팩입니다.';
  if (pack.adult && selected) {
    if (!room.adultConfirmed[playerId]) return '19금 팩은 성인 확인이 필요합니다.';
  }
  const obj = room.objects.find((o) => o.packId === packId && o.kind === 'pack');
  const wasSelected = room.selectedPacks.includes(packId);
  if (selected) {
    if (!room.selectedPacks.includes(packId)) room.selectedPacks.push(packId);
    if (obj) {
      obj.selected = true;
    }
  } else {
    room.selectedPacks = room.selectedPacks.filter((id) => id !== packId);
    if (obj) {
      obj.selected = false;
      obj.position = { ...obj.home };
    }
  }
  arrangeSelectedPacks(room);
  if (packId === 'adult' && selected && !wasSelected) {
    room.adultConsent = {};
    systemChat(room, '19금 팩이 올라왔습니다. 전원 동의가 필요합니다.');
  }
  if (packId === 'adult' && !selected) {
    room.adultConsent = {};
  }
  return null;
}

export function confirmAdult(room: InternalRoom, playerId: string, confirmed: boolean) {
  room.adultConfirmed[playerId] = confirmed;
  if (!confirmed && room.selectedPacks.includes('adult')) {
    setPackSelected(room, 'adult', false, playerId);
    systemChat(room, '성인 확인이 거절되어 19금 팩을 내려놓았습니다.');
  }
  enforceAdultGate(room);
}

export function consentAdult(room: InternalRoom, playerId: string, consent: boolean) {
  room.adultConsent[playerId] = consent;
  const p = findPlayer(room, playerId);
  if (!consent) {
    setPackSelected(room, 'adult', false, playerId);
    systemChat(room, `${p?.nickname ?? '누군가'} 님이 19금 팩에 동의하지 않아 제외했습니다.`);
  } else {
    systemChat(room, `${p?.nickname ?? '누군가'} 님이 19금 팩에 동의했습니다.`);
  }
  enforceAdultGate(room);
}

export function adultReady(room: InternalRoom): boolean {
  if (!room.selectedPacks.includes('adult')) return true;
  return adultGateOpen(room);
}

/** 방에 있는 모두가 성인 확인과 동의를 마쳤는지 본다. 나중에 들어온 사람도 포함한다. */
export function adultGateOpen(room: InternalRoom): boolean {
  const humans = room.players.filter((p) => !p.practice);
  return humans.length > 0 && humans.every((p) => room.adultConfirmed[p.id] === true && room.adultConsent[p.id] === true);
}

function isEligible(room: InternalRoom, q: Question): boolean {
  return !q.adultOnly || adultGateOpen(room);
}

function nextCardIndex(room: InternalRoom): number {
  return room.deck.findIndex((id) => {
    const q = questionById(id);
    return Boolean(q && isEligible(room, q));
  });
}

/** 동의가 깨지면 이미 테이블에 나온 성인 카드도 치운다. */
function enforceAdultGate(room: InternalRoom) {
  if (adultGateOpen(room)) return;
  const isAdult = (id?: string) => Boolean(id && questionById(id)?.adultOnly);
  const current = room.currentCard;
  const drop = Boolean(current && isAdult(current.cardId));
  room.objects = room.objects.filter((o) => o.kind !== 'card' || !isAdult(o.cardId));
  if (!drop) return;
  room.currentCard = null;
  systemChat(room, '전원 동의가 깨져 진행 중이던 19금 카드를 치웠습니다.');
  beginDraw(room);
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function spawnPlayCards(room: InternalRoom) {
  room.objects = room.objects.filter((o) => o.kind !== 'card' || (room.currentCard && o.id === room.currentCard.objectId) || o.used);
  const extras = room.deck.slice(0, 6);
  extras.forEach((cardId, i) => {
    room.objects.push({
      id: `table-card-${i}`,
      kind: 'card',
      cardId,
      packId: questionById(cardId)?.packId,
      position: vec3(-0.35 + i * 0.12, CARD_Y + 0.03 + 0.014 * i, 0.42),
      rotation: yawQuat(0, false),
      faceUp: false,
      ownerId: null,
      locked: false,
      home: vec3(-0.35 + i * 0.12, CARD_Y + 0.02, 0.42),
    });
  });
}

function spawnVoteChips(room: InternalRoom) {
  room.objects = room.objects.filter((o) => o.kind !== 'votechip');
  for (const p of room.players) {
    const home = voteChipHome(p.seat, room.maxPlayers);
    room.objects.push({
      id: `votechip-${p.id}`,
      kind: 'votechip',
      position: { ...home },
      rotation: { ...IDENTITY_QUAT },
      faceUp: false,
      ownerId: null,
      locked: false,
      home: { ...home },
      chipSide: null,
      voteOwnerId: p.id,
    });
  }
}

function hideVoteChips(room: InternalRoom) {
  for (const obj of room.objects) {
    if (obj.kind !== 'votechip') continue;
    obj.chipSide = null;
    obj.faceUp = false;
    obj.position = { ...obj.home };
    obj.ownerId = null;
  }
}

function chipSideOf(pick: VotePick | undefined): VoteChoice | null {
  return pick === 'A' || pick === 'B' ? pick : null;
}

function revealVoteChips(room: InternalRoom, votes: Record<string, VotePick>) {
  for (const obj of room.objects) {
    if (obj.kind !== 'votechip' || !obj.voteOwnerId) continue;
    const choice = chipSideOf(votes[obj.voteOwnerId]);
    obj.chipSide = choice;
    obj.faceUp = Boolean(choice);
    if (choice) {
      const side = choice === 'A' ? SIDE_A_HOME : SIDE_B_HOME;
      const owner = findPlayer(room, obj.voteOwnerId);
      const offset = ((owner?.seat ?? 0) - 1.5) * 0.06;
      obj.position = { x: side.x + offset, y: CARD_Y + 0.03, z: side.z };
    }
  }
}

export function startGame(room: InternalRoom, playerId: string): string | null {
  if (playerId !== room.hostId) return '방장만 시작할 수 있습니다.';
  if (room.phase !== 'lobby') return '이미 시작했습니다.';
  const humans = room.players.filter((p) => p.connected);
  if (humans.length < (room.solo ? 1 : 2)) return room.solo ? '연습 상대를 준비하지 못했습니다.' : '최소 2명이 필요합니다.';
  if (!room.solo && !room.players.every((p) => p.ready || p.practice)) return '전원이 준비해야 합니다.';
  if (room.selectedPacks.length === 0) return '카드팩을 하나 이상 중앙에 놓아 주세요.';
  if (!adultReady(room)) return '19금 팩은 성인 확인과 전원 동의가 필요합니다.';
  const pool = questionsForPacks(room.selectedPacks).filter((q) => isEligible(room, q) && !room.usedCards.has(q.id));
  if (!pool.length) return '고른 팩의 카드를 모두 썼습니다. 다른 팩을 골라 주세요.';
  room.deck = shuffle(pool.map((q) => q.id));
  room.discard = [];
  room.round = 0;
  room.phase = 'shuffle';
  room.phaseEndsAt = Date.now() + 2200;
  room.unanimousTries = 0;
  for (const obj of room.objects) {
    if (obj.kind === 'pack') {
      obj.position = { ...obj.home };
      obj.ownerId = null;
      obj.locked = true;
    }
  }
  spawnPlayCards(room);
  systemChat(room, '카드팩을 섞습니다.');
  return null;
}

export function finishShuffle(room: InternalRoom) {
  if (room.phase !== 'shuffle') return;
  beginDraw(room);
}

/** 남은 카드가 없으면 같은 카드를 다시 쓰지 않고 대기실로 돌아가 다른 팩을 고르게 한다. */
function returnToLobby(room: InternalRoom) {
  room.phase = 'lobby';
  room.phaseEndsAt = null;
  room.round = 0;
  room.deck = [];
  room.discard = [];
  room.currentCard = null;
  room.reveal = null;
  room.finalReveal = null;
  room.condition = null;
  room.twistShown = false;
  room.objects = room.objects.filter((o) => o.kind !== 'card' && o.kind !== 'votechip');
  for (const obj of room.objects) if (obj.kind === 'pack') obj.locked = false;
  arrangeSelectedPacks(room);
  for (const p of room.players) {
    p.voted = false;
    p.ready = Boolean(p.practice);
  }
  systemChat(room, '준비한 카드를 모두 썼습니다. 다른 팩을 골라 이어서 할 수 있습니다.');
}

function beginDraw(room: InternalRoom) {
  if (nextCardIndex(room) < 0) {
    returnToLobby(room);
    return;
  }
  room.round += 1;
  room.phase = 'draw';
  room.phaseEndsAt = null;
  room.currentCard = null;
  room.reveal = null;
  room.finalReveal = null;
  room.firstVotes = {};
  room.finalVotes = {};
  room.predictions = {};
  room.debateSpoke = {};
  room.condition = null;
  room.twistShown = false;
  room.unanimousTries = 0;
  for (const p of room.players) p.voted = false;
  hideVoteChips(room);
  room.drawerSeat = nextClockwiseSeat(room.players, room.round === 1 ? -1 : room.drawerSeat) ?? 0;
  const drawer = room.players.find((p) => p.seat === room.drawerSeat);
  systemChat(room, `${room.round}라운드. ${drawer?.nickname ?? '플레이어'} 님이 카드를 뽑습니다.`);
}

export function drawCard(room: InternalRoom, playerId: string): string | null {
  if (room.phase !== 'draw') return '지금은 카드를 뽑을 수 없습니다.';
  const p = findPlayer(room, playerId);
  if (!p) return '플레이어가 없습니다.';
  if (p.seat !== room.drawerSeat && playerId !== room.hostId) return '이번 라운드 뽑기 차례가 아닙니다.';
  if (room.currentCard) return '이미 카드가 나와 있습니다.';
  const index = nextCardIndex(room);
  if (index < 0) {
    returnToLobby(room);
    return null;
  }
  const [cardId] = room.deck.splice(index, 1);
  const q = questionById(cardId);
  if (!q) return '카드 정보를 찾지 못했습니다.';
  room.usedCards.add(cardId);
  const objectId = `question-${room.round}`;
  room.objects = room.objects.filter((o) => o.id !== objectId);
  room.objects.push({
    id: objectId,
    kind: 'card',
    cardId,
    packId: q.packId,
    position: { ...CENTER, y: CARD_Y + 0.04 },
    rotation: yawQuat(0, false),
    faceUp: false,
    ownerId: null,
    locked: true,
    home: { ...CENTER },
  });
  room.currentCard = {
    objectId,
    cardId,
    packId: q.packId,
    revealed: false,
    question: q,
  };
  systemChat(room, '카드를 중앙에 놓았습니다. 뒤집으면 질문이 공개됩니다.');
  return null;
}

function beginAfterReveal(room: InternalRoom) {
  spawnVoteChips(room);
  if (room.mode === 'predict') {
    room.phase = 'predict';
    room.phaseEndsAt = Date.now() + room.voteTimeLimit * 1000;
    for (const p of room.players) p.voted = false;
    systemChat(room, '친구 예측: 다음 자리 친구가 고를 쪽을 비밀로 고르세요.');
    return;
  }
  beginVote(room);
}

function beginVote(room: InternalRoom) {
  room.phase = 'vote';
  room.phaseEndsAt = Date.now() + room.voteTimeLimit * 1000;
  for (const p of room.players) p.voted = false;
  hideVoteChips(room);
  systemChat(room, '질문이 공개되었습니다. 비밀 투표를 진행합니다. 투표 칩은 선택이 공개되기 전에 내용을 보여 주지 않습니다.');
}

export function revealCurrentCard(room: InternalRoom) {
  if (!room.currentCard || room.currentCard.revealed) return;
  const q = room.currentCard.question || questionById(room.currentCard.cardId);
  if (!q) return;
  const pack = PACK_BY_ID[q.packId];
  room.currentCard.revealed = true;
  room.currentCard.title = q.title;
  room.currentCard.optionA = q.optionA;
  room.currentCard.optionB = q.optionB;
  // 반전 카드는 첫 투표에 질문과 두 선택지만 보여 준다. 조건 추가 모드에서도 반전이 조건을 대신한다.
  room.condition = q.twist ? null : room.mode === 'condition' ? pickCondition(q.extra) : q.extra || null;
  room.currentCard.extra = room.condition || undefined;
  room.currentCard.difficulty = q.difficulty;
  room.currentCard.packName = pack?.name;
  room.currentCard.index = Number(q.id.match(/\d+$/)?.[0] || 0);
  const obj = room.objects.find((o) => o.id === room.currentCard?.objectId);
  if (obj) {
    obj.faceUp = true;
    obj.rotation = yawQuat(0, true);
    obj.locked = true;
    obj.position = { ...CENTER, y: CARD_Y + 0.04 };
  }
  if (room.mode === 'condition' && room.condition) {
    systemChat(room, `추가 조건: ${room.condition}`);
  }
  beginAfterReveal(room);
}

function nextPredictTarget(room: InternalRoom, playerId: string) {
  const connected = room.players.filter((p) => p.connected).sort((a, b) => a.seat - b.seat);
  const idx = connected.findIndex((p) => p.id === playerId);
  if (idx < 0 || connected.length < 2) return connected[0];
  return connected[(idx + 1) % connected.length];
}

export function castPredict(room: InternalRoom, playerId: string, choice: VoteChoice): string | null {
  const p = findPlayer(room, playerId);
  if (!p) return '플레이어가 없습니다.';
  if (choice !== 'A' && choice !== 'B') return '잘못된 선택입니다.';
  if (room.phase !== 'predict') return '지금은 예측 시간이 아닙니다.';
  room.predictions[playerId] = choice;
  p.voted = true;
  if (room.players.filter((x) => x.connected).every((x) => x.voted)) beginVote(room);
  return null;
}

export function castVote(room: InternalRoom, playerId: string, choice: VotePick, final = false): string | null {
  const p = findPlayer(room, playerId);
  if (!p) return '플레이어가 없습니다.';
  if (choice !== 'A' && choice !== 'B' && choice !== 'pass') return '잘못된 선택입니다.';
  if (!final) {
    if (room.phase !== 'vote') return '지금은 비밀 투표 시간이 아닙니다.';
    room.firstVotes[playerId] = choice;
    p.voted = true;
    const chip = room.objects.find((o) => o.kind === 'votechip' && o.voteOwnerId === playerId);
    if (chip && dist2(chip.position, BALLOT_HOME) < 0.22 * 0.22) {
      chip.chipSide = chipSideOf(choice);
      chip.faceUp = false;
    }
    if (room.players.filter((x) => x.connected).every((x) => x.voted)) beginReveal(room);
    return null;
  }
  if (room.phase !== 'final_vote') return '지금은 최종 투표 시간이 아닙니다.';
  room.finalVotes[playerId] = choice;
  p.voted = true;
  if (room.players.filter((x) => x.connected).every((x) => x.voted)) finishFinal(room);
  return null;
}

function beginReveal(room: InternalRoom) {
  room.phase = 'reveal';
  room.phaseEndsAt = Date.now() + 3500;
  systemChat(room, '곧 투표를 공개합니다.');
}

function predictionReveal(room: InternalRoom, votes: Record<string, VotePick>) {
  if (room.mode !== 'predict') return undefined;
  return room.players.filter((p) => p.connected).map((p) => {
    const target = nextPredictTarget(room, p.id);
    const guess = room.predictions[p.id] || 'A';
    const actual = target ? chipSideOf(votes[target.id]) : null;
    return {
      playerId: p.id,
      nickname: p.nickname,
      targetId: target?.id || '',
      targetName: target?.nickname || '친구',
      guess,
      actual,
      correct: Boolean(actual && guess === actual),
    };
  });
}

export function finishReveal(room: InternalRoom) {
  if (room.phase !== 'reveal') return;
  const connected = room.players.filter((p) => p.connected);
  const votes = connected
    .filter((p) => room.firstVotes[p.id])
    .map((p) => ({ playerId: p.id, nickname: p.nickname, color: p.color, choice: room.firstVotes[p.id] }));
  const counts = { A: votes.filter((v) => v.choice === 'A').length, B: votes.filter((v) => v.choice === 'B').length };
  const unanimous = isUnanimous(counts);
  const minority: VoteChoice | null = !counts.A || !counts.B ? null : counts.A === counts.B ? null : counts.A < counts.B ? 'A' : 'B';
  room.reveal = { votes, counts, unanimous, minority, predictions: predictionReveal(room, room.firstVotes) };
  room.phase = 'discuss';
  room.phaseEndsAt = Date.now() + room.discussTimeLimit * 1000;
  room.debateSpoke = {};
  for (const p of room.players) p.voted = false;
  revealVoteChips(room, room.firstVotes);
  const extra = room.mode === 'persuade' ? ' · 서로를 설득해 보세요' : room.mode === 'forced' ? ' · 모두 변론해야 합니다' : '';
  systemChat(room, `공개: A ${counts.A} · B ${counts.B}${unanimous ? ' · 만장일치' : ''}${extra}`);
  const twist = room.currentCard?.question?.twist;
  if (twist) {
    room.twistShown = true;
    systemChat(room, `반전: ${twist} 이야기한 뒤 다시 투표합니다.`);
  }
}

function debateComplete(room: InternalRoom) {
  if (room.mode !== 'forced') return true;
  return room.players.filter((p) => p.connected).every((p) => room.debateSpoke[p.id] || p.practice || room.firstVotes[p.id] === 'pass');
}

export function endDiscuss(room: InternalRoom, playerId: string): string | null {
  if (room.phase !== 'discuss') return '토론 중이 아닙니다.';
  if (playerId !== room.hostId) return '방장만 토론을 끝낼 수 있습니다.';
  if (!debateComplete(room)) return '강제 변론 모드에서는 모두가 한 마디 이상 말해야 합니다.';
  beginFinal(room);
  return null;
}

function beginFinal(room: InternalRoom) {
  room.phase = 'final_vote';
  room.phaseEndsAt = Date.now() + room.voteTimeLimit * 1000;
  for (const p of room.players) p.voted = false;
  hideVoteChips(room);
  if (room.twistShown) systemChat(room, '재투표를 진행합니다. 반전을 보고 마음이 바뀌어도 됩니다.');
  else systemChat(room, room.mode === 'persuade' ? '최종 투표입니다. 설득되어 마음이 바뀌어도 됩니다.' : '최종 투표를 진행합니다. 처음과 달라져도 됩니다.');
}

/** 패스는 표로 세지 않는다. 혼자만 고른 경우는 만장일치로 보지 않는다. */
function isUnanimous(counts: { A: number; B: number }) {
  return counts.A + counts.B > 1 && (counts.A === 0 || counts.B === 0);
}

function winnerOf(mode: GameMode, counts: { A: number; B: number }): VoteChoice | 'tie' | null {
  if (mode !== 'minority' && mode !== 'majority') return null;
  if (counts.A === counts.B) return 'tie';
  if (mode === 'majority') return counts.A > counts.B ? 'A' : 'B';
  if (counts.A === 0 || counts.B === 0) return null;
  return counts.A < counts.B ? 'A' : 'B';
}

export function finishFinal(room: InternalRoom) {
  if (room.phase !== 'final_vote' && room.phase !== 'discuss') return;
  const connected = room.players.filter((p) => p.connected);
  const votes = connected.map((p) => {
    const first = room.firstVotes[p.id] || 'A';
    const fin = room.finalVotes[p.id] || first;
    return { playerId: p.id, nickname: p.nickname, color: p.color, first, final: fin, changed: first !== fin && first !== 'pass' && fin !== 'pass' };
  });
  const counts = { A: votes.filter((v) => v.final === 'A').length, B: votes.filter((v) => v.final === 'B').length };
  const unanimous = isUnanimous(counts);
  if (room.mode === 'unanimous' && !unanimous && room.unanimousTries < 2) {
    room.unanimousTries += 1;
    room.phase = 'discuss';
    room.phaseEndsAt = Date.now() + room.discussTimeLimit * 1000;
    room.debateSpoke = {};
    for (const p of room.players) p.voted = false;
    revealVoteChips(room, Object.fromEntries(votes.map((v) => [v.playerId, v.final])));
    systemChat(room, `아직 만장일치가 아닙니다. 다시 토론합니다. (${room.unanimousTries}/2)`);
    return;
  }
  const winner = winnerOf(room.mode, counts);
  let modeNote = '';
  if (room.mode === 'minority') {
    modeNote = winner === 'tie' ? '소수결 · 동점' : winner ? `소수결 승자 ${winner}` : '소수결 · 모두 같은 쪽이라 소수 의견이 없습니다';
  }
  if (room.mode === 'majority') modeNote = winner === 'tie' ? '다수결 · 동점' : `다수결 승자 ${winner}`;
  if (room.mode === 'persuade') modeNote = `설득으로 마음이 바뀐 사람 ${votes.filter((v) => v.changed).length}명`;
  if (room.mode === 'unanimous') modeNote = unanimous ? '만장일치 성공' : '만장일치에 이르지 못했습니다';
  if (room.mode === 'predict' && room.reveal?.predictions) {
    const hit = room.reveal.predictions.filter((p) => p.correct).length;
    modeNote = `친구 예측 적중 ${hit}/${room.reveal.predictions.length}`;
  }
  const condition = room.condition || (room.twistShown ? room.currentCard?.question?.twist : null);
  if (room.mode === 'condition' && condition) modeNote = `조건: ${condition}`;
  if (room.mode === 'forced') modeNote = '강제 변론 라운드가 끝났습니다.';
  room.finalReveal = { votes, counts, changedCount: votes.filter((v) => v.changed).length, winner, modeNote };
  room.phase = 'round_end';
  room.phaseEndsAt = null;
  revealVoteChips(room, Object.fromEntries(votes.map((v) => [v.playerId, v.final])));
  systemChat(room, `최종: A ${counts.A} · B ${counts.B} · 의견 변경 ${room.finalReveal.changedCount}명${modeNote ? ` · ${modeNote}` : ''}`);
}

export function nextRound(room: InternalRoom, playerId: string): string | null {
  if (room.phase !== 'round_end') return '아직 라운드가 끝나지 않았습니다.';
  if (playerId !== room.hostId) return '방장만 다음 라운드를 시작할 수 있습니다.';
  if (room.currentCard) {
    room.discard.push(room.currentCard.cardId);
    const obj = room.objects.find((o) => o.id === room.currentCard?.objectId);
    if (obj) {
      obj.used = true;
      obj.locked = true;
      obj.position = { ...DISCARD_HOME, y: CARD_Y + 0.01 * room.discard.length };
    }
  }
  beginDraw(room);
  return null;
}

export function tidyObjects(room: InternalRoom) {
  for (const obj of room.objects) {
    if (obj.ownerId) continue;
    if (obj.kind === 'pack' && obj.selected) continue;
    if (obj.kind === 'card' && room.currentCard && obj.id === room.currentCard.objectId) continue;
    if (obj.used) continue;
    obj.position = { ...obj.home };
    obj.rotation = obj.kind === 'card' ? yawQuat(0, obj.faceUp) : { ...IDENTITY_QUAT };
    obj.linvel = { x: 0, y: 0, z: 0 };
    obj.angvel = { x: 0, y: 0, z: 0 };
    obj.simBy = null;
  }
}

export function shuffleLooseCards(room: InternalRoom, playerId: string) {
  const loose = room.objects.filter((o) => o.kind === 'card' && !o.locked && !o.used && o.id !== room.currentCard?.objectId);
  loose.forEach((card) => {
    card.position = clampToTable(vec3((Math.random() - 0.5) * 0.9, CARD_Y + 0.08 + Math.random() * 0.06, 0.35 + (Math.random() - 0.5) * 0.3), CARD_Y + 0.1);
    card.rotation = yawQuat((Math.random() - 0.5) * 0.8, Math.random() > 0.5 ? card.faceUp : !card.faceUp);
    card.faceUp = card.rotation && Math.random() > 0.45 ? card.faceUp : !card.faceUp;
    card.linvel = { x: (Math.random() - 0.5) * 1.4, y: 0.6 + Math.random() * 0.5, z: (Math.random() - 0.5) * 1.4 };
    card.angvel = { x: (Math.random() - 0.5) * 8, y: (Math.random() - 0.5) * 6, z: (Math.random() - 0.5) * 8 };
    card.ownerId = null;
    card.simBy = playerId;
  });
  const p = findPlayer(room, playerId);
  systemChat(room, `${p?.nickname ?? '누군가'} 님이 카드를 섞었습니다.`);
}

export function gatherCards(room: InternalRoom) {
  const loose = room.objects.filter((o) => o.kind === 'card' && !o.locked && !o.used && o.id !== room.currentCard?.objectId);
  loose.forEach((card, i) => {
    card.position = vec3(-0.2 + (i % 3) * 0.02, CARD_Y + 0.02 + 0.014 * i, 0.4);
    card.linvel = { x: 0, y: 0, z: 0 };
    card.angvel = { x: 0, y: 0, z: 0 };
    card.ownerId = null;
    card.simBy = null;
  });
}

export function rollDice(room: InternalRoom, playerId: string, value?: number): string | null {
  const dice = room.objects.find((o) => o.kind === 'dice');
  if (!dice) return '주사위가 없습니다.';
  if (dice.ownerId && dice.ownerId !== playerId) return '다른 플레이어가 주사위를 들고 있습니다.';
  const face = value && value >= 1 && value <= 6 ? Math.floor(value) : 1 + Math.floor(Math.random() * 6);
  dice.diceValue = face;
  dice.position = { ...dice.position, y: CARD_Y + 0.12 };
  dice.linvel = { x: (Math.random() - 0.5) * 1.2, y: 1.4, z: (Math.random() - 0.5) * 1.2 };
  dice.angvel = { x: 8 + Math.random() * 6, y: 6 + Math.random() * 6, z: 7 + Math.random() * 5 };
  dice.simBy = playerId;
  const p = findPlayer(room, playerId);
  room.dice = { value: face, playerId, nickname: p?.nickname || '누군가', at: Date.now() };
  systemChat(room, `${p?.nickname ?? '누군가'} 님이 주사위를 굴려 ${face}이(가) 나왔습니다.`);
  return null;
}

export function applyPrank(room: InternalRoom, playerId: string, kind: string): string | null {
  if (!room.pranksEnabled) return '방장이 장난을 꺼 두었습니다.';
  const now = Date.now();
  if ((room.lastReactionAt[playerId] || 0) + 2500 > now) return '잠시 뒤에 다시 할 수 있습니다.';
  room.lastReactionAt[playerId] = now;
  if (kind === 'toss') {
    shuffleLooseCards(room, playerId);
  } else if (kind === 'scatter') {
    for (const obj of room.objects) {
      if (obj.kind !== 'chip') continue;
      obj.position = clampToTable(vec3((Math.random() - 0.5) * 1.1, CARD_Y + 0.08, (Math.random() - 0.5) * 1.1), CARD_Y + 0.08);
      obj.linvel = { x: (Math.random() - 0.5) * 1.6, y: 0.8, z: (Math.random() - 0.5) * 1.6 };
      obj.angvel = { x: Math.random() * 6, y: Math.random() * 4, z: Math.random() * 6 };
      obj.simBy = playerId;
    }
  }
  const p = findPlayer(room, playerId);
  systemChat(room, `${p?.nickname ?? '누군가'} 님이 장난을 쳤습니다.`);
  return null;
}

export function noteReaction(room: InternalRoom, playerId: string, prank: boolean): string | null {
  const now = Date.now();
  const wait = prank ? 2500 : 1200;
  if ((room.lastReactionAt[playerId] || 0) + wait > now) return '잠시 뒤에 다시 할 수 있습니다.';
  if (prank && !room.pranksEnabled) return '방장이 장난을 꺼 두었습니다.';
  room.lastReactionAt[playerId] = now;
  return null;
}

export function tickRoom(room: InternalRoom, now = Date.now()) {
  for (const obj of room.objects) {
    if (obj.ownerId) continue;
    if (obj.kind === 'card' && room.currentCard && obj.id === room.currentCard.objectId) continue;
    if (obj.used || obj.kind === 'pack' || obj.kind === 'deck' || obj.kind === 'discard' || obj.kind === 'prop') continue;
    returnIfOffTable(obj);
  }
  if (!room.phaseEndsAt || now < room.phaseEndsAt) return false;
  if (room.phase === 'shuffle') {
    finishShuffle(room);
    return true;
  }
  if (room.phase === 'predict') {
    for (const p of room.players.filter((x) => x.connected && !room.predictions[x.id])) {
      room.predictions[p.id] = Math.random() > 0.5 ? 'A' : 'B';
      p.voted = true;
    }
    beginVote(room);
    return true;
  }
  if (room.phase === 'vote') {
    for (const p of room.players.filter((x) => x.connected && !room.firstVotes[x.id])) {
      room.firstVotes[p.id] = Math.random() > 0.5 ? 'A' : 'B';
      p.voted = true;
    }
    beginReveal(room);
    return true;
  }
  if (room.phase === 'reveal') {
    finishReveal(room);
    return true;
  }
  if (room.phase === 'discuss') {
    if (room.mode === 'forced') {
      for (const p of room.players.filter((x) => x.connected && !room.debateSpoke[x.id] && room.firstVotes[x.id] !== 'pass')) {
        addChat(room, p.id, '시간 안에 짧게 입장을 말합니다.');
      }
    }
    beginFinal(room);
    return true;
  }
  if (room.phase === 'final_vote') {
    for (const p of room.players.filter((x) => x.connected && !room.finalVotes[x.id])) {
      room.finalVotes[p.id] = room.firstVotes[p.id] || 'A';
      p.voted = true;
    }
    finishFinal(room);
    return true;
  }
  return false;
}

export function botAct(room: InternalRoom) {
  const bots = room.players.filter((p) => p.practice && p.connected);
  if (!bots.length) return false;
  let changed = false;
  if (room.phase === 'lobby') {
    for (const b of bots) {
      if (!b.ready) {
        b.ready = true;
        changed = true;
      }
    }
  }
  if (room.phase === 'draw' && !room.currentCard) {
    const drawer = room.players.find((p) => p.seat === room.drawerSeat);
    if (drawer?.practice) {
      drawCard(room, drawer.id);
      if (room.currentCard) revealCurrentCard(room);
      changed = true;
    }
  }
  if (room.phase === 'predict') {
    for (const b of bots) {
      if (!room.predictions[b.id]) {
        castPredict(room, b.id, Math.random() > 0.5 ? 'A' : 'B');
        changed = true;
      }
    }
  }
  if (room.phase === 'vote') {
    for (const b of bots) {
      if (!room.firstVotes[b.id]) {
        castVote(room, b.id, Math.random() > 0.5 ? 'A' : 'B');
        changed = true;
      }
    }
  }
  if (room.phase === 'discuss') {
    for (const b of bots) {
      if (!room.chat.some((c) => c.playerId === b.id && c.at > Date.now() - 20000)) {
        addChat(room, b.id, Math.random() > 0.5 ? '나는 이쪽이 더 끌려.' : '조건이 바뀌면 선택이 달라질 것 같아.');
        changed = true;
      }
    }
  }
  if (room.phase === 'final_vote') {
    for (const b of bots) {
      if (!room.finalVotes[b.id]) {
        const first = room.firstVotes[b.id] || 'A';
        const flip = Math.random() > 0.75;
        castVote(room, b.id, flip ? (first === 'A' ? 'B' : 'A') : first, true);
        changed = true;
      }
    }
  }
  return changed;
}

export function makePlayer(opts: {
  id: string;
  nickname: string;
  color: string;
  avatar: AvatarLook | number;
  seat?: number;
  practice?: boolean;
}): InternalPlayer {
  return {
    id: opts.id,
    nickname: opts.nickname.slice(0, 12) || '손님',
    color: opts.color,
    seat: opts.seat ?? 0,
    ready: Boolean(opts.practice),
    connected: true,
    voted: false,
    avatar: normalizeAvatar(opts.avatar ?? DEFAULT_AVATAR),
    isHost: false,
    practice: opts.practice,
    muted: true,
    speaking: false,
  };
}

export function personalChipHome(room: InternalRoom, seat: number) {
  return personalArea(seat, room.maxPlayers);
}

export { separateCards };
