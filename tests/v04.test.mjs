import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMBAT_EVENTS,
  CombatFeedbackBus,
  HitStopController,
  PelletAggregator,
  ComboAnnouncer,
  BoundedRingPool
} from '../combat-feedback.js';
import { resetZombieVisualState } from '../animation.js';
import { CameraController, interpolateValue, interpolateAngle } from '../camera.js';
import { loadSettings, saveSettings, QUALITY_PRESETS } from '../quality.js';
import { resolveSweptProjectile } from '../physics.js';
import { advanceFixedTimestep, isActiveReloadSweetSpot, FIXED_DT } from '../simulation.js';

test('all 14 combat-feedback events are defined and bus dispatches payloads independently', () => {
  const expected = [
    'WEAPON_FIRED', 'MELEE_SWING', 'ENEMY_HIT', 'CRITICAL_HIT', 'ENEMY_KILLED',
    'SHIELD_BROKEN', 'EXPLOSION', 'PLAYER_DAMAGED', 'DASH_STARTED',
    'ACTIVE_RELOAD_SUCCESS', 'PICKUP_COLLECTED', 'BOSS_PHASE_CHANGED',
    'BOSS_DEFEATED', 'WAVE_CLEARED'
  ];
  assert.equal(Object.keys(COMBAT_EVENTS).length, 14);
  for (const name of expected) assert.equal(COMBAT_EVENTS[name], name);

  const bus = new CombatFeedbackBus();
  const seen = [];
  const off = bus.on(COMBAT_EVENTS.ENEMY_HIT, (e) => seen.push(e));
  bus.emit(COMBAT_EVENTS.ENEMY_HIT, { weaponType: 'smg', damage: 16, isCrit: false });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].weaponType, 'smg');
  off();
  bus.emit(COMBAT_EVENTS.ENEMY_HIT, { damage: 20 });
  assert.equal(seen.length, 1);
});

test('HitStopController enforces per-shot key limit and max 80ms per 250ms rolling window', () => {
  const hs = new HitStopController(80, 250);
  assert.equal(hs.request(65, 100, 'sniper_1'), 65);
  assert.equal(hs.request(65, 110, 'sniper_1'), 0); // Same shot blocked
  assert.equal(hs.request(40, 120, 'sword_1'), 15); // Capped at 80ms total
  assert.equal(hs.request(40, 150, 'sword_2'), 0);  // Window full
  assert.equal(hs.advance(50), 0.0);
  assert.equal(hs.advance(40), 1.0); // Finished (remaining was 65ms)
  assert.equal(hs.request(40, 400, 'sword_3'), 40); // After 250ms window expires
});

test('BoundedRingPool recycles oldest particle/decal on exhaustion', () => {
  const pool = new BoundedRingPool(3);
  pool.acquire({ id: 'a' });
  pool.acquire({ id: 'b' });
  pool.acquire({ id: 'c' });
  assert.equal(pool.activeCount, 3);
  const { recycled } = pool.acquire({ id: 'd' });
  assert.equal(pool.activeCount, 3);
  assert.equal(recycled.id, 'a');
});

test('resetZombieVisualState clears stale animation, flash, rotation, and death fields', () => {
  const z = {
    type: 'brute',
    dying: true,
    deathTimer: 0.1,
    mesh: {
      visible: false,
      scale: { set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
      rotation: { set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
      position: { y: -0.7 }
    },
    upperBody: { rotation: { set(x, y, z) { this.x = x; this.y = y; this.z = z; } } },
    hipL: { rotation: { set(x, y, z) { this.x = x; this.y = y; this.z = z; } } },
    hipR: { rotation: { set(x, y, z) { this.x = x; this.y = y; this.z = z; } } },
    accent: { scale: { setScalar(v) { this.v = v; } } },
    flashMats: [{ mat: { emissive: { setHex(h) { this.h = h; } }, emissiveIntensity: 2 }, baseEmissive: 0x000000, baseEmissiveIntensity: 0 }]
  };
  resetZombieVisualState(z);
  assert.equal(z.dying, false);
  assert.equal(z.animState, 'idle');
  assert.equal(z.mesh.visible, true);
  assert.equal(z.mesh.position.y, 0);
  assert.equal(z.flashMats[0].mat.emissiveIntensity, 0);
});

test('sniper beam path stops accurately at blocking crate wall', () => {
  const crate = { x: 10, z: 0, halfW: 1.1, halfD: 1.1 };
  const behind = { x: 15, z: 0, radius: 0.6 };
  const res = resolveSweptProjectile({
    x0: 0, z0: 0, x1: 20, z1: 0,
    halfArena: 20.8,
    obstacles: [crate],
    targets: [behind],
    pierce: true
  });
  assert.equal(res.blocked, true);
  assert.equal(res.hits.length, 0);
  assert.ok(Math.abs(res.blockX - 8.9) < 1e-6);
});

test('PelletAggregator combines multiple shotgun pellets into one damage entry per target', () => {
  const agg = new PelletAggregator();
  const target = { id: 'z1' };
  for (let i = 0; i < 6; i++) agg.record(target, 20, i === 2, 5, 2, 0, false);
  const out = agg.flush();
  assert.equal(out.length, 1);
  assert.equal(out[0].damage, 120);
  assert.equal(out[0].isCrit, true);
  assert.equal(out[0].pellets, 6);
});

test('ComboAnnouncer triggers thresholds once and resets on combo drop', () => {
  const ca = new ComboAnnouncer();
  assert.equal(ca.check(2), null);
  assert.equal(ca.check(3), 'TRIPLE KILL');
  assert.equal(ca.check(3), null);
  assert.equal(ca.check(5), 'RAMPAGE');
  assert.equal(ca.check(10), 'ONSLAUGHT');
  assert.equal(ca.check(15), 'OVERDRIVE');
  assert.equal(ca.check(20), 'UNSTOPPABLE');
  ca.reset();
  assert.equal(ca.check(3), 'TRIPLE KILL');
});

test('render interpolation handles scalar and wrapped angular interpolation', () => {
  assert.equal(interpolateValue(10, 20, 0.25), 12.5);
  const a = interpolateAngle(Math.PI - 0.1, -Math.PI + 0.1, 0.5);
  assert.ok(Math.abs(Math.abs(a) - Math.PI) < 1e-6);
});

test('CameraController keeps logical aim camera stable while presentation camera shakes', () => {
  const makeCam = () => ({
    fov: 48, aspect: 16 / 9,
    position: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; }, copy(o) { this.set(o.x, o.y, o.z); } },
    quaternion: { copy() {} },
    lookAt() {},
    updateMatrixWorld() {},
    updateProjectionMatrix() {}
  });
  const logical = makeCam();
  const presentation = makeCam();
  const ctrl = new CameraController(logical, presentation);
  ctrl.reset(0, 0);
  ctrl.addImpulse('explosion', 1, 0, 1.0);
  ctrl.addImpulse('bossDefeated', 1, 0, 1.0);
  ctrl.updatePresentation(1.0, 0.01, 1080);

  assert.equal(logical.position.x, 0); // Logical camera completely unaffected!
  assert.ok(ctrl.currentShakePx <= 12); // Clamped to 12px max!
  assert.notEqual(presentation.position.x, 0);
});

test('graphics settings persist cleanly in storage with medium default', () => {
  const store = new Map();
  const mockStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v)
  };
  const def = loadSettings(mockStorage);
  assert.equal(def.preset, 'medium');
  assert.equal(QUALITY_PRESETS.low.groundDecals, 24);
  assert.equal(QUALITY_PRESETS.high.ambientOcclusion, true);

  saveSettings({ ...def, preset: 'high', reducedFlash: true }, mockStorage);
  const loaded = loadSettings(mockStorage);
  assert.equal(loaded.preset, 'high');
  assert.equal(loaded.reducedFlash, true);
});

test('active reload sweet spot and fixed-timestep state transition guard work', () => {
  assert.equal(isActiveReloadSweetSpot(0.5), true);
  assert.equal(isActiveReloadSweetSpot(0.2), false);

  let state = 'PLAYING';
  let steps = 0;
  advanceFixedTimestep(0, 0.08, () => {
    if (state !== 'PLAYING') return;
    steps++;
    if (steps === 1) state = 'PAUSED';
  }, FIXED_DT, 0.1);
  assert.equal(steps, 1);
});
