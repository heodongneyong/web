import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../client/public/sfx');
fs.mkdirSync(dir, { recursive: true });

function writeWav(name, samples, sampleRate = 22050) {
  const dataSize = samples.length * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE((v * 32767) | 0, 44 + i * 2);
  }
  fs.writeFileSync(path.join(dir, name), buf);
}

function tone(freq, dur, vol = 0.28, sampleRate = 22050, slide = 0) {
  const n = Math.floor(dur * sampleRate);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const f = freq + slide * (i / n);
    const env = Math.min(1, i / 180) * Math.max(0, 1 - i / n);
    out[i] = Math.sin(2 * Math.PI * f * t) * vol * env;
  }
  return out;
}

function noise(dur, vol = 0.18, sampleRate = 22050) {
  const n = Math.floor(dur * sampleRate);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const env = Math.max(0, 1 - i / n);
    out[i] = (Math.random() * 2 - 1) * vol * env;
  }
  return out;
}

function mix(...parts) {
  const n = Math.max(...parts.map((p) => p.length));
  const out = new Float64Array(n);
  for (const p of parts) for (let i = 0; i < p.length; i++) out[i] += p[i];
  return out;
}

function concat(...parts) {
  const n = parts.reduce((s, p) => s + p.length, 0);
  const out = new Float64Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

writeWav('card.wav', mix(noise(0.08, 0.12), tone(420, 0.08, 0.12)));
writeWav('dice.wav', mix(noise(0.22, 0.2), tone(180, 0.18, 0.16, 22050, 80)));
writeWav('chip.wav', mix(tone(880, 0.07, 0.18), tone(1320, 0.05, 0.1)));
writeWav('vote.wav', tone(520, 0.12, 0.2));
writeWav('reveal.wav', concat(tone(392, 0.1, 0.18), tone(523, 0.12, 0.2), tone(659, 0.16, 0.22)));
writeWav('react.wav', tone(740, 0.09, 0.16));
writeWav('click.wav', tone(640, 0.04, 0.12));
writeWav('throw.wav', mix(noise(0.12, 0.14), tone(240, 0.1, 0.1)));

const musicRate = 22050;
const musicLen = musicRate * 8;
const music = new Float64Array(musicLen);
for (let i = 0; i < musicLen; i++) {
  const t = i / musicRate;
  const env = 0.08 + 0.02 * Math.sin(t * 0.7);
  music[i] =
    Math.sin(2 * Math.PI * 196 * t) * env * 0.35 +
    Math.sin(2 * Math.PI * 246.94 * t) * env * 0.22 +
    Math.sin(2 * Math.PI * 293.66 * t) * env * 0.16;
}
writeWav('music.wav', music, musicRate);
console.log('wrote sfx to', dir);
