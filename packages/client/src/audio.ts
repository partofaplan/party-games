/**
 * All of the game's sound, synthesized in the browser: no audio files to license or load.
 *
 * Music is a small D-minor waltz played by a lookahead scheduler, arranged differently for
 * each mood (the lobby's music box, a quieter version under table talk, a ticking ostinato
 * for votes, and a drone with stray notes at night). Effects are one-shot recipes built from
 * oscillators and filtered noise. Only the TV makes sound; a room full of phones would not help.
 */

export type Mood = 'silent' | 'lobby' | 'day' | 'tense' | 'night';
export type Sfx =
  | 'thunder' | 'bell' | 'creak' | 'sting' | 'knock' | 'drumroll' | 'killer' | 'innocent' | 'locked'
  | 'tick' | 'pop' | 'chime' | 'win' | 'lose' | 'page';

const PREFS_KEY = 'manor:sound';
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

// Eight bars of 3/4: Dm, Dm, Gm, A7, Dm, Bb, Gm, A7.
const BARS: { bass: number; chord: number[]; tune: [beat: number, midi: number, beats: number][] }[] = [
  { bass: 38, chord: [50, 53, 57], tune: [[0, 74, 1], [1, 77, 1], [2, 81, 1]] },
  { bass: 38, chord: [50, 53, 57], tune: [[0, 81, 1.5], [1.5, 79, 0.5], [2, 77, 1]] },
  { bass: 43, chord: [55, 58, 62], tune: [[0, 79, 1], [1, 82, 1], [2, 79, 1]] },
  { bass: 45, chord: [55, 61, 64], tune: [[0, 76, 2], [2, 73, 1]] },
  { bass: 38, chord: [50, 53, 57], tune: [[0, 74, 1], [1, 77, 1], [2, 81, 1]] },
  { bass: 46, chord: [53, 58, 62], tune: [[0, 82, 1.5], [1.5, 81, 0.5], [2, 77, 1]] },
  { bass: 43, chord: [55, 58, 62], tune: [[0, 79, 1], [1, 77, 1], [2, 76, 1]] },
  { bass: 45, chord: [55, 61, 64], tune: [[0, 73, 1], [1, 76, 1], [2, 69, 1]] },
];
const NIGHT_NOTES = [62, 65, 67, 69, 72, 74, 77, 81];
const TEMPO: Record<Mood, number> = { silent: 60, lobby: 132, day: 104, tense: 168, night: 40 };
const MUSIC_LEVEL: Record<Mood, number> = { silent: 0, lobby: 0.5, day: 0.3, tense: 0.42, night: 0.5 };

interface Voice {
  type?: OscillatorType;
  gain?: number;
  attack?: number;
  /** Fixed lowpass on the voice, in Hz. */
  lowpass?: number;
  detune?: number;
  /** Glide to this frequency over the note. */
  slideTo?: number;
}

class GameAudio {
  private ctx: AudioContext | null = null;
  private music!: GainNode;
  private effects!: GainNode;
  private noiseBuffer!: AudioBuffer;
  private meter!: AnalyserNode;
  private mood: Mood = 'silent';
  private beat = 0;
  private nextBeatAt = 0;
  private pump: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<() => void>();
  musicOn = true;
  effectsOn = true;

  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as { music?: boolean; effects?: boolean };
      this.musicOn = saved.music ?? true;
      this.effectsOn = saved.effects ?? true;
    } catch {
      // Private browsing, or storage turned off: defaults are fine.
    }
  }

  /** True once a click or key press has allowed the browser to make sound. */
  get unlocked(): boolean {
    return this.ctx?.state === 'running';
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private changed(): void {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ music: this.musicOn, effects: this.effectsOn }));
    } catch {
      // Not being able to remember a preference is not worth interrupting anything.
    }
    for (const fn of this.listeners) fn();
  }

  /** Browsers only allow sound after a user gesture, so call this from a click or key handler. */
  unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const ctx = new Ctor();
      this.ctx = ctx;
      const master = ctx.createDynamicsCompressor();
      master.connect(ctx.destination);
      this.meter = ctx.createAnalyser();
      master.connect(this.meter);
      this.music = ctx.createGain();
      this.music.gain.value = 0;
      this.music.connect(master);
      this.effects = ctx.createGain();
      this.effects.gain.value = this.effectsOn ? 0.8 : 0;
      this.effects.connect(master);
      this.noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      ctx.onstatechange = () => this.changed();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().then(() => this.restart());
    else this.restart();
  }

  setMusic(on: boolean): void {
    this.musicOn = on;
    this.fadeMusic();
    this.changed();
  }

  setEffects(on: boolean): void {
    this.effectsOn = on;
    if (this.ctx) this.effects.gain.setTargetAtTime(on ? 0.8 : 0, this.ctx.currentTime, 0.05);
    this.changed();
  }

  setMood(mood: Mood): void {
    if (mood === this.mood) return;
    this.mood = mood;
    this.restart();
  }

  private fadeMusic(): void {
    if (!this.ctx) return;
    this.music.gain.setTargetAtTime(this.musicOn ? MUSIC_LEVEL[this.mood] : 0, this.ctx.currentTime, 0.25);
  }

  /** Starts the current mood's arrangement from its first bar. */
  private restart(): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.fadeMusic();
    this.beat = 0;
    this.nextBeatAt = this.ctx.currentTime + 0.35;
    if (this.pump) clearInterval(this.pump);
    this.pump = null;
    if (this.mood === 'silent') return;
    this.pump = setInterval(() => {
      const ctx = this.ctx!;
      // Schedule a little ahead of the clock, so timing never depends on this timer being punctual.
      while (this.nextBeatAt < ctx.currentTime + 0.3) {
        this.scheduleBeat(this.beat++, this.nextBeatAt);
        this.nextBeatAt += 60 / TEMPO[this.mood];
      }
    }, 80);
  }

  // ---------- building blocks ----------

  private tone(out: AudioNode, freq: number, at: number, length: number, v: Voice = {}): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = v.type ?? 'sine';
    osc.frequency.setValueAtTime(freq, at);
    if (v.slideTo) osc.frequency.exponentialRampToValueAtTime(v.slideTo, at + length);
    if (v.detune) osc.detune.value = v.detune;
    const env = ctx.createGain();
    const peak = v.gain ?? 0.2;
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(peak, at + (v.attack ?? 0.008));
    env.gain.exponentialRampToValueAtTime(0.0001, at + length);
    let node: AudioNode = osc;
    if (v.lowpass) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = v.lowpass;
      node.connect(filter);
      node = filter;
    }
    node.connect(env).connect(out);
    osc.start(at);
    osc.stop(at + length + 0.05);
  }

  private noise(out: AudioNode, at: number, length: number, o: { gain?: number; type?: BiquadFilterType; from: number; to?: number; q?: number; attack?: number }): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = o.type ?? 'lowpass';
    filter.Q.value = o.q ?? 0.7;
    filter.frequency.setValueAtTime(o.from, at);
    if (o.to) filter.frequency.exponentialRampToValueAtTime(o.to, at + length);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(o.gain ?? 0.3, at + (o.attack ?? 0.01));
    env.gain.exponentialRampToValueAtTime(0.0001, at + length);
    src.connect(filter).connect(env).connect(out);
    src.start(at, Math.random());
    src.stop(at + length + 0.05);
  }

  /** A music-box note: a pure tone with a quieter octave above, ringing out. */
  private chime(out: AudioNode, midi: number, at: number, gain = 0.16, ring = 1.1): void {
    this.tone(out, hz(midi), at, ring, { gain });
    this.tone(out, hz(midi + 12), at, ring * 0.6, { gain: gain * 0.35 });
  }

  // ---------- music ----------

  private scheduleBeat(index: number, at: number): void {
    const out = this.music;
    const beatLength = 60 / TEMPO[this.mood];
    const inBar = index % 3;
    const barIndex = Math.floor(index / 3) % BARS.length;
    const bar = BARS[barIndex]!;

    if (this.mood === 'night') {
      // No pulse at all: a low drone that breathes, and the odd stray note from upstairs.
      if (inBar === 0) {
        this.tone(out, hz(26), at, beatLength * 3.4, { type: 'sawtooth', gain: 0.2, attack: 1.2, lowpass: 180 });
        this.tone(out, hz(26), at, beatLength * 3.4, { type: 'sawtooth', gain: 0.2, attack: 1.2, lowpass: 180, detune: 14 });
        this.tone(out, hz(33), at, beatLength * 3.4, { type: 'sine', gain: 0.1, attack: 1.6 });
      }
      if (Math.random() < 0.45) this.chime(out, NIGHT_NOTES[Math.floor(Math.random() * NIGHT_NOTES.length)]!, at + Math.random() * beatLength, 0.07, 3);
      if (Math.random() < 0.12) this.noise(out, at, 3, { type: 'bandpass', from: 300, to: 900, q: 4, gain: 0.05, attack: 1.2 });
      return;
    }

    if (this.mood === 'tense') {
      // A clock that is running out: bass on every beat, tick-tock above, a held chord beneath.
      this.tone(out, hz(inBar === 0 ? 38 : 50), at, beatLength * 0.9, { type: 'triangle', gain: inBar === 0 ? 0.3 : 0.16 });
      this.tone(out, index % 2 ? 900 : 1250, at, 0.05, { type: 'square', gain: 0.035 });
      if (inBar === 0) for (const n of bar.chord) this.tone(out, hz(n), at, beatLength * 3, { type: 'sawtooth', gain: 0.035, attack: 0.3, lowpass: 900 });
      if (inBar === 0 && barIndex % 4 === 3) this.chime(out, 85, at + beatLength * 2, 0.06, 0.8);
      return;
    }

    // The waltz: oom on one, pah-pah on two and three.
    if (inBar === 0) this.tone(out, hz(bar.bass), at, beatLength * 1.6, { type: 'triangle', gain: 0.28 });
    else for (const n of bar.chord) this.tone(out, hz(n), at, 0.22, { type: 'triangle', gain: 0.06, lowpass: 1800 });
    // Under table talk the tune only appears every other bar, so it never fights the room.
    const tune = this.mood === 'lobby' || barIndex % 2 === 0;
    if (tune) for (const [beat, midi, beats] of bar.tune) if (Math.floor(beat) === inBar) this.chime(out, midi, at + (beat - inBar) * beatLength, 0.15, Math.max(0.5, beats * beatLength * 1.4));
  }

  // ---------- effects ----------

  play(sfx: Sfx): void {
    if (!this.ctx || this.ctx.state !== 'running' || !this.effectsOn) return;
    const out = this.effects;
    const t = this.ctx.currentTime + 0.02;
    switch (sfx) {
      case 'thunder':
        this.noise(out, t, 0.18, { type: 'highpass', from: 1800, gain: 0.5 });
        this.noise(out, t + 0.05, 2.8, { from: 900, to: 60, gain: 0.9, attack: 0.05 });
        this.tone(out, 55, t + 0.05, 2.2, { type: 'sine', gain: 0.5, slideTo: 32 });
        return;
      case 'bell':
        for (const [ratio, gain] of [[0.5, 0.3], [1, 0.4], [1.19, 0.2], [1.5, 0.16], [2, 0.2], [2.51, 0.1], [3.01, 0.07]] as const) {
          this.tone(out, 196 * ratio, t, 3.6 / Math.sqrt(ratio + 0.5), { gain, attack: 0.004 });
        }
        return;
      case 'creak':
        this.tone(out, 70, t, 1.1, { type: 'sawtooth', gain: 0.16, slideTo: 150, lowpass: 900 });
        this.tone(out, 73, t + 0.1, 1, { type: 'square', gain: 0.05, slideTo: 163, lowpass: 1400 });
        this.tone(out, 80, t + 1.15, 0.25, { type: 'sine', gain: 0.5, slideTo: 40 });
        return;
      case 'knock':
        for (const d of [0, 0.22, 0.44]) {
          this.tone(out, 110, t + d, 0.16, { type: 'sine', gain: 0.55, slideTo: 60 });
          this.noise(out, t + d, 0.05, { from: 700, gain: 0.25 });
        }
        return;
      case 'sting':
        // Dun, dun, DUN.
        [0, 0.28, 0.56].forEach((d, i) => {
          const last = i === 2;
          for (const n of last ? [38, 44, 50] : [38, 50]) this.tone(out, hz(n), t + d, last ? 1.8 : 0.22, { type: 'sawtooth', gain: last ? 0.2 : 0.14, lowpass: last ? 1400 : 900 });
        });
        return;
      case 'drumroll':
        for (let i = 0; i < 44; i++) this.noise(out, t + i * 0.055, 0.06, { type: 'bandpass', from: 240, q: 1.2, gain: 0.1 + i * 0.006 });
        return;
      case 'killer':
        // Stabbing strings, then a triumphant chord: got one.
        for (let i = 0; i < 4; i++) for (const n of [88, 89, 94]) this.tone(out, hz(n), t + i * 0.16, 0.13, { type: 'sawtooth', gain: 0.09, lowpass: 5000 });
        for (const n of [50, 57, 62, 66, 69]) this.tone(out, hz(n), t + 0.75, 1.6, { type: 'sawtooth', gain: 0.1, attack: 0.02, lowpass: 2600 });
        return;
      case 'innocent':
        // The sad trombone, more or less.
        [58, 57, 56, 55].forEach((n, i) => this.tone(out, hz(n), t + i * 0.34, i === 3 ? 1.1 : 0.32, { type: 'sawtooth', gain: 0.17, attack: 0.04, lowpass: 900, ...(i === 3 ? { slideTo: hz(53) } : {}) }));
        return;
      case 'locked':
        this.tone(out, 90, t, 0.3, { type: 'sine', gain: 0.6, slideTo: 45 });
        this.noise(out, t, 0.12, { from: 500, gain: 0.3 });
        this.tone(out, 1900, t + 0.28, 0.08, { type: 'square', gain: 0.06 });
        return;
      case 'tick':
        this.tone(out, 1000, t, 0.05, { type: 'square', gain: 0.08 });
        return;
      case 'pop':
        this.tone(out, 620, t, 0.12, { type: 'sine', gain: 0.3, slideTo: 300 });
        return;
      case 'chime':
        [84, 88, 91, 96].forEach((n, i) => this.chime(out, n, t + i * 0.09, 0.2, 0.7));
        return;
      case 'win':
        [62, 66, 69, 74, 78].forEach((n, i) => this.chime(out, n, t + i * 0.13, 0.22, 1.4));
        for (const n of [50, 57, 62, 66]) this.tone(out, hz(n), t + 0.7, 2.2, { type: 'sawtooth', gain: 0.09, attack: 0.03, lowpass: 2400 });
        return;
      case 'lose':
        [50, 49, 46, 45, 38].forEach((n, i) => this.tone(out, hz(n), t + i * 0.3, i === 4 ? 2.4 : 0.34, { type: 'sawtooth', gain: 0.2, attack: 0.03, lowpass: 1000 }));
        this.tone(out, hz(44), t + 1.2, 2.4, { type: 'sawtooth', gain: 0.12, lowpass: 1000 });
        return;
      case 'page':
        this.noise(out, t, 0.3, { type: 'bandpass', from: 500, to: 3200, q: 1.5, gain: 0.12, attack: 0.08 });
        return;
    }
  }

  /** For tests: whether the engine is running, and the loudest sample in what it is playing right now. */
  probe(): { state: string; mood: Mood; beat: number; peak: number } {
    let peak = 0;
    if (this.ctx) {
      const samples = new Float32Array(this.meter.fftSize);
      this.meter.getFloatTimeDomainData(samples);
      for (const v of samples) peak = Math.max(peak, Math.abs(v));
    }
    return { state: this.ctx?.state ?? 'none', mood: this.mood, beat: this.beat, peak };
  }
}

export const audio = new GameAudio();

// Handy in the browser console, and how the end-to-end checks listen in: __manorAudio.probe().
(window as unknown as { __manorAudio?: GameAudio }).__manorAudio = audio;
