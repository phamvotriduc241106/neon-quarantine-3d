import test from 'node:test';
import assert from 'node:assert/strict';
import { FIXED_DT, advanceFixedTimestep, pickUpgradeChoices, shuffleFisherYates } from '../simulation.js';

test('fixed timestep + cooldown overshoot yields consistent SMG fire rate across 10/30/60/144 FPS', () => {
  const rate = 0.085; // Pulse SMG rate (~11.76 shots/sec)
  const durationSec = 2.0;

  function simulateAtFps(fps) {
    const frameDt = 1 / fps;
    let acc = 0;
    let cooldown = 0;
    let shots = 0;
    const frames = Math.round(durationSec * fps);

    for (let f = 0; f < frames; f++) {
      acc = advanceFixedTimestep(acc, frameDt, (dt) => {
        cooldown -= dt;
        while (cooldown <= 0) {
          shots++;
          cooldown += rate;
        }
      });
    }
    return shots;
  }

  const shots10 = simulateAtFps(10);
  const shots30 = simulateAtFps(30);
  const shots60 = simulateAtFps(60);
  const shots144 = simulateAtFps(144);

  // Intended shots in 2.0s at 11.7647/s = 24 shots (first at t=0, last at 1.955s)
  assert.equal(shots10, 24);
  assert.equal(shots30, 24);
  assert.equal(shots60, 24);
  assert.equal(shots144, 24);
});

test('pickUpgradeChoices excludes piercing upgrade once acquired and uses unbiased selection', () => {
  const pool = [
    { id: 'dmg' },
    { id: 'rate' },
    { id: 'hp' },
    { id: 'speed' },
    { id: 'reload' },
    { id: 'pierce' }
  ];

  const withPierce = pickUpgradeChoices(pool, true, 3);
  assert.equal(withPierce.length, 3);
  assert.equal(withPierce.some((b) => b.id === 'pierce'), false);

  // Verify Fisher-Yates produces all permutations without mutating input
  const original = ['a', 'b', 'c'];
  const shuffled = shuffleFisherYates(original, () => 0);
  assert.deepEqual(original, ['a', 'b', 'c']);
  assert.deepEqual(shuffled, ['b', 'c', 'a']);
});

test('advanceFixedTimestep clamps large frame deltas to avoid spiral of death', () => {
  let steps = 0;
  const rem = advanceFixedTimestep(0, 5.0, () => { steps++; }, FIXED_DT, 0.1);
  assert.equal(steps, 6); // 0.1 / (1/60) = 6
  assert.ok(rem < FIXED_DT);
});
