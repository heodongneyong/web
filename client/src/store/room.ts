import { create } from 'zustand';
import { REACTIONS, type CursorState, type ReactionEvent, type RoomPublic, type TableObject } from '@pickside/shared';

export interface ShownReaction extends ReactionEvent {
  emoji: string;
}

interface RoomState {
  room: RoomPublic | null;
  error: string | null;
  cursors: Record<string, CursorState>;
  speech: Record<string, { text: string; at: number }>;
  patches: Record<string, Partial<TableObject>>;
  reactions: ShownReaction[];
  shakeUntil: number;
  voicePeers: Record<string, { muted: boolean; speaking: boolean }>;
  setRoom: (room: RoomPublic | null) => void;
  setError: (error: string | null) => void;
  setCursor: (cursor: CursorState) => void;
  setSpeech: (playerId: string, text: string) => void;
  patchObject: (patch: Partial<TableObject> & { id: string }) => void;
  pushReaction: (event: ReactionEvent) => void;
  setVoicePeer: (playerId: string, muted: boolean, speaking: boolean) => void;
}

export const useRoom = create<RoomState>((set) => ({
  room: null,
  error: null,
  cursors: {},
  speech: {},
  patches: {},
  reactions: [],
  shakeUntil: 0,
  voicePeers: {},
  setRoom: (room) => set({ room, patches: {} }),
  setError: (error) => set({ error }),
  setCursor: (cursor) => set((s) => ({ cursors: { ...s.cursors, [cursor.playerId]: cursor } })),
  setSpeech: (playerId, text) => set((s) => ({ speech: { ...s.speech, [playerId]: { text, at: Date.now() } } })),
  patchObject: (patch) => set((s) => ({ patches: { ...s.patches, [patch.id]: { ...s.patches[patch.id], ...patch } } })),
  pushReaction: (event) =>
    set((s) => {
      const meta = REACTIONS.find((r) => r.id === event.kind);
      const shown: ShownReaction = { ...event, emoji: meta?.emoji || '✨' };
      return {
        reactions: [...s.reactions.filter((r) => Date.now() - r.at < 4000), shown],
        shakeUntil: event.prank && event.kind === 'shake' ? Date.now() + 900 : s.shakeUntil,
      };
    }),
  setVoicePeer: (playerId, muted, speaking) =>
    set((s) => ({ voicePeers: { ...s.voicePeers, [playerId]: { muted, speaking } } })),
}));
