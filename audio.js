const STORAGE_VOL_KEY = 'neon_quarantine_volume';
const STORAGE_MUTE_KEY = 'neon_quarantine_muted';

class SoundFX {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.noiseBuffer = null;
    this.schedulerTimer = null;
    this.nextNoteTime = 0;
    this.step = 0;
    this.musicPlaying = false;
    this.lastHitTime = 0;
    this.lastEnemyAttackTime = 0;

    try {
      const savedVol = localStorage.getItem(STORAGE_VOL_KEY);
      this.volume = savedVol !== null ? Math.max(0, Math.min(1, Number(savedVol))) : 0.7;
      this.muted = localStorage.getItem(STORAGE_MUTE_KEY) === 'true';
    } catch {
      this.volume = 0.7;
      this.muted = false;
    }
  }

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);
      this._createNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  _createNoiseBuffer() {
    if (!this.ctx) return;
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 0.5;
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buffer;
  }

  setVolume(val) {
    this.volume = Math.max(0, Math.min(1, Number(val) || 0));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.015);
    }
    try { localStorage.setItem(STORAGE_VOL_KEY, String(this.volume)); } catch {}
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.015);
    }
    try { localStorage.setItem(STORAGE_MUTE_KEY, String(this.muted)); } catch {}
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  startMusic() {
    this.init();
    if (!this.ctx) return;
    this.stopMusic();
    this.step = 0;
    this.musicPlaying = true;
    this.nextNoteTime = this.ctx.currentTime + 0.05;
    this._scheduleLoop();
  }

  pauseMusic() {
    this.musicPlaying = false;
    if (this.schedulerTimer) {
      clearTimeout(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  resumeMusic() {
    if (!this.ctx || this.musicPlaying) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    this.musicPlaying = true;
    this.nextNoteTime = this.ctx.currentTime + 0.05;
    this._scheduleLoop();
  }

  stopMusic() {
    this.pauseMusic();
    this.step = 0;
  }

  _scheduleLoop() {
    if (!this.musicPlaying || !this.ctx) return;
    const stepDuration = 60 / 132 / 4;
    const scheduleAheadTime = 0.12;
    const bassNotes = [55, 55, 65.41, 55, 73.42, 55, 82.41, 73.42];
    const leadNotes = [220, 261.63, 293.66, 329.63];

    if (this.ctx.state === 'running') {
      if (this.nextNoteTime < this.ctx.currentTime - 0.1) {
        this.nextNoteTime = this.ctx.currentTime + 0.03;
      }
      while (this.nextNoteTime < this.ctx.currentTime + scheduleAheadTime) {
        this._scheduleStep(this.step, this.nextNoteTime, bassNotes, leadNotes);
        this.nextNoteTime += stepDuration;
        this.step++;
      }
    }

    this.schedulerTimer = setTimeout(() => this._scheduleLoop(), 25);
  }

  _scheduleStep(step, t, bassNotes, leadNotes) {
    const s = step % 16;
    const dest = this.masterGain || this.ctx.destination;

    if (s % 4 === 0) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(135, t);
      osc.frequency.exponentialRampToValueAtTime(38, t + 0.11);
      g.gain.setValueAtTime(0.22, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      osc.connect(g); g.connect(dest); osc.start(t); osc.stop(t + 0.125);
    }

    if (s === 4 || s === 12) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(220, t);
      osc.frequency.exponentialRampToValueAtTime(90, t + 0.08);
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      osc.connect(g); g.connect(dest); osc.start(t); osc.stop(t + 0.095);
    }

    if (s % 2 === 0) {
      const note = bassNotes[(s / 2) % bassNotes.length];
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(note, t);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(520, t);
      g.gain.setValueAtTime(0.1, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(filter); filter.connect(g); g.connect(dest); osc.start(t); osc.stop(t + 0.17);
    }

    if (s === 0 || s === 6 || s === 10 || s === 14) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(leadNotes[((step / 4) | 0) % leadNotes.length], t);
      g.gain.setValueAtTime(0.04, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      osc.connect(g); g.connect(dest); osc.start(t); osc.stop(t + 0.15);
    }
  }

  _dest() { return this.masterGain || this.ctx?.destination; }

  _playNoiseBurst(duration, freq, q, gainVal, type = 'bandpass') {
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.value = q;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    src.connect(filter); filter.connect(gain); gain.connect(this._dest());
    src.start(now); src.stop(now + duration);
  }

  playSwordSlash() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this._playNoiseBurst(0.14, 1800, 1.4, 0.22, 'bandpass');
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.12);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain); gain.connect(this._dest()); osc.start(now); osc.stop(now + 0.13);
  }

  playShoot(weaponId = 'smg') {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (weaponId === 'sniper') {
      this._playNoiseBurst(0.16, 1200, 0.8, 0.24, 'highpass');
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(980, now);
      osc.frequency.exponentialRampToValueAtTime(62, now + 0.18);
      gain.gain.setValueAtTime(0.24, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.connect(gain); gain.connect(this._dest()); osc.start(now); osc.stop(now + 0.2);
    } else if (weaponId === 'shotgun') {
      this._playNoiseBurst(0.2, 520, 0.6, 0.28, 'lowpass');
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(190, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.16);
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
      osc.connect(gain); gain.connect(this._dest()); osc.start(now); osc.stop(now + 0.18);
    } else {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(660 + (Math.random() - 0.5) * 60, now);
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.075);
      gain.gain.setValueAtTime(0.13, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.connect(gain); gain.connect(this._dest()); osc.start(now); osc.stop(now + 0.085);
    }
  }

  playHit() {
    if (!this.ctx) return;
    const nowMs = performance.now();
    if (nowMs - this.lastHitTime < 38) return;
    this.lastHitTime = nowMs;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(195, now);
    osc.frequency.exponentialRampToValueAtTime(55, now + 0.065);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain); gain.connect(this._dest()); osc.start(now); osc.stop(now + 0.075);
  }

  playCrit() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(760, now);
    osc.frequency.exponentialRampToValueAtTime(1240, now + 0.08);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain); gain.connect(this._dest()); osc.start(now); osc.stop(now + 0.095);
  }

  playDash() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.12);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain); gain.connect(this._dest()); osc.start(now); osc.stop(now + 0.135);
  }

  playReload() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.setValueAtTime(480, now + 0.06);
    gain.gain.setValueAtTime(0.075, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain); gain.connect(this._dest()); osc.start(now); osc.stop(now + 0.125);
  }

  playActiveReload() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.setValueAtTime(880, now + 0.05);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain); gain.connect(this._dest()); osc.start(now); osc.stop(now + 0.17);
  }

  playPickup() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.12);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain); gain.connect(this._dest()); osc.start(now); osc.stop(now + 0.145);
  }

  playPlayerHurt() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.18);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    osc.connect(gain); gain.connect(this._dest()); osc.start(now); osc.stop(now + 0.2);
  }

  playEnemyAttack() {
    if (!this.ctx) return;
    const nowMs = performance.now();
    if (nowMs - this.lastEnemyAttackTime < 90) return;
    this.lastEnemyAttackTime = nowMs;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.exponentialRampToValueAtTime(65, now + 0.09);
    gain.gain.setValueAtTime(0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain); gain.connect(this._dest()); osc.start(now); osc.stop(now + 0.11);
  }

  playExplosion() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this._playNoiseBurst(0.38, 360, 0.5, 0.32, 'lowpass');
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.35);
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    osc.connect(gain); gain.connect(this._dest()); osc.start(now); osc.stop(now + 0.38);
  }

  playBlink() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(260, now + 0.12);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain); gain.connect(this._dest()); osc.start(now); osc.stop(now + 0.14);
  }

  playWaveClear() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    [330, 440, 554.37, 659.25].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.065;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.14, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(gain); gain.connect(this._dest()); osc.start(t); osc.stop(t + 0.3);
    });
  }

  playGameOver() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    [293.66, 246.94, 196.0, 146.83].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      const t = now + i * 0.12;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.12, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(gain); gain.connect(this._dest()); osc.start(t); osc.stop(t + 0.36);
    });
  }
}

export const sfx = new SoundFX();
