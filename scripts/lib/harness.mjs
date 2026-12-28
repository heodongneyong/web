import puppeteer from 'puppeteer-core';
import { io } from 'socket.io-client';
import fs from 'node:fs';

export const BASE = process.env.PICKSIDE_URL || 'http://127.0.0.1:5173';
export const SERVER = process.env.PICKSIDE_SERVER || 'http://127.0.0.1:3001';
const chrome = process.env.CHROME_PATH || '/usr/bin/google-chrome';

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export async function launch(dir, extraArgs = []) {
  return puppeteer.launch({
    executablePath: chrome,
    headless: true,
    userDataDir: dir,
    args: [
      '--no-sandbox',
      '--disable-gpu',
      '--use-gl=swiftshader',
      '--enable-unsafe-swiftshader',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
      '--window-size=1600,900',
      ...extraArgs,
    ],
  });
}

export async function openPage(browser, label) {
  const page = await browser.newPage();
  page.on('pageerror', (err) => console.error(`[${label}] pageerror`, err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().includes('404')) console.error(`[${label}] console`, msg.text().slice(0, 200));
  });
  await page.setViewport({ width: 1600, height: 900 });
  return page;
}

export async function waitFor(page, fn, timeout = 20000, label = 'condition', arg) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const ok = await page.evaluate(fn, arg);
    if (ok) return ok;
    await sleep(150);
  }
  throw new Error(`timeout waiting for ${label}`);
}

export async function fillNick(page, name) {
  await page.waitForSelector('[data-testid="nickname"]', { timeout: 20000 });
  await page.click('[data-testid="nickname"]');
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyA');
  await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  await page.type('[data-testid="nickname"]', name);
}

export const getRoom = (page) => page.evaluate(() => window.__pickside?.getRoom?.() || null);
export const myId = (page) => page.evaluate(() => window.__pickside.getSession().playerId);

export async function createRoom(page, { nick, mode, voice = true }) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await fillNick(page, nick);
  await page.click('[data-testid="create-room"]');
  await page.waitForSelector('[data-testid="mode-select"]');
  await page.select('[data-testid="mode-select"]', mode);
  const voiceOn = await page.$eval('[data-testid="voice-toggle"]', (el) => el.checked);
  if (voiceOn !== voice) await page.click('[data-testid="voice-toggle"]');
  await page.click('[data-testid="confirm-create"]');
  await waitFor(page, () => Boolean(window.__pickside?.getRoom?.()?.code), 20000, 'room created');
  return page.evaluate(() => window.__pickside.getRoom().code);
}

export async function joinRoom(page, code, nick, expectPlayers = 2) {
  await page.goto(`${BASE}?join=${code}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await fillNick(page, nick);
  await page.waitForSelector('[data-testid="confirm-join"]');
  await page.click('[data-testid="confirm-join"]');
  await waitFor(page, (n) => (window.__pickside?.getRoom?.()?.players || []).length >= n, 20000, 'joined', expectPlayers);
}

export async function leaveRoom(page) {
  const btn = await page.$('[data-testid="leave-room"]');
  if (btn) {
    await btn.click();
    await sleep(300);
  }
}

/** Pick a pack through the 3D table, ready everyone, start, and wait for the draw phase. */
export async function selectPackAndStart(host, guests, bots = [], packId = 'mild') {
  const packPos = await host.evaluate((id) => {
    const obj = window.__pickside.getRoom().objects.find((o) => o.id === `pack-${id}`);
    return window.__pickside.project(obj.position.x, obj.position.y, obj.position.z);
  }, packId);
  await host.mouse.click(packPos.x, packPos.y);
  await host.waitForSelector('[data-testid="pack-toggle"]', { timeout: 8000 });
  await host.click('[data-testid="pack-toggle"]');
  await host.keyboard.press('Escape');
  await waitFor(host, (id) => (window.__pickside.getRoom()?.selectedPacks || []).includes(id), 8000, 'pack selected', packId);
  for (const g of guests) await g.click('[data-testid="ready-btn"]');
  for (const b of bots) b.socket.emit('ready', true);
  await waitFor(host, () => window.__pickside.getRoom().players.every((p) => p.ready || p.isHost), 8000, 'all ready');
  const hostReady = await host.evaluate(() => window.__pickside.getRoom().players.find((p) => p.isHost)?.ready);
  if (!hostReady) await host.click('[data-testid="ready-btn"]');
  await waitFor(host, () => window.__pickside.getRoom().players.every((p) => p.ready), 8000, 'host ready');
  await host.click('[data-testid="start-btn"]');
  await waitFor(host, () => window.__pickside.getRoom()?.phase === 'draw', 15000, 'draw phase');
}

export async function drawAndFlip(pages) {
  let drawerPage = null;
  for (const page of pages) {
    const isDrawer = await page.evaluate(() => {
      const room = window.__pickside.getRoom();
      const me = room.players.find((p) => p.id === window.__pickside.getSession().playerId);
      return me?.seat === room.drawerSeat;
    });
    if (isDrawer) drawerPage = page;
  }
  if (!drawerPage) throw new Error('no browser client is the drawer');
  await drawerPage.waitForSelector('[data-testid="draw-btn"]', { timeout: 8000 });
  await drawerPage.click('[data-testid="draw-btn"]');
  await waitFor(drawerPage, () => Boolean(window.__pickside.getRoom()?.currentCard), 8000, 'card drawn');
  await drawerPage.waitForSelector('[data-testid="flip-btn"]', { timeout: 8000 });
  await drawerPage.click('[data-testid="flip-btn"]');
  await waitFor(drawerPage, () => window.__pickside.getRoom()?.currentCard?.revealed, 8000, 'card revealed');
}

export async function vote(page, choice) {
  const sel = `[data-testid="vote-${choice.toLowerCase()}"]`;
  await page.waitForSelector(sel, { timeout: 8000 });
  await page.click(sel);
}

export async function chat(page, text) {
  await page.click('[data-testid="chat-input"]');
  await page.type('[data-testid="chat-input"]', text);
  await page.keyboard.press('Enter');
  await sleep(250);
}

/** A third player that speaks the real Socket.IO protocol without a browser. */
export async function socketPlayer(code, nickname) {
  const socket = io(SERVER, { transports: ['websocket'] });
  const state = { room: null, playerId: null, errors: [], frames: [] };
  socket.onAny((...args) => state.frames.push(JSON.stringify(args)));
  socket.on('room_state', (room) => {
    state.room = room;
  });
  socket.on('error_message', (msg) => state.errors.push(msg));
  await new Promise((resolve, reject) => {
    socket.on('connect', resolve);
    socket.on('connect_error', reject);
  });
  const ack = await new Promise((resolve) => socket.emit('join_room', { code, nickname }, resolve));
  if (!ack?.ok) throw new Error(`bot join failed: ${ack?.error}`);
  state.playerId = ack.playerId;
  state.room = ack.room;
  return { socket, state, close: () => socket.close() };
}

export function recorder(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const results = [];
  return {
    results,
    pass(name, detail) {
      results.push({ name, ok: true, detail });
      console.log('PASS', name, typeof detail === 'string' ? detail : JSON.stringify(detail));
    },
    fail(name, detail) {
      results.push({ name, ok: false, detail });
      console.error('FAIL', name, typeof detail === 'string' ? detail : JSON.stringify(detail));
    },
    check(name, ok, detail) {
      if (ok) this.pass(name, detail);
      else this.fail(name, detail);
      return ok;
    },
    save(file = 'results.json', extra = {}) {
      fs.writeFileSync(`${outDir}/${file}`, JSON.stringify({ ...extra, results }, null, 2));
      const failed = results.filter((r) => !r.ok);
      console.log(`DONE ${results.length - failed.length}/${results.length}`);
      return failed.length;
    },
  };
}
