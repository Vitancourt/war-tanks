/**
 * Procedurally synthesised sound effects and music on the Web Audio API.
 * No audio files are shipped; see docs/CREDITS.md.
 */
export type Material = 'metal' | 'concrete' | 'wood' | 'ground';

interface Vec {
  x: number;
  z: number;
}

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private musicBus!: GainNode;
  private noise!: AudioBuffer;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private servoGain: GainNode | null = null;
  private listener: Vec & { yaw: number } = { x: 0, z: 0, yaw: 0 };
  private musicTimer = 0;
  private musicStep = 0;
  private musicOn = false;
  intensity = 0;
  private volume = 0.7;

  /** Must be called from a user gesture. */
  unlock(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = (this.ctx = new Ctx());
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.22;
    this.musicBus.connect(this.master);
    const len = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.ctx) this.master.gain.value = v;
  }

  setMusic(on: boolean): void {
    this.musicOn = on;
  }

  setListener(x: number, z: number, yaw: number): void {
    this.listener = { x, z, yaw };
  }

  /** Distance attenuation + stereo pan toward a world position. */
  private spatial(pos: Vec | null, range = 70): { gain: number; pan: number } {
    if (!pos) return { gain: 1, pan: 0 };
    const dx = pos.x - this.listener.x;
    const dz = pos.z - this.listener.z;
    const d = Math.hypot(dx, dz);
    const gain = Math.max(0, 1 - d / range) ** 2;
    // Listener right vector for yaw (forward = (-sin, -cos)) is (cos, -sin).
    const right = d > 0.01 ? (dx * Math.cos(this.listener.yaw) - dz * Math.sin(this.listener.yaw)) / d : 0;
    return { gain, pan: Math.max(-1, Math.min(1, right)) * 0.8 };
  }

  private out(pos: Vec | null, range?: number): AudioNode | null {
    if (!this.ctx) return null;
    const { gain, pan } = this.spatial(pos, range);
    if (gain < 0.01) return null;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    const p = this.ctx.createStereoPanner();
    p.pan.value = pan;
    g.connect(p).connect(this.sfx);
    return g;
  }

  private noiseBurst(
    dest: AudioNode,
    opts: {
      dur: number;
      freq: number;
      q?: number;
      type?: BiquadFilterType;
      vol: number;
      sweepTo?: number;
      attack?: number;
    },
  ): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = opts.type ?? 'lowpass';
    f.frequency.setValueAtTime(opts.freq, t);
    if (opts.sweepTo) f.frequency.exponentialRampToValueAtTime(opts.sweepTo, t + opts.dur);
    f.Q.value = opts.q ?? 0.7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(opts.vol, t + (opts.attack ?? 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t + opts.dur);
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random() * 0.5);
    src.stop(t + opts.dur + 0.05);
  }

  private tone(
    dest: AudioNode,
    freq: number,
    dur: number,
    vol: number,
    type: OscillatorType = 'sine',
    slideTo?: number,
    delay = 0,
  ): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  cannon(pos: Vec | null): void {
    const d = this.out(pos, 120);
    if (!d) return;
    this.noiseBurst(d, { dur: 0.5, freq: 2400, sweepTo: 200, vol: 0.9 });
    this.tone(d, 110, 0.35, 0.8, 'triangle', 40);
  }

  /** Descending artillery whistle. */
  incoming(): void {
    const d = this.out(null);
    if (!d) return;
    this.tone(d, 1400, 1.4, 0.12, 'sine', 380);
  }

  machineGun(): void {
    const d = this.out(null);
    if (!d) return;
    this.noiseBurst(d, { dur: 0.07, freq: 2600, type: 'bandpass', q: 0.9, vol: 0.35 });
    this.tone(d, 160, 0.05, 0.25, 'square', 90);
  }

  impact(pos: Vec, material: Material): void {
    const d = this.out(pos, 80);
    if (!d) return;
    const freq =
      material === 'metal' ? 3200 : material === 'wood' ? 900 : material === 'concrete' ? 1600 : 700;
    this.noiseBurst(d, { dur: 0.25, freq, type: 'bandpass', q: 1.5, vol: 0.6 });
    if (material === 'metal') this.tone(d, 620, 0.25, 0.25, 'square', 380);
  }

  explosion(pos: Vec, size = 1): void {
    const d = this.out(pos, 140);
    if (!d) return;
    this.noiseBurst(d, { dur: 0.9 + size * 0.4, freq: 1200, sweepTo: 80, vol: Math.min(1, 0.7 * size) });
    this.tone(d, 70, 0.8, 0.8, 'sine', 30);
  }

  collapse(pos: Vec): void {
    const d = this.out(pos, 120);
    if (!d) return;
    this.noiseBurst(d, { dur: 1.8, freq: 500, sweepTo: 60, vol: 0.8, attack: 0.08 });
  }

  whizz(pos: Vec): void {
    const d = this.out(pos, 30);
    if (!d) return;
    this.noiseBurst(d, {
      dur: 0.3,
      freq: 4000,
      sweepTo: 900,
      type: 'bandpass',
      q: 6,
      vol: 0.5,
      attack: 0.08,
    });
  }

  pickup(): void {
    const d = this.out(null);
    if (!d) return;
    [523, 659, 784, 1046].forEach((f, i) => this.tone(d, f, 0.18, 0.25, 'square', undefined, i * 0.07));
  }

  click(): void {
    const d = this.out(null);
    if (d) this.tone(d, 880, 0.06, 0.15, 'square');
  }

  alarm(): void {
    const d = this.out(null);
    if (d) [0, 0.18].forEach((delay) => this.tone(d, 740, 0.14, 0.2, 'sawtooth', 520, delay));
  }

  hitConfirm(): void {
    const d = this.out(null);
    if (d) this.tone(d, 1400, 0.07, 0.18, 'square');
  }

  /** Continuous engine/servo hum for the player tank. */
  updateEngine(speedRatio: number, turretMoving: boolean, active: boolean): void {
    if (!this.ctx) return;
    if (!this.engineOsc) {
      const ctx = this.ctx;
      this.engineOsc = ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineFilter = ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineGain = ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engineOsc.connect(this.engineFilter).connect(this.engineGain).connect(this.sfx);
      this.engineOsc.start();
      const servo = ctx.createOscillator();
      servo.type = 'square';
      servo.frequency.value = 190;
      const sf = ctx.createBiquadFilter();
      sf.type = 'bandpass';
      sf.frequency.value = 600;
      this.servoGain = ctx.createGain();
      this.servoGain.gain.value = 0;
      servo.connect(sf).connect(this.servoGain).connect(this.sfx);
      servo.start();
    }
    const t = this.ctx.currentTime;
    const s = Math.min(1, Math.abs(speedRatio));
    this.engineOsc.frequency.setTargetAtTime(38 + s * 45, t, 0.1);
    this.engineFilter!.frequency.setTargetAtTime(300 + s * 700, t, 0.1);
    this.engineGain!.gain.setTargetAtTime(active ? 0.1 + s * 0.12 : 0, t, 0.15);
    this.servoGain!.gain.setTargetAtTime(active && turretMoving ? 0.03 : 0, t, 0.05);
  }

  /** Simple procedural battle loop; tempo and layers rise with `intensity` (0…1). */
  updateMusic(dt: number, playing: boolean): void {
    if (!this.ctx || !this.musicOn || !playing) return;
    const bpm = 96 + this.intensity * 40;
    const stepDur = 60 / bpm / 2;
    this.musicTimer -= dt;
    if (this.musicTimer > 0) return;
    this.musicTimer += stepDur;
    const step = this.musicStep++ % 16;
    const bass = [55, 55, 65.4, 55, 49, 49, 58.3, 49];
    const d = this.musicBus;
    if (step % 2 === 0) this.tone(d, bass[(step / 2) % 8], stepDur * 1.6, 0.35, 'triangle');
    if (step % 4 === 0) this.noiseBurst(d, { dur: 0.25, freq: 180, vol: 0.6 });
    if (step % 8 === 4) this.noiseBurst(d, { dur: 0.15, freq: 2200, type: 'bandpass', vol: 0.35 });
    if (this.intensity > 0.4 && step % 2 === 1)
      this.noiseBurst(d, { dur: 0.04, freq: 8000, type: 'highpass', vol: 0.15 });
    if (this.intensity > 0.7 && step % 4 === 2)
      this.tone(d, 220 * (step % 8 === 2 ? 1 : 1.19), 0.12, 0.12, 'square');
  }

  private enemyOsc: OscillatorNode | null = null;
  private enemyGain: GainNode | null = null;
  private enemyPan: StereoPannerNode | null = null;

  /** Positional rumble of the nearest enemy tank, so the player can hear them approach. */
  updateEnemyEngine(pos: Vec | null, speedRatio: number, active: boolean): void {
    if (!this.ctx) return;
    if (!this.enemyOsc) {
      const ctx = this.ctx;
      this.enemyOsc = ctx.createOscillator();
      this.enemyOsc.type = 'sawtooth';
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 260;
      this.enemyGain = ctx.createGain();
      this.enemyGain.gain.value = 0;
      this.enemyPan = ctx.createStereoPanner();
      this.enemyOsc.connect(f).connect(this.enemyGain).connect(this.enemyPan).connect(this.sfx);
      this.enemyOsc.start();
    }
    const t = this.ctx.currentTime;
    const { gain, pan } = this.spatial(pos, 65);
    const s = Math.min(1, speedRatio);
    this.enemyOsc.frequency.setTargetAtTime(32 + s * 30, t, 0.2);
    this.enemyGain!.gain.setTargetAtTime(active && pos ? gain * (0.05 + 0.1 * s) : 0, t, 0.3);
    this.enemyPan!.pan.setTargetAtTime(pan, t, 0.1);
  }

  silenceEngine(): void {
    this.updateEnemyEngine(null, 0, false);
    this.updateEngine(0, false, false);
  }
}
