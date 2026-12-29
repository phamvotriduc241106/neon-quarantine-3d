export const COMBAT_EVENTS = Object.freeze({
  WEAPON_FIRED: 'WEAPON_FIRED',
  MELEE_SWING: 'MELEE_SWING',
  ENEMY_HIT: 'ENEMY_HIT',
  CRITICAL_HIT: 'CRITICAL_HIT',
  ENEMY_KILLED: 'ENEMY_KILLED',
  SHIELD_BROKEN: 'SHIELD_BROKEN',
  EXPLOSION: 'EXPLOSION',
  PLAYER_DAMAGED: 'PLAYER_DAMAGED',
  DASH_STARTED: 'DASH_STARTED',
  ACTIVE_RELOAD_SUCCESS: 'ACTIVE_RELOAD_SUCCESS',
  PICKUP_COLLECTED: 'PICKUP_COLLECTED',
  BOSS_PHASE_CHANGED: 'BOSS_PHASE_CHANGED',
  BOSS_DEFEATED: 'BOSS_DEFEATED',
  WAVE_CLEARED: 'WAVE_CLEARED'
});

export class CombatFeedbackBus {
  constructor() {
    this.listeners = new Map();
  }

  on(eventName, handler) {
    let set = this.listeners.get(eventName);
    if (!set) {
      set = new Set();
      this.listeners.set(eventName, set);
    }
    set.add(handler);
    return () => set.delete(handler);
  }

  emit(eventName, payload = {}) {
    const set = this.listeners.get(eventName);
    if (!set || set.size === 0) return;
    const evt = {
      type: eventName,
      position: payload.position || null,
      direction: payload.direction || null,
      weaponType: payload.weaponType || null,
      damage: payload.damage ?? 0,
      isCrit: Boolean(payload.isCrit),
      enemyType: payload.enemyType || null,
      severity: payload.severity ?? 1,
      timestamp: payload.timestamp ?? (typeof performance !== 'undefined' ? performance.now() : Date.now()),
      ...payload
    };
    for (const fn of set) fn(evt);
  }

  clear() {
    this.listeners.clear();
  }
}

/**
 * Non-blocking hit-stop controller with rolling 250ms window cap (max 80ms).
 * Never pauses JS or accumulates catch-up time.
 */
export class HitStopController {
  constructor(maxWindowMs = 80, windowDurationMs = 250) {
    this.maxWindowMs = maxWindowMs;
    this.windowDurationMs = windowDurationMs;
    this.remainingMs = 0;
    this.history = [];
    this.enabled = true;
    this.usedKeys = new Set();
  }

  reset() {
    this.remainingMs = 0;
    this.history.length = 0;
    this.usedKeys.clear();
  }

  _prune(nowMs) {
    const cutoff = nowMs - this.windowDurationMs;
    while (this.history.length && this.history[0].at < cutoff) {
      this.history.shift();
    }
  }

  request(durationMs, nowMs, activationKey = null) {
    if (!this.enabled || durationMs <= 0) return 0;
    if (activationKey !== null) {
      if (this.usedKeys.has(activationKey)) return 0;
      this.usedKeys.add(activationKey);
      if (this.usedKeys.size > 128) {
        const first = this.usedKeys.values().next().value;
        this.usedKeys.delete(first);
      }
    }
    this._prune(nowMs);
    const used = this.history.reduce((sum, item) => sum + item.ms, 0);
    const allowed = Math.max(0, this.maxWindowMs - used);
    const granted = Math.min(durationMs, allowed);
    if (granted <= 0) return 0;
    this.history.push({ at: nowMs, ms: granted });
    this.remainingMs = Math.max(this.remainingMs, granted);
    return granted;
  }

  advance(frameDtMs) {
    if (this.remainingMs <= 0) return 1.0;
    this.remainingMs = Math.max(0, this.remainingMs - frameDtMs);
    return this.remainingMs > 0 ? 0.0 : 1.0;
  }

  isActive() {
    return this.remainingMs > 0;
  }
}

/**
 * Aggregates multiple pellets from the same shot hitting the same enemy
 * so damage numbers and particle counts stay crisp instead of stacking 6x.
 */
export class PelletAggregator {
  constructor() {
    this.byTarget = new Map();
  }

  record(target, damage, isCrit, x, y, z, killed = false) {
    let entry = this.byTarget.get(target);
    if (!entry) {
      entry = { target, damage: 0, isCrit: false, pellets: 0, x, y, z, killed: false };
      this.byTarget.set(target, entry);
    }
    entry.damage += damage;
    entry.isCrit = entry.isCrit || isCrit;
    entry.killed = entry.killed || killed;
    entry.pellets += 1;
    entry.x = x;
    entry.y = y;
    entry.z = z;
  }

  flush() {
    const out = Array.from(this.byTarget.values());
    this.byTarget.clear();
    return out;
  }
}

export const COMBO_THRESHOLDS = Object.freeze([
  { count: 3, label: 'TRIPLE KILL' },
  { count: 5, label: 'RAMPAGE' },
  { count: 10, label: 'ONSLAUGHT' },
  { count: 15, label: 'OVERDRIVE' },
  { count: 20, label: 'UNSTOPPABLE' }
]);

export class ComboAnnouncer {
  constructor() {
    this.announced = new Set();
  }

  reset() {
    this.announced.clear();
  }

  check(comboCount) {
    if (comboCount <= 0) {
      this.announced.clear();
      return null;
    }
    let best = null;
    for (const item of COMBO_THRESHOLDS) {
      if (comboCount >= item.count && !this.announced.has(item.count)) {
        best = item;
      }
    }
    if (best) {
      this.announced.add(best.count);
      return best.label;
    }
    return null;
  }
}

export class BoundedRingPool {
  constructor(capacity) {
    this.capacity = Math.max(1, capacity);
    this.items = [];
    this.nextSeq = 1;
  }

  setCapacity(cap) {
    this.capacity = Math.max(1, cap);
    while (this.items.length > this.capacity) {
      this.items.shift();
    }
  }

  acquire(data) {
    let recycled = null;
    if (this.items.length >= this.capacity) {
      recycled = this.items.shift();
    }
    const item = { ...data, seq: this.nextSeq++ };
    this.items.push(item);
    return { item, recycled };
  }

  get activeCount() {
    return this.items.length;
  }

  clear() {
    this.items.length = 0;
  }
}
