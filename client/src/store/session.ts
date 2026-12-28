import { create } from 'zustand';
import { DEFAULT_AVATAR, SEAT_COLORS, normalizeAvatar, type AvatarLook, type GameMode } from '@pickside/shared';

const PID_KEY = 'pickside.playerId';
const NICK_KEY = 'pickside.nickname';
const ROOM_KEY = 'pickside.roomCode';
const AVATAR_KEY = 'pickside.avatar';
const SFX_KEY = 'pickside.sfxVolume';
const MUSIC_KEY = 'pickside.musicVolume';

function load(key: string, fallback = '') {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function loadAvatar(): AvatarLook {
  try {
    const raw = localStorage.getItem(AVATAR_KEY);
    if (!raw) return { ...DEFAULT_AVATAR };
    return normalizeAvatar(JSON.parse(raw) as AvatarLook);
  } catch {
    return { ...DEFAULT_AVATAR };
  }
}

function loadNum(key: string, fallback: number) {
  const n = Number(load(key, String(fallback)));
  return Number.isFinite(n) ? n : fallback;
}

interface SessionState {
  nickname: string;
  color: string;
  avatar: AvatarLook;
  playerId: string;
  roomCode: string;
  screen: 'menu' | 'create' | 'join' | 'table' | 'character';
  howTo: boolean;
  settings: boolean;
  comingSoon: string | null;
  sfxVolume: number;
  musicVolume: number;
  soloMode: GameMode;
  setNickname: (v: string) => void;
  setColor: (v: string) => void;
  setAvatar: (v: AvatarLook) => void;
  setScreen: (v: SessionState['screen']) => void;
  setPlayer: (playerId: string, roomCode: string) => void;
  clearRoom: () => void;
  setHowTo: (v: boolean) => void;
  setSettings: (v: boolean) => void;
  setComingSoon: (v: string | null) => void;
  setSfxVolume: (v: number) => void;
  setMusicVolume: (v: number) => void;
  setSoloMode: (v: GameMode) => void;
}

export const useSession = create<SessionState>((set) => ({
  nickname: load(NICK_KEY),
  color: SEAT_COLORS[0],
  avatar: loadAvatar(),
  playerId: load(PID_KEY),
  roomCode: load(ROOM_KEY),
  screen: 'menu',
  howTo: false,
  settings: false,
  comingSoon: null,
  sfxVolume: loadNum(SFX_KEY, 0.7),
  musicVolume: loadNum(MUSIC_KEY, 0.28),
  soloMode: 'normal',
  setNickname: (nickname) => {
    localStorage.setItem(NICK_KEY, nickname);
    set({ nickname });
  },
  setColor: (color) => set({ color }),
  setAvatar: (avatar) => {
    const next = normalizeAvatar(avatar);
    localStorage.setItem(AVATAR_KEY, JSON.stringify(next));
    set({ avatar: next });
  },
  setScreen: (screen) => set({ screen }),
  setPlayer: (playerId, roomCode) => {
    localStorage.setItem(PID_KEY, playerId);
    localStorage.setItem(ROOM_KEY, roomCode);
    set({ playerId, roomCode, screen: 'table' });
  },
  clearRoom: () => {
    localStorage.removeItem(ROOM_KEY);
    set({ roomCode: '', screen: 'menu' });
  },
  setHowTo: (howTo) => set({ howTo }),
  setSettings: (settings) => set({ settings }),
  setComingSoon: (comingSoon) => set({ comingSoon }),
  setSfxVolume: (sfxVolume) => {
    localStorage.setItem(SFX_KEY, String(sfxVolume));
    set({ sfxVolume });
  },
  setMusicVolume: (musicVolume) => {
    localStorage.setItem(MUSIC_KEY, String(musicVolume));
    set({ musicVolume });
  },
  setSoloMode: (soloMode) => set({ soloMode }),
}));
