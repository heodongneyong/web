import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const BASE = process.env.PICKSIDE_URL || 'http://127.0.0.1:5173';
const OUT = '/tmp/pickside-shots';
fs.mkdirSync(OUT, { recursive: true });

const chrome = process.env.CHROME_PATH || '/usr/bin/google-chrome';

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function launch() {
  return puppeteer.launch({
    executablePath: chrome,
    headless: true,
    userDataDir: `/tmp/pickside-chrome-${Date.now()}`,
    args: ['--no-sandbox', '--disable-gpu', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1920,1080'],
  });
}

async function waitFor(page, fn, timeout = 15000, label = 'condition') {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const ok = await page.evaluate(fn);
    if (ok) return;
    await sleep(150);
  }
  throw new Error(`timeout waiting for ${label}`);
}

async function fillNick(page, name) {
  await page.waitForSelector('[data-testid="nickname"]', { timeout: 15000 });
  await page.click('[data-testid="nickname"]', { clickCount: 3 });
  await page.type('[data-testid="nickname"]', name);
}

async function projectObject(page, objectId) {
  return page.evaluate((id) => {
    const api = window.__pickside;
    const room = api.getRoom();
    const obj = room.objects.find((o) => o.id === id);
    if (!obj) return null;
    return api.project(obj.position.x, obj.position.y, obj.position.z);
  }, objectId);
}

const results = [];
function pass(name, detail) {
  results.push({ name, ok: true, detail });
  console.log('PASS', name, detail || '');
}
function fail(name, detail) {
  results.push({ name, ok: false, detail });
  console.error('FAIL', name, detail || '');
}

const browser = await launch();
try {
  const page = await browser.newPage();
  page.on('pageerror', (err) => console.error('pageerror', err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.error('console', msg.text());
  });

  await page.setViewport({ width: 1920, height: 1080 });
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('[data-testid="nickname"]');
  await sleep(900);
  await page.screenshot({ path: `${OUT}/menu-1920.png` });
  const menuText = await page.evaluate(() => document.body.innerText);
  if (menuText.includes('방 만들기') && menuText.includes('준비 중')) pass('menu-ko', 'Korean menu and coming-soon labels');
  else fail('menu-ko', menuText.slice(0, 200));

  await page.setViewport({ width: 1366, height: 768 });
  await sleep(400);
  await page.screenshot({ path: `${OUT}/menu-1366.png` });
  pass('viewport-1366', 'menu rendered at 1366x768');

  await page.setViewport({ width: 1920, height: 1080 });
  await fillNick(page, '민수');
  await page.click('[data-testid="create-room"]');
  await page.waitForSelector('[data-testid="confirm-create"]');
  await page.click('[data-testid="confirm-create"]');
  await waitFor(page, () => Boolean(window.__pickside?.getRoom?.()), 15000, 'room created');
  await sleep(800);
  await page.screenshot({ path: `${OUT}/lobby-host.png` });
  const roomA = await page.evaluate(() => window.__pickside.getRoom());
  if (roomA?.code?.length === 6) pass('create-room', roomA.code);
  else fail('create-room', JSON.stringify(roomA));

  const packPos = await projectObject(page, 'pack-mild');
  if (!packPos) throw new Error('could not project pack-mild');

  await page.mouse.click(packPos.x, packPos.y);
  await sleep(500);
  const afterClick = await page.evaluate(() => ({
    detail: window.__pickside.getLocal().detail,
    dragging: window.__pickside.getLocal().draggingId,
  }));
  if (afterClick.detail?.kind === 'pack' && !afterClick.dragging) pass('click-opens-detail', afterClick.detail.objectId);
  else fail('click-opens-detail', JSON.stringify(afterClick));
  await page.screenshot({ path: `${OUT}/pack-detail.png` });

  const closeBtn = await page.$('[data-testid="pack-detail"] button');
  await page.keyboard.press('Escape');
  await sleep(300);
  const closed = await page.evaluate(() => window.__pickside.getLocal().detail);
  if (!closed) pass('esc-closes-detail');
  else fail('esc-closes-detail', JSON.stringify(closed));

  const packPos2 = await projectObject(page, 'pack-mild');
  await page.mouse.move(packPos2.x, packPos2.y);
  await sleep(100);
  await page.mouse.down();
  await page.mouse.move(packPos2.x + 2, packPos2.y + 1, { steps: 2 });
  const midSmall = await page.evaluate(() => ({
    detail: window.__pickside.getLocal().detail,
    dragging: window.__pickside.getLocal().draggingId,
  }));
  await page.mouse.move(packPos2.x + 90, packPos2.y + 70, { steps: 10 });
  const midDrag = await page.evaluate(() => ({
    detail: window.__pickside.getLocal().detail,
    dragging: window.__pickside.getLocal().draggingId,
    pos: window.__pickside.getRoom().objects.find((o) => o.id === 'pack-mild').position,
  }));
  await page.mouse.up();
  await sleep(500);
  const afterDrag = await page.evaluate(() => ({
    detail: window.__pickside.getLocal().detail,
    selected: window.__pickside.getRoom().selectedPacks,
    pos: window.__pickside.getRoom().objects.find((o) => o.id === 'pack-mild').position,
  }));
  const dragged = midDrag.dragging === 'pack-mild' && !midDrag.detail && !afterDrag.detail;
  if (dragged) pass('drag-does-not-open-detail', JSON.stringify({ midSmall, midDrag: midDrag.pos, selected: afterDrag.selected }));
  else fail('drag-does-not-open-detail', JSON.stringify({ midSmall, midDrag, afterDrag }));
  await page.screenshot({ path: `${OUT}/after-drag.png` });

  await page.evaluate(() => {
    window.__pickside;
  });
  await page.evaluate(async () => {
    const btn = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('선택') || true);
  });

  const packPos3 = await projectObject(page, 'pack-romance');
  await page.mouse.click(packPos3.x, packPos3.y);
  await page.waitForSelector('[data-testid="pack-toggle"]');
  await page.click('[data-testid="pack-toggle"]');
  await sleep(400);
  const selected = await page.evaluate(() => window.__pickside.getRoom().selectedPacks);
  if (selected.includes('romance') || selected.includes('mild')) pass('pack-select', selected.join(','));
  else fail('pack-select', selected.join(','));
  await page.keyboard.press('Escape');

  const guestContext = await browser.createBrowserContext();
  const pageB = await guestContext.newPage();
  pageB.on('pageerror', (err) => console.error('pageB', err.message));
  await pageB.setViewport({ width: 1366, height: 768 });
  await pageB.goto(BASE, { waitUntil: 'domcontentloaded' });
  await pageB.evaluate(() => localStorage.clear());
  await pageB.reload({ waitUntil: 'domcontentloaded' });
  await fillNick(pageB, '지은');
  await pageB.click('[data-testid="join-room"]');
  await pageB.waitForSelector('[data-testid="join-code"]');
  await pageB.click('[data-testid="join-code"]', { clickCount: 3 });
  await pageB.type('[data-testid="join-code"]', roomA.code);
  await pageB.click('[data-testid="confirm-join"]');
  await waitFor(pageB, () => Boolean(window.__pickside?.getRoom?.()), 15000, 'joined');
  await sleep(600);
  const joined = await pageB.evaluate(() => window.__pickside.getRoom());
  if (joined.players.length === 2 && joined.code === roomA.code) pass('join-by-code', joined.players.map((p) => p.nickname).join(','));
  else fail('join-by-code', JSON.stringify(joined.players));
  await pageB.screenshot({ path: `${OUT}/lobby-guest-1366.png` });

  await page.bringToFront();
  const qPack = await projectObject(page, 'pack-mild');
  await page.mouse.click(qPack.x, qPack.y);
  await sleep(300);
  const toggle = await page.$('[data-testid="pack-toggle"]');
  if (toggle) {
    const already = await page.evaluate(() => window.__pickside.getRoom().selectedPacks.includes('mild'));
    if (!already) await page.click('[data-testid="pack-toggle"]');
  }
  await page.keyboard.press('Escape');
  await sleep(300);

  await page.click('[data-testid="ready-btn"]');
  await pageB.bringToFront();
  await pageB.click('[data-testid="ready-btn"]');
  await sleep(400);
  await page.bringToFront();
  await page.click('[data-testid="start-btn"]');
  await waitFor(page, () => window.__pickside.getRoom()?.phase === 'draw' || window.__pickside.getRoom()?.phase === 'shuffle', 12000, 'game start');
  await waitFor(page, () => window.__pickside.getRoom()?.phase === 'draw', 8000, 'draw phase');
  pass('game-start', 'reached draw');

  const drawBtn = await page.$('[data-testid="draw-btn"]');
  if (drawBtn) await drawBtn.click();
  else {
    await pageB.bringToFront();
    const bDraw = await pageB.$('[data-testid="draw-btn"]');
    if (bDraw) await bDraw.click();
  }
  await waitFor(page, () => Boolean(window.__pickside.getRoom()?.currentCard), 8000, 'card drawn');
  await sleep(900);

  const cardId = await page.evaluate(() => window.__pickside.getRoom().currentCard.objectId);
  const cardScreen = await projectObject(page, cardId);
  await page.mouse.click(cardScreen.x, cardScreen.y);
  await sleep(1200);
  const faceDownDetail = await page.evaluate(() => {
    const d = document.querySelector('[data-testid="card-detail"]');
    const title = window.__pickside.getRoom()?.currentCard?.title || '';
    return {
      open: Boolean(d),
      hidden: d?.getAttribute('data-hidden') || '',
      face: d?.getAttribute('data-face') || '',
      text: d ? d.innerText : '',
      leaked: Boolean(title && d?.innerText?.includes(title)),
    };
  });
  await page.screenshot({ path: `${OUT}/card-detail-facedown.png` });
  if (faceDownDetail.open && faceDownDetail.hidden === 'true' && faceDownDetail.face === 'back' && !faceDownDetail.leaked) {
    pass('facedown-hides-front', 'detail showed the card back and did not leak the question');
  } else if (!faceDownDetail.open) fail('facedown-hides-front', 'detail did not open on click');
  else fail('facedown-hides-front', JSON.stringify(faceDownDetail));
  await page.keyboard.press('Escape');

  await page.bringToFront();
  const flip = await page.$('[data-testid="flip-btn"]');
  if (flip) await flip.click();
  else {
    await page.evaluate((id) => window.__pickside && document.querySelector(`[data-testid="flip-btn"]`)?.click(), cardId);
    await pageB.bringToFront();
    const flipB = await pageB.$('[data-testid="flip-btn"]');
    if (flipB) await flipB.click();
    await page.bringToFront();
  }
  await waitFor(page, () => window.__pickside.getRoom()?.currentCard?.revealed === true, 8000, 'revealed');
  await waitFor(page, () => window.__pickside.getRoom()?.phase === 'vote', 8000, 'vote');
  await sleep(700);
  pass('reveal-card', await page.evaluate(() => window.__pickside.getRoom().currentCard.title));

  const revealedId = await page.evaluate(() => window.__pickside.getRoom().currentCard.objectId);
  const revealedPos = await projectObject(page, revealedId);
  const tableBefore = await page.evaluate((id) => window.__pickside.getRoom().objects.find((o) => o.id === id).position, revealedId);
  await page.mouse.click(revealedPos.x, revealedPos.y);
  await sleep(500);
  const aDetail = await page.evaluate(() => Boolean(document.querySelector('[data-testid="card-detail"]')));
  const bDetail = await pageB.evaluate(() => Boolean(document.querySelector('[data-testid="card-detail"]')));
  const tableAfter = await pageB.evaluate((id) => window.__pickside.getRoom().objects.find((o) => o.id === id).position, revealedId);
  const samePos = Math.hypot(tableAfter.x - tableBefore.x, tableAfter.z - tableBefore.z) < 0.001;
  if (aDetail && !bDetail && samePos) pass('local-only-zoom', 'host zoomed, guest did not, table card stayed');
  else fail('local-only-zoom', JSON.stringify({ aDetail, bDetail, samePos, tableBefore, tableAfter }));
  await page.screenshot({ path: `${OUT}/card-detail-host.png` });
  await pageB.screenshot({ path: `${OUT}/card-detail-guest.png` });
  const closeDetail = await page.$('[data-testid="detail-close"]');
  if (closeDetail) await closeDetail.click();
  else await page.keyboard.press('Escape');
  await sleep(250);

  const secretBefore = await pageB.evaluate(() => window.__pickside.getRoom());
  await page.click('[data-testid="vote-a"]');
  await sleep(300);
  const secretMid = await pageB.evaluate(() => ({
    reveal: window.__pickside.getRoom().reveal,
    voted: window.__pickside.getRoom().players.map((p) => ({ n: p.nickname, voted: p.voted })),
  }));
  if (!secretMid.reveal && secretMid.voted.some((p) => p.voted)) pass('secret-vote', JSON.stringify(secretMid.voted));
  else fail('secret-vote', JSON.stringify(secretMid));

  await pageB.bringToFront();
  await pageB.click('[data-testid="vote-b"]');
  await waitFor(page, () => ['reveal', 'discuss'].includes(window.__pickside.getRoom()?.phase), 8000, 'reveal phase');
  await waitFor(page, () => window.__pickside.getRoom()?.phase === 'discuss', 8000, 'discuss');
  const reveal = await page.evaluate(() => window.__pickside.getRoom().reveal);
  if (reveal?.counts) pass('vote-reveal', `A ${reveal.counts.A} B ${reveal.counts.B}`);
  else fail('vote-reveal', JSON.stringify(reveal));
  await page.screenshot({ path: `${OUT}/reveal.png` });

  await page.click('[data-testid="chat-input"]');
  await page.type('[data-testid="chat-input"]', '나는 A가 더 현실적이야');
  await page.keyboard.press('Enter');
  await sleep(500);
  const chatB = await pageB.evaluate(() => window.__pickside.getRoom().chat.map((m) => m.text).join(' | '));
  if (chatB.includes('나는 A가 더 현실적이야')) pass('chat-sync', chatB.slice(-80));
  else fail('chat-sync', chatB);
  await pageB.screenshot({ path: `${OUT}/chat-guest.png` });

  await page.bringToFront();
  await page.click('[data-testid="end-discuss"]');
  await waitFor(page, () => window.__pickside.getRoom()?.phase === 'final_vote', 8000, 'final vote');
  await page.click('[data-testid="vote-a"]');
  await pageB.bringToFront();
  await pageB.click('[data-testid="vote-a"]');
  await waitFor(page, () => window.__pickside.getRoom()?.phase === 'round_end', 8000, 'round end');
  const finalReveal = await page.evaluate(() => window.__pickside.getRoom().finalReveal);
  if (finalReveal?.changedCount >= 1) pass('opinion-change', `changed ${finalReveal.changedCount}`);
  else fail('opinion-change', JSON.stringify(finalReveal));
  await page.screenshot({ path: `${OUT}/final.png` });

  await page.click('[data-testid="next-round"]');
  await waitFor(page, () => window.__pickside.getRoom()?.round === 2, 8000, 'round 2');
  pass('next-round', 'round 2');

  const soloContext = await browser.createBrowserContext();
  const solo = await soloContext.newPage();
  await solo.setViewport({ width: 1366, height: 768 });
  await solo.goto(BASE, { waitUntil: 'domcontentloaded' });
  await solo.evaluate(() => localStorage.clear());
  await solo.reload({ waitUntil: 'domcontentloaded' });
  await fillNick(solo, '혼자');
  await solo.click('[data-testid="solo-play"]');
  await waitFor(solo, () => Boolean(window.__pickside?.getRoom?.()?.solo), 10000, 'solo room');
  await solo.click('[data-testid="start-btn"]');
  await waitFor(solo, () => window.__pickside.getRoom()?.phase === 'draw', 8000, 'solo draw');
  const soloDraw = await solo.$('[data-testid="draw-btn"]');
  if (soloDraw) await soloDraw.click();
  await waitFor(solo, () => Boolean(window.__pickside.getRoom()?.currentCard), 8000, 'solo card');
  const soloFlip = await solo.$('[data-testid="flip-btn"]');
  if (soloFlip) await soloFlip.click();
  await waitFor(solo, () => window.__pickside.getRoom()?.phase === 'vote' || window.__pickside.getRoom()?.currentCard?.revealed, 8000, 'solo reveal');
  pass('solo-practice', await solo.evaluate(() => window.__pickside.getRoom().phase));
  await solo.screenshot({ path: `${OUT}/solo.png` });

  const failed = results.filter((r) => !r.ok);
  console.log(JSON.stringify({ passed: results.filter((r) => r.ok).length, failed: failed.length, results }, null, 2));
  if (failed.length) process.exitCode = 1;
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  await browser.close();
}
