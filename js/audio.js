// FM-чип Sega Mega Drive: все звуки синтезируются через Web Audio API.
// Активируется после первого пользовательского жеста, отключается кнопкой в панели.

export const AUDIO = {
  ctx: null,
  muted: false,
  ready: false,

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this.ready = true;
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    } catch {
      this.ready = false;
    }
  },

  // Если браузер всё ещё держит контекст на паузе, будим его перед звуком.
  wake() {
    if (!this.ctx) { this.unlock(); return; }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  },

  toggle() {
    this.muted = !this.muted;
    return this.muted;
  },

  // Двухоператорный FM-голос: модулятор управляет частотой несущей.
  fm(freq, modFreq, modIndex, dur, type = 'square', vol = 0.08, slide = 1) {
    if (this.muted || !this.ctx || this.ctx.state === 'closed') return;
    const t = this.ctx.currentTime;
    const carrier = this.ctx.createOscillator();
    const mod = this.ctx.createOscillator();
    const modGain = this.ctx.createGain();
    const out = this.ctx.createGain();
    carrier.type = type;
    mod.type = 'sine';
    carrier.frequency.setValueAtTime(Math.max(30, freq), t);
    if (slide !== 1) carrier.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
    mod.frequency.setValueAtTime(Math.max(20, modFreq), t);
    modGain.gain.setValueAtTime(Math.max(1, modIndex), t);
    modGain.gain.exponentialRampToValueAtTime(1, t + dur);
    out.gain.setValueAtTime(0.0001, t);
    out.gain.linearRampToValueAtTime(vol, t + 0.005);
    out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(out);
    out.connect(this.ctx.destination);
    mod.start(t);
    carrier.start(t);
    mod.stop(t + dur + 0.01);
    carrier.stop(t + dur + 0.01);
  },

  noise(dur, vol = 0.05) {
    if (this.muted || !this.ctx || this.ctx.state === 'closed') return;
    const sr = this.ctx.sampleRate;
    const len = Math.max(1, Math.floor(sr * dur));
    const buf = this.ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + dur);
    src.buffer = buf;
    src.connect(g);
    g.connect(this.ctx.destination);
    src.start();
  },

  play(name) {
    if (!this.ready || this.muted) return;
    this.wake();
    switch (name) {
      case 'click':
        this.fm(620, 180, 40, 0.045, 'square', 0.04);
        break;
      case 'select':
        this.fm(440, 220, 60, 0.07, 'square', 0.05, 1.35);
        break;
      case 'order':
        this.fm(300, 90, 30, 0.09, 'triangle', 0.06, 1.5);
        break;
      case 'attack':
        this.fm(220, 65, 120, 0.08, 'sawtooth', 0.05, 0.55);
        break;
      case 'hit':
        this.noise(0.06, 0.035);
        this.fm(160, 40, 80, 0.06, 'square', 0.03, 0.6);
        break;
      case 'die':
        this.noise(0.18, 0.06);
        this.fm(190, 55, 140, 0.22, 'sawtooth', 0.05, 0.35);
        break;
      case 'build':
        this.fm(330, 110, 40, 0.09, 'square', 0.06, 1.25);
        this.fm(495, 165, 40, 0.11, 'square', 0.05, 1.2);
        break;
      case 'harvest':
        this.fm(720, 240, 25, 0.04, 'triangle', 0.035, 1.15);
        break;
      case 'bee':
        this.fm(520, 260, 90, 0.24, 'square', 0.045, 1.4);
        break;
      case 'hunt':
        this.fm(240, 120, 70, 0.18, 'sawtooth', 0.06, 1.8);
        break;
      case 'alarm':
        this.fm(480, 160, 30, 0.16, 'square', 0.055, 0.75);
        this.fm(360, 120, 30, 0.18, 'square', 0.05, 0.8);
        break;
      case 'victory':
        this.fm(392, 196, 20, 0.16, 'square', 0.06);
        this.fm(523, 261, 20, 0.16, 'square', 0.06);
        this.fm(659, 330, 20, 0.3, 'square', 0.06);
        break;
      case 'defeat':
        this.fm(330, 110, 40, 0.22, 'sawtooth', 0.06, 0.8);
        this.fm(220, 70, 40, 0.35, 'sawtooth', 0.06, 0.6);
        break;
      default:
        break;
    }
  }
};
