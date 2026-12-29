import test from 'node:test';
import assert from 'node:assert/strict';
import {
  segmentAABBIntersect,
  hasLineOfSight,
  resolveEntityObstacles,
  separateEntities,
  computeObstacleAvoidance,
  resolveSweptProjectile
} from '../physics.js';
import {
  computeShotgunFalloff,
  isActiveReloadSweetSpot,
  computeWavePlan,
  findSafeSpawnPoint,
  pickUpgradeChoices
} from '../simulation.js';

const CRATE = { x: 8, z: 0, halfW: 1.1, halfD: 1.1 };

test('AABB crate collision matches exact visual faces (no invisible 0.35u padding)', () => {
  assert.equal(segmentAABBIntersect(0, 1.15, 16, 1.15, CRATE.x, CRATE.z, CRATE.halfW, CRATE.halfD), null);
  const t = segmentAABBIntersect(0, 1.05, 16, 1.05, CRATE.x, CRATE.z, CRATE.halfW, CRATE.halfD);
  assert.ok(t !== null);
  assert.ok(Math.abs(16 * t - 6.9) < 1e-6);

  const res = resolveSweptProjectile({
    x0: 0, z0: 0, x1: 16, z1: 0,
    halfArena: 20.8,
    obstacles: [CRATE],
    targets: [{ x: 12, z: 0, radius: 0.6 }],
    pierce: true
  });
  assert.equal(res.hits.length, 0);
  assert.equal(res.hitObstacle, true);
  assert.deepEqual(res.blockNormal, { nx: -1, nz: 0 });
});

test('hasLineOfSight blocks sword/spitter shots through crates', () => {
  assert.equal(hasLineOfSight(0, 0, 14, 0, [CRATE]), false);
  assert.equal(hasLineOfSight(0, 3, 14, 3, [CRATE]), true);
});

test('resolveEntityObstacles pushes entity out of AABB crate face', () => {
  const ent = { x: 6.5, z: 0 };
  resolveEntityObstacles(ent, 0.6, [CRATE], 20.8);
  assert.ok(Math.abs(ent.x - (CRATE.x - CRATE.halfW - 0.6)) < 1e-6);
});

test('separateEntities prevents zombie stacking and pushes lighter units more than brutes', () => {
  const shambler = { x: 0, z: 0, radius: 0.6, mass: 1.0, dying: false };
  const brute = { x: 0.2, z: 0, radius: 0.87, mass: 3.5, dying: false };
  separateEntities([shambler, brute], 3.0);

  const distAfter = Math.hypot(brute.x - shambler.x, brute.z - shambler.z);
  assert.ok(distAfter > 0.2, 'Entities should be pushed apart');
  assert.ok(Math.abs(shambler.x) > Math.abs(brute.x - 0.2) * 2);
});

test('computeObstacleAvoidance steers laterally around a blocking crate', () => {
  const dir = computeObstacleAvoidance(5, 0.3, 14, 0.3, 0.6, [CRATE], 5.0);
  assert.ok(Math.abs(dir.z) > 0.25);
  assert.ok(Math.abs(Math.hypot(dir.x, dir.z) - 1) < 1e-6);
});

test('shotgun falloff and active reload sweet spot behave as specified', () => {
  assert.equal(computeShotgunFalloff(3), 1);
  assert.equal(computeShotgunFalloff(6), 1);
  assert.ok(Math.abs(computeShotgunFalloff(10) - 0.725) < 1e-6);
  assert.equal(computeShotgunFalloff(20), 0.45);

  assert.equal(isActiveReloadSweetSpot(0.3), false);
  assert.equal(isActiveReloadSweetSpot(0.55), true);
  assert.equal(isActiveReloadSweetSpot(0.8), false);
});

test('computeWavePlan gates enemy types, enables modifiers at wave 4+, and spawns boss at wave 5', () => {
  const w1 = computeWavePlan(1, false);
  assert.equal(w1.totalSpawns, 8);
  assert.deepEqual(w1.allowedTypes, ['shambler', 'runner']);
  assert.equal(w1.isBossWave, false);

  const w2 = computeWavePlan(2, false);
  assert.ok(w2.allowedTypes.includes('spitter') && w2.allowedTypes.includes('exploder'));
  assert.ok(!w2.allowedTypes.includes('brute'));

  const w3 = computeWavePlan(3, false);
  assert.ok(w3.allowedTypes.includes('brute') && w3.allowedTypes.includes('phantom'));

  const w4 = computeWavePlan(4, false, () => 0.1);
  assert.notEqual(w4.modifier.id, 'none');
  assert.ok(w4.shieldChance > 0);

  const w5 = computeWavePlan(5, false);
  assert.equal(w5.isBossWave, true);

  const hc1 = computeWavePlan(1, true);
  assert.equal(hc1.totalSpawns, 19);
  assert.equal(hc1.scoreMult, 1.5);
});

test('findSafeSpawnPoint stays at least 11 units from player even when edge-camping', () => {
  for (let i = 0; i < 20; i++) {
    const pt = findSafeSpawnPoint(20, 20, 20.8, [CRATE], 11);
    assert.ok(Math.hypot(pt.x - 20, pt.z - 20) >= 11);
  }
});

test('pickUpgradeChoices enforces maxStacks on stackable and unique perks', () => {
  const pool = [
    { id: 'pierce', maxStacks: 1 },
    { id: 'ricochet', maxStacks: 2 },
    { id: 'dmg', maxStacks: 5 },
    { id: 'hp', maxStacks: 5 }
  ];
  const picks = pickUpgradeChoices(pool, { pierce: 1, ricochet: 2 }, 3);
  assert.deepEqual(picks.map((p) => p.id).sort(), ['dmg', 'hp']);
});
