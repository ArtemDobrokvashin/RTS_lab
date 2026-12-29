/** Процедурный звук через WebAudio — без внешних ассетов. */
export class Audio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private muted = false;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private stormOn = false;

  ensure(): void {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.22;
      this.master.connect(this.ctx.destination);
      this.startWind();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private startWind(): void {
    if (!this.ctx || !this.master || this.windGain) return;
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    let v = 0;
    for (let i = 0; i < len; i++) {
      v = v * 0.98 + (Math.random() * 2 - 1) * 0.02; // мягкий розовый шум — дыхание пустыни
      data[i] = v * 8;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = this.stormOn ? 850 : 380;
    this.windFilter.Q.value = 0.6;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = this.stormOn ? 0.55 : 0.14;
    src.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    src.start();
  }

  /** Ветер: обычный бриз пустыни или песчаная буря (громче и выше). */
  setStorm(on: boolean): void {
    if (this.stormOn === on) return;
    this.stormOn = on;
    if (this.ctx && this.windGain && this.windFilter) {
      const t = this.ctx.currentTime;
      this.windGain.gain.setTargetAtTime(on ? 0.55 : 0.14, t, 0.8);
      this.windFilter.frequency.setTargetAtTime(on ? 850 : 380, t, 0.8);
    }
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.22;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  private tone(freq: number, dur: number, type: OscillatorType = 'square', gain = 0.2, slide = 0): void {
    if (!this.ctx || !this.master || this.muted) return;
    const t0 = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slide !== 0) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  private noise(dur: number, gain = 0.2, cutoff = 1200): void {
    if (!this.ctx || !this.master || this.muted) return;
    const t0 = this.ctx.currentTime;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = cutoff;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.master);
    src.start(t0);
  }

  select(): void { this.tone(680, 0.05, 'square', 0.12); }
  move(): void { this.tone(440, 0.06, 'square', 0.1); }
  attack(): void { this.tone(300, 0.08, 'sawtooth', 0.14); }
  shoot(): void { this.noise(0.05, 0.05, 2200); }
  hit(): void { this.noise(0.08, 0.09, 700); }
  explosion(): void {
    this.noise(0.5, 0.3, 240);
    this.tone(72, 0.4, 'sine', 0.25, -35);
  }
  deliver(): void { this.tone(880, 0.07, 'sine', 0.1); }
  build(): void { this.tone(520, 0.09, 'triangle', 0.13); }
  error(): void { this.tone(170, 0.12, 'square', 0.15); }
  radio(): void { this.noise(0.16, 0.05, 1400); }
  alarm(): void { this.tone(520, 0.18, 'square', 0.14, -200); }
}
