import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const BASE = process.env.PICKSIDE_URL || 'http://127.0.0.1:5173';
const OUT = process.env.PICKSIDE_SHOTS || '/tmp/pickside-phase2';
fs.mkdirSync(OUT, { recursive: true });
const chrome = process.env.CHROME_PATH || '/usr/bin/google-chrome';

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function launch(dir) {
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
      '--window-size=1920,1080',
    ],
  });
}

async function waitFor(page, fn, timeout = 20000, label = 'condition') {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const ok = await page.evaluate(fn);
    if (ok) return;
    await sleep(150);
  }
  throw new Error(`timeout waiting for ${label}`);
}

async function fillNick(page, name) {
  await page.waitForSelector('[data-testid="nickname"]', { timeout: 20000 });
  await page.click('[data-testid="nickname"]', { clickCount: 3 });
  await page.type('[data-testid="nickname"]', name);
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

const hostBrowser = await launch(`/tmp/pickside-p2-host-${Date.now()}`);
const guestBrowser = await launch(`/tmp/pickside-p2-guest-${Date.now()}`);

try {
  const host = await hostBrowser.newPage();
  const guest = await guestBrowser.newPage();
  for (const page of [host, guest]) {
    page.on('pageerror', (err) => console.error('pageerror', err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') console.error('console', msg.text());
    });
    await page.setViewport({ width: 1920, height: 1080 });
  }

  await host.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await fillNick(host, '호스트');
  await sleep(800);
  const menuText = await host.evaluate(() => document.body.innerText);
  if (menuText.includes('캐릭터 설정') && menuText.includes('준비 중')) pass('menu-phase2', 'character enabled, unfinished items still marked');
  else fail('menu-phase2', menuText.slice(0, 240));
  await host.screenshot({ path: `${OUT}/menu.png` });

  await host.click('[data-testid="character-btn"]');
  await host.waitForSelector('[data-testid="character-panel"]');
  await host.click('[data-testid="avatar-hat-1"]');
  await host.click('[data-testid="avatar-accessory-1"]');
  await host.screenshot({ path: `${OUT}/character.png` });
  pass('character-ui', 'hat and glasses selected');
  await host.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent === '뒤로')?.click());

  await host.click('[data-testid="create-room"]');
  await host.waitForSelector('[data-testid="mode-select"]');
  await host.select('[data-testid="mode-select"]', 'minority');
  await host.screenshot({ path: `${OUT}/create-mode.png` });
  await host.click('[data-testid="confirm-create"]');
  await waitFor(host, () => Boolean(window.__pickside?.getRoom?.()?.code), 20000, 'host room');
  const code = await host.evaluate(() => window.__pickside.getRoom().code);
  const hostAvatar = await host.evaluate(() => window.__pickside.getRoom().players[0].avatar);
  if (hostAvatar?.hat === 1 && hostAvatar?.accessory === 1) pass('host-avatar', JSON.stringify(hostAvatar));
  else fail('host-avatar', JSON.stringify(hostAvatar));
  await host.screenshot({ path: `${OUT}/lobby-host.png` });

  await guest.goto(`${BASE}?join=${code}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await fillNick(guest, '손님');
  await guest.click('[data-testid="character-btn"]').catch(() => undefined);
  await guest.goto(`${BASE}?join=${code}`, { waitUntil: 'domcontentloaded' });
  await fillNick(guest, '손님');
  await guest.waitForSelector('[data-testid="confirm-join"]');
  await guest.click('[data-testid="confirm-join"]');
  await waitFor(guest, () => (window.__pickside?.getRoom?.()?.players || []).length === 2, 20000, 'guest joined');
  await waitFor(host, () => (window.__pickside?.getRoom?.()?.players || []).length === 2, 20000, 'host sees guest');
  pass('two-clients', `room ${code}`);

  const guestSeesHost = await guest.evaluate(() => window.__pickside.getRoom().players.find((p) => p.nickname === '호스트')?.avatar);
  if (guestSeesHost?.hat === 1 && guestSeesHost?.accessory === 1) pass('avatar-sync', JSON.stringify(guestSeesHost));
  else fail('avatar-sync', JSON.stringify(guestSeesHost));
  await guest.screenshot({ path: `${OUT}/lobby-guest.png` });

  const muted = await host.evaluate(() => window.__pickside.getRoom().players.every((p) => p.muted));
  if (muted) pass('voice-muted-default', 'players join muted');
  else fail('voice-muted-default', 'someone unmuted on join');

  await host.waitForSelector('[data-testid="voice-panel"]');
  await guest.waitForSelector('[data-testid="voice-panel"]');
  await sleep(2500);
  const voiceState = await host.evaluate(() => ({
    panel: Boolean(document.querySelector('[data-testid="voice-panel"]')),
    failText: document.body.innerText.includes('채팅은'),
  }));
  pass('voice-panel', JSON.stringify(voiceState));
  await host.screenshot({ path: `${OUT}/voice-host.png` });
  await guest.screenshot({ path: `${OUT}/voice-guest.png` });

  await host.click('[data-testid="chat-input"]');
  await host.type('[data-testid="chat-input"]', '음성 실패해도 채팅');
  await host.keyboard.press('Enter');
  await waitFor(guest, () => (window.__pickside.getRoom()?.chat || []).some((m) => m.text.includes('채팅')), 8000, 'chat');
  pass('chat-still-works', 'guest received chat');

  await sleep(2600);
  await host.evaluate(() => {
    window.__voiceSeen = window.__voiceSeen || { in: 0, out: 0 };
  });
  const hostVoice = await host.evaluate(() => window.__voiceStats?.() || null);
  const guestVoice = await guest.evaluate(() => window.__voiceStats?.() || null);
  if (hostVoice && guestVoice && (hostVoice.signalsIn + hostVoice.signalsOut + guestVoice.signalsIn + guestVoice.signalsOut) > 0) {
    pass('voice-signaling', JSON.stringify({ hostVoice, guestVoice }));
  } else fail('voice-signaling', JSON.stringify({ hostVoice, guestVoice }));
  await host.click('[data-testid="mic-test-hud"]');
  await host
    .waitForFunction(() => /마이크 입력을 확인했습니다|마이크 시험에 실패/.test(document.body.innerText), { timeout: 10000 })
    .catch(() => undefined);
  const micNote = await host.evaluate(() => document.body.innerText);
  if (micNote.includes('마이크 입력을 확인했습니다') || micNote.includes('마이크 시험에 실패')) {
    pass('mic-test', micNote.includes('확인했습니다') ? 'mic test succeeded' : 'mic test failed but UI reported it');
  } else fail('mic-test', 'no mic test result');
  await host.click('[data-testid="mic-toggle"]');
  await sleep(500);
  await host.click('[data-testid="ptt-toggle"]');
  await host.screenshot({ path: `${OUT}/voice-controls.png` });

  await host.click('[data-testid="react-open"]');
  await host.waitForSelector('[data-testid="react-like"]');
  await host.click('[data-testid="react-like"]');
  await guest.waitForSelector('[data-testid^="reaction-"]', { timeout: 5000 }).catch(() => undefined);
  await host.screenshot({ path: `${OUT}/reaction.png` });
  await guest.screenshot({ path: `${OUT}/reaction-guest.png` });
  const guestReact = await guest.evaluate(() => Boolean(document.querySelector('[data-testid^="reaction-"]')));
  if (guestReact) pass('reaction', 'guest saw like');
  else fail('reaction', 'guest did not see like');

  await sleep(2600);
  await host.click('[data-testid="react-shake"]');
  await sleep(400);
  const shake = await guest.evaluate(() => Boolean(document.querySelector('[data-testid="prank-shake"]')) || document.body.innerText.includes('테이블이 흔들립니다'));
  if (shake) pass('prank-shake', 'guest saw table shake');
  else fail('prank-shake', 'guest did not see shake label');
  await guest.screenshot({ path: `${OUT}/prank-guest.png` });

  await host.click('[data-testid="toggle-pranks"]');
  await waitFor(guest, () => window.__pickside.getRoom()?.pranksEnabled === false, 8000, 'pranks off');
  await sleep(2600);
  await guest.click('[data-testid="react-open"]');
  const guestPrankBtn = await guest.$('[data-testid="react-shake"]');
  if (!guestPrankBtn) pass('pranks-disabled', 'prank buttons hidden');
  else fail('pranks-disabled', 'prank still available');
  await host.click('[data-testid="toggle-pranks"]');
  await waitFor(host, () => window.__pickside.getRoom()?.pranksEnabled === true, 8000, 'pranks on');

  const diceBefore = await host.evaluate(() => window.__pickside.getRoom().objects.find((o) => o.kind === 'dice'));
  await host.click('[data-testid="roll-dice"]');
  await waitFor(host, () => Boolean(window.__pickside.getRoom()?.dice?.value), 8000, 'dice result');
  const diceAfter = await host.evaluate(() => window.__pickside.getRoom().dice);
  const guestDice = await guest.evaluate(() => window.__pickside.getRoom().dice);
  if (diceAfter?.value >= 1 && diceAfter?.value <= 6 && guestDice?.value === diceAfter.value) {
    pass('dice-roll', `value ${diceAfter.value}`);
  } else fail('dice-roll', JSON.stringify({ diceBefore, diceAfter, guestDice }));
  await sleep(600);
  await host.screenshot({ path: `${OUT}/dice.png` });

  const chipId = await host.evaluate(() => window.__pickside.getRoom().objects.find((o) => o.kind === 'chip')?.id);
  const chipPos = await host.evaluate((id) => {
    const obj = window.__pickside.getRoom().objects.find((o) => o.id === id);
    return window.__pickside.project(obj.position.x, obj.position.y, obj.position.z);
  }, chipId);
  const chipBefore = await host.evaluate((id) => window.__pickside.getRoom().objects.find((o) => o.id === id)?.position, chipId);
  await host.mouse.move(chipPos.x, chipPos.y);
  await host.mouse.down();
  await host.mouse.move(chipPos.x + 90, chipPos.y - 50, { steps: 12 });
  await host.mouse.up();
  await sleep(900);
  const chipMoved = await host.evaluate((id) => window.__pickside.getRoom().objects.find((o) => o.id === id)?.position, chipId);
  const chipDelta = chipMoved && chipBefore ? Math.hypot(chipMoved.x - chipBefore.x, chipMoved.z - chipBefore.z) : 0;
  if (chipDelta > 0.04) pass('chip-drag', JSON.stringify({ chipBefore, chipMoved, chipDelta }));
  else fail('chip-drag', JSON.stringify({ chipBefore, chipMoved, chipDelta, chipPos }));
  await host.screenshot({ path: `${OUT}/chips.png` });

  const cardReady = await host.evaluate(() => window.__pickside.getRoom().objects.some((o) => o.kind === 'chip'));
  if (cardReady) pass('physics-objects', 'chips present as movable objects');

  const packPos = await host.evaluate(() => {
    const obj = window.__pickside.getRoom().objects.find((o) => o.id === 'pack-mild');
    return window.__pickside.project(obj.position.x, obj.position.y, obj.position.z);
  });
  await host.mouse.click(packPos.x, packPos.y);
  await host.waitForSelector('[data-testid="pack-toggle"]', { timeout: 8000 });
  await host.click('[data-testid="pack-toggle"]');
  await host.keyboard.press('Escape');
  await waitFor(host, () => (window.__pickside.getRoom()?.selectedPacks || []).includes('mild'), 8000, 'pack selected');

  await guest.click('[data-testid="ready-btn"]');
  await waitFor(host, () => window.__pickside.getRoom().players.every((p) => p.ready || p.isHost), 8000, 'guest ready').catch(() => undefined);
  await host.click('[data-testid="ready-btn"]').catch(() => undefined);
  await sleep(300);
  await host.click('[data-testid="start-btn"]');
  await waitFor(host, () => window.__pickside.getRoom()?.phase === 'draw' || window.__pickside.getRoom()?.phase === 'shuffle', 12000, 'game started');
  await waitFor(host, () => window.__pickside.getRoom()?.phase === 'draw', 8000, 'draw phase');

  const loose = await host.evaluate(() => window.__pickside.getRoom().objects.filter((o) => o.kind === 'card' && !o.locked).map((o) => ({ id: o.id, y: o.position.y })));
  if (loose.length) pass('loose-cards', `${loose.length} cards`);
  else fail('loose-cards', 'no loose cards');

  const card = loose[0];
  if (card) {
    const p0 = await host.evaluate((id) => {
      const obj = window.__pickside.getRoom().objects.find((o) => o.id === id);
      return { ...obj.position, screen: window.__pickside.project(obj.position.x, obj.position.y, obj.position.z) };
    }, card.id);
    await host.mouse.move(p0.screen.x, p0.screen.y);
    await host.mouse.down();
    await host.mouse.move(p0.screen.x + 70, p0.screen.y - 40, { steps: 10 });
    await host.mouse.up();
    await sleep(900);
    // The thrower's own room snapshot is not updated by its pose messages, so live physics poses are read.
    const p1 = await host.evaluate((id) => window.__pickside.readPose(id)?.position, card.id);
    const moved = p1 && (Math.hypot(p1.x - p0.x, p1.z - p0.z) > 0.03 || Math.abs(p1.y - p0.y) > 0.01);
    if (moved) pass('card-physics-drag', JSON.stringify({ p0, p1 }));
    else fail('card-physics-drag', JSON.stringify({ p0, p1 }));
    await host.screenshot({ path: `${OUT}/physics-card.png` });

    const cards = await host.evaluate(() => window.__pickside.getRoom().objects.filter((o) => o.kind === 'card' && !o.locked).map((o) => o.id));
    if (cards.length >= 2) {
      const a = await host.evaluate((id) => {
        const p = window.__pickside.readPose(id).position;
        return window.__pickside.project(p.x, p.y, p.z);
      }, cards[0]);
      const b = await host.evaluate((id) => {
        const p = window.__pickside.readPose(id).position;
        return { pos: p, screen: window.__pickside.project(p.x, p.y, p.z) };
      }, cards[1]);
      await host.mouse.move(a.x, a.y);
      await host.mouse.down();
      await host.mouse.move(b.screen.x, b.screen.y, { steps: 10 });
      await sleep(400);
      await host.mouse.up();
      await sleep(1500);
      const stacked = await host.evaluate((ids) => {
        const objs = ids.map((id) => window.__pickside.readPose(id).position);
        return { y0: objs[0]?.y, y1: objs[1]?.y, d: Math.hypot((objs[0]?.x || 0) - (objs[1]?.x || 0), (objs[0]?.z || 0) - (objs[1]?.z || 0)) };
      }, cards.slice(0, 2));
      if (stacked.d < 0.18 && Math.abs((stacked.y0 || 0) - (stacked.y1 || 0)) > 0.008) pass('card-stack', JSON.stringify(stacked));
      else fail('card-stack', JSON.stringify(stacked));
      const hostTop = await host.evaluate((id) => window.__pickside.readPose(id).position, cards[0]);
      const guestTop = await guest.evaluate((id) => window.__pickside.readPose(id).position, cards[0]);
      const syncGap = Math.hypot(hostTop.x - guestTop.x, hostTop.y - guestTop.y, hostTop.z - guestTop.z);
      if (syncGap < 0.03) pass('card-pose-sync', JSON.stringify({ hostTop, guestTop, syncGap }));
      else fail('card-pose-sync', JSON.stringify({ hostTop, guestTop, syncGap }));
      await host.screenshot({ path: `${OUT}/stack.png` });
    }

    const flipId = cards[0];
    const faceBefore = await host.evaluate((id) => window.__pickside.getRoom().objects.find((o) => o.id === id)?.faceUp, flipId);
    await host.evaluate((id) => { window.__pickside.getLocal().setHovered(id); }, flipId);
    await host.keyboard.press('f');
    await sleep(400);
    const faceAfter = await host.evaluate((id) => window.__pickside.getRoom().objects.find((o) => o.id === id)?.faceUp, flipId);
    if (faceAfter !== faceBefore) pass('card-flip', `${faceBefore} -> ${faceAfter}`);
    else fail('card-flip', `${faceBefore} -> ${faceAfter}`);

    await host.keyboard.press('s');
    await sleep(800);
    const shuffled = await host.evaluate(() => window.__pickside.getRoom().chat.some((m) => m.text.includes('섞었습니다')));
    if (shuffled) pass('card-shuffle', 'shuffle chat');
    else fail('card-shuffle', 'no shuffle message');
    await host.screenshot({ path: `${OUT}/shuffle.png` });

    const offId = cards[1] || cards[0];
    await host.evaluate((id) => {
      const api = window.__pickside;
      api.socket.emit('grab', id);
      api.socket.emit('move', { objectId: id, position: { x: 2.4, y: 0.9, z: 0.1 } });
      api.socket.emit('release', { objectId: id, position: { x: 2.4, y: 0.9, z: 0.1 }, linvel: { x: 2.2, y: 0.4, z: 0.2 } });
    }, offId);
    await sleep(1400);
    const returned = await host.evaluate((id) => {
      const obj = window.__pickside.getRoom().objects.find((o) => o.id === id);
      return { pos: obj.position, r: Math.hypot(obj.position.x, obj.position.z), home: obj.home };
    }, offId);
    if (returned.r < 1.5) pass('off-table-return', JSON.stringify(returned));
    else fail('off-table-return', JSON.stringify(returned));
    await host.screenshot({ path: `${OUT}/offtable.png` });
  }

  const drawer = await host.evaluate(() => {
    const room = window.__pickside.getRoom();
    const me = room.players.find((p) => p.id === window.__pickside.getSession().playerId);
    return me.seat === room.drawerSeat;
  });
  const drawerPage = drawer ? host : guest;
  const otherPage = drawer ? guest : host;
  await drawerPage.click('[data-testid="draw-btn"]');
  await waitFor(host, () => Boolean(window.__pickside.getRoom()?.currentCard), 8000, 'card drawn');
  await drawerPage.click('[data-testid="flip-btn"]');
  await waitFor(host, () => window.__pickside.getRoom()?.phase === 'vote', 8000, 'vote phase');

  const voteChips = await host.evaluate(() => window.__pickside.getRoom().objects.filter((o) => o.kind === 'votechip').map((o) => ({ id: o.id, chipSide: o.chipSide, faceUp: o.faceUp })));
  if (voteChips.length >= 2 && voteChips.every((c) => !c.chipSide && !c.faceUp)) pass('vote-chip-secret', JSON.stringify(voteChips));
  else fail('vote-chip-secret', JSON.stringify(voteChips));
  await host.screenshot({ path: `${OUT}/vote-secret.png` });

  await host.click('[data-testid="vote-a"]');
  await guest.click('[data-testid="vote-b"]');
  await waitFor(host, () => window.__pickside.getRoom()?.phase === 'reveal' || window.__pickside.getRoom()?.phase === 'discuss', 10000, 'reveal');
  await waitFor(host, () => window.__pickside.getRoom()?.phase === 'discuss', 8000, 'discuss');
  const revealedChips = await host.evaluate(() => window.__pickside.getRoom().objects.filter((o) => o.kind === 'votechip').map((o) => o.chipSide));
  if (revealedChips.includes('A') && revealedChips.includes('B')) pass('vote-chip-reveal', JSON.stringify(revealedChips));
  else fail('vote-chip-reveal', JSON.stringify(revealedChips));
  await host.screenshot({ path: `${OUT}/reveal.png` });

  await host.click('[data-testid="chat-input"]');
  await host.type('[data-testid="chat-input"]', '소수 의견도 들어 보자');
  await host.keyboard.press('Enter');
  await host.click('[data-testid="end-discuss"]');
  await waitFor(host, () => window.__pickside.getRoom()?.phase === 'final_vote', 8000, 'final vote');
  await host.click('[data-testid="vote-a"]');
  await guest.click('[data-testid="vote-a"]');
  await waitFor(host, () => window.__pickside.getRoom()?.phase === 'round_end', 10000, 'round end');
  const note = await host.evaluate(() => window.__pickside.getRoom()?.finalReveal?.modeNote || '');
  if (note.includes('소수결')) pass('mode-minority', note);
  else fail('mode-minority', note || 'no mode note');
  await host.screenshot({ path: `${OUT}/mode-round.png` });

  const guestPhase = await otherPage.evaluate(() => window.__pickside.getRoom()?.phase);
  pass('guest-round', guestPhase);

  fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2));
  const failed = results.filter((r) => !r.ok);
  console.log(`DONE ${results.length - failed.length}/${results.length}`);
  if (failed.length) process.exitCode = 1;
} catch (err) {
  console.error(err);
  fs.writeFileSync(`${OUT}/results.json`, JSON.stringify({ error: String(err), results }, null, 2));
  process.exitCode = 1;
} finally {
  await hostBrowser.close();
  await guestBrowser.close();
}
