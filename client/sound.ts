// Geräusche, live im Browser erzeugt (WebAudio) – keine Sounddateien, nichts wird geladen.
const KEY = 'kneipe-sound';
export const soundOn = () => localStorage.getItem(KEY) !== '0';
export function setSound(on: boolean) {
  localStorage.setItem(KEY, on ? '1' : '0');
}

let ctx: AudioContext | null = null;
let master: GainNode | null = null;

function ac(): AudioContext | null {
  if (!soundOn()) return null;
  if (!ctx) {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
    master = ctx.createGain();
    master.gain.value = 0.45;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}
// Browser erlauben Ton erst nach einer Berührung
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { if (soundOn()) ac(); }, { once: true, capture: true });

interface ToneOpts { type?: OscillatorType; gain?: number; delay?: number; slideTo?: number; attack?: number; vibrato?: number }
function tone(freq: number, dur: number, o: ToneOpts = {}) {
  const c = ac();
  if (!c || !master) return;
  const t0 = c.currentTime + (o.delay ?? 0);
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(freq, t0);
  if (o.slideTo) osc.frequency.exponentialRampToValueAtTime(o.slideTo, t0 + dur);
  if (o.vibrato) {
    const lfo = c.createOscillator();
    const lg = c.createGain();
    lfo.frequency.value = o.vibrato;
    lg.gain.value = freq * 0.06;
    lfo.connect(lg).connect(osc.frequency);
    lfo.start(t0);
    lfo.stop(t0 + dur + 0.05);
  }
  const peak = o.gain ?? 0.2;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + (o.attack ?? 0.005));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

let noiseBuf: AudioBuffer | null = null;
function noise(dur: number, o: { gain?: number; delay?: number; freq?: number; filter?: BiquadFilterType } = {}) {
  const c = ac();
  if (!c || !master) return;
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t0 = c.currentTime + (o.delay ?? 0);
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  const f = c.createBiquadFilter();
  f.type = o.filter ?? 'highpass';
  f.frequency.value = o.freq ?? 3000;
  const g = c.createGain();
  g.gain.setValueAtTime(o.gain ?? 0.3, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t0);
  src.stop(t0 + dur + 0.02);
}

const notes = (freqs: number[], step: number, o: ToneOpts = {}) => freqs.forEach((f, i) => tone(f, step * 1.6, { ...o, delay: (o.delay ?? 0) + i * step }));

export const sfx = {
  /** Fingerschnipp gegen den Kronkorken. */
  flick(v = 0.6) {
    noise(0.045, { gain: 0.25 + v * 0.35, freq: 2500 });
    tone(1900, 0.04, { type: 'square', gain: 0.06 + v * 0.06, slideTo: 900 });
  },
  /** Kronkorken gegen Kronkorken: blechernes Klacken. */
  clack(v = 0.5) {
    const g = 0.05 + v * 0.18;
    tone(2700 + Math.random() * 400, 0.06, { type: 'square', gain: g * 0.6 });
    tone(4100 + Math.random() * 500, 0.05, { type: 'triangle', gain: g * 0.5 });
    noise(0.03, { gain: g, freq: 4200, filter: 'bandpass' });
  },
  /** Korken gegen Flasche: Glasklirren. */
  clink(v = 0.6) {
    const g = 0.06 + v * 0.16;
    tone(2250, 0.55, { gain: g });
    tone(3320, 0.4, { gain: g * 0.7 });
    tone(4780, 0.28, { gain: g * 0.45 });
  },
  /** Korken rutscht durch den Leberknaller. */
  goal() {
    sfx.clink(1);
    tone(220, 0.5, { type: 'sawtooth', gain: 0.1, slideTo: 90, delay: 0.08 });
  },
  /** Korken fliegt vom Tisch: fällt, dann klackert er auf den Boden. */
  off() {
    tone(760, 0.42, { gain: 0.12, slideTo: 150 });
    tone(95, 0.14, { gain: 0.25, slideTo: 50, delay: 0.45 });
    noise(0.07, { gain: 0.2, freq: 500, filter: 'lowpass', delay: 0.45 });
    sfx.clack(0.25);
  },
  points(n: number) {
    notes([523, 659, 784].slice(0, Math.max(1, n)), 0.09, { type: 'square', gain: 0.07 });
  },
  three() {
    notes([523, 659, 784, 1047], 0.09, { type: 'square', gain: 0.08 });
    tone(1047, 0.5, { type: 'square', gain: 0.07, delay: 0.36, vibrato: 7 });
  },
  /** Leberknaller-Ansage: tiefes Tröten. */
  leberknaller() {
    tone(233, 0.32, { type: 'sawtooth', gain: 0.12 });
    tone(175, 0.55, { type: 'sawtooth', gain: 0.12, delay: 0.3, vibrato: 6 });
  },
  /** Omern: Schiri-Pfiff. */
  omer() {
    tone(2900, 0.18, { gain: 0.12, vibrato: 32 });
    tone(2900, 0.45, { gain: 0.12, vibrato: 32, delay: 0.24 });
  },
  win() {
    notes([523, 659, 784, 1047, 784, 1047], 0.12, { type: 'square', gain: 0.08 });
    tone(1319, 0.8, { type: 'square', gain: 0.07, delay: 0.75, vibrato: 6 });
  },
  /** Anstoßen: zwei Gläser. */
  prost() {
    sfx.clink(0.7);
    setTimeout(() => sfx.clink(0.5), 130);
  },
  gulp() {
    tone(190, 0.12, { gain: 0.22, slideTo: 85 });
    tone(170, 0.12, { gain: 0.18, slideTo: 80, delay: 0.16 });
  },
  pop() {
    tone(620, 0.07, { gain: 0.12, slideTo: 1150 });
  },
  turn() {
    tone(880, 0.1, { type: 'triangle', gain: 0.1 });
    tone(1320, 0.14, { type: 'triangle', gain: 0.1, delay: 0.1 });
  },
};

/** Passendes Geräusch zu einer Ansage. */
export function announceSound(text: string) {
  if (/LEBERKNALLER/.test(text)) sfx.leberknaller();
  else if (/OMERT/.test(text)) sfx.omer();
  else if (/GEWINNT|REVANCHE/.test(text)) sfx.win();
  else if (/^\+3/.test(text)) sfx.three();
  else if (/^\+(\d)/.test(text)) sfx.points(Number(text.match(/^\+(\d)/)![1]));
  else if (/^Prost/.test(text)) sfx.prost();
  else if (/Abgewehrt|Bonus|ausgetrunken/.test(text)) sfx.points(2);
}
