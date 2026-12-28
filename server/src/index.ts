import cors from 'cors';
import express from 'express';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import {
  addChat,
  addPlayer,
  botAct,
  castVote,
  confirmAdult,
  consentAdult,
  createRoom,
  drawCard,
  endDiscuss,
  findPlayer,
  flipObject,
  gatherCards,
  grabObject,
  makeCode,
  makePlayer,
  moveObject,
  nextRound,
  publicRoom,
  releaseObject,
  removePlayer,
  revealCurrentCard,
  rotateObject,
  setPackSelected,
  setReady,
  shuffleLooseCards,
  sit,
  startGame,
  tidyObjects,
  tickRoom,
  uid,
  type InternalRoom,
} from '../../shared/index.ts';
import type { CreateRoomPayload, JoinRoomPayload, PackId, VoteChoice } from '../../shared/types.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3001);
const CLIENT_ORIGIN = (process.env.CLIENT_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const app = express();
app.use(cors({ origin: CLIENT_ORIGIN, credentials: true }));
app.use(express.json());

const rooms = new Map<string, InternalRoom>();
const roomsByCode = new Map<string, InternalRoom>();
const socketRoom = new Map<string, string>();
const socketPlayer = new Map<string, string>();

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, rooms: rooms.size, phase: 1 });
});

app.get('/api/rooms', (_req, res) => {
  const list = [...rooms.values()]
    .filter((r) => r.visibility === 'public' && r.phase === 'lobby' && !r.solo)
    .map((r) => ({
      code: r.code,
      name: r.name,
      players: r.players.length,
      maxPlayers: r.maxPlayers,
      hasPassword: Boolean(r.password),
    }));
  res.json(list);
});

const clientDist = path.resolve(__dirname, '../../client/dist');
app.use(express.static(clientDist));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
  res.sendFile(path.join(clientDist, 'index.html'), (err) => {
    if (err) next();
  });
});

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: CLIENT_ORIGIN, credentials: true },
});

function roomOf(socketId: string) {
  const code = socketRoom.get(socketId);
  return code ? roomsByCode.get(code) : undefined;
}

function emitRoom(room: InternalRoom) {
  io.to(room.code).emit('room_state', publicRoom(room));
}

function error(socket: { emit: (ev: string, payload: unknown) => void }, message: string) {
  socket.emit('error_message', message);
}

io.on('connection', (socket) => {
  socket.on('create_room', (payload: CreateRoomPayload, ack?: (v: unknown) => void) => {
    try {
      const nickname = String(payload.nickname || '').trim().slice(0, 12);
      if (!nickname) return ack?.({ ok: false, error: '닉네임을 입력해 주세요.' });
      const player = makePlayer({
        id: uid('p'),
        nickname,
        color: payload.color || '#5b8def',
        avatar: payload.avatar || 0,
        seat: 0,
      });
      player.isHost = true;
      const code = makeCode(new Set(roomsByCode.keys()));
      const room = createRoom({
        name: payload.name || `${nickname}의 테이블`,
        maxPlayers: payload.maxPlayers || 4,
        visibility: payload.visibility || 'public',
        password: payload.password || '',
        voteTimeLimit: payload.voteTimeLimit || 30,
        discussTimeLimit: payload.discussTimeLimit || 60,
        host: player,
        code,
      });
      rooms.set(room.id, room);
      roomsByCode.set(room.code, room);
      socket.join(room.code);
      socketRoom.set(socket.id, room.code);
      socketPlayer.set(socket.id, player.id);
      ack?.({ ok: true, playerId: player.id, room: publicRoom(room) });
      emitRoom(room);
    } catch (e) {
      ack?.({ ok: false, error: '방을 만들지 못했습니다.' });
    }
  });

  socket.on('create_solo', (payload: { nickname: string; color: string; avatar: number }, ack?: (v: unknown) => void) => {
    const nickname = String(payload.nickname || '').trim().slice(0, 12);
    if (!nickname) return ack?.({ ok: false, error: '닉네임을 입력해 주세요.' });
    const player = makePlayer({
      id: uid('p'),
      nickname,
      color: payload.color || '#5b8def',
      avatar: payload.avatar || 0,
      seat: 0,
    });
    player.isHost = true;
    player.ready = true;
    const code = makeCode(new Set(roomsByCode.keys()));
    const room = createRoom({
      name: '혼자 연습',
      maxPlayers: 2,
      visibility: 'private',
      password: '',
      voteTimeLimit: 25,
      discussTimeLimit: 20,
      host: player,
      code,
      solo: true,
    });
    const bot = makePlayer({
      id: uid('bot'),
      nickname: '연습 상대',
      color: '#e07a5f',
      avatar: 1,
      seat: 1,
      practice: true,
    });
    addPlayer(room, bot);
    setPackSelected(room, 'mild', true, player.id);
    rooms.set(room.id, room);
    roomsByCode.set(room.code, room);
    socket.join(room.code);
    socketRoom.set(socket.id, room.code);
    socketPlayer.set(socket.id, player.id);
    ack?.({ ok: true, playerId: player.id, room: publicRoom(room) });
    emitRoom(room);
  });

  socket.on('join_room', (payload: JoinRoomPayload, ack?: (v: unknown) => void) => {
    const code = String(payload.code || '').replace(/\D/g, '').slice(0, 6);
    const room = roomsByCode.get(code);
    if (!room) return ack?.({ ok: false, error: '방을 찾을 수 없습니다.' });
    if (room.password && room.password !== (payload.password || '')) {
      return ack?.({ ok: false, error: '비밀번호가 올바르지 않습니다.' });
    }
    const nickname = String(payload.nickname || '').trim().slice(0, 12);
    if (!nickname) return ack?.({ ok: false, error: '닉네임을 입력해 주세요.' });
    const player = makePlayer({
      id: uid('p'),
      nickname,
      color: payload.color || '#81b29a',
      avatar: payload.avatar || 0,
      seat: payload.seat ?? -1,
    });
    const err = addPlayer(room, player);
    if (err) return ack?.({ ok: false, error: err });
    socket.join(room.code);
    socketRoom.set(socket.id, room.code);
    socketPlayer.set(socket.id, player.id);
    ack?.({ ok: true, playerId: player.id, room: publicRoom(room) });
    emitRoom(room);
  });

  socket.on('reconnect_room', (payload: { code: string; playerId: string }, ack?: (v: unknown) => void) => {
    const room = roomsByCode.get(String(payload.code || ''));
    const player = room ? findPlayer(room, payload.playerId) : undefined;
    if (!room || !player) return ack?.({ ok: false, error: '재접속할 방을 찾지 못했습니다.' });
    player.connected = true;
    socket.join(room.code);
    socketRoom.set(socket.id, room.code);
    socketPlayer.set(socket.id, player.id);
    ack?.({ ok: true, playerId: player.id, room: publicRoom(room) });
    emitRoom(room);
  });

  const withRoom = (fn: (room: InternalRoom, playerId: string) => void) => {
    const room = roomOf(socket.id);
    const playerId = socketPlayer.get(socket.id);
    if (!room || !playerId) return error(socket, '방에 있지 않습니다.');
    fn(room, playerId);
  };

  socket.on('leave_room', () => {
    const room = roomOf(socket.id);
    const playerId = socketPlayer.get(socket.id);
    if (room && playerId) {
      removePlayer(room, playerId);
      socket.leave(room.code);
      if (room.players.filter((p) => !p.practice).length === 0) {
        rooms.delete(room.id);
        roomsByCode.delete(room.code);
      } else {
        emitRoom(room);
      }
    }
    socketRoom.delete(socket.id);
    socketPlayer.delete(socket.id);
  });

  socket.on('ready', (ready: boolean) => withRoom((room, playerId) => {
    setReady(room, playerId, Boolean(ready));
    emitRoom(room);
  }));

  socket.on('sit', (seat: number) => withRoom((room, playerId) => {
    const err = sit(room, playerId, Number(seat));
    if (err) error(socket, err);
    emitRoom(room);
  }));

  socket.on('chat', (text: string) => withRoom((room, playerId) => {
    addChat(room, playerId, String(text || ''));
    emitRoom(room);
    const last = room.chat[room.chat.length - 1];
    io.to(room.code).emit('speech', { playerId, text: last?.text, at: Date.now() });
  }));

  socket.on('cursor', (pos: { x: number; y: number; z: number }) => {
    const room = roomOf(socket.id);
    const playerId = socketPlayer.get(socket.id);
    if (!room || !playerId) return;
    socket.to(room.code).emit('cursor', { playerId, x: pos.x, y: pos.y, z: pos.z });
  });

  socket.on('grab', (objectId: string) => withRoom((room, playerId) => {
    const err = grabObject(room, playerId, objectId);
    if (err) error(socket, err);
    emitRoom(room);
  }));

  socket.on('move', (payload: { objectId: string; position: { x: number; y: number; z: number }; rotation?: { x: number; y: number; z: number; w: number } }) => {
    const room = roomOf(socket.id);
    const playerId = socketPlayer.get(socket.id);
    if (!room || !playerId) return;
    moveObject(room, playerId, payload.objectId, payload.position, payload.rotation);
    socket.to(room.code).emit('object_patch', {
      id: payload.objectId,
      position: payload.position,
      rotation: payload.rotation,
      ownerId: playerId,
    });
  });

  socket.on('release', (payload: { objectId: string; position?: { x: number; y: number; z: number } }) => withRoom((room, playerId) => {
    releaseObject(room, playerId, payload.objectId, payload.position);
    emitRoom(room);
  }));

  socket.on('flip', (objectId: string) => withRoom((room, playerId) => {
    const err = flipObject(room, playerId, objectId);
    if (err) error(socket, err);
    if (room.currentCard && objectId === room.currentCard.objectId && room.currentCard.revealed === false) {
      const obj = room.objects.find((o) => o.id === objectId);
      if (obj?.faceUp) revealCurrentCard(room);
    }
    emitRoom(room);
  }));

  socket.on('rotate', (payload: { objectId: string; delta: number }) => withRoom((room, playerId) => {
    rotateObject(room, playerId, payload.objectId, payload.delta);
    emitRoom(room);
  }));

  socket.on('select_pack', (payload: { packId: PackId; selected: boolean }) => withRoom((room, playerId) => {
    const err = setPackSelected(room, payload.packId, payload.selected, playerId);
    if (err) error(socket, err);
    emitRoom(room);
  }));

  socket.on('adult_confirm', (confirmed: boolean) => withRoom((room, playerId) => {
    confirmAdult(room, playerId, Boolean(confirmed));
    emitRoom(room);
  }));

  socket.on('adult_consent', (consent: boolean) => withRoom((room, playerId) => {
    consentAdult(room, playerId, Boolean(consent));
    emitRoom(room);
  }));

  socket.on('start_game', () => withRoom((room, playerId) => {
    const err = startGame(room, playerId);
    if (err) error(socket, err);
    emitRoom(room);
  }));

  socket.on('draw_card', () => withRoom((room, playerId) => {
    const err = drawCard(room, playerId);
    if (err) error(socket, err);
    emitRoom(room);
  }));

  socket.on('vote', (payload: { choice: VoteChoice; final?: boolean }) => withRoom((room, playerId) => {
    const err = castVote(room, playerId, payload.choice, Boolean(payload.final));
    if (err) error(socket, err);
    emitRoom(room);
  }));

  socket.on('end_discuss', () => withRoom((room, playerId) => {
    const err = endDiscuss(room, playerId);
    if (err) error(socket, err);
    emitRoom(room);
  }));

  socket.on('next_round', () => withRoom((room, playerId) => {
    const err = nextRound(room, playerId);
    if (err) error(socket, err);
    emitRoom(room);
  }));

  socket.on('shuffle', () => withRoom((room, playerId) => {
    shuffleLooseCards(room, playerId);
    emitRoom(room);
  }));

  socket.on('gather', () => withRoom((room) => {
    gatherCards(room);
    emitRoom(room);
  }));

  socket.on('tidy', () => withRoom((room) => {
    tidyObjects(room);
    emitRoom(room);
  }));

  socket.on('disconnect', () => {
    const room = roomOf(socket.id);
    const playerId = socketPlayer.get(socket.id);
    if (room && playerId) {
      const player = findPlayer(room, playerId);
      if (player) player.connected = false;
      for (const obj of room.objects) if (obj.ownerId === playerId) obj.ownerId = null;
      const humans = room.players.filter((p) => !p.practice && p.connected);
      if (humans.length === 0) {
        setTimeout(() => {
          const latest = roomsByCode.get(room.code);
          if (!latest) return;
          if (latest.players.filter((p) => !p.practice && p.connected).length === 0) {
            rooms.delete(latest.id);
            roomsByCode.delete(latest.code);
          }
        }, 60_000);
      } else {
        if (room.hostId === playerId) {
          const next = room.players.find((p) => p.connected && !p.practice);
          if (next) {
            room.hostId = next.id;
          }
        }
        emitRoom(room);
      }
    }
    socketRoom.delete(socket.id);
    socketPlayer.delete(socket.id);
  });
});

setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    let changed = tickRoom(room, now);
    if (room.solo) changed = botAct(room) || changed;
    if (changed) emitRoom(room);
  }
}, 400);

httpServer.listen(PORT, () => {
  console.log(`PickSide server http://127.0.0.1:${PORT}`);
});
