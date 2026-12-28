import { io, type Socket } from 'socket.io-client';
import type { RoomPublic } from '@pickside/shared';

const url = import.meta.env.VITE_SERVER_URL || undefined;

export const socket: Socket = io(url, {
  autoConnect: true,
  transports: ['websocket', 'polling'],
});

export function emitAck<T>(event: string, payload?: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('서버 응답이 없습니다.')), 8000);
    socket.emit(event, payload, (res: T) => {
      window.clearTimeout(timer);
      resolve(res);
    });
  });
}

export type AckRoom = { ok: true; playerId: string; room: RoomPublic } | { ok: false; error: string };
