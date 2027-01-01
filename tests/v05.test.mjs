import test from 'node:test';
import assert from 'node:assert/strict';
import { rayToVerticalAxisDistance, nearestEntities } from '../physics.js';
import {
  pickUpgradeChoices, convergeAim, enemySpeedForWave, enemyDamageMultiplier, packSize, hordeGrowth, lateWaveToughness, computeWavePlan
} from '../simulation.js';
import { Adrenaline, SlowMotion, SwordCombo, SWORD_CHAIN, MultiKill, multiKillLabel, KEY_BINDINGS } from '../momentum.js';
import { ResolutionGovernor, QUALITY_PRESETS } from '../quality.js';

const unit = (x, y, z) => { const l = Math.hypot(x, y, z); return { x: x / l, y: y / l, z: z / l }; };

test('cursor ray picks a body anywhere from feet to head, and nothing beside it', () => {
  const eye = { x: 0, y: 18.6, z: 13.6 };
  const body = { x: 5, z: -2 };
  for (const h of [0, 0.9, 1.7]) {
    const d = unit(body.x - eye.x, h - eye.y, body.z - eye.z);
    assert.ok(rayToVerticalAxisDistance(eye, d, body.x, body.z, 1.75) < 0.02, `aimed at height ${h}`);
  }
  const beside = unit(body.x + 1.5 - eye.x, 0.9 - eye.y, body.z - eye.z);
  assert.ok(rayToVerticalAxisDistance(eye, beside, body.x, body.z, 1.75) > 1);
});

test('shots converge on the aim point from an off-centre muzzle', () => {
  const muzzle = { x: 0.3, z: 0.9 };
  const angle = convergeAim(muzzle.x, muzzle.z, 0, 10, 0);
  const t = 10 - muzzle.z;
  assert.ok(Math.abs(muzzle.x + Math.tan(angle) * t) < 1e-9);
  // Too close to converge without firing sideways: keep facing.
  assert.equal(convergeAim(muzzle.x, muzzle.z, 0.2, 1.0, 0.25), 0.25);
});

test('regular infected never outrun an unupgraded player by a meaningful margin', () => {
  const smgRunSpeed = 8.5 * 1.1;
  for (let wave = 1; wave <= 60; wave++) {
    assert.ok(enemySpeedForWave(6.8, 0.17, wave, 1.15) < smgRunSpeed, `wave ${wave}`);
  }
});

test('difficulty curves start flat, rise, and stay bounded', () => {
  assert.equal(hordeGrowth(1), 0);
  assert.equal(lateWaveToughness(6), 0);
  assert.equal(enemyDamageMultiplier(5), 1);
  assert.equal(enemyDamageMultiplier(100), 2);
  assert.ok(computeWavePlan(12, false, () => 0.1).hpMult > 1 + 11 * 0.18);
  for (let i = 0; i < 200; i++) {
    const n = packSize(20, 3);
    assert.ok(n >= 1 && n <= 3);
  }
  assert.equal(packSize(1, 8, () => 0.99), 2);
});

test('adrenaline fills once, spends fully, ends on time and costs more each use', () => {
  const a = new Adrenaline(100);
  assert.equal(a.activate(), false);
  assert.equal(a.add(60), false);
  assert.equal(a.add(60), true);
  assert.equal(a.add(60), false);
  assert.equal(a.activate(), true);
  assert.equal(a.add(50), false, 'no gain while surging');
  assert.equal(a.step(5.9), false);
  assert.equal(a.step(0.2), true);
  assert.equal(a.value, 0);
  assert.ok(a.capacity > 100);
  a.reset();
  assert.equal(a.capacity, 100);
});

test('slow motion eases back to full speed and weaker requests never shorten it', () => {
  const s = new SlowMotion();
  assert.equal(s.advance(0.016), 1);
  s.request(0.2, 1, 0.4);
  s.request(0.6, 0.2);
  assert.equal(s.advance(0.1), 0.2);
  s.advance(0.6);
  const mid = s.advance(0.1);
  assert.ok(mid > 0.2 && mid < 1);
  s.advance(1);
  assert.equal(s.advance(0.016), 1);
});

test('sword chain runs cut, cut, finisher and resets after a pause', () => {
  const c = new SwordCombo(0.75);
  assert.equal(c.next(), SWORD_CHAIN[0]);
  assert.equal(c.next(), SWORD_CHAIN[1]);
  assert.equal(c.next().finisher, true);
  assert.equal(c.next(), SWORD_CHAIN[0]);
  c.step(1);
  assert.equal(c.next(), SWORD_CHAIN[0]);
});

test('multi-kill reports the final size once', () => {
  const m = new MultiKill(0.5);
  m.record(); m.record(); m.record();
  assert.equal(m.step(0.3), 0);
  assert.equal(m.step(0.3), 3);
  assert.equal(m.step(0.3), 0);
  m.record();
  assert.equal(m.step(1), 0, 'a single kill is not a multi-kill');
  assert.equal(multiKillLabel(3), 'TRIPLE KILL');
  assert.equal(multiKillLabel(12), 'MASSACRE');
});

test('bindings use physical keys, so layout and input method do not matter', () => {
  assert.equal(KEY_BINDINGS.KeyW, 'up');
  assert.equal(KEY_BINDINGS.Space, 'dash');
  assert.equal(KEY_BINDINGS.Numpad2, KEY_BINDINGS.Digit2);
});

test('nearestEntities sorts by distance and honours the filter', () => {
  const list = [{ x: 3, z: 0 }, { x: 1, z: 0, dying: true }, { x: 2, z: 0 }, { x: 40, z: 0 }];
  assert.deepEqual(nearestEntities(list, 0, 0, 10, 5, (e) => !e.dying).map((e) => e.x), [2, 3]);
});

test('resolution governor steps down only when it helps', () => {
  const feed = (g, ms) => { for (let i = 0; i < 90; i++) g.sample(ms); };
  const fast = new ResolutionGovernor();
  feed(fast, 16.7);
  assert.equal(fast.scale, 1);
  const gpuBound = new ResolutionGovernor();
  feed(gpuBound, 28);
  assert.ok(gpuBound.scale < 1);
  feed(gpuBound, 17);
  assert.ok(gpuBound.scale < 1, 'keeps a step that helped');
  const capped = new ResolutionGovernor();
  feed(capped, 33.3);
  feed(capped, 33.3);
  assert.equal(capped.scale, 1, 'undoes a step that changed nothing');
});

test('low preset stays on the lightweight path', () => {
  const { low, medium } = QUALITY_PRESETS;
  assert.equal(low.mirrorScale, 0);
  assert.equal(low.torchShadow, false);
  assert.equal(low.bloom, false);
  assert.ok(medium.msaaSamples >= 4);
});

test('upgrade rarity changes how often a card is offered, never which are eligible', () => {
  const pool = [
    { id: 'c', rarity: 'common', maxStacks: 1 }, { id: 'r', rarity: 'rare', maxStacks: 1 },
    { id: 'e', rarity: 'epic', maxStacks: 1 }, { id: 'full', rarity: 'common', maxStacks: 1 }
  ];
  const seen = { c: 0, r: 0, e: 0, full: 0 };
  for (let i = 0; i < 6000; i++) for (const p of pickUpgradeChoices(pool, { full: 1 }, 1)) seen[p.id]++;
  assert.equal(seen.full, 0);
  assert.ok(seen.c > seen.r && seen.r > seen.e && seen.e > 0);
  assert.equal(new Set(pickUpgradeChoices(pool, {}, 3).map((p) => p.id)).size, 3);
});
