import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSweptProjectile } from '../physics.js';

const HALF_ARENA = 20.8;

test('non-piercing bullet at low FPS hits only the first enemy in travel order', () => {
  // Simulates dt = 0.25s at speed 62 (15.5 units in one frame)
  const first = { id: 'first', x: 5, z: 0, radius: 0.6 };
  const second = { id: 'second', x: 10, z: 0, radius: 0.6 };

  const res = resolveSweptProjectile({
    x0: 0, z0: 0,
    x1: 15.5, z1: 0,
    halfArena: HALF_ARENA,
    obstacles: [],
    targets: [second, first], // Deliberately out of travel order
    targetRadiusPad: 0.25,
    pierce: false
  });

  assert.equal(res.hits.length, 1);
  assert.equal(res.hits[0].target, first);
  assert.equal(res.blocked, false);
});

test('obstacle blocks both non-piercing and piercing bullets at low FPS', () => {
  const behindWall = { id: 'behind', x: 12, z: 0, radius: 0.6 };
  const obstacles = [{ x: 8, z: 0, radius: 1.45 }];

  for (const pierce of [false, true]) {
    const res = resolveSweptProjectile({
      x0: 0, z0: 0,
      x1: 15.5, z1: 0,
      halfArena: HALF_ARENA,
      obstacles,
      targets: [behindWall],
      targetRadiusPad: 0.25,
      pierce
    });

    assert.equal(res.hits.length, 0);
    assert.equal(res.blocked, true);
    assert.equal(res.hitObstacle, true);
  }
});

test('arena boundary wall blocks shots exiting the arena', () => {
  const outsideTarget = { id: 'outside', x: 22.5, z: 0, radius: 0.6 };
  const res = resolveSweptProjectile({
    x0: 18, z0: 0,
    x1: 25, z1: 0,
    halfArena: HALF_ARENA,
    obstacles: [],
    targets: [outsideTarget],
    targetRadiusPad: 0.25,
    pierce: true
  });

  assert.equal(res.hits.length, 0);
  assert.equal(res.blocked, true);
  assert.equal(res.hitObstacle, false);
  assert.ok(Math.abs(res.blockX - HALF_ARENA) < 1e-6);
});

test('piercing bullet hits multiple enemies in order, stops at obstacle, and never double-hits', () => {
  const e1 = { id: 'e1', x: 3, z: 0, radius: 0.6 };
  const e2 = { id: 'e2', x: 7, z: 0, radius: 0.6 };
  const e3BehindCrate = { id: 'e3', x: 14, z: 0, radius: 0.6 };
  const obstacles = [{ x: 10, z: 0, radius: 1.45 }];
  const alreadyHit = new Set();

  // Frame 1 at low FPS: sweeps 0 -> 15.5
  const res1 = resolveSweptProjectile({
    x0: 0, z0: 0,
    x1: 15.5, z1: 0,
    halfArena: HALF_ARENA,
    obstacles,
    targets: [e2, e3BehindCrate, e1],
    targetRadiusPad: 0.25,
    pierce: true,
    alreadyHit
  });

  assert.deepEqual(res1.hits.map((h) => h.target), [e1, e2]);
  assert.equal(res1.blocked, true);
  assert.equal(res1.hitObstacle, true);

  for (const h of res1.hits) alreadyHit.add(h.target);

  // Frame 2 overlapping e2 without obstacles: e2 must not be damaged again
  const res2 = resolveSweptProjectile({
    x0: 6.8, z0: 0,
    x1: 7.4, z1: 0,
    halfArena: HALF_ARENA,
    obstacles: [],
    targets: [e1, e2],
    targetRadiusPad: 0.25,
    pierce: true,
    alreadyHit
  });

  assert.equal(res2.hits.length, 0);
});

test('enemy projectile swept collision hits player at low FPS and is blocked by obstacles', () => {
  const playerTarget = { x: 8, z: 0, radius: 0.75 };

  // Unobstructed low-FPS spit (dt = 0.25s at speed 14 -> 3.5 units, or dt = 0.5s -> 7 units)
  const hitRes = resolveSweptProjectile({
    x0: 4, z0: 0,
    x1: 11, z1: 0,
    halfArena: HALF_ARENA,
    obstacles: [],
    targets: [playerTarget],
    pierce: false
  });
  assert.equal(hitRes.hits.length, 1);
  assert.equal(hitRes.blocked, false);

  // Blocked by crate between spitter and player
  const blockedRes = resolveSweptProjectile({
    x0: 2, z0: 0,
    x1: 11, z1: 0,
    halfArena: HALF_ARENA,
    obstacles: [{ x: 5, z: 0, radius: 1.45 }],
    targets: [playerTarget],
    pierce: false
  });
  assert.equal(blockedRes.hits.length, 0);
  assert.equal(blockedRes.blocked, true);
  assert.equal(blockedRes.hitObstacle, true);
});
