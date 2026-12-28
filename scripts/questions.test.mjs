import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { io } from 'socket.io-client';
import * as game from '../shared/server.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { QUESTIONS, BASE_QUESTIONS, COLLECTIONS, PACKS, SELECTABLE_PACK_IDS } = game;
const cards = COLLECTIONS.flatMap((f) => f.cards);
const twists = cards.map((c) => c.twist).filter(Boolean);
const leaked = (payload) => {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return twists.filter((t) => text.includes(JSON.stringify(t).slice(1, -1)));
};

function makeRoom({ mode = 'normal', players = 2, packs = ['mild'], adult = false } = {}) {
  const people = Array.from({ length: players }, (_, i) =>
    game.makePlayer({ id: `p${i}`, nickname: `사람${i}`, color: '#fff', avatar: 0, seat: i }));
  const room = game.createRoom({
    name: 't', maxPlayers: 4, visibility: 'public', password: '', voteTimeLimit: 30, discussTimeLimit: 60,
    host: people[0], code: '123456', mode,
  });
  for (const p of people.slice(1)) assert.equal(game.addPlayer(room, p), null);
  if (adult) game.confirmAdult(room, 'p0', true);
  for (const id of packs) assert.equal(game.setPackSelected(room, id, true, 'p0'), null);
  if (adult) for (const p of people) { game.confirmAdult(room, p.id, true); game.consentAdult(room, p.id, true); }
  return room;
}
function start(room) {
  for (const p of room.players) game.setReady(room, p.id, true);
  const err = game.startGame(room, room.hostId);
  if (!err) game.finishShuffle(room);
  return err;
}
/** 원하는 카드를 다음 차례로 올려 뽑고 뒤집는다. */
function deal(room, id) {
  if (id) room.deck = [id, ...room.deck.filter((x) => x !== id)];
  assert.equal(game.drawCard(room, room.hostId), null);
  game.flipObject(room, room.hostId, room.currentCard.objectId);
}
const voteAll = (room, picks, final = false) =>
  room.players.forEach((p, i) => assert.equal(game.castVote(room, p.id, picks[i], final), null));

test('팩별 카드 수와 고유 id', () => {
  assert.equal(COLLECTIONS.length, 12);
  assert.equal(cards.length, 360);
  assert.equal(BASE_QUESTIONS.length, 310);
  assert.equal(QUESTIONS.length, 670);
  assert.equal(new Set(QUESTIONS.map((q) => q.id)).size, 670);
  for (const file of COLLECTIONS) {
    assert.equal(file.cards.length, file.cardCount);
    for (const pack of file.packs) assert.equal(file.cards.filter((c) => c.packId === pack.id).length, pack.count);
    assert.deepEqual(file.playerRange, [2, 4]);
    assert.deepEqual(file.rules, COLLECTIONS[0].rules);
  }
  const counts = Object.fromEntries(SELECTABLE_PACK_IDS.map((id) => [id, QUESTIONS.filter((q) => q.packId === id).length]));
  for (const [id, n] of Object.entries(counts)) assert.equal(n, id === 'table' || id === 'classic' ? 30 : 61, id);
  assert.equal(SELECTABLE_PACK_IDS.length, 12);
  assert.equal(new Set(PACKS.map((p) => p.name)).size, PACKS.length);
  assert.equal(new Set(PACKS.map((p) => p.color)).size, PACKS.length);
});

test('파일의 문장이 그대로 들어 있고 기존 질문도 남아 있다', () => {
  for (const c of cards) {
    const q = game.questionById(c.id);
    assert.deepEqual([q.title, q.optionA, q.optionB, q.twist, q.adultOnly], [c.question, c.optionA, c.optionB, c.twist, c.adultOnly]);
  }
  for (const q of BASE_QUESTIONS) assert.deepEqual(game.questionById(q.id), q);
  assert.ok(BASE_QUESTIONS.every((q) => q.id.startsWith('base-') && !cards.some((c) => c.id === q.id)));
});

test('병합은 여러 번 실행해도 같고, 팩이 다른 같은 id는 거부한다', () => {
  assert.deepEqual(game.mergeCollections(QUESTIONS, COLLECTIONS), QUESTIONS);
  assert.deepEqual(game.mergeCollections(BASE_QUESTIONS, [...COLLECTIONS, ...COLLECTIONS]), QUESTIONS);
  const moved = structuredClone(COLLECTIONS[0]);
  moved.cards[0].packId = 'love';
  assert.throws(() => game.mergeCollections(QUESTIONS, [moved]), /같은 id/);
});

test('팩 진열 위치가 서로 겹치지 않고 테이블 안에 있다', () => {
  const { w, d } = game.PACK_SIZE;
  const homes = PACKS.map((p) => game.packHomeById(p.id));
  homes.forEach((a, i) => {
    assert.ok(Math.hypot(Math.abs(a.x) + w / 2, Math.abs(a.z) + d / 2) < game.TABLE_RADIUS + 0.12);
    homes.slice(i + 1).forEach((b) => assert.ok(Math.abs(a.x - b.x) >= w || Math.abs(a.z - b.z) >= d));
  });
  for (let i = 0; i < PACKS.length; i++) {
    const p = game.selectedPackPose(i, PACKS.length);
    assert.ok(Math.hypot(p.x, p.z) <= game.PACK_SELECT_RADIUS);
  }
});

test('랜덤은 모든 팩에서 뽑고, 동의가 없으면 성인 카드가 빠진다', () => {
  const room = makeRoom({ packs: ['random'] });
  assert.equal(start(room), null);
  const packs = new Set(room.deck.map((id) => game.questionById(id).packId));
  assert.deepEqual([...packs].sort(), SELECTABLE_PACK_IDS.filter((id) => id !== 'adult').sort());
  assert.equal(room.deck.length, 609);

  const open = makeRoom({ packs: ['adult', 'random'], adult: true });
  assert.equal(start(open), null);
  assert.equal(open.deck.length, 670);
});

test('성인 카드는 한 명이라도 확인이나 동의가 없으면 나오지 않는다', () => {
  const room = makeRoom({ players: 2, packs: [] });
  assert.match(game.setPackSelected(room, 'adult', true, 'p0'), /성인 확인/);
  game.confirmAdult(room, 'p0', true);
  assert.equal(game.setPackSelected(room, 'adult', true, 'p0'), null);
  game.consentAdult(room, 'p0', true);
  game.consentAdult(room, 'p1', true);
  assert.match(start(room), /전원 동의/);
  assert.deepEqual(game.packInfo(room, 'adult').samples, []);
  game.confirmAdult(room, 'p1', true);
  assert.equal(game.packInfo(room, 'adult').samples.length, 3);

  const late = game.makePlayer({ id: 'late', nickname: '늦은손님', color: '#fff', avatar: 0, seat: 2 });
  assert.equal(game.addPlayer(room, late), null);
  assert.equal(game.adultGateOpen(room), false);
  assert.deepEqual(game.packInfo(room, 'adult').samples, []);
  assert.match(start(room), /전원 동의/);
});

test('게임 중 동의가 깨지면 카드 단위로 걸러진다', () => {
  const room = makeRoom({ packs: ['adult', 'mild'], adult: true });
  assert.equal(start(room), null);
  deal(room, 'adult-01');
  game.consentAdult(room, 'p1', false);
  assert.equal(room.phase, 'draw');
  assert.equal(room.currentCard, null);
  const visible = JSON.stringify(game.publicRoom(room));
  assert.ok(!cards.filter((c) => c.adultOnly).some((c) => visible.includes(c.question)));
  room.deck = ['adult-02', ...room.deck.filter((id) => id !== 'adult-02')];
  game.drawCard(room, 'p0');
  assert.equal(game.questionById(room.currentCard.cardId).adultOnly, false);
});

test('모든 모드에서 첫 투표에는 질문과 두 선택지만, 공개 뒤에는 반전이 간다', () => {
  for (const mode of ['normal', 'persuade', 'minority', 'majority', 'predict', 'forced', 'unanimous', 'condition']) {
    const room = makeRoom({ mode, packs: ['table'] });
    assert.equal(start(room), null);
    const secret = () => assert.deepEqual(leaked(game.publicRoom(room)), [], `${mode} ${room.phase}`);
    room.objects.filter((o) => o.kind === 'card').forEach((o) => game.flipObject(room, 'p0', o.id));
    assert.ok(game.publicRoom(room).objects.some((o) => o.face));
    secret();
    deal(room, 'table-22');
    secret();
    const card = game.publicRoom(room).currentCard;
    assert.equal(card.title, game.questionById('table-22').title);
    assert.equal(card.extra, undefined);
    assert.equal(game.publicRoom(room).condition, null);
    if (mode === 'predict') for (const p of room.players) game.castPredict(room, p.id, 'A');
    secret();
    game.castVote(room, 'p0', 'A');
    secret();
    game.castVote(room, 'p1', 'B');
    assert.equal(room.phase, 'reveal');
    secret();
    game.finishReveal(room);
    assert.equal(game.publicRoom(room).currentCard.twist, game.questionById('table-22').twist);
    assert.ok(leaked(game.publicRoom(room)).length > 0);
    if (mode === 'forced') {
      assert.match(game.endDiscuss(room, 'p0'), /한 마디/);
      game.addChat(room, 'p0', '이유'); game.addChat(room, 'p1', '이유');
    }
    assert.equal(game.endDiscuss(room, 'p0'), null);
    voteAll(room, ['B', 'B'], true);
    assert.equal(room.phase, 'round_end');
    assert.equal(room.finalReveal.changedCount, 1);
    assert.deepEqual(room.finalReveal.votes.map((v) => v.changed), [true, false]);
    if (mode === 'unanimous') assert.equal(room.finalReveal.modeNote, '만장일치 성공');
    if (mode === 'condition') assert.ok(room.finalReveal.modeNote.includes(game.questionById('table-22').twist));
    game.nextRound(room, 'p0');
    secretAfterRound(room);
  }
});
function secretAfterRound(room) {
  const { chat, ...rest } = game.publicRoom(room);
  assert.deepEqual(leaked(rest), []);
}

test('만장일치: 첫 투표가 같아도 반전 뒤 재투표하고, 갈리면 두 번까지 다시 토론한다', () => {
  const room = makeRoom({ mode: 'unanimous', packs: ['classic'] });
  start(room);
  deal(room, 'classic-01');
  voteAll(room, ['A', 'A']);
  game.finishReveal(room);
  assert.equal(room.reveal.unanimous, true);
  assert.equal(room.phase, 'discuss');
  for (const tries of [1, 2]) {
    game.endDiscuss(room, 'p0');
    voteAll(room, ['A', 'B'], true);
    assert.equal(room.phase, 'discuss');
    assert.equal(room.unanimousTries, tries);
    assert.ok(game.publicRoom(room).currentCard.twist);
  }
  game.endDiscuss(room, 'p0');
  voteAll(room, ['A', 'B'], true);
  assert.equal(room.phase, 'round_end');
});

test('반전이 없는 기존 카드는 원래 흐름을 유지한다', () => {
  const normal = makeRoom();
  start(normal);
  deal(normal, 'base-mild-01');
  assert.equal(game.publicRoom(normal).currentCard.extra, '계절은 바꿀 수 없다');
  voteAll(normal, ['A', 'B']);
  game.finishReveal(normal);
  assert.equal(game.publicRoom(normal).currentCard.twist, undefined);
  game.endDiscuss(normal, 'p0');
  voteAll(normal, ['A', 'B'], true);
  assert.equal(normal.finalReveal.changedCount, 0);
  const cond = makeRoom({ mode: 'condition' });
  start(cond);
  deal(cond, 'base-mild-01');
  assert.ok(game.publicRoom(cond).condition);
});

test('패스는 표로 세지 않고 바뀐 사람으로도 세지 않는다', () => {
  const room = makeRoom({ players: 3 });
  start(room);
  deal(room, 'ice-01');
  voteAll(room, ['A', 'pass', 'A']);
  assert.ok(!JSON.stringify(game.publicRoom(room)).includes('"pass"'));
  game.finishReveal(room);
  assert.deepEqual(room.reveal.counts, { A: 2, B: 0 });
  assert.equal(room.reveal.unanimous, true);
  game.endDiscuss(room, 'p0');
  voteAll(room, ['B', 'A', 'pass'], true);
  assert.deepEqual(room.finalReveal.votes.map((v) => v.changed), [true, false, false]);
});

test('소수결: 재투표 결과로 승자를 정하고, 패스로 한쪽이 비면 승자가 없다', () => {
  for (const [final, winner, note] of [
    [['A', 'B', 'B'], 'A', '소수결 승자 A'],
    [['A', 'A', 'pass'], null, '소수결 · 모두 같은 쪽이라 소수 의견이 없습니다'],
  ]) {
    const room = makeRoom({ mode: 'minority', players: 3, packs: ['table'] });
    start(room);
    deal(room, 'table-01');
    voteAll(room, ['A', 'A', 'B']);
    game.finishReveal(room);
    game.endDiscuss(room, 'p0');
    voteAll(room, final, true);
    assert.equal(room.finalReveal.winner, winner);
    assert.equal(room.finalReveal.modeNote, note);
  }
});

test('같은 방에서 카드가 반복되지 않고, 다 쓰면 대기실로 돌아간다', () => {
  const room = makeRoom({ packs: ['table'] });
  start(room);
  const seen = [];
  while (room.phase === 'draw') {
    deal(room);
    seen.push(room.currentCard.cardId);
    voteAll(room, ['A', 'B']);
    game.finishReveal(room);
    game.endDiscuss(room, 'p0');
    voteAll(room, ['A', 'B'], true);
    game.nextRound(room, 'p0');
  }
  assert.equal(seen.length, 30);
  assert.equal(new Set(seen).size, 30);
  assert.equal(room.phase, 'lobby');
  assert.match(start(room), /모두 썼습니다/);
  game.setPackSelected(room, 'classic', true, 'p0');
  assert.equal(start(room), null);
  assert.ok(room.deck.every((id) => id.startsWith('classic-')));
});

test('빈자리를 건너뛰는 시계 방향 차례와 왼쪽·오른쪽', () => {
  const p = (id, seat, connected = true) => ({ id, seat, connected });
  const three = [p('a', 0), p('b', 1), p('c', 3)];
  assert.equal(game.nextClockwiseSeat(three, 1), 3);
  assert.equal(game.nextClockwiseSeat(three, 3), 0);
  assert.deepEqual([game.neighborsOf(three, 'a').left.id, game.neighborsOf(three, 'a').right.id], ['b', 'c']);
  const two = [p('a', 0), p('b', 2)];
  assert.deepEqual([game.neighborsOf(two, 'a').left.id, game.neighborsOf(two, 'a').right.id], ['b', 'b']);
});

test('클라이언트 번들에 질문 데이터가 들어가지 않는다', async () => {
  const out = await build({
    entryPoints: [path.join(root, 'client/src/main.tsx')],
    bundle: true, write: false, format: 'esm', charset: 'utf8', logLevel: 'silent',
    loader: { '.css': 'empty' }, jsx: 'automatic', outdir: '/tmp/pickside-bundle-check',
  });
  const code = out.outputFiles.map((f) => f.text).join('\n');
  assert.ok(code.includes('우리 테이블'));
  assert.deepEqual(leaked(code), []);
  assert.deepEqual(QUESTIONS.filter((q) => code.includes(q.optionA)).map((q) => q.id), []);
});

test('실제 서버: 공개 전 소켓 메시지에 반전이 없고 공개 뒤 두 명 모두 받는다', async (t) => {
  const port = 34000 + Math.floor(Math.random() * 2000);
  const server = spawn(process.execPath, ['--import', 'tsx', 'server/src/index.ts'], {
    cwd: root, env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  const sockets = [];
  t.after(() => { sockets.forEach((s) => s.close()); server.kill(); });
  await new Promise((resolve) => server.stdout.on('data', (d) => String(d).includes('PickSide server') && resolve()));

  const join = async (event, payload) => {
    const s = io(`http://127.0.0.1:${port}`, { transports: ['websocket'] });
    sockets.push(s);
    s.log = [];
    s.onAny((name, data) => { s.log.push({ name, data }); if (name === 'room_state') s.room = data; });
    const res = await s.emitWithAck(event, payload);
    assert.equal(res.ok, true);
    s.log.push({ name: 'ack', data: res });
    s.room = res.room;
    return s;
  };
  const until = async (check) => {
    const end = Date.now() + 9000;
    while (Date.now() < end) { if (check()) return; await new Promise((r) => setTimeout(r, 25)); }
    assert.fail(`시간 초과: ${check}`);
  };
  const a = await join('create_room', { nickname: '하나', name: 't', maxPlayers: 2, visibility: 'private', voteTimeLimit: 30, discussTimeLimit: 60, avatar: 0, color: '#fff' });
  const b = await join('join_room', { nickname: '둘', code: a.room.code, avatar: 0, color: '#eee' });
  const both = [a, b];
  a.emit('select_pack', { packId: 'classic', selected: true });
  for (const s of both) s.log.push({ name: 'pack_info', data: await s.emitWithAck('pack_info', 'classic') });
  for (const s of both) s.emit('ready', true);
  await until(() => a.room.players.length === 2 && a.room.players.every((p) => p.ready));
  a.emit('start_game');
  await until(() => a.room.phase === 'draw');
  a.emit('flip', 'table-card-0');
  a.emit('draw_card');
  await until(() => a.room.currentCard);
  a.emit('flip', a.room.currentCard.objectId);
  await until(() => both.every((s) => s.room.phase === 'vote'));
  a.emit('vote', { choice: 'A' });
  b.emit('vote', { choice: 'B' });
  await until(() => both.every((s) => s.room.phase === 'reveal'));
  for (const s of both) for (const m of s.log) assert.deepEqual(leaked(m.data), [], m.name);
  await until(() => both.every((s) => s.room.phase === 'discuss'));
  const twist = game.questionById(a.room.currentCard.cardId).twist;
  for (const s of both) assert.equal(s.room.currentCard.twist, twist);
});
