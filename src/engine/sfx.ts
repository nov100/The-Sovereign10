import { Prefs } from './prefs';

export enum SfxId {
  CLICK = 'CLICK',
  TICK = 'TICK',
  SELECT = 'SELECT',
  SLIDE = 'SLIDE',
  LAND = 'LAND',
  CAPTURE = 'CAPTURE',
  PROMOTE = 'PROMOTE',
  START = 'START',
  WHOOSH = 'WHOOSH',
  INTRO = 'INTRO',
  LOSE = 'LOSE',
  DRAW = 'DRAW',
  TRANSFORM = 'TRANSFORM',
}

const SR = 22050;

class SfxEngine {
  private ctx: AudioContext | null = null;
  private buffers = new Map<SfxId, AudioBuffer>();
  private active = new Map<SfxId, AudioBufferSourceNode[]>();

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock() {
    this.ensureContext();
  }

  private buf(sec: number): Float32Array {
    return new Float32Array(Math.floor(sec * SR));
  }

  private tone(
    b: Float32Array,
    start: number,
    dur: number,
    f0: number,
    f1: number,
    amp: number,
    decay: number,
    harm = 0
  ) {
    const s0 = Math.floor(start * SR);
    const n = Math.floor(dur * SR);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const idx = s0 + i;
      if (idx < 0 || idx >= b.length) continue;
      const k = i / n;
      const f = f0 + (f1 - f0) * k;
      ph += (2 * Math.PI * f) / SR;
      let env = decay >= 0 ? Math.exp(-decay * k) : Math.exp(decay * (1 - k));
      env *= Math.min(1, i / (0.004 * SR));
      if (decay >= 0) env *= Math.min(1, (1 - k) * 20);
      const v = Math.sin(ph) + harm * Math.sin(2 * ph);
      b[idx] += amp * env * v;
    }
  }

  private seededRand(seedInit: number): () => number {
    let s = seedInit >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  private noise(
    b: Float32Array,
    start: number,
    dur: number,
    amp: number,
    decay: number,
    lp0: number,
    lp1: number,
    shape: number
  ) {
    const rand = this.seededRand(7 + Math.floor(start * 1000));
    const s0 = Math.floor(start * SR);
    const n = Math.floor(dur * SR);
    let y = 0;
    for (let i = 0; i < n; i++) {
      const idx = s0 + i;
      if (idx < 0 || idx >= b.length) continue;
      const k = i / n;
      const a = lp0 + (lp1 - lp0) * k;
      y += a * (rand() * 2 - 1 - y);
      const env = shape === 0 ? Math.exp(-decay * k) : shape === 1 ? Math.sin(Math.PI * k) : k * k;
      b[idx] += amp * env * y * 2.2 * Math.min(1, (1 - k) * 20);
    }
  }

  private thud(b: Float32Array, at: number, amp: number, f: number) {
    this.tone(b, at, 0.2, f * 2.2, f, amp, 6);
    this.noise(b, at, 0.02, amp * 0.6, 3, 0.6, 0.6, 0);
  }

  private finish(b: Float32Array): Float32Array {
    let peak = 0.0001;
    for (let i = 0; i < b.length; i++) {
      const av = Math.abs(b[i]);
      if (av > peak) peak = av;
    }
    const g = peak > 0.92 ? 0.92 / peak : 1;
    if (g < 1) {
      for (let i = 0; i < b.length; i++) b[i] *= g;
    }
    return b;
  }

  private renderSamples(id: SfxId): Float32Array {
    switch (id) {
      case SfxId.CLICK: {
        const b = this.buf(0.08);
        this.tone(b, 0, 0.07, 1500, 2200, 0.45, 5);
        this.tone(b, 0, 0.05, 3000, 3000, 0.12, 8);
        return this.finish(b);
      }
      case SfxId.TICK: {
        const b = this.buf(0.07);
        this.tone(b, 0, 0.06, 1800, 1700, 0.4, 6);
        this.tone(b, 0, 0.04, 900, 900, 0.15, 8);
        return this.finish(b);
      }
      case SfxId.SELECT: {
        const b = this.buf(0.14);
        this.tone(b, 0, 0.12, 620, 1000, 0.45, 4, 0.2);
        return this.finish(b);
      }
      case SfxId.SLIDE: {
        const b = this.buf(0.32);
        this.noise(b, 0, 0.3, 0.3, 0, 0.05, 0.35, 1);
        this.tone(b, 0, 0.3, 220, 420, 0.1, 2);
        return this.finish(b);
      }
      case SfxId.LAND: {
        const b = this.buf(0.24);
        this.tone(b, 0, 0.2, 190, 80, 0.8, 6);
        this.noise(b, 0, 0.02, 0.5, 3, 0.6, 0.6, 0);
        this.tone(b, 0, 0.15, 950, 900, 0.1, 7);
        return this.finish(b);
      }
      case SfxId.CAPTURE: {
        const b = this.buf(0.75);
        this.tone(b, 0, 0.45, 140, 45, 0.9, 5);
        this.noise(b, 0, 0.5, 0.55, 4.5, 0.7, 0.25, 0);
        this.tone(b, 0.01, 0.5, 1850, 1800, 0.13, 5);
        this.tone(b, 0.01, 0.45, 2650, 2600, 0.09, 6);
        this.tone(b, 0.08, 0.35, 900, 500, 0.18, 5, 0.5);
        return this.finish(b);
      }
      case SfxId.PROMOTE: {
        const b = this.buf(0.8);
        const notes = [523, 659, 784, 1047];
        for (let i = 0; i < notes.length; i++) {
          this.tone(b, i * 0.09, 0.35, notes[i], notes[i], 0.32, 3, 0.3);
        }
        this.tone(b, 0.27, 0.45, 2093, 2093, 0.1, 3);
        return this.finish(b);
      }
      case SfxId.START: {
        const b = this.buf(1.7);
        this.noise(b, 0, 0.7, 0.28, 0, 0.03, 0.5, 1);
        this.tone(b, 0, 0.7, 150, 700, 0.15, 0);
        const at = [0.55, 0.75, 0.9, 1.05, 1.2];
        const ff = [110, 130, 120, 140, 125];
        for (let i = 0; i < at.length; i++) {
          this.thud(b, at[i], 0.42 - i * 0.04, ff[i]);
        }
        return this.finish(b);
      }
      case SfxId.WHOOSH: {
        const b = this.buf(0.5);
        this.noise(b, 0, 0.48, 0.42, 0, 0.04, 0.45, 1);
        this.tone(b, 0, 0.48, 300, 900, 0.07, 1);
        return this.finish(b);
      }
      case SfxId.INTRO: {
        const b = this.buf(3.8);
        this.tone(b, 0, 1.5, 90, 1000, 0.3, -3.5, 0.4);
        this.noise(b, 0, 1.5, 0.2, 0, 0.04, 0.5, 2);
        this.thud(b, 1.5, 0.9, 70);
        this.tone(b, 1.5, 0.9, 60, 40, 0.6, 3);
        this.noise(b, 1.5, 0.4, 0.45, 5, 0.5, 0.2, 0);
        this.tone(b, 1.5, 1.2, 880, 880, 0.16, 3);
        this.tone(b, 1.5, 1.2, 1320, 1320, 0.12, 3);
        this.tone(b, 2.75, 0.9, 1320, 1320, 0.2, 4);
        this.tone(b, 2.8, 0.9, 1760, 1760, 0.16, 4);
        this.tone(b, 2.75, 0.9, 660, 660, 0.14, 4);
        return this.finish(b);
      }
      case SfxId.LOSE: {
        const b = this.buf(1.5);
        const notes = [392, 330, 262, 196];
        for (let i = 0; i < notes.length; i++) {
          this.tone(b, i * 0.28, 0.5, notes[i], notes[i], 0.38, 3, 0.5);
        }
        this.tone(b, 0.84, 0.6, 110, 50, 0.6, 4);
        return this.finish(b);
      }
      case SfxId.DRAW: {
        const b = this.buf(1.1);
        this.tone(b, 0, 0.5, 440, 440, 0.32, 3, 0.2);
        this.tone(b, 0, 0.5, 660, 660, 0.14, 3);
        this.tone(b, 0.35, 0.6, 392, 370, 0.32, 3.5, 0.2);
        return this.finish(b);
      }
      case SfxId.TRANSFORM: {
        const b = this.buf(0.55);
        this.tone(b, 0, 0.42, 240, 960, 0.34, -2.6, 0.45);
        this.tone(b, 0.08, 0.36, 480, 1440, 0.22, -2.0, 0.25);
        this.noise(b, 0, 0.44, 0.24, 0, 0.06, 0.55, 2);
        this.tone(b, 0.32, 0.22, 1320, 1760, 0.24, 4);
        return this.finish(b);
      }
    }
  }

  private getBuffer(ctx: AudioContext, id: SfxId): AudioBuffer {
    const existing = this.buffers.get(id);
    if (existing) return existing;
    const samples = this.renderSamples(id);
    const buffer = ctx.createBuffer(1, samples.length, SR);
    buffer.getChannelData(0).set(samples);
    this.buffers.set(id, buffer);
    return buffer;
  }

  play(id: SfxId) {
    const prefs = Prefs.get();
    if (!prefs.sound) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const buffer = this.getBuffer(ctx, id);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const gain = ctx.createGain();
      gain.gain.value = Math.max(0, Math.min(1, prefs.volume / 100));
      src.connect(gain);
      gain.connect(ctx.destination);
      const list = this.active.get(id) ?? [];
      list.push(src);
      this.active.set(id, list);
      src.onended = () => {
        const arr = this.active.get(id);
        if (arr) {
          const idx = arr.indexOf(src);
          if (idx >= 0) arr.splice(idx, 1);
        }
      };
      src.start();
    } catch {
      // ignore audio errors
    }
  }

  stop(id: SfxId) {
    const list = this.active.get(id);
    if (!list) return;
    for (const s of list) {
      try {
        s.stop();
      } catch {
        // ignore
      }
    }
    this.active.delete(id);
  }

  stopAll() {
    for (const id of this.active.keys()) {
      this.stop(id);
    }
  }
}

export const Sfx = new SfxEngine();
