/**
 * Adrenaline: a meter filled by skilful play and spent on a short power surge.
 */
export class Adrenaline {
  constructor(baseCapacity = 100) {
    this.baseCapacity = baseCapacity;
    this.reset();
  }

  reset() {
    this.capacity = this.baseCapacity;
    this.value = 0;
    this.active = false;
    this.remaining = 0;
    this.duration = 6;
    this.gain = 1;
  }

  get ready() {
    return !this.active && this.value >= this.capacity;
  }

  /** Meter level from 0 to 1. While surging it shows the time left. */
  get level() {
    return this.active ? this.remaining / this.duration : this.value / this.capacity;
  }

  /** Returns true on the call that fills the meter. */
  add(amount) {
    if (this.active || amount <= 0 || this.value >= this.capacity) return false;
    this.value = Math.min(this.capacity, this.value + amount * this.gain);
    return this.value >= this.capacity;
  }

  activate() {
    if (!this.ready) return false;
    this.active = true;
    this.value = 0;
    // Each surge costs more than the last, so it stays an event in long runs.
    this.capacity = Math.min(this.baseCapacity * 6, this.capacity * 1.3);
    this.remaining = this.duration;
    return true;
  }

  /** Returns true on the step the surge ends. */
  step(dt) {
    if (!this.active) return false;
    this.remaining -= dt;
    if (this.remaining > 0) return false;
    this.active = false;
    this.remaining = 0;
    return true;
  }
}

/**
 * Real-time slow motion with an eased return to full speed. A stronger or
 * longer request replaces the running one; weaker ones never cut it short.
 */
export class SlowMotion {
  constructor() {
    this.reset();
  }

  reset() {
    this.scale = 1;
    this.remaining = 0;
    this.ease = 0.25;
  }

  request(scale, seconds, ease = 0.25) {
    if (this.remaining > 0 && scale >= this.scale && seconds <= this.remaining) return;
    this.scale = Math.max(0.05, Math.min(1, scale));
    this.remaining = seconds;
    this.ease = Math.min(ease, seconds);
  }

  /** Advance by real seconds and return the time scale for this frame. */
  advance(frameDt) {
    if (this.remaining <= 0) return 1;
    this.remaining = Math.max(0, this.remaining - frameDt);
    if (this.remaining >= this.ease) return this.scale;
    const t = 1 - this.remaining / this.ease;
    return this.scale + (1 - this.scale) * t * t;
  }
}

/** Sword chain: two quick cuts, then a wide heavy finisher. */
export const SWORD_CHAIN = Object.freeze([
  { damage: 1, arc: 1, range: 1, knock: 1, rate: 0.85, side: 1 },
  { damage: 1.1, arc: 1.1, range: 1, knock: 1, rate: 0.85, side: -1 },
  { damage: 2.1, arc: 2.1, range: 1.2, knock: 1.8, rate: 1.35, side: 1, finisher: true }
]);

export class SwordCombo {
  constructor(window = 0.75) {
    this.window = window;
    this.reset();
  }

  reset() {
    this.index = 0;
    this.timer = 0;
  }

  next() {
    const cut = SWORD_CHAIN[this.timer > 0 ? this.index : 0];
    this.index = (SWORD_CHAIN.indexOf(cut) + 1) % SWORD_CHAIN.length;
    this.timer = this.window;
    return cut;
  }

  step(dt) {
    if (this.timer > 0) this.timer = Math.max(0, this.timer - dt);
    if (this.timer === 0) this.index = 0;
  }
}

/** Kills landing within a moment of each other earn a callout. */
export class MultiKill {
  constructor(window = 0.55) {
    this.window = window;
    this.count = 0;
    this.timer = 0;
  }

  reset() {
    this.count = 0;
    this.timer = 0;
  }

  record() {
    this.count++;
    this.timer = this.window;
  }

  /** Returns the size of a finished multi-kill once, otherwise 0. */
  step(dt) {
    if (this.count === 0) return 0;
    this.timer -= dt;
    if (this.timer > 0) return 0;
    const size = this.count;
    this.count = 0;
    return size > 1 ? size : 0;
  }
}

export function multiKillLabel(count) {
  if (count < 2) return null;
  return ['DOUBLE KILL', 'TRIPLE KILL', 'QUAD KILL', 'MASSACRE'][Math.min(count, 5) - 2];
}

/** Keyboard layout independent bindings, by physical key. */
export const KEY_BINDINGS = Object.freeze({
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  Space: 'dash', ShiftLeft: 'dash', ShiftRight: 'dash', KeyR: 'reload', KeyE: 'surge',
  KeyF: 'slash', KeyM: 'mute', KeyP: 'pause', Escape: 'pause',
  Digit1: 'slot1', Digit2: 'slot2', Digit3: 'slot3', Digit4: 'slot4',
  Numpad1: 'slot1', Numpad2: 'slot2', Numpad3: 'slot3', Numpad4: 'slot4'
});
