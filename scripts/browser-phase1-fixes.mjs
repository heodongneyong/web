import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const BASE = 'http://127.0.0.1:5173';
const OUT = '/tmp/pickside-shots';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch() {
  return puppeteer.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    userDataDir: `/tmp/pickside-fix-${Date.now()}`,
    args: ['--no-sandbox', '--disable-gpu', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
  });
}

async function openClient(browser, name, viewport = { width: 1920, height: 1080 }) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  page.on('pageerror', (err) => console.error(name, err.message));
  await page.setViewport(viewport);
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="nickname"]', { timeout: 15000 });
  await page.click('[data-testid="nickname"]', { clickCount: 3 });
  await page.type('[data-testid="nickname"]', name);
  return { context, page };
}

async function waitRoom(page, label) {
  await page.waitForFunction(() => Boolean(window.__pickside?.getRoom?.()), { timeout: 15000 });
  await sleep(400);
  return page.evaluate(() => window.__pickside.getRoom());
}

const results = [];
const pass = (name, detail) => { results.push({ name, ok: true, detail }); console.log('PASS', name, detail || ''); };
const fail = (name, detail) => { results.push({ name, ok: false, detail }); console.error('FAIL', name, detail || ''); };

const browser = await launch();
try {
  const host = await openClient(browser, '하나');
  await host.page.click('[data-testid="create-room"]');
  await host.page.waitForSelector('[data-testid="confirm-create"]');
  const timeInputs = await host.page.$$('input[type="number"]');
  if (timeInputs[0]) {
    await timeInputs[0].click({ clickCount: 3 });
    await timeInputs[0].type('90');
  }
  await host.page.click('[data-testid="confirm-create"]');
  const room = await waitRoom(host.page, 'create');
  await sleep(1200);
  await host.page.screenshot({ path: `${OUT}/lobby-host.png` });

  const avatarBox = await host.page.evaluate(() => {
    const api = window.__pickside;
    const me = api.getRoom().players.find((p) => p.id === api.getSession().playerId);
    return me;
  });
  pass('lobby-camera-shot', room.code);

  const packScreen = await host.page.evaluate(() => {
    const obj = window.__pickside.getRoom().objects.find((o) => o.id === 'pack-mild');
    return window.__pickside.project(obj.position.x, obj.position.y + 0.04, obj.position.z);
  });
  const packPixels = await host.page.evaluate(async () => {
    const canvas = document.querySelector('canvas');
    return Boolean(canvas);
  });
  if (packPixels) pass('pack-canvas', JSON.stringify(packScreen));

  const guests = [];
  for (const [name, view] of [['둘', { width: 1366, height: 768 }], ['셋', { width: 1920, height: 1080 }], ['넷', { width: 1366, height: 768 }]]) {
    const client = await openClient(browser, name, view);
    await client.page.click('[data-testid="join-room"]');
    await client.page.waitForSelector('[data-testid="join-code"]');
    await client.page.type('[data-testid="join-code"]', room.code);
    await client.page.click('[data-testid="confirm-join"]');
    await waitRoom(client.page, name);
    guests.push(client);
  }
  await sleep(800);
  const counts = await Promise.all([host.page, ...guests.map((g) => g.page)].map((p) => p.evaluate(() => window.__pickside.getRoom().players.length)));
  if (counts.every((n) => n === 4)) pass('four-clients', counts.join(','));
  else fail('four-clients', counts.join(','));
  await guests[0].page.screenshot({ path: `${OUT}/lobby-guest-1366.png` });

  const chatText = '한글이 채팅 상자 안에서 줄바꿈되어야 하는 아주 긴 문장입니다. 선택지와 이유가 길어도 글자가 상자 밖으로 나가면 안 됩니다.';
  await host.page.click('[data-testid="chat-input"]');
  await host.page.type('[data-testid="chat-input"]', chatText);
  await host.page.keyboard.press('Enter');
  await sleep(500);
  const chatFit = await guests[0].page.evaluate((expected) => {
    const log = document.querySelector('[data-testid="chat-log"]');
    const line = [...(log?.querySelectorAll('.chat-line') || [])].find((el) => el.textContent?.includes(expected.slice(0, 12)));
    if (!log || !line) return { ok: false, reason: 'missing line' };
    const box = log.getBoundingClientRect();
    const lineBox = line.getBoundingClientRect();
    return {
      ok: line.scrollWidth <= log.clientWidth + 2 && log.scrollWidth <= log.clientWidth + 2 && lineBox.right <= box.right + 2 && lineBox.left >= box.left - 2,
      lineWidth: line.scrollWidth,
      boxWidth: log.clientWidth,
      wrapped: lineBox.height > 24,
      text: line.textContent,
    };
  }, chatText);
  if (chatFit.ok) pass('chat-wrap', JSON.stringify(chatFit));
  else fail('chat-wrap', JSON.stringify(chatFit));
  await guests[0].page.screenshot({ path: `${OUT}/chat-wrap.png` });

  const guest = guests[0];
  const guestId = await guest.page.evaluate(() => window.__pickside.getSession().playerId);
  const guestSeat = await guest.page.evaluate(() => window.__pickside.getRoom().players.find((p) => p.nickname === '둘')?.seat);
  await guest.page.reload({ waitUntil: 'domcontentloaded' });
  await guest.page.waitForFunction(() => window.__pickside?.getRoom?.()?.players?.some((p) => p.nickname === '둘' && p.connected), { timeout: 30000 });
  const restored = await guest.page.evaluate(() => {
    const roomState = window.__pickside.getRoom();
    const me = roomState.players.find((p) => p.id === window.__pickside.getSession().playerId);
    return { id: me?.id, seat: me?.seat, connected: me?.connected, chat: roomState.chat.some((m) => m.text.includes('줄바꿈')), players: roomState.players.length };
  });
  if (restored.id === guestId && restored.seat === guestSeat && restored.connected && restored.chat && restored.players === 4) pass('reconnect-restore', JSON.stringify(restored));
  else fail('reconnect-restore', JSON.stringify({ restored, guestId, guestSeat }));

  await host.page.click('[data-testid="leave-room"]');
  await sleep(800);
  const handoff = await guest.page.evaluate(() => {
    const roomState = window.__pickside.getRoom();
    const me = roomState.players.find((p) => p.id === window.__pickside.getSession().playerId);
    return { hostId: roomState.hostId, me: me?.id, isHost: me?.isHost, start: Boolean(document.querySelector('[data-testid="start-btn"]')) };
  });
  if (handoff.isHost && handoff.hostId === handoff.me && handoff.start) pass('host-handoff', JSON.stringify(handoff));
  else fail('host-handoff', JSON.stringify(handoff));

  const packPos = await guest.page.evaluate(() => {
    const obj = window.__pickside.getRoom().objects.find((o) => o.id === 'pack-romance');
    return window.__pickside.project(obj.position.x, obj.position.y, obj.position.z);
  });
  await guest.page.mouse.click(packPos.x, packPos.y);
  await guest.page.waitForSelector('[data-testid="pack-toggle"]');
  await guest.page.click('[data-testid="pack-toggle"]');
  await guest.page.keyboard.press('Escape');
  for (const client of guests) {
    const ready = await client.page.$('[data-testid="ready-btn"]');
    if (ready) await client.page.click('[data-testid="ready-btn"]');
  }
  await sleep(400);
  await guest.page.click('[data-testid="start-btn"]');
  await guest.page.waitForFunction(() => window.__pickside.getRoom()?.phase === 'draw', { timeout: 10000 });
  const drawer = await guest.page.evaluate(() => {
    const roomState = window.__pickside.getRoom();
    const me = roomState.players.find((p) => p.id === window.__pickside.getSession().playerId);
    return me?.seat === roomState.drawerSeat;
  });
  const actor = drawer ? guest.page : (await Promise.all(guests.map(async (g) => ({
    page: g.page,
    mine: await g.page.evaluate(() => {
      const roomState = window.__pickside.getRoom();
      const me = roomState.players.find((p) => p.id === window.__pickside.getSession().playerId);
      return me?.seat === roomState.drawerSeat;
    }),
  })))).find((x) => x.mine)?.page;
  if (!actor) throw new Error('no drawer');
  await actor.bringToFront();
  await actor.click('[data-testid="draw-btn"]');
  await actor.waitForFunction(() => Boolean(window.__pickside.getRoom()?.currentCard), { timeout: 8000 });
  await sleep(700);
  const cardId = await actor.evaluate(() => window.__pickside.getRoom().currentCard.objectId);
  const cardPos = await actor.evaluate((id) => {
    const obj = window.__pickside.getRoom().objects.find((o) => o.id === id);
    return window.__pickside.project(obj.position.x, obj.position.y, obj.position.z);
  }, cardId);
  await actor.mouse.move(cardPos.x, cardPos.y);
  await actor.keyboard.down('Alt');
  await sleep(400);
  const altOpen = await actor.evaluate(() => Boolean(document.querySelector('[data-testid="alt-zoom"]')));
  const altGuest = await guests.find((g) => g.page !== actor).page.evaluate(() => Boolean(document.querySelector('[data-testid="alt-zoom"], [data-testid="card-detail"]')));
  await actor.screenshot({ path: `${OUT}/alt-zoom.png` });
  await actor.keyboard.up('Alt');
  await sleep(200);
  const altClosed = await actor.evaluate(() => !document.querySelector('[data-testid="alt-zoom"]'));
  if (altOpen && !altGuest && altClosed) pass('alt-zoom', 'local alt zoom opened and closed');
  else fail('alt-zoom', JSON.stringify({ altOpen, altGuest, altClosed }));

  await actor.click('[data-testid="flip-btn"]');
  await actor.waitForFunction(() => window.__pickside.getRoom()?.currentCard?.revealed, { timeout: 8000 });
  await sleep(800);
  const revealedPos = await actor.evaluate(() => {
    const obj = window.__pickside.getRoom().objects.find((o) => o.id === window.__pickside.getRoom().currentCard.objectId);
    return window.__pickside.project(obj.position.x, obj.position.y, obj.position.z);
  });
  const before = await actor.evaluate(() => window.__pickside.getRoom().objects.find((o) => o.id === window.__pickside.getRoom().currentCard.objectId).position);
  await actor.bringToFront();
  await actor.mouse.click(revealedPos.x, revealedPos.y);
  await sleep(400);
  if (!(await actor.$('[data-testid="card-detail"]'))) {
    const again = await actor.evaluate(() => {
      const obj = window.__pickside.getRoom().objects.find((o) => o.id === window.__pickside.getRoom().currentCard.objectId);
      return window.__pickside.project(obj.position.x, obj.position.y, obj.position.z);
    });
    await actor.mouse.click(again.x, again.y);
  }
  try {
    await actor.waitForFunction(() => {
      const canvas = document.querySelector('[data-testid="card-detail"] canvas');
      return Boolean(canvas && canvas.getBoundingClientRect().height > window.innerHeight * 0.68);
    }, { timeout: 12000 });
  } catch (err) {
    const dump = await actor.evaluate(() => {
      const detail = document.querySelector('[data-testid="card-detail"]');
      const canvas = detail?.querySelector('canvas');
      const box = canvas?.getBoundingClientRect();
      return {
        detail: Boolean(detail),
        canvas: Boolean(canvas),
        height: box?.height || 0,
        width: box?.width || 0,
        vh: window.innerHeight,
        vw: window.innerWidth,
      };
    });
    throw new Error(`card detail canvas did not reach 70% height: ${JSON.stringify(dump)}`);
  }
  await sleep(350);
  const detail = await actor.evaluate(() => {
    const el = document.querySelector('[data-testid="card-detail"]');
    const canvas = el?.querySelector('canvas');
    const close = document.querySelector('[data-testid="detail-close"]');
    const box = close?.getBoundingClientRect();
    const hit = box ? document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) : null;
    return {
      open: Boolean(el),
      canvas: Boolean(canvas),
      height: canvas?.getBoundingClientRect().height || 0,
      vh: window.innerHeight,
      closeClear: Boolean(hit && close && (hit === close || close.contains(hit))),
      voteHud: Boolean(document.querySelector('[data-testid="vote-a"]')),
      chat: Boolean(document.querySelector('[data-testid="chat-log"]')),
    };
  });
  const otherOpen = await guests.find((g) => g.page !== actor).page.evaluate(() => Boolean(document.querySelector('[data-testid="card-detail"]')));
  const after = await guests.find((g) => g.page !== actor).page.evaluate(() => window.__pickside.getRoom().objects.find((o) => o.id === window.__pickside.getRoom().currentCard.objectId).position);
  const ratio = detail.height / detail.vh;
  const chatClear = await actor.evaluate(() => {
    const card = document.querySelector('[data-testid="card-detail"] canvas')?.getBoundingClientRect();
    const chat = document.querySelector('[data-testid="chat-panel"]')?.getBoundingClientRect();
    if (!card || !chat) return false;
    return chat.right <= card.left + 4;
  });
  if (detail.open && detail.canvas && ratio >= 0.7 && ratio <= 0.8 && detail.closeClear && !detail.voteHud && detail.chat && chatClear && !otherOpen && Math.hypot(after.x - before.x, after.z - before.z) < 0.001) {
    pass('local-3d-zoom', JSON.stringify({ ratio, otherOpen, closeClear: detail.closeClear, chat: detail.chat, chatClear }));
  } else fail('local-3d-zoom', JSON.stringify({ detail, otherOpen, before, after, ratio, chatClear }));
  await actor.screenshot({ path: `${OUT}/card-detail-host.png` });
  await guests.find((g) => g.page !== actor).page.screenshot({ path: `${OUT}/card-detail-guest.png` });
  await actor.bringToFront();
  const zoomChat = '확대 중에도 채팅이 되어야 합니다. 긴 한글 문장이 카드 글자를 가리지 않고 상자 안에서 줄바꿈됩니다.';
  await actor.click('[data-testid="chat-input"]');
  await actor.type('[data-testid="chat-input"]', zoomChat);
  await actor.keyboard.press('Enter');
  await sleep(400);
  const chatDuringZoom = await guests.find((g) => g.page !== actor).page.evaluate((expected) => {
    const roomState = window.__pickside.getRoom();
    return roomState.chat.some((m) => m.text.includes(expected.slice(0, 10)));
  }, zoomChat);
  const stillOpen = await actor.evaluate(() => Boolean(document.querySelector('[data-testid="card-detail"]')));
  if (chatDuringZoom && stillOpen) pass('chat-during-zoom', 'chat sent while card detail stayed open');
  else fail('chat-during-zoom', JSON.stringify({ chatDuringZoom, stillOpen }));
  await actor.screenshot({ path: `${OUT}/card-detail-chat.png` });
  await actor.mouse.move(960, 420);
  await actor.mouse.wheel({ deltaY: -420 });
  await sleep(250);
  await actor.screenshot({ path: `${OUT}/card-detail-wheel.png` });
  const closeDetail = await actor.$('[data-testid="detail-close"]');
  if (closeDetail) await closeDetail.click();
  await sleep(300);

  for (const client of guests) {
    await client.page.bringToFront();
    await client.page.waitForSelector('[data-testid="vote-a"]', { timeout: 8000 });
    await client.page.$eval('[data-testid="vote-a"]', (el) => el.click());
  }
  await guest.page.waitForFunction(() => window.__pickside.getRoom()?.phase === 'discuss', { timeout: 10000 });
  pass('four-vote-round', await guest.page.evaluate(() => window.__pickside.getRoom().phase));
  await guest.page.screenshot({ path: `${OUT}/reveal.png` });

  const failed = results.filter((r) => !r.ok);
  console.log(JSON.stringify({ passed: results.length - failed.length, failed: failed.length, results }, null, 2));
  if (failed.length) process.exitCode = 1;
} catch (err) {
  console.error(err);
  await hostSafe(browser);
  process.exitCode = 1;
} finally {
  await browser.close();
}

async function hostSafe() {}
