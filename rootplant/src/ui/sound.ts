/**
 * UI sounds for the panel (Web Audio, no dependencies).
 *
 * - Detent ticks for knobs, faders and detented switches: a short band-passed noise burst,
 *   with a little random pitch so repeated ticks do not sound identical.
 * - Click for toggles and radio keys; a lower thunk for push buttons.
 * - Sound is on from the start at SOUND_VOLUME, unless the panel is embedded in a host (RP-ARC-008): then it is off
 *   until the user switches it on. Browsers only allow audio after a user gesture,
 *   so the first click or key press starts the audio context.
 * - No AudioContext (tests, old browsers): every call is a silent no-op.
 */

export const SOUND_VOLUME = 0.2;

type AudioCtor = typeof AudioContext;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let unlockInstalled = false;
let soundEnabled = true;

/** Turns every sound on or off. Off, each call is a silent no-op. Not stored (RP-ARC-008). */
export function setSoundEnabled(on: boolean): void {
  soundEnabled = on;
}

export function isSoundEnabled(): boolean {
  return soundEnabled;
}

function ensureContext(): AudioContext | null {
  if (ctx) return ctx;
  const g = globalThis as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor };
  const Ctor = g.AudioContext ?? g.webkitAudioContext;
  if (!Ctor) return null;
  try {
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = SOUND_VOLUME;
    master.connect(ctx.destination);
  } catch {
    ctx = null;
    master = null;
  }
  return ctx;
}

/** Starts audio after the first user gesture. Safe to call more than once. */
export function unlockSound(): void {
  const c = ensureContext();
  if (c && c.state === 'suspended') void c.resume();
}

/** Listens once for the first pointer or key press anywhere on the page. */
export function installSoundUnlock(root: Document | HTMLElement = document): void {
  if (unlockInstalled) return;
  unlockInstalled = true;
  const onFirstGesture = () => {
    unlockSound();
    root.removeEventListener('pointerdown', onFirstGesture, true);
    root.removeEventListener('keydown', onFirstGesture, true);
  };
  root.addEventListener('pointerdown', onFirstGesture, true);
  root.addEventListener('keydown', onFirstGesture, true);
}

/** Push buttons (Generate, Download, Lift cover, ...) play the thunk on press. Delegated, so new buttons need no wiring. */
export function installButtonSounds(root: Document | HTMLElement = document): void {
  root.addEventListener('pointerdown', (ev) => {
    const target = ev.target as Element | null;
    if (target?.closest?.('.rp-btn, .rp-btn-primary, .rp-btn-eject, .rp-link-btn, .rp-safety-cover-btn')) {
      playThunk();
    }
  });
}

function ready(): { c: AudioContext; out: GainNode } | null {
  if (!soundEnabled) return null;
  const c = ensureContext();
  if (!c || !master || c.state !== 'running') return null;
  return { c, out: master };
}

/** Shortest gap between two detent ticks, so a fast turn gives a steady run of clicks, not a buzz. */
const DETENT_MIN_GAP_S = 0.06;
/** Set by ear by the owner, down from the earlier 0.9. */
const DETENT_LEVEL = 0.8;
let lastDetentAt = -Infinity;

/** A detent tick: one notch of a knob or detented switch. */
export function playDetent(): void {
  const r = ready();
  if (!r) return;
  const { c, out } = r;
  if (c.currentTime - lastDetentAt < DETENT_MIN_GAP_S) return;
  lastDetentAt = c.currentTime;
  const len = Math.floor(c.sampleRate * 0.03);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.2));
  }
  const src = c.createBufferSource();
  src.buffer = buf;
  const band = c.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 1100 + Math.random() * 500;
  band.Q.value = 6;
  const gain = c.createGain();
  gain.gain.value = DETENT_LEVEL;
  src.connect(band);
  band.connect(gain);
  gain.connect(out);
  src.start();
}

/** A short click for toggles and radio keys. */
export function playClick(): void {
  const r = ready();
  if (!r) return;
  const { c, out } = r;
  const osc = c.createOscillator();
  osc.type = 'sine';
  osc.frequency.value = 1600;
  const gain = c.createGain();
  const now = c.currentTime;
  gain.gain.setValueAtTime(0.5, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
  osc.connect(gain);
  gain.connect(out);
  osc.start(now);
  osc.stop(now + 0.035);
}

/** A lower, softer thunk for push buttons. */
export function playThunk(): void {
  const r = ready();
  if (!r) return;
  const { c, out } = r;
  const osc = c.createOscillator();
  osc.type = 'triangle';
  osc.frequency.value = 220;
  const gain = c.createGain();
  const now = c.currentTime;
  gain.gain.setValueAtTime(0.45, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
  osc.connect(gain);
  gain.connect(out);
  osc.start(now);
  osc.stop(now + 0.09);
}

/** The swoosh stops this long after the part last moved, so it lasts exactly as long as the movement. */
const SWOOSH_IDLE_MS = 110;
/** Seconds the fade takes once the part has stopped. */
const SWOOSH_RELEASE_S = 0.36;
/** Resonances of the slide: they settle while the part moves and fall together as it stops. One stays where it is. */
const SWOOSH_BANDS = [
  { from: 1030, hold: 700, to: 330, q: 5, level: 1 },
  { from: 720, hold: 500, to: 280, q: 6, level: 0.8 },
  { from: 1400, hold: 1400, to: 1400, q: 7, level: 0.35 },
];
/** About 15 % of the level that matched the earlier one-shot swoosh: at that level a sustained slide was too loud. */
const SWOOSH_LEVEL = 0.125;
/** The steady level while the part keeps moving, relative to the first peak. */
const SWOOSH_SUSTAIN = 0.6;

interface SwooshVoice {
  src: AudioBufferSourceNode;
  env: GainNode;
  bands: Array<{ node: BiquadFilterNode; hold: number; to: number }>;
}

function startSwoosh(c: BaseAudioContext, out: AudioNode, now: number): SwooshVoice {
  // One second of noise on a loop: the sound has no length of its own.
  const len = c.sampleRate;
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = buf;
  src.loop = true;

  const env = c.createGain();
  env.gain.setValueAtTime(0, now);
  env.gain.linearRampToValueAtTime(SWOOSH_LEVEL, now + 0.02);
  env.gain.linearRampToValueAtTime(SWOOSH_LEVEL * SWOOSH_SUSTAIN, now + 0.16);
  // A band-pass has wide skirts: this keeps the energy where the slide has it, below about 1400 Hz.
  const top = c.createBiquadFilter();
  top.type = 'lowpass';
  top.frequency.value = 1500;
  top.Q.value = 0.5;
  env.connect(top);
  top.connect(out);

  // A little random pitch, so repeated slides do not sound identical, as with the detent ticks.
  const detune = 0.95 + Math.random() * 0.1;
  const bands = SWOOSH_BANDS.map((b) => {
    const node = c.createBiquadFilter();
    node.type = 'bandpass';
    node.Q.value = b.q;
    node.frequency.setValueAtTime(b.from * detune, now);
    node.frequency.exponentialRampToValueAtTime(b.hold * detune, now + 0.2);
    const level = c.createGain();
    level.gain.value = b.level;
    src.connect(node);
    node.connect(level);
    level.connect(env);
    return { node, hold: b.hold * detune, to: b.to * detune };
  });
  src.start(now);
  return { src, env, bands };
}

/**
 * The fade and the falling pitch. A running context reads where the sound is now. An offline one has no "now" to read
 * before it renders, so it passes `planned` and fades from the steady level.
 */
function releaseSwoosh(v: SwooshVoice, now: number, planned = false): void {
  const from = planned ? SWOOSH_LEVEL * SWOOSH_SUSTAIN : Math.max(v.env.gain.value, 0.001);
  v.env.gain.cancelScheduledValues(now);
  v.env.gain.setValueAtTime(from, now);
  v.env.gain.exponentialRampToValueAtTime(Math.min(from, SWOOSH_LEVEL * 0.08), now + SWOOSH_RELEASE_S - 0.015);
  v.env.gain.linearRampToValueAtTime(0, now + SWOOSH_RELEASE_S);
  for (const b of v.bands) {
    const f = planned ? b.hold : b.node.frequency.value;
    b.node.frequency.cancelScheduledValues(now);
    b.node.frequency.setValueAtTime(f, now);
    b.node.frequency.exponentialRampToValueAtTime(b.to, now + SWOOSH_RELEASE_S - 0.03);
  }
  v.src.stop(now + SWOOSH_RELEASE_S);
}

/** One whole slide of `moveSeconds`, scheduled up front, so the sound can be rendered offline and measured. */
export function buildSwoosh(c: BaseAudioContext, out: AudioNode, now: number, moveSeconds = 0.11): void {
  releaseSwoosh(startSwoosh(c, out, now), now + moveSeconds, true);
}

let voice: SwooshVoice | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;

/** The part has stopped: the sound fades. Safe to call when nothing is playing. */
export function stopSwoosh(): void {
  if (idleTimer !== null) clearTimeout(idleTimer);
  idleTimer = null;
  if (!voice) return;
  const r = ready();
  if (r) releaseSwoosh(voice, r.c.currentTime);
  voice = null;
}

/** The part moved. Call it on every movement: the sound starts once and lasts until the movement ends. */
export function playSwoosh(): void {
  const r = ready();
  if (!r) return;
  if (!voice) voice = startSwoosh(r.c, r.out, r.c.currentTime);
  if (idleTimer !== null) clearTimeout(idleTimer);
  idleTimer = setTimeout(stopSwoosh, SWOOSH_IDLE_MS);
}
