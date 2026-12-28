import { create } from 'zustand';
import type { CursorState, RoomPublic, TableObject } from '@pickside/shared';

interface RoomState {
  room: RoomPublic | null;
  error: string | null;
  cursors: Record<string, CursorState>;
  speech: Record<string, { text: string; at: number }>;
  patches: Record<string, Partial<TableObject>>;
  setRoom: (room: RoomPublic | null) => void;
  setError: (error: string | null) => void;
  setCursor: (cursor: CursorState) => void;
  setSpeech: (playerId: string, text: string) => void;
  patchObject: (patch: Partial<TableObject> & { id: string }) => void;
}

export const useRoom = create<RoomState>((set) => ({
  room: null,
  error: null,
  cursors: {},
  speech: {},
  patches: {},
  setRoom: (room) => set({ room, patches: {} }),
  setError: (error) => set({ error }),
  setCursor: (cursor) => set((s) => ({ cursors: { ...s.cursors, [cursor.playerId]: cursor } })),
  setSpeech: (playerId, text) => set((s) => ({ speech: { ...s.speech, [playerId]: { text, at: Date.now() } } })),
  patchObject: (patch) => set((s) => ({ patches: { ...s.patches, [patch.id]: { ...s.patches[patch.id], ...patch } } })),
}));
