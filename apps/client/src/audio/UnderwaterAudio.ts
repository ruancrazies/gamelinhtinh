/**
 * Sound of going under water, made on the spot (no audio files): a splash when crossing the surface, a low rumble and
 * stray bubbles while below. Silent until the first click, as browsers demand.
 */
export class UnderwaterAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private deep: GainNode | null = null;
  private lowpass: BiquadFilterNode | null = null;
  private noise: AudioBuffer | null = null;
  private below = false;
  private nextBubble = 0;

  constructor(public enabled = true) {
    const wake = (): void => {
      if (!this.ctx && typeof AudioContext !== 'undefined') this.build();
      void this.ctx?.resume();
    };
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(on ? 0.5 : 0, this.ctx.currentTime, 0.05);
  }

  private build(): void {
    const ctx = (this.ctx = new AudioContext());
    const master = (this.master = ctx.createGain());
    master.gain.value = this.enabled ? 0.5 : 0;
    master.connect(ctx.destination);
    // brown noise, four seconds, looped
    const n = ctx.sampleRate * 4;
    const buf = (this.noise = ctx.createBuffer(1, n, ctx.sampleRate));
    const d = buf.getChannelData(0);
    let v = 0;
    for (let i = 0; i < n; i++) {
      v = (v + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = v * 3.5;
    }
    for (let i = 0; i < 4000; i++) d[i] = d[i] * (i / 4000) + d[n - 4000 + i] * (1 - i / 4000);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.loopEnd = 4 - 4000 / ctx.sampleRate;
    const lp = (this.lowpass = ctx.createBiquadFilter());
    lp.type = 'lowpass';
    lp.frequency.value = 260;
    const deep = (this.deep = ctx.createGain());
    deep.gain.value = 0;
    src.connect(lp).connect(deep).connect(master);
    src.start();
  }

  /** `depth` = metres of water over the ears; 0 or less above the surface. `calm` = in the air dome. */
  update(now: number, depth: number, calm: boolean): void {
    const { ctx } = this;
    const below = depth > 0.05;
    if (!ctx || !this.deep || !this.lowpass) {
      this.below = below;
      return;
    }
    if (below !== this.below) {
      this.below = below;
      this.splash(below);
    }
    const t = ctx.currentTime;
    this.deep.gain.setTargetAtTime(below ? (calm ? 0.16 : 0.5) : 0, t, 0.25);
    this.lowpass.frequency.setTargetAtTime(Math.max(90, 320 - depth * 2.4), t, 0.4);
    if (!below || calm || now < this.nextBubble) return;
    this.nextBubble = now + 0.5 + Math.random() * 3.2;
    for (let i = 0, k = 1 + Math.floor(Math.random() * 4); i < k; i++) this.bubble(t + i * (0.05 + Math.random() * 0.07));
  }

  private bubble(t: number): void {
    const { ctx, master } = this;
    if (!ctx || !master) return;
    const f = 380 + Math.random() * 700;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * 2.1, t + 0.07);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.05 + Math.random() * 0.05, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.09);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + 0.1);
  }

  private splash(into: boolean): void {
    const { ctx, master, noise } = this;
    if (!ctx || !master || !noise) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 0.5;
    f.frequency.setValueAtTime(into ? 1500 : 700, t);
    f.frequency.exponentialRampToValueAtTime(into ? 220 : 1900, t + 0.45);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(into ? 1.6 : 0.9, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    src.connect(f).connect(g).connect(master);
    src.start(t, Math.random() * 3);
    src.stop(t + 0.6);
  }
}
