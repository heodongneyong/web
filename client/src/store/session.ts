import { create } from 'zustand';
import { SEAT_COLORS } from '@pickside/shared';

const PID_KEY = 'pickside.playerId';
const NICK_KEY = 'pickside.nickname';
const ROOM_KEY = 'pickside.roomCode';

function load(key: string, fallback = '') {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

interface SessionState {
  nickname: string;
  color: string;
  avatar: number;
  playerId: string;
  roomCode: string;
  screen: 'menu' | 'create' | 'join' | 'table';
  howTo: boolean;
  settings: boolean;
  comingSoon: string | null;
  setNickname: (v: string) => void;
  setColor: (v: string) => void;
  setAvatar: (v: number) => void;
  setScreen: (v: SessionState['screen']) => void;
  setPlayer: (playerId: string, roomCode: string) => void;
  clearRoom: () => void;
  setHowTo: (v: boolean) => void;
  setSettings: (v: boolean) => void;
  setComingSoon: (v: string | null) => void;
}

export const useSession = create<SessionState>((set) => ({
  nickname: load(NICK_KEY),
  color: SEAT_COLORS[0],
  avatar: 0,
  playerId: load(PID_KEY),
  roomCode: load(ROOM_KEY),
  screen: 'menu',
  howTo: false,
  settings: false,
  comingSoon: null,
  setNickname: (nickname) => {
    localStorage.setItem(NICK_KEY, nickname);
    set({ nickname });
  },
  setColor: (color) => set({ color }),
  setAvatar: (avatar) => set({ avatar }),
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
}));
