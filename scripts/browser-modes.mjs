// Plays one full round of every game mode with two browser clients (plus a Socket.IO
// third player for 소수결/다수결, where two players can only tie or agree).
import fs from 'node:fs';
import {
  chat,
  createRoom,
  drawAndFlip,
  getRoom,
  joinRoom,
  launch,
  leaveRoom,
  openPage,
  recorder,
  selectPackAndStart,
  sleep,
  socketPlayer,
  vote,
  waitFor,
} from './lib/harness.mjs';

const OUT = process.env.PICKSIDE_SHOTS || '/tmp/pickside-phase2-modes';
const only = process.env.MODES ? process.env.MODES.split(',') : null;
const rec = recorder(OUT);
const conditionBank = fs.readFileSync(new URL('../shared/conditions.ts', import.meta.url), 'utf8');

const hostBrowser = await launch(`/tmp/pickside-modes-host-${Date.now()}`);
const guestBrowser = await launch(`/tmp/pickside-modes-guest-${Date.now()}`);
const host = await openPage(hostBrowser, 'host');
const guest = await openPage(guestBrowser, 'guest');

const phaseIs = (page, phase, label = phase, timeout = 12000) =>
  waitFor(page, (p) => window.__pickside.getRoom()?.phase === p, timeout, `${label}`, phase);

async function firstVote(votes) {
  await phaseIs(host, 'vote');
  for (const [page, choice] of votes) {
    if (page.socket) page.socket.emit('vote', { choice, final: false });
    else await vote(page, choice);
  }
  await phaseIs(host, 'discuss', 'discuss after reveal');
}

async function finalVote(votes, expectPhase = 'round_end') {
  await phaseIs(host, 'final_vote');
  for (const [page, choice] of votes) {
    if (page.socket) page.socket.emit('vote', { choice, final: true });
    else await vote(page, choice);
  }
  await phaseIs(host, expectPhase, `${expectPhase} after final`);
}

async function endDiscuss() {
  await host.waitForSelector('[data-testid="end-discuss"]', { timeout: 8000 });
  await host.click('[data-testid="end-discuss"]');
}

async function finalSummary(page) {
  return page.evaluate(() => {
    const room = window.__pickside.getRoom();
    return {
      phase: room.phase,
      counts: room.finalReveal?.counts,
      changedCount: room.finalReveal?.changedCount,
      winner: room.finalReveal?.winner ?? null,
      modeNote: room.finalReveal?.modeNote || '',
      shownNote: document.querySelector('[data-testid="mode-note"]')?.textContent || '',
      panel: Boolean(document.querySelector('[data-testid="final-panel"]')),
    };
  });
}

async function setup(mode, withBot = false) {
  await leaveRoom(host);
  await leaveRoom(guest);
  const code = await createRoom(host, { nick: '호스트', mode, voice: false });
  await joinRoom(guest, code, '손님', 2);
  let bot = null;
  if (withBot) {
    bot = await socketPlayer(code, '셋째');
    await waitFor(host, () => window.__pickside.getRoom().players.length === 3, 8000, 'bot joined');
  }
  const label = await host.$eval('[data-testid="mode-label"]', (el) => el.textContent);
  await selectPackAndStart(host, [guest], bot ? [bot] : []);
  await drawAndFlip([host, guest]);
  return { code, bot, label };
}

const modes = {
  async normal() {
    const { label } = await setup('normal');
    await firstVote([[host, 'A'], [guest, 'B']]);
    await chat(host, 'A가 낫다고 봐요');
    await endDiscuss();
    await finalVote([[host, 'A'], [guest, 'B']]);
    const h = await finalSummary(host);
    const g = await finalSummary(guest);
    await host.screenshot({ path: `${OUT}/mode-normal-end.png` });
    rec.check('normal-round-end', h.phase === 'round_end' && h.counts.A === 1 && h.counts.B === 1 && h.changedCount === 0 && !h.modeNote && h.panel && g.phase === 'round_end', { label, host: h, guest: g });
    await host.click('[data-testid="next-round"]');
    await phaseIs(host, 'draw', 'round 2 draw');
    const r2 = await getRoom(guest);
    rec.check('normal-next-round', r2.round === 2 && r2.phase === 'draw', { round: r2.round, phase: r2.phase, drawerSeat: r2.drawerSeat });
  },

  async persuade() {
    const { label } = await setup('persuade');
    await firstVote([[host, 'A'], [guest, 'B']]);
    const hud = await host.evaluate(() => document.body.innerText.includes('설득'));
    await chat(host, 'A로 넘어와 주세요');
    await chat(guest, '설득됐어요');
    await endDiscuss();
    await finalVote([[host, 'A'], [guest, 'A']]);
    const h = await finalSummary(host);
    const g = await finalSummary(guest);
    await guest.screenshot({ path: `${OUT}/mode-persuade-end.png` });
    rec.check('persuade-score', h.modeNote === '설득으로 마음이 바뀐 사람 1명' && h.changedCount === 1 && g.shownNote === h.modeNote && hud, { label, hudShowsPersuade: hud, host: h, guest: g });
  },

  async minority() {
    const { label, bot } = await setup('minority', true);
    await firstVote([[host, 'A'], [guest, 'A'], [bot, 'B']]);
    await endDiscuss();
    await finalVote([[host, 'A'], [guest, 'A'], [bot, 'B']]);
    const h = await finalSummary(host);
    const g = await finalSummary(guest);
    await host.screenshot({ path: `${OUT}/mode-minority-end.png` });
    rec.check('minority-winner', h.winner === 'B' && h.modeNote === '소수결 승자 B' && g.shownNote === h.modeNote, { label, host: h, guest: g });
    bot.close();
  },

  async majority() {
    const { label, bot } = await setup('majority', true);
    await firstVote([[host, 'A'], [guest, 'B'], [bot, 'B']]);
    await endDiscuss();
    await finalVote([[host, 'A'], [guest, 'A'], [bot, 'B']]);
    const h = await finalSummary(host);
    const g = await finalSummary(guest);
    await host.screenshot({ path: `${OUT}/mode-majority-end.png` });
    rec.check('majority-winner', h.winner === 'A' && h.modeNote === '다수결 승자 A' && h.changedCount === 1 && g.shownNote === h.modeNote, { label, host: h, guest: g });
    bot.close();
  },

  async predict() {
    const { label } = await setup('predict');
    await phaseIs(host, 'predict');
    await host.screenshot({ path: `${OUT}/mode-predict-phase.png` });
    await host.click('[data-testid="predict-b"]');
    await guest.click('[data-testid="predict-b"]');
    await firstVote([[host, 'A'], [guest, 'B']]);
    await sleep(300);
    const reveal = await host.evaluate(() => ({
      votedFlags: window.__pickside.getRoom().players.map((p) => p.voted),
      labels: [...document.querySelectorAll('div')].filter((d) => d.childElementCount === 0 && /투표 완료/.test(d.textContent || '')).map((d) => d.textContent),
      predictions: window.__pickside.getRoom().reveal?.predictions,
      text: document.querySelector('[data-testid="reveal-panel"]')?.innerText || '',
    }));
    await host.screenshot({ path: `${OUT}/mode-predict-reveal.png` });
    const hits = (reveal.predictions || []).filter((p) => p.correct).length;
    rec.check('predict-reveal', reveal.predictions?.length === 2 && hits === 1 && reveal.text.includes('적중') && reveal.text.includes('빗나감'), reveal);
    const labelsCleared = await waitFor(
      host,
      () => ![...document.querySelectorAll('div')].some((d) => d.childElementCount === 0 && /투표 완료/.test(d.textContent || '')),
      3000,
      'vote labels cleared',
    ).then(() => true, () => false);
    rec.check('predict-labels-reset', labelsCleared, { labelsCleared });
    await endDiscuss();
    await finalVote([[host, 'A'], [guest, 'B']]);
    const h = await finalSummary(host);
    const g = await finalSummary(guest);
    rec.check('predict-score', h.modeNote === '친구 예측 적중 1/2' && g.shownNote === h.modeNote, { label, host: h, guest: g });
  },

  async forced() {
    const { label } = await setup('forced');
    await firstVote([[host, 'A'], [guest, 'B']]);
    await chat(host, 'A인 이유는 이렇습니다');
    await endDiscuss();
    await sleep(900);
    const blocked = await host.evaluate(() => ({
      phase: window.__pickside.getRoom().phase,
      debate: window.__pickside.getRoom().debateReady,
      status: document.querySelector('[data-testid="debate-status"]')?.textContent || '',
      text: document.body.innerText.includes('모두가 한 마디 이상'),
    }));
    await host.screenshot({ path: `${OUT}/mode-forced-blocked.png` });
    rec.check('forced-blocks-silent', blocked.phase === 'discuss' && blocked.status === '변론 1/2' && blocked.text, blocked);
    await chat(guest, 'B를 고른 이유를 말할게요');
    await waitFor(host, () => document.querySelector('[data-testid="debate-status"]')?.textContent === '변론 2/2', 5000, 'debate 2/2');
    await endDiscuss();
    await finalVote([[host, 'A'], [guest, 'B']]);
    const h = await finalSummary(host);
    const g = await finalSummary(guest);
    rec.check('forced-round-end', h.modeNote === '강제 변론 라운드가 끝났습니다.' && g.shownNote === h.modeNote, { label, host: h, guest: g });
  },

  async unanimous() {
    const { label } = await setup('unanimous');
    await firstVote([[host, 'A'], [guest, 'B']]);
    await endDiscuss();
    await finalVote([[host, 'A'], [guest, 'B']], 'discuss');
    const retry = await guest.evaluate(() => ({
      tries: window.__pickside.getRoom().unanimousTries,
      hud: document.querySelector('[data-testid="unanimous-tries"]')?.textContent || '',
      chat: window.__pickside.getRoom().chat.some((m) => m.text.includes('아직 만장일치가 아닙니다')),
    }));
    await guest.screenshot({ path: `${OUT}/mode-unanimous-retry.png` });
    rec.check('unanimous-retry', retry.tries === 1 && retry.hud === '만장일치 재토론 1/2' && retry.chat, retry);
    await endDiscuss();
    await finalVote([[host, 'A'], [guest, 'A']]);
    const h = await finalSummary(host);
    rec.check('unanimous-success', h.modeNote === '만장일치 성공' && h.counts.A === 2, { label, host: h });
    await host.screenshot({ path: `${OUT}/mode-unanimous-success.png` });

    await host.click('[data-testid="next-round"]');
    await phaseIs(host, 'draw', 'round 2 draw');
    await drawAndFlip([host, guest]);
    await firstVote([[host, 'A'], [guest, 'B']]);
    for (let i = 1; i <= 2; i += 1) {
      await endDiscuss();
      await finalVote([[host, 'A'], [guest, 'B']], 'discuss');
    }
    await endDiscuss();
    await finalVote([[host, 'A'], [guest, 'B']]);
    const f = await finalSummary(guest);
    await guest.screenshot({ path: `${OUT}/mode-unanimous-fail.png` });
    rec.check('unanimous-fail-after-two-retries', f.modeNote === '만장일치에 이르지 못했습니다' && f.phase === 'round_end', f);
  },

  async condition() {
    const { label } = await setup('condition');
    await phaseIs(host, 'vote');
    const cond = await guest.evaluate(() => ({
      condition: window.__pickside.getRoom().condition,
      hud: document.querySelector('[data-testid="condition-text"]')?.textContent || '',
    }));
    await guest.screenshot({ path: `${OUT}/mode-condition-vote.png` });
    const fromBank = Boolean(cond.condition) && conditionBank.includes(`'${cond.condition}'`);
    rec.check('condition-from-local-bank', fromBank && cond.hud === `조건 · ${cond.condition}`, { ...cond, openaiKey: Boolean(process.env.OPENAI_API_KEY) });
    await firstVote([[host, 'A'], [guest, 'B']]);
    await endDiscuss();
    await finalVote([[host, 'B'], [guest, 'B']]);
    const h = await finalSummary(host);
    const g = await finalSummary(guest);
    rec.check('condition-round-end', h.modeNote === `조건: ${cond.condition}` && g.shownNote === h.modeNote, { label, host: h, guest: g });
    await host.screenshot({ path: `${OUT}/mode-condition-end.png` });
  },
};

try {
  for (const [mode, run] of Object.entries(modes)) {
    if (only && !only.includes(mode)) continue;
    console.log(`--- ${mode}`);
    try {
      await run();
    } catch (err) {
      rec.fail(`${mode}-error`, String(err?.message || err));
      await host.screenshot({ path: `${OUT}/error-${mode}-host.png` }).catch(() => undefined);
      await guest.screenshot({ path: `${OUT}/error-${mode}-guest.png` }).catch(() => undefined);
    }
  }
} finally {
  const failed = rec.save();
  await hostBrowser.close();
  await guestBrowser.close();
  process.exit(failed ? 1 : 0);
}
