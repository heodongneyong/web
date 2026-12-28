import { Howl, Howler } from 'howler';

type SfxName = 'card' | 'dice' | 'chip' | 'vote' | 'reveal' | 'react' | 'click' | 'throw';

const FILES: Record<SfxName, string> = {
  card: '/sfx/card.wav',
  dice: '/sfx/dice.wav',
  chip: '/sfx/chip.wav',
  vote: '/sfx/vote.wav',
  reveal: '/sfx/reveal.wav',
  react: '/sfx/react.wav',
  click: '/sfx/click.wav',
  throw: '/sfx/throw.wav',
};

const howls = new Map<string, Howl>();
let music: Howl | null = null;
let sfxVolume = 0.7;
let musicVolume = 0.28;
let musicWanted = false;

function load(name: string, src: string, loop = false) {
  if (howls.has(name)) return howls.get(name)!;
  const howl = new Howl({
    src: [src],
    loop,
    volume: loop ? musicVolume : sfxVolume,
    html5: false,
    preload: true,
    onloaderror: () => undefined,
    onplayerror: () => undefined,
  });
  howls.set(name, howl);
  return howl;
}

export function setSfxVolume(v: number) {
  sfxVolume = Math.max(0, Math.min(1, v));
  for (const [name, howl] of howls) {
    if (name !== 'music') howl.volume(sfxVolume);
  }
}

export function setMusicVolume(v: number) {
  musicVolume = Math.max(0, Math.min(1, v));
  music?.volume(musicVolume);
  Howler.volume(1);
}

export function playSfx(name: SfxName) {
  try {
    const howl = load(name, FILES[name]);
    howl.volume(sfxVolume);
    howl.play();
  } catch {
    /* missing audio must not break the game */
  }
}

export function startMusic() {
  musicWanted = true;
  try {
    if (!music) {
      music = load('music', '/sfx/music.wav', true);
    }
    music.volume(musicVolume);
    if (!music.playing()) music.play();
  } catch {
    /* missing music must not break the game */
  }
}

export function stopMusic() {
  musicWanted = false;
  try {
    music?.pause();
  } catch {
    /* ignore */
  }
}

export function unlockAudio() {
  try {
    Howler.autoUnlock = true;
    if (musicWanted) startMusic();
  } catch {
    /* ignore */
  }
}

export function tryMissingAudio() {
  try {
    const ghost = new Howl({
      src: ['/sfx/does-not-exist.wav'],
      onloaderror: () => undefined,
    });
    ghost.play();
  } catch {
    /* ignore */
  }
}
