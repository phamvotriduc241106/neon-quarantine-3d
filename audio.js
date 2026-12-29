const STORAGE_VOL_KEY = 'neon_quarantine_volume';
const STORAGE_MUTE_KEY = 'neon_quarantine_muted';
const STORAGE_MUSIC_KEY = 'neon_quarantine_music_vol';
const STORAGE_SFX_KEY = 'neon_quarantine_sfx_vol';

const MAX_SFX_VOICES = 32;

class SoundFX {
  constructor() {
    this.ctx = null;
    this.compressor = null;
    this.buses = {};
    this.musicLayerGains = {};
    this.noiseBuffer = null;
    this.schedulerTimer = null;
    this.nextNoteTime = 0;
    this.step = 0;
    this.musicPlaying = false;
    this.lastHitTime = 0;
    this.lastEnemyAttackTime = 0;
    this.activeVoices = [];
    this.intensityState = 'calm';

    try {
      const savedVol = localStorage.getItem(STORAGE_VOL_KEY);
      const savedMusic = localStorage.getItem(STORAGE_MUSIC_KEY);
      const savedSfx = localStorage.getItem(STORAGE_SFX_KEY);
      this.volume = savedVol !== null ? Math.max(0, Math.min(1, Number(savedVol))) : 0.7;
      this.musicVolume = savedMusic !== null ? Math.max(0, Math.min(1, Number(savedMusic))) : 0.4;
      this.sfxVolume = savedSfx !== null ? Math.max(0, Math.min(1, Number(savedSfx))) : 0.8;
      this.muted = localStorage.getItem(STORAGE_MUTE_KEY) === 'true';
    } catch {
      this.volume = 0.7;
      this.musicVolume = 0.4;
      this.sfxVolume = 0.8;
      this.muted = false;
    }
  }

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -12;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 6;
      this.compressor.attack.value = 0.004;
      this.compressor.release.value = 0.14;
      this.compressor.connect(this.ctx.destination);

      const makeBus = (gainVal) => {
        const g = this.ctx.createGain();
        g.gain.value = gainVal;
        return g;
      };

      this.buses.master = makeBus(this.muted ? 0 : this.volume);
      this.buses.master.connect(this.compressor);

      this.buses.music = makeBus(this.musicVolume);
      this.buses.music.connect(this.buses.master);

      this.buses.weapons = makeBus(this.sfxVolume);
      this.buses.weapons.connect(this.buses.master);

      this.buses.enemies = makeBus(this.sfxVolume * (0.65 / 0.8));
      this.buses.enemies.connect(this.buses.master);

      this.buses.ui = makeBus(this.sfxVolume * (0.6 / 0.8));
      this.buses.ui.connect(this.buses.master);

      this.buses.environment = makeBus(this.sfxVolume * (0.35 / 0.8));
      this.buses.environment.connect(this.buses.master);

      // 3 Adaptive music intensity layers
      this.musicLayerGains.calm = makeBus(1.0);
      this.musicLayerGains.combat = makeBus(0.0);
      this.musicLayerGains.overdrive = makeBus(0.0);
      this.musicLayerGains.calm.connect(this.buses.music);
      this.musicLayerGains.combat.connect(this.buses.music);
      this.musicLayerGains.overdrive.connect(this.buses.music);

      this._createNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  _createNoiseBuffer() {
    if (!this.ctx) return;
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 0.6;
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buffer;
  }

  setVolume(val) {
    this.volume = Math.max(0, Math.min(1, Number(val) || 0));
    if (this.buses.master && this.ctx) {
      this.buses.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.015);
    }
    try { localStorage.setItem(STORAGE_VOL_KEY, String(this.volume)); } catch {}
  }

  setMusicVolume(val) {
    this.musicVolume = Math.max(0, Math.min(1, Number(val) || 0));
    if (this.buses.music && this.ctx) {
      this.buses.music.gain.setTargetAtTime(this.musicVolume, this.ctx.currentTime, 0.02);
    }
    try { localStorage.setItem(STORAGE_MUSIC_KEY, String(this.musicVolume)); } catch {}
  }

  setSfxVolume(val) {
    this.sfxVolume = Math.max(0, Math.min(1, Number(val) || 0));
    if (this.ctx && this.buses.weapons) {
      const t = this.ctx.currentTime;
      this.buses.weapons.gain.setTargetAtTime(this.sfxVolume, t, 0.02);
      this.buses.enemies.gain.setTargetAtTime(this.sfxVolume * (0.65 / 0.8), t, 0.02);
      this.buses.ui.gain.setTargetAtTime(this.sfxVolume * (0.6 / 0.8), t, 0.02);
      this.buses.environment.gain.setTargetAtTime(this.sfxVolume * (0.35 / 0.8), t, 0.02);
    }
    try { localStorage.setItem(STORAGE_SFX_KEY, String(this.sfxVolume)); } catch {}
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.buses.master && this.ctx) {
      this.buses.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.015);
    }
    try { localStorage.setItem(STORAGE_MUTE_KEY, String(this.muted)); } catch {}
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  setMusicIntensity(activeEnemies, bossActive = false) {
    let target = 'calm';
    if (bossActive || activeEnemies >= 16) target = 'overdrive';
    else if (activeEnemies >= 6) target = 'combat';
    if (target === this.intensityState) return;
    this.intensityState = target;
    if (!this.ctx || !this.musicLayerGains.calm) return;
    const t = this.ctx.currentTime;
    const tc = 0.5; // ~95% transition in 1.5s
    this.musicLayerGains.calm.gain.setTargetAtTime(1.0, t, tc);
    this.musicLayerGains.combat.gain.setTargetAtTime(target === 'combat' || target === 'overdrive' ? 1.0 : 0.0, t, tc);
    this.musicLayerGains.overdrive.gain.setTargetAtTime(target === 'overdrive' ? 1.0 : 0.0, t, tc);
  }

  getActiveVoiceCount() {
    const now = this.ctx ? this.ctx.currentTime : 0;
    while (this.activeVoices.length && this.activeVoices[0].endTime <= now) {
      this.activeVoices.shift();
    }
    return this.activeVoices.length;
  }

  _registerVoice(endTime, priority = 1) {
    const now = this.ctx ? this.ctx.currentTime : 0;
    for (let i = this.activeVoices.length - 1; i >= 0; i--) {
      if (this.activeVoices[i].endTime <= now) this.activeVoices.splice(i, 1);
    }
    if (this.activeVoices.length >= MAX_SFX_VOICES) {
      let lowestIdx = -1;
      let lowestPrio = Infinity;
      for (let i = 0; i < this.activeVoices.length; i++) {
        if (this.activeVoices[i].priority < lowestPrio) {
          lowestPrio = this.activeVoices[i].priority;
          lowestIdx = i;
        }
      }
      if (lowestIdx === -1 || priority < lowestPrio) return false;
      this.activeVoices.splice(lowestIdx, 1);
    }
    this.activeVoices.push({ endTime, priority });
    return true;
  }

  _routeOutput(busName, pan = 0, distance = 0) {
    const bus = this.buses[busName] || this.buses.master || this.ctx.destination;
    if (pan === 0 && distance <= 0) return { node: bus, atten: 1 };
    const atten = distance > 0 ? 1 / (1 + 0.08 * distance * distance) : 1;
    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));
      panner.connect(bus);
      return { node: panner, atten };
    }
    return { node: bus, atten };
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

    // CALM layer: deep bass pulse + subtle kick
    if (s % 4 === 0) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(132, t);
      osc.frequency.exponentialRampToValueAtTime(38, t + 0.11);
      g.gain.setValueAtTime(0.24, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      osc.connect(g); g.connect(this.musicLayerGains.calm);
      osc.start(t); osc.stop(t + 0.125);
    }
    if (s % 2 === 0) {
      const note = bassNotes[(s / 2) % bassNotes.length];
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(note, t);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(480, t);
      g.gain.setValueAtTime(0.11, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(filter); filter.connect(g); g.connect(this.musicLayerGains.calm);
      osc.start(t); osc.stop(t + 0.17);
    }

    // COMBAT layer: snare + hi-hat pulse
    if (s === 4 || s === 12) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(220, t);
      osc.frequency.exponentialRampToValueAtTime(90, t + 0.08);
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      osc.connect(g); g.connect(this.musicLayerGains.combat);
      osc.start(t); osc.stop(t + 0.095);
    }

    // OVERDRIVE layer: driving synth lead arpeggio
    if (s === 0 || s === 3 || s === 6 || s === 10 || s === 12 || s === 14) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(leadNotes[((step / 4) | 0) % leadNotes.length] * (s === 3 || s === 12 ? 1.5 : 1), t);
      g.gain.setValueAtTime(0.048, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
      osc.connect(g); g.connect(this.musicLayerGains.overdrive);
      osc.start(t); osc.stop(t + 0.14);
    }
  }

  _playNoiseBurst(duration, freq, q, gainVal, type = 'bandpass', dest = null) {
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
    src.connect(filter); filter.connect(gain); gain.connect(dest || this.buses.weapons);
    src.start(now); src.stop(now + duration);
  }

  _variation(count = 6) {
    const idx = Math.floor(Math.random() * count);
    return 0.92 + (idx / Math.max(1, count - 1)) * 0.16;
  }

  playSwordSlash() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (!this._registerVoice(now + 0.18, 2)) return;
    const v = this._variation(6);
    this._playNoiseBurst(0.14, 1750 * v, 1.5, 0.24, 'bandpass', this.buses.weapons);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(540 * v, now);
    osc.frequency.exponentialRampToValueAtTime(175 * v, now + 0.12);
    gain.gain.setValueAtTime(0.13, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain); gain.connect(this.buses.weapons);
    osc.start(now); osc.stop(now + 0.135);
  }

  playSwordImpact() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (!this._registerVoice(now + 0.15, 3)) return;
    const v = this._variation(6);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(920 * v, now);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.1);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain); gain.connect(this.buses.weapons);
    osc.start(now); osc.stop(now + 0.115);
  }

  playShoot(weaponId = 'smg') {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (!this._registerVoice(now + 0.25, 2)) return;
    const v = this._variation(6);

    if (weaponId === 'sniper') {
      this._playNoiseBurst(0.16, 1300 * v, 0.9, 0.24, 'highpass', this.buses.weapons);
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(1120 * v, now);
      osc.frequency.exponentialRampToValueAtTime(58, now + 0.21);
      g.gain.setValueAtTime(0.26, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(g); g.connect(this.buses.weapons); osc.start(now); osc.stop(now + 0.23);

      const tail = this.ctx.createOscillator();
      const tg = this.ctx.createGain();
      tail.type = 'sine';
      tail.frequency.setValueAtTime(420 * v, now + 0.02);
      tail.frequency.exponentialRampToValueAtTime(90, now + 0.24);
      tg.gain.setValueAtTime(0.11, now + 0.02);
      tg.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      tail.connect(tg); tg.connect(this.buses.weapons); tail.start(now + 0.02); tail.stop(now + 0.26);
    } else if (weaponId === 'shotgun') {
      this._playNoiseBurst(0.21, 520 * v, 0.65, 0.3, 'lowpass', this.buses.weapons);
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(195 * v, now);
      osc.frequency.exponentialRampToValueAtTime(36, now + 0.16);
      g.gain.setValueAtTime(0.24, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
      osc.connect(g); g.connect(this.buses.weapons); osc.start(now); osc.stop(now + 0.18);
    } else {
      this._playNoiseBurst(0.04, 2400 * v, 1.8, 0.09, 'highpass', this.buses.weapons);
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(660 * v, now);
      osc.frequency.exponentialRampToValueAtTime(112, now + 0.075);
      g.gain.setValueAtTime(0.14, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.connect(g); g.connect(this.buses.weapons); osc.start(now); osc.stop(now + 0.085);
    }
  }

  playHit(pan = 0, distance = 0) {
    if (!this.ctx) return;
    const nowMs = performance.now();
    if (nowMs - this.lastHitTime < 38) return;
    this.lastHitTime = nowMs;
    const now = this.ctx.currentTime;
    if (!this._registerVoice(now + 0.08, 2)) return;
    const { node, atten } = this._routeOutput('weapons', pan, distance);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(195 * this._variation(6), now);
    osc.frequency.exponentialRampToValueAtTime(55, now + 0.065);
    g.gain.setValueAtTime(0.16 * atten, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(g); g.connect(node); osc.start(now); osc.stop(now + 0.075);
  }

  playCrit() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (!this._registerVoice(now + 0.12, 4)) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(780, now);
    osc.frequency.exponentialRampToValueAtTime(1280, now + 0.085);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(g); g.connect(this.buses.weapons); osc.start(now); osc.stop(now + 0.1);
  }

  playShieldBreak() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (!this._registerVoice(now + 0.22, 4)) return;
    this._playNoiseBurst(0.18, 2600, 1.2, 0.2, 'bandpass', this.buses.enemies);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1320, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.18);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    osc.connect(g); g.connect(this.buses.enemies); osc.start(now); osc.stop(now + 0.2);
  }

  playKill() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (!this._registerVoice(now + 0.11, 3)) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.075);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(g); g.connect(this.buses.ui); osc.start(now); osc.stop(now + 0.095);
  }

  playDash() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (!this._registerVoice(now + 0.16, 3)) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.12);
    g.gain.setValueAtTime(0.13, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(g); g.connect(this.buses.weapons); osc.start(now); osc.stop(now + 0.135);
    // Short low-frequency dash thump
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(110, now);
    sub.frequency.exponentialRampToValueAtTime(42, now + 0.09);
    sg.gain.setValueAtTime(0.16, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    sub.connect(sg); sg.connect(this.buses.weapons); sub.start(now); sub.stop(now + 0.11);
  }

  playReload() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (!this._registerVoice(now + 0.14, 2)) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.setValueAtTime(480, now + 0.06);
    g.gain.setValueAtTime(0.075, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g); g.connect(this.buses.ui); osc.start(now); osc.stop(now + 0.125);
  }

  playActiveReload() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (!this._registerVoice(now + 0.2, 4)) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.setValueAtTime(920, now + 0.05);
    g.gain.setValueAtTime(0.17, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
    osc.connect(g); g.connect(this.buses.ui); osc.start(now); osc.stop(now + 0.18);
  }

  playPickup() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (!this._registerVoice(now + 0.16, 2)) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.12);
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(g); g.connect(this.buses.ui); osc.start(now); osc.stop(now + 0.145);
  }

  playPlayerHurt() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (!this._registerVoice(now + 0.22, 5)) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.18);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    osc.connect(g); g.connect(this.buses.ui); osc.start(now); osc.stop(now + 0.2);
  }

  playEnemyAttack(pan = 0, distance = 0) {
    if (!this.ctx) return;
    const nowMs = performance.now();
    if (nowMs - this.lastEnemyAttackTime < 90) return;
    this.lastEnemyAttackTime = nowMs;
    const now = this.ctx.currentTime;
    if (!this._registerVoice(now + 0.14, 3)) return;
    const { node, atten } = this._routeOutput('enemies', pan, distance);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(125 * this._variation(6), now);
    osc.frequency.exponentialRampToValueAtTime(65, now + 0.09);
    g.gain.setValueAtTime(0.11 * atten, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g); g.connect(node); osc.start(now); osc.stop(now + 0.11);
  }

  playExplosion(pan = 0, distance = 0) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (!this._registerVoice(now + 0.4, 5)) return;
    const { node, atten } = this._routeOutput('environment', pan, distance);
    this._playNoiseBurst(0.38, 360, 0.5, 0.34 * Math.max(0.25, atten), 'lowpass', node);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.35);
    g.gain.setValueAtTime(0.32 * Math.max(0.25, atten), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    osc.connect(g); g.connect(node); osc.start(now); osc.stop(now + 0.38);
  }

  playBlink(pan = 0, distance = 0) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (!this._registerVoice(now + 0.16, 2)) return;
    const { node, atten } = this._routeOutput('enemies', pan, distance);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(260, now + 0.12);
    g.gain.setValueAtTime(0.1 * atten, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(g); g.connect(node); osc.start(now); osc.stop(now + 0.14);
  }

  playBossPhase() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (!this._registerVoice(now + 0.6, 5)) return;
    [110, 146.83, 185].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      const t = now + i * 0.08;
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.6, t + 0.45);
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.46);
      osc.connect(g); g.connect(this.buses.enemies); osc.start(t); osc.stop(t + 0.48);
    });
  }

  playWaveClear() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (!this._registerVoice(now + 0.55, 5)) return;
    [330, 440, 554.37, 659.25].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.065;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(g); g.connect(this.buses.ui); osc.start(t); osc.stop(t + 0.3);
    });
  }

  playGameOver() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (!this._registerVoice(now + 0.8, 5)) return;
    [293.66, 246.94, 196.0, 146.83].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      const t = now + i * 0.12;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(g); g.connect(this.buses.ui); osc.start(t); osc.stop(t + 0.36);
    });
  }
}

export const sfx = new SoundFX();
