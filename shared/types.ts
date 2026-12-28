export type PackId =
  | 'mild'
  | 'romance'
  | 'friends'
  | 'money'
  | 'imagination'
  | 'extreme'
  | 'moral'
  | 'adult'
  | 'absurd'
  | 'philosophy'
  | 'table'
  | 'classic'
  | 'random';

export type GamePhase =
  | 'lobby'
  | 'pack_select'
  | 'shuffle'
  | 'draw'
  | 'predict'
  | 'vote'
  | 'reveal'
  | 'discuss'
  | 'final_vote'
  | 'round_end';

export type GameMode =
  | 'normal'
  | 'persuade'
  | 'minority'
  | 'majority'
  | 'predict'
  | 'forced'
  | 'unanimous'
  | 'condition';

export type VoteChoice = 'A' | 'B';

export type VotePick = VoteChoice | 'pass';

export type ObjectKind = 'pack' | 'card' | 'deck' | 'discard' | 'chip' | 'votechip' | 'dice' | 'prop';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface AvatarLook {
  body: number;
  hair: number;
  hat: number;
  accessory: number;
  skin: number;
}

export interface Question {
  id: string;
  packId: Exclude<PackId, 'random'>;
  title: string;
  optionA: string;
  optionB: string;
  extra?: string;
  /** 첫 투표 결과가 공개된 뒤에만 클라이언트로 보낸다. */
  twist?: string;
  adultOnly: boolean;
  difficulty?: 1 | 2 | 3;
}

export interface CardFace {
  packId: PackId;
  title: string;
  optionA: string;
  optionB: string;
}

export interface PackInfo {
  packId: PackId;
  count: number;
  locked: boolean;
  samples: (CardFace & { id: string })[];
}

export interface PackMeta {
  id: PackId;
  name: string;
  shortName: string;
  description: string;
  color: string;
  accent: string;
  heat: string;
  icon: string;
  selectable: boolean;
  adult: boolean;
  comingSoon?: boolean;
}

export interface TableObject {
  id: string;
  kind: ObjectKind;
  packId?: PackId;
  cardId?: string;
  face?: CardFace;
  position: Vec3;
  rotation: Quat;
  faceUp: boolean;
  ownerId: string | null;
  locked: boolean;
  home: Vec3;
  selected?: boolean;
  used?: boolean;
  diceValue?: number | null;
  chipSide?: VoteChoice | null;
  voteOwnerId?: string | null;
  linvel?: Vec3;
  angvel?: Vec3;
  /** Player whose client simulates the current impulse; when empty the host simulates. */
  simBy?: string | null;
}

export interface PlayerPublic {
  id: string;
  nickname: string;
  color: string;
  seat: number;
  ready: boolean;
  connected: boolean;
  voted: boolean;
  avatar: AvatarLook;
  isHost: boolean;
  practice?: boolean;
  muted: boolean;
  speaking: boolean;
}

export interface ChatMessage {
  id: string;
  playerId: string | null;
  nickname: string;
  color: string;
  text: string;
  at: number;
  system?: boolean;
}

export interface PublicCard {
  objectId: string;
  cardId: string;
  packId: PackId;
  revealed: boolean;
  title?: string;
  optionA?: string;
  optionB?: string;
  extra?: string;
  twist?: string;
  difficulty?: number;
  index?: number;
  packName?: string;
}

export interface VoteReveal {
  votes: { playerId: string; nickname: string; color: string; choice: VotePick }[];
  counts: { A: number; B: number };
  unanimous: boolean;
  minority: VoteChoice | null;
  predictions?: {
    playerId: string;
    nickname: string;
    targetId: string;
    targetName: string;
    guess: VoteChoice;
    actual: VoteChoice | null;
    correct: boolean;
  }[];
}

export interface FinalReveal {
  votes: {
    playerId: string;
    nickname: string;
    color: string;
    first: VotePick;
    final: VotePick;
    changed: boolean;
  }[];
  counts: { A: number; B: number };
  changedCount: number;
  winner?: VoteChoice | 'tie' | null;
  modeNote?: string;
}

export interface DiceResult {
  value: number;
  playerId: string;
  nickname: string;
  at: number;
}

export interface RoomPublic {
  id: string;
  name: string;
  code: string;
  hostId: string;
  maxPlayers: number;
  visibility: 'public' | 'private';
  hasPassword: boolean;
  phase: GamePhase;
  round: number;
  selectedPacks: PackId[];
  adultConfirmed: Record<string, boolean>;
  adultConsent: Record<string, boolean>;
  players: PlayerPublic[];
  objects: TableObject[];
  currentCard: PublicCard | null;
  voteTimeLimit: number;
  discussTimeLimit: number;
  phaseEndsAt: number | null;
  reveal: VoteReveal | null;
  finalReveal: FinalReveal | null;
  drawerSeat: number;
  chat: ChatMessage[];
  deckCount: number;
  discardCount: number;
  mode: GameMode;
  theme: 'cafe';
  solo: boolean;
  voiceEnabled: boolean;
  pranksEnabled: boolean;
  dice: DiceResult | null;
  condition: string | null;
  debateReady: Record<string, boolean>;
  unanimousTries: number;
}

export interface CreateRoomPayload {
  nickname: string;
  name: string;
  maxPlayers: number;
  visibility: 'public' | 'private';
  password?: string;
  voteTimeLimit: number;
  discussTimeLimit: number;
  avatar: AvatarLook | number;
  color: string;
  mode?: GameMode;
  voiceEnabled?: boolean;
  pranksEnabled?: boolean;
}

export interface JoinRoomPayload {
  nickname: string;
  code: string;
  password?: string;
  avatar: AvatarLook | number;
  color: string;
  seat?: number;
}

export interface CursorState {
  playerId: string;
  x: number;
  y: number;
  z: number;
}

export interface ReactionEvent {
  id: string;
  playerId: string;
  kind: string;
  prank: boolean;
  targetId?: string | null;
  at: number;
}

export const SEAT_COLORS = ['#5b8def', '#e07a5f', '#81b29a', '#f2cc8f'] as const;

export const PHASE_LABEL: Record<GamePhase, string> = {
  lobby: '대기실',
  pack_select: '카드팩 선택',
  shuffle: '섞는 중',
  draw: '카드 뽑기',
  predict: '친구 예측',
  vote: '비밀 투표',
  reveal: '동시 공개',
  discuss: '자유 토론',
  final_vote: '최종 투표',
  round_end: '라운드 종료',
};

export const MODE_LABEL: Record<GameMode, string> = {
  normal: '일반',
  persuade: '설득',
  minority: '소수결',
  majority: '다수결',
  predict: '친구 예측',
  forced: '강제 변론',
  unanimous: '만장일치',
  condition: '조건 추가',
};

export const MODE_HELP: Record<GameMode, string> = {
  normal: '비밀 투표 후 공개하고, 토론한 다음 최종 투표를 합니다.',
  persuade: '첫 투표 뒤 서로를 설득하고, 최종 투표에서 마음이 바뀌었는지 봅니다.',
  minority: '최종 투표에서 더 적은 표를 받은 쪽이 이깁니다.',
  majority: '최종 투표에서 더 많은 표를 받은 쪽이 이깁니다.',
  predict: '투표 전에 다음 자리 친구가 고를 쪽을 맞힙니다.',
  forced: '토론 중에 모두가 한 마디 이상 변론해야 합니다.',
  unanimous: '최종 투표가 갈리면 다시 토론합니다. 모두 같아질 때까지 이어집니다.',
  condition: '질문에 추가 조건이 붙습니다. 반전이 있는 카드는 첫 투표 공개 뒤 반전이 추가 조건이 됩니다.',
};

export const REACTIONS = [
  { id: 'like', label: '좋아요', emoji: '👍', prank: false },
  { id: 'laugh', label: '웃음', emoji: '😂', prank: false },
  { id: 'wow', label: '놀람', emoji: '😮', prank: false },
  { id: 'heart', label: '하트', emoji: '❤️', prank: false },
  { id: 'clap', label: '박수', emoji: '👏', prank: false },
  { id: 'shake', label: '테이블 흔들기', emoji: '🫨', prank: true },
  { id: 'toss', label: '카드 날리기', emoji: '🃏', prank: true },
  { id: 'scatter', label: '칩 흩뿌리기', emoji: '🪙', prank: true },
] as const;

export const DEFAULT_AVATAR: AvatarLook = { body: 0, hair: 0, hat: 0, accessory: 0, skin: 0 };

export const HAIR_COLORS = ['#2b2118', '#5a3824', '#c4a574', '#1b1d27', '#8b3a3a'];
export const SKIN_COLORS = ['#f3d7c4', '#e2b896', '#c68642', '#8d5524'];
export const HAT_LABELS = ['없음', '캡', '비니', '리본'];
export const ACCESSORY_LABELS = ['없음', '안경', '목도리', '귀걸이'];
export const BODY_LABELS = ['기본', '후드', '셔츠', '니트'];

export function normalizeAvatar(input: AvatarLook | number | undefined | null): AvatarLook {
  if (typeof input === 'number') {
    return { body: Math.abs(input) % 4, hair: Math.abs(input) % 5, hat: 0, accessory: 0, skin: Math.abs(input) % 4 };
  }
  if (!input || typeof input !== 'object') return { ...DEFAULT_AVATAR };
  return {
    body: clampIndex(input.body, 4),
    hair: clampIndex(input.hair, 5),
    hat: clampIndex(input.hat, 4),
    accessory: clampIndex(input.accessory, 4),
    skin: clampIndex(input.skin, 4),
  };
}

function clampIndex(value: number, max: number) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(max - 1, Math.floor(n)));
}

export function isGameMode(value: unknown): value is GameMode {
  return typeof value === 'string' && value in MODE_LABEL;
}
