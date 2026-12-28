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
  | 'random';

export type GamePhase =
  | 'lobby'
  | 'pack_select'
  | 'shuffle'
  | 'draw'
  | 'vote'
  | 'reveal'
  | 'discuss'
  | 'final_vote'
  | 'round_end';

export type VoteChoice = 'A' | 'B';

export type ObjectKind = 'pack' | 'card' | 'deck' | 'discard' | 'chip' | 'dice' | 'prop';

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

export interface Question {
  id: string;
  packId: Exclude<PackId, 'random'>;
  title: string;
  optionA: string;
  optionB: string;
  extra?: string;
  difficulty: 1 | 2 | 3;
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
  position: Vec3;
  rotation: Quat;
  faceUp: boolean;
  ownerId: string | null;
  locked: boolean;
  home: Vec3;
  selected?: boolean;
  used?: boolean;
}

export interface PlayerPublic {
  id: string;
  nickname: string;
  color: string;
  seat: number;
  ready: boolean;
  connected: boolean;
  voted: boolean;
  avatar: number;
  isHost: boolean;
  practice?: boolean;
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
  difficulty?: number;
  index?: number;
  packName?: string;
}

export interface VoteReveal {
  votes: { playerId: string; nickname: string; color: string; choice: VoteChoice }[];
  counts: { A: number; B: number };
  unanimous: boolean;
  minority: VoteChoice | null;
}

export interface FinalReveal {
  votes: {
    playerId: string;
    nickname: string;
    color: string;
    first: VoteChoice;
    final: VoteChoice;
    changed: boolean;
  }[];
  counts: { A: number; B: number };
  changedCount: number;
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
  mode: 'normal';
  theme: 'cafe';
  solo: boolean;
}

export interface CreateRoomPayload {
  nickname: string;
  name: string;
  maxPlayers: number;
  visibility: 'public' | 'private';
  password?: string;
  voteTimeLimit: number;
  discussTimeLimit: number;
  avatar: number;
  color: string;
}

export interface JoinRoomPayload {
  nickname: string;
  code: string;
  password?: string;
  avatar: number;
  color: string;
  seat?: number;
}

export interface CursorState {
  playerId: string;
  x: number;
  y: number;
  z: number;
}

export const SEAT_COLORS = ['#5b8def', '#e07a5f', '#81b29a', '#f2cc8f'] as const;

export const PHASE_LABEL: Record<GamePhase, string> = {
  lobby: '대기실',
  pack_select: '카드팩 선택',
  shuffle: '섞는 중',
  draw: '카드 뽑기',
  vote: '비밀 투표',
  reveal: '동시 공개',
  discuss: '자유 토론',
  final_vote: '최종 투표',
  round_end: '라운드 종료',
};
