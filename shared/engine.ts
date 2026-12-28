import { PACK_BY_ID, SELECTABLE_PACK_IDS } from './packs';
import { questionsForPacks, questionById } from './questions';
import {
  CARD_Y,
  CENTER,
  DECK_HOME,
  DISCARD_HOME,
  IDENTITY_QUAT,
  PACK_SELECT_RADIUS,
  clampToTable,
  dist2,
  packHomeById,
  personalArea,
  vec3,
  yawQuat,
} from './layout';
import { PACKS } from './packs';
import type {
  ChatMessage,
  FinalReveal,
  GamePhase,
  PackId,
  PlayerPublic,
  PublicCard,
  Question,
  RoomPublic,
  TableObject,
  VoteChoice,
  VoteReveal,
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
  firstVotes: Record<string, VoteChoice>;
  finalVotes: Record<string, VoteChoice>;
  mode: 'normal';
  theme: 'cafe';
  solo: boolean;
  nextId: number;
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
    position: { x: -0.62, y: CARD_Y + 0.04, z: 0.38 },
    rotation: { ...IDENTITY_QUAT },
    faceUp: true,
    ownerId: null,
    locked: true,
    home: { x: -0.62, y: CARD_Y + 0.04, z: 0.38 },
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
      position: { x: -0.78 + (i % 3) * 0.08, y: CARD_Y + 0.01 * Math.floor(i / 3), z: -0.28 },
      rotation: { ...IDENTITY_QUAT },
      faceUp: true,
      ownerId: null,
      locked: true,
      home: { x: -0.78 + (i % 3) * 0.08, y: CARD_Y + 0.01 * Math.floor(i / 3), z: -0.28 },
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
}): InternalRoom {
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
    firstVotes: {},
    finalVotes: {},
    mode: 'normal',
    theme: 'cafe',
    solo: Boolean(opts.solo),
    nextId: 1,
  };
  systemChat(room, `${opts.host.nickname} 님이 방을 만들었습니다.`);
  return room;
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
      avatar: p.avatar,
      isHost: p.id === room.hostId,
      practice: p.practice,
    })),
    objects: room.objects.map((o) => ({ ...o, position: { ...o.position }, rotation: { ...o.rotation }, home: { ...o.home } })),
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
    mode: 'normal',
    theme: 'cafe',
    solo: room.solo,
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
}

export function grabObject(room: InternalRoom, playerId: string, objectId: string): string | null {
  const obj = room.objects.find((o) => o.id === objectId);
  if (!obj) return '물건이 없습니다.';
  if (obj.locked) return '이 물건은 지금은 옮길 수 없습니다.';
  if (obj.ownerId && obj.ownerId !== playerId) return '다른 플레이어가 잡고 있습니다.';
  if (room.currentCard && obj.id === room.currentCard.objectId && room.phase !== 'draw') {
    return '진행 중인 질문 카드는 보호됩니다.';
  }
  obj.ownerId = playerId;
  return null;
}

export function moveObject(room: InternalRoom, playerId: string, objectId: string, position: { x: number; y: number; z: number }, rotation?: TableObject['rotation']) {
  const obj = room.objects.find((o) => o.id === objectId);
  if (!obj || obj.ownerId !== playerId) return;
  obj.position = clampToTable(position, Math.max(CARD_Y, position.y));
  if (rotation) obj.rotation = rotation;
}

export function releaseObject(room: InternalRoom, playerId: string, objectId: string, position?: { x: number; y: number; z: number }) {
  const obj = room.objects.find((o) => o.id === objectId);
  if (!obj || obj.ownerId !== playerId) return;
  if (position) obj.position = clampToTable(position, CARD_Y);
  obj.ownerId = null;
  if (obj.kind === 'pack' && obj.packId) {
    const selected = dist2(obj.position, CENTER) <= PACK_SELECT_RADIUS * PACK_SELECT_RADIUS;
    setPackSelected(room, obj.packId, selected, playerId);
  }
  if (Math.hypot(obj.position.x, obj.position.z) > 1.5) {
    obj.position = { ...obj.home };
  }
  if (obj.kind === 'card') separateCards(room, obj.id);
}

function separateCards(room: InternalRoom, movedId: string) {
  const moved = room.objects.find((o) => o.id === movedId);
  if (!moved) return;
  for (const other of room.objects) {
    if (other.id === movedId || other.kind !== 'card' || other.locked) continue;
    const dx = moved.position.x - other.position.x;
    const dz = moved.position.z - other.position.z;
    const dist = Math.hypot(dx, dz);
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
  if (room.currentCard && obj.id === room.currentCard.objectId && obj.faceUp && !room.currentCard.revealed) {
    revealCurrentCard(room);
  }
  return null;
}

export function rotateObject(room: InternalRoom, playerId: string, objectId: string, delta: number) {
  const obj = room.objects.find((o) => o.id === objectId);
  if (!obj || obj.locked) return;
  if (obj.ownerId && obj.ownerId !== playerId) return;
  const yaw = Math.atan2(2 * (obj.rotation.w * obj.rotation.y + obj.rotation.x * obj.rotation.z), 1 - 2 * (obj.rotation.y ** 2 + obj.rotation.z ** 2));
  obj.rotation = yawQuat(yaw + delta, obj.faceUp);
}

function realSelected(room: InternalRoom): PackId[] {
  return room.selectedPacks.filter((id) => id !== 'random' && SELECTABLE_PACK_IDS.includes(id));
}

export function setPackSelected(room: InternalRoom, packId: PackId, selected: boolean, playerId: string): string | null {
  if (room.phase !== 'lobby' && room.phase !== 'pack_select') return '지금은 카드팩을 고를 수 없습니다.';
  const pack = PACK_BY_ID[packId];
  if (!pack?.selectable) return '선택할 수 없는 팩입니다.';
  if (pack.adult && selected) {
    if (!room.adultConfirmed[playerId]) return '19금 팩은 성인 확인이 필요합니다.';
  }
  const obj = room.objects.find((o) => o.packId === packId);
  if (selected) {
    if (!room.selectedPacks.includes(packId)) room.selectedPacks.push(packId);
    if (obj) {
      obj.selected = true;
      const i = room.selectedPacks.indexOf(packId);
      obj.position = vec3((i - 1) * 0.16, CARD_Y + 0.05, 0.02);
    }
  } else {
    room.selectedPacks = room.selectedPacks.filter((id) => id !== packId);
    if (obj) {
      obj.selected = false;
      obj.position = { ...obj.home };
    }
  }
  if (packId === 'adult' && selected) {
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
}

export function adultReady(room: InternalRoom): boolean {
  if (!room.selectedPacks.includes('adult')) return true;
  return room.players.filter((p) => !p.practice).every((p) => room.adultConfirmed[p.id] && room.adultConsent[p.id]);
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
  room.objects = room.objects.filter((o) => o.kind !== 'card');
  const extras = room.deck.slice(0, 6);
  extras.forEach((cardId, i) => {
    room.objects.push({
      id: `table-card-${i}`,
      kind: 'card',
      cardId,
      packId: questionById(cardId)?.packId,
      position: vec3(-0.35 + i * 0.12, CARD_Y + 0.01 * i, 0.42),
      rotation: yawQuat(0, false),
      faceUp: false,
      ownerId: null,
      locked: false,
      home: vec3(-0.35 + i * 0.12, CARD_Y, 0.42),
    });
  });
}

export function startGame(room: InternalRoom, playerId: string): string | null {
  if (playerId !== room.hostId) return '방장만 시작할 수 있습니다.';
  if (room.phase !== 'lobby') return '이미 시작했습니다.';
  const humans = room.players.filter((p) => p.connected);
  if (humans.length < (room.solo ? 1 : 2)) return room.solo ? '연습 상대를 준비하지 못했습니다.' : '최소 2명이 필요합니다.';
  if (!room.solo && !room.players.every((p) => p.ready || p.practice)) return '전원이 준비해야 합니다.';
  if (realSelected(room).length === 0) return '카드팩을 하나 이상 중앙에 놓아 주세요.';
  if (!adultReady(room)) return '19금 팩은 성인 확인과 전원 동의가 필요합니다.';
  const pool = questionsForPacks(room.selectedPacks);
  room.deck = shuffle(pool.map((q) => q.id));
  room.discard = [];
  room.round = 0;
  room.phase = 'shuffle';
  room.phaseEndsAt = Date.now() + 2200;
  for (const obj of room.objects) {
    if (obj.kind === 'pack') {
      obj.position = { ...obj.home };
      obj.ownerId = null;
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

function connectedSeats(room: InternalRoom): number[] {
  return room.players.filter((p) => p.connected).map((p) => p.seat).sort((a, b) => a - b);
}

function beginDraw(room: InternalRoom) {
  if (room.deck.length === 0) {
    room.deck = shuffle(room.discard);
    room.discard = [];
  }
  room.round += 1;
  room.phase = 'draw';
  room.phaseEndsAt = null;
  room.currentCard = null;
  room.reveal = null;
  room.finalReveal = null;
  room.firstVotes = {};
  room.finalVotes = {};
  for (const p of room.players) p.voted = false;
  const seats = connectedSeats(room);
  room.drawerSeat = seats[(room.round - 1) % seats.length] ?? 0;
  const drawer = room.players.find((p) => p.seat === room.drawerSeat);
  systemChat(room, `${room.round}라운드. ${drawer?.nickname ?? '플레이어'} 님이 카드를 뽑습니다.`);
}

export function drawCard(room: InternalRoom, playerId: string): string | null {
  if (room.phase !== 'draw') return '지금은 카드를 뽑을 수 없습니다.';
  const p = findPlayer(room, playerId);
  if (!p) return '플레이어가 없습니다.';
  if (p.seat !== room.drawerSeat && playerId !== room.hostId) return '이번 라운드 뽑기 차례가 아닙니다.';
  if (room.currentCard) return '이미 카드가 나와 있습니다.';
  const cardId = room.deck.shift();
  if (!cardId) return '남은 카드가 없습니다.';
  const q = questionById(cardId);
  if (!q) return '카드 정보를 찾지 못했습니다.';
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

export function revealCurrentCard(room: InternalRoom) {
  if (!room.currentCard || room.currentCard.revealed) return;
  const q = room.currentCard.question || questionById(room.currentCard.cardId);
  if (!q) return;
  const pack = PACK_BY_ID[q.packId];
  room.currentCard.revealed = true;
  room.currentCard.title = q.title;
  room.currentCard.optionA = q.optionA;
  room.currentCard.optionB = q.optionB;
  room.currentCard.extra = q.extra;
  room.currentCard.difficulty = q.difficulty;
  room.currentCard.packName = pack?.name;
  room.currentCard.index = Number(q.id.split('-')[1] || 0);
  const obj = room.objects.find((o) => o.id === room.currentCard?.objectId);
  if (obj) {
    obj.faceUp = true;
    obj.rotation = yawQuat(0, true);
    obj.locked = true;
  }
  room.phase = 'vote';
  room.phaseEndsAt = Date.now() + room.voteTimeLimit * 1000;
  systemChat(room, '질문이 공개되었습니다. 비밀 투표를 진행합니다.');
}

export function castVote(room: InternalRoom, playerId: string, choice: VoteChoice, final = false): string | null {
  const p = findPlayer(room, playerId);
  if (!p) return '플레이어가 없습니다.';
  if (choice !== 'A' && choice !== 'B') return '잘못된 선택입니다.';
  if (!final) {
    if (room.phase !== 'vote') return '지금은 비밀 투표 시간이 아닙니다.';
    room.firstVotes[playerId] = choice;
    p.voted = true;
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

export function finishReveal(room: InternalRoom) {
  if (room.phase !== 'reveal') return;
  const connected = room.players.filter((p) => p.connected);
  const votes = connected
    .filter((p) => room.firstVotes[p.id])
    .map((p) => ({ playerId: p.id, nickname: p.nickname, color: p.color, choice: room.firstVotes[p.id] }));
  const counts = { A: votes.filter((v) => v.choice === 'A').length, B: votes.filter((v) => v.choice === 'B').length };
  const unanimous = votes.length > 0 && (counts.A === 0 || counts.B === 0);
  const minority: VoteChoice | null = unanimous ? null : counts.A === counts.B ? null : counts.A < counts.B ? 'A' : 'B';
  room.reveal = { votes, counts, unanimous, minority };
  room.phase = 'discuss';
  room.phaseEndsAt = Date.now() + room.discussTimeLimit * 1000;
  for (const p of room.players) p.voted = false;
  systemChat(room, `공개: A ${counts.A} · B ${counts.B}${unanimous ? ' · 만장일치' : ''}`);
}

export function endDiscuss(room: InternalRoom, playerId: string): string | null {
  if (room.phase !== 'discuss') return '토론 중이 아닙니다.';
  if (playerId !== room.hostId) return '방장만 토론을 끝낼 수 있습니다.';
  beginFinal(room);
  return null;
}

function beginFinal(room: InternalRoom) {
  room.phase = 'final_vote';
  room.phaseEndsAt = Date.now() + room.voteTimeLimit * 1000;
  for (const p of room.players) p.voted = false;
  systemChat(room, '최종 투표를 진행합니다. 처음과 달라져도 됩니다.');
}

export function finishFinal(room: InternalRoom) {
  if (room.phase !== 'final_vote' && room.phase !== 'discuss') return;
  const connected = room.players.filter((p) => p.connected);
  const votes = connected.map((p) => {
    const first = room.firstVotes[p.id] || 'A';
    const fin = room.finalVotes[p.id] || first;
    return { playerId: p.id, nickname: p.nickname, color: p.color, first, final: fin, changed: first !== fin };
  });
  const counts = { A: votes.filter((v) => v.final === 'A').length, B: votes.filter((v) => v.final === 'B').length };
  room.finalReveal = { votes, counts, changedCount: votes.filter((v) => v.changed).length };
  room.phase = 'round_end';
  room.phaseEndsAt = null;
  systemChat(room, `최종: A ${counts.A} · B ${counts.B} · 의견 변경 ${room.finalReveal.changedCount}명`);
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
  }
}

export function shuffleLooseCards(room: InternalRoom, playerId: string) {
  const loose = room.objects.filter((o) => o.kind === 'card' && !o.locked && !o.used && o.id !== room.currentCard?.objectId);
  loose.forEach((card, i) => {
    card.position = clampToTable(vec3((Math.random() - 0.5) * 0.9, CARD_Y + 0.02, 0.35 + (Math.random() - 0.5) * 0.3));
    card.rotation = yawQuat((Math.random() - 0.5) * 0.8, card.faceUp);
    card.ownerId = null;
  });
  const p = findPlayer(room, playerId);
  systemChat(room, `${p?.nickname ?? '누군가'} 님이 카드를 섞었습니다.`);
}

export function gatherCards(room: InternalRoom) {
  const loose = room.objects.filter((o) => o.kind === 'card' && !o.locked && !o.used && o.id !== room.currentCard?.objectId);
  loose.forEach((card, i) => {
    card.position = vec3(-0.2 + (i % 3) * 0.02, CARD_Y + 0.012 * i, 0.4);
    card.ownerId = null;
  });
}

export function tickRoom(room: InternalRoom, now = Date.now()) {
  if (!room.phaseEndsAt || now < room.phaseEndsAt) return false;
  if (room.phase === 'shuffle') {
    finishShuffle(room);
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

export function makePlayer(opts: { id: string; nickname: string; color: string; avatar: number; seat?: number; practice?: boolean }): InternalPlayer {
  return {
    id: opts.id,
    nickname: opts.nickname.slice(0, 12) || '손님',
    color: opts.color,
    seat: opts.seat ?? 0,
    ready: Boolean(opts.practice),
    connected: true,
    voted: false,
    avatar: opts.avatar,
    isHost: false,
    practice: opts.practice,
  };
}

export function personalChipHome(room: InternalRoom, seat: number) {
  return personalArea(seat, room.maxPlayers);
}
