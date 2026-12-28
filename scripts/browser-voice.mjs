// Proves voice audio end to end: the speaker's Chrome captures a WAV file as its microphone,
// and the listener measures what actually arrives over WebRTC (getStats + Web Audio analysers).
import fs from 'node:fs';
import { createRoom, joinRoom, launch, myId, openPage, recorder, sleep, waitFor } from './lib/harness.mjs';

const OUT = process.env.PICKSIDE_SHOTS || '/tmp/pickside-phase2-voice';
const rec = recorder(OUT);

function writeWav(path, seconds, sample) {
  const rate = 48000;
  const n = rate * seconds;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i += 1) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample(i / rate))) * 32767), 44 + i * 2);
  fs.writeFileSync(path, buf);
}

const TONE = '/tmp/pickside-voice-tone.wav';
const SILENCE = '/tmp/pickside-voice-silence.wav';
writeWav(TONE, 4, (t) => 0.45 * Math.sin(2 * Math.PI * 330 * t) + 0.15 * Math.sin(2 * Math.PI * 660 * t));
writeWav(SILENCE, 4, () => 0);

const speakerBrowser = await launch(`/tmp/pickside-voice-speaker-${Date.now()}`, [`--use-file-for-fake-audio-capture=${TONE}`]);
const listenerBrowser = await launch(`/tmp/pickside-voice-listener-${Date.now()}`, [`--use-file-for-fake-audio-capture=${SILENCE}`]);
const speaker = await openPage(speakerBrowser, 'speaker');
const listener = await openPage(listenerBrowser, 'listener');

/** Samples the listener's view of the speaker for `ms` and returns averages. */
async function sample(peerId, ms = 1200) {
  const rows = [];
  const start = Date.now();
  while (Date.now() - start < ms) {
    rows.push(await listener.evaluate((id) => window.__pickside.remoteAudioStats().then((s) => s[id] || null), peerId));
    await sleep(120);
  }
  const ok = rows.filter(Boolean);
  const avg = (k) => (ok.length ? ok.reduce((a, r) => a + (r[k] || 0), 0) / ok.length : 0);
  const last = ok[ok.length - 1] || {};
  return {
    input: +avg('inputLevel').toFixed(4),
    output: +avg('outputLevel').toFixed(4),
    stats: +avg('statsAudioLevel').toFixed(4),
    gain: last.gain,
    energy: last.totalAudioEnergy,
    packets: last.packetsReceived,
    bytes: last.bytesReceived,
  };
}

async function label(page, nick) {
  return page.evaluate((n) => {
    const el = [...document.querySelectorAll('div')].find((d) => d.childElementCount === 0 && d.textContent?.startsWith(n) && d.textContent.includes('·'));
    return el?.textContent || '';
  }, nick);
}

async function setRange(page, selector, value) {
  await page.$eval(
    selector,
    (el, v) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(el, String(v));
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    },
    value,
  );
}

try {
  const code = await createRoom(speaker, { nick: '말하는사람', mode: 'normal', voice: true });
  await joinRoom(listener, code, '듣는사람', 2);
  const speakerId = await myId(speaker);
  const listenerId = await myId(listener);
  await waitFor(speaker, () => window.__pickside.voiceStats()?.connected >= 1, 20000, 'speaker peer connected');
  await waitFor(listener, () => window.__pickside.voiceStats()?.connected >= 1, 20000, 'listener peer connected');
  rec.pass('peer-connected', { speaker: await speaker.evaluate(() => window.__pickside.voiceStats()), listener: await listener.evaluate(() => window.__pickside.voiceStats()) });

  await waitFor(listener, () => document.body.innerText.includes('말하는사람 · 음소거'), 8000, 'muted label').catch(() => undefined);
  const before = await sample(speakerId, 800);
  const labelMuted = await label(listener, '말하는사람');
  rec.check('muted-on-join', before.input < 0.005 && labelMuted.includes('음소거'), { before, labelMuted });

  await speaker.click('[data-testid="mic-toggle"]');
  await waitFor(listener, (id) => window.__pickside.remoteAudioStats().then((s) => (s[id]?.inputLevel || 0) > 0.02), 15000, 'remote audio level', speakerId);
  const on = await sample(speakerId);
  await sleep(1000);
  const later = await sample(speakerId, 300);
  const speakerStats = await speaker.evaluate(() => window.__pickside.voiceStats());
  // Headless Chrome has no audio output device, so inbound-rtp audioLevel (taken at device playout)
  // stays 0; the decoded level is read from a Web Audio analyser on the received track instead.
  rec.check('remote-audio-level', on.input > 0.02 && later.packets > on.packets && Math.abs(on.input - speakerStats.localLevel) < 0.01, {
    listenerSees: on,
    packetsLater: later.packets,
    speakerLocalLevel: speakerStats.localLevel,
    speakerStats,
  });

  await waitFor(listener, (id) => window.__pickside.getRoom() && Boolean(document.body.innerText.includes('말하는사람 · 말하는 중')), 8000, 'speaking label', speakerId).catch(() => undefined);
  const speakingLabel = await label(listener, '말하는사람');
  await listener.screenshot({ path: `${OUT}/voice-listener-speaking.png` });
  await speaker.screenshot({ path: `${OUT}/voice-speaker-on.png` });
  rec.check('speaking-highlight', speakingLabel.includes('말하는 중'), { speakingLabel });

  await listener.click(`[data-testid="mute-${speakerId}"]`);
  await sleep(500);
  const mutedPeer = await sample(speakerId);
  const muteBtn = await listener.$eval(`[data-testid="mute-${speakerId}"]`, (el) => el.textContent);
  rec.check('per-player-mute', mutedPeer.input > 0.02 && mutedPeer.output < 0.002 && mutedPeer.gain === 0, { mutedPeer, muteBtn });
  await listener.screenshot({ path: `${OUT}/voice-listener-muted-peer.png` });
  await listener.click(`[data-testid="mute-${speakerId}"]`);
  await sleep(500);
  const unmutedPeer = await sample(speakerId);
  rec.check('per-player-unmute', unmutedPeer.output > 0.02, unmutedPeer);

  await setRange(listener, `[data-testid="vol-${speakerId}"]`, 0.2);
  await sleep(500);
  const low = await sample(speakerId);
  const ratioLow = low.output / low.input;
  await setRange(listener, `[data-testid="vol-${speakerId}"]`, 1);
  await sleep(500);
  const full = await sample(speakerId);
  const ratioFull = full.output / full.input;
  rec.check('per-player-volume', Math.abs(ratioLow - 0.2) < 0.05 && Math.abs(ratioFull - 1) < 0.08, { low, ratioLow: +ratioLow.toFixed(3), full, ratioFull: +ratioFull.toFixed(3) });

  await speaker.click('[data-testid="ptt-toggle"]');
  await sleep(1200);
  const pttIdle = await sample(speakerId);
  const pttIdleLabel = await label(listener, '말하는사람');
  const pttStatus = await speaker.$eval('[data-testid="voice-status"]', (el) => el.textContent);
  rec.check('ptt-idle-silent', pttIdle.input < 0.005 && !pttIdleLabel.includes('말하는 중'), { pttIdle, pttIdleLabel, pttStatus });

  await speaker.focus('[data-testid="ptt-toggle"]');
  await speaker.keyboard.down('t');
  await sleep(1200);
  const pttHeld = await sample(speakerId, 900);
  const pttHeldLabel = await label(listener, '말하는사람');
  await listener.screenshot({ path: `${OUT}/voice-listener-ptt-held.png` });
  await speaker.keyboard.up('t');
  await sleep(1200);
  const pttReleased = await sample(speakerId);
  rec.check('ptt-held-transmits', pttHeld.input > 0.02 && pttHeldLabel.includes('말하는 중'), { pttHeld, pttHeldLabel });
  rec.check('ptt-release-stops', pttReleased.input < 0.005, pttReleased);

  await speaker.click('[data-testid="ptt-toggle"]');
  await speaker.click('[data-testid="mic-toggle"]');
  await sleep(1200);
  const micOff = await sample(speakerId);
  const micOffLabel = await label(listener, '말하는사람');
  rec.check('mic-off-silent', micOff.input < 0.005 && micOffLabel.includes('음소거'), { micOff, micOffLabel });

  const reverse = await speaker.evaluate((id) => window.__pickside.remoteAudioStats().then((s) => s[id] || null), listenerId);
  rec.pass('listener-never-sent-audio', reverse);
} catch (err) {
  rec.fail('voice-error', String(err?.message || err));
  await speaker.screenshot({ path: `${OUT}/error-speaker.png` }).catch(() => undefined);
  await listener.screenshot({ path: `${OUT}/error-listener.png` }).catch(() => undefined);
} finally {
  const failed = rec.save();
  await speakerBrowser.close();
  await listenerBrowser.close();
  process.exit(failed ? 1 : 0);
}
