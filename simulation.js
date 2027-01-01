export const FIXED_DT = 1 / 60;

export const WAVE_MODIFIERS = [
  { id: 'none', name: '', desc: '', fogDensity: 0.02, spawnMult: 1, speedMult: 1, dropMult: 1, scoreMult: 1 },
  { id: 'fog', name: 'DENSE FOG', desc: 'Reduced visibility — +15% score', fogDensity: 0.042, spawnMult: 1, speedMult: 1, dropMult: 1, scoreMult: 1.15 },
  { id: 'swarm', name: 'OVERDRIVE SWARM', desc: 'Faster spawns & +15% speed — +25% score', fogDensity: 0.02, spawnMult: 0.72, speedMult: 1.15, dropMult: 1, scoreMult: 1.25 },
  { id: 'scarce', name: 'SCARCE DROPS', desc: 'Half pickup rate — +20% score', fogDensity: 0.022, spawnMult: 1, speedMult: 1, dropMult: 0.5, scoreMult: 1.2 },
  { id: 'blood', name: 'BLOOD MOON', desc: 'Aggressive wave — +30% score', fogDensity: 0.028, spawnMult: 0.85, speedMult: 1.1, dropMult: 1.2, scoreMult: 1.3 }
];

export function shuffleFisherYates(items, rng = Math.random) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export const RARITY_WEIGHT = Object.freeze({ common: 10, rare: 6, epic: 3 });

export function pickUpgradeChoices(pool, stacksOrPierceAll, count = 3, rng = Math.random) {
  let eligible;
  if (typeof stacksOrPierceAll === 'boolean') {
    eligible = stacksOrPierceAll ? pool.filter((b) => b.id !== 'pierce') : pool;
  } else {
    const stacks = stacksOrPierceAll || {};
    eligible = pool.filter((b) => {
      const current = stacks[b.id] || 0;
      const max = b.maxStacks ?? Infinity;
      return current < max;
    });
  }
  if (!eligible.some((b) => b.rarity)) return shuffleFisherYates(eligible, rng).slice(0, count);
  // Weighted draw without replacement, so rarity means something.
  const remaining = [...eligible];
  const picks = [];
  while (picks.length < count && remaining.length) {
    const total = remaining.reduce((sum, b) => sum + (RARITY_WEIGHT[b.rarity] || 1), 0);
    let roll = rng() * total;
    let index = remaining.findIndex((b) => (roll -= RARITY_WEIGHT[b.rarity] || 1) < 0);
    if (index < 0) index = remaining.length - 1;
    picks.push(...remaining.splice(index, 1));
  }
  return picks;
}

export function advanceFixedTimestep(accumulator, frameDeltaSeconds, stepFn, fixedDt = FIXED_DT, maxFrameDt = 0.1) {
  const clamped = Math.min(Math.max(0, frameDeltaSeconds), maxFrameDt);
  let acc = accumulator + clamped;
  while (acc >= fixedDt) {
    stepFn(fixedDt);
    acc -= fixedDt;
  }
  return acc;
}

export function computeShotgunFalloff(dist, fullRange = 6, minRange = 14, minMult = 0.45) {
  if (dist <= fullRange) return 1;
  if (dist >= minRange) return minMult;
  const t = (dist - fullRange) / (minRange - fullRange);
  return 1 - t * (1 - minMult);
}

export function isActiveReloadSweetSpot(progress, min = 0.45, max = 0.65) {
  return progress >= min && progress <= max;
}

/** Extra bodies on top of the linear curve. Zero on wave one. */
export function hordeGrowth(wave) {
  return Math.floor(Math.pow(Math.max(0, wave - 1), 1.35));
}

/** Late waves toughen faster than linearly, to keep pace with stacked upgrades. */
export function lateWaveToughness(wave) {
  return 0.045 * Math.pow(Math.max(0, wave - 6), 2);
}

/** Enemy damage creeps up after the first boss, to at most double. */
export function enemyDamageMultiplier(wave) {
  return Math.min(2, 1 + Math.max(0, wave - 5) * 0.06);
}

export function computeWavePlan(wave, isHardcore, rng = Math.random) {
  const isBossWave = wave > 0 && wave % 5 === 0;
  let modifier = WAVE_MODIFIERS[0];
  if (wave >= 4 && !isBossWave) {
    const idx = 1 + Math.floor(rng() * (WAVE_MODIFIERS.length - 1));
    modifier = WAVE_MODIFIERS[idx];
  }

  let totalSpawns;
  let spawnInterval;
  let initialDelay;
  let hpMult;
  let maxAlive;
  let allowedTypes;

  if (isHardcore) {
    totalSpawns = 12 + wave * 7 + hordeGrowth(wave);
    spawnInterval = Math.max(0.18, 0.75 - wave * 0.06) * modifier.spawnMult;
    initialDelay = 0.4;
    hpMult = 1 + (wave - 1) * 0.25 + lateWaveToughness(wave);
    maxAlive = 50;
    allowedTypes = wave === 1
      ? ['shambler', 'runner', 'spitter', 'exploder']
      : ['shambler', 'runner', 'spitter', 'exploder', 'brute', 'phantom'];
  } else {
    totalSpawns = 5 + wave * 3 + hordeGrowth(wave);
    spawnInterval = Math.max(0.32, 1.35 - wave * 0.1) * modifier.spawnMult;
    initialDelay = 0.8;
    hpMult = 1 + (wave - 1) * 0.18 + lateWaveToughness(wave);
    maxAlive = 40;
    if (wave === 1) allowedTypes = ['shambler', 'runner'];
    else if (wave === 2) allowedTypes = ['shambler', 'runner', 'spitter', 'exploder'];
    else allowedTypes = ['shambler', 'runner', 'spitter', 'exploder', 'brute', 'phantom'];
  }

  return {
    wave,
    isBossWave,
    modifier,
    totalSpawns,
    spawnInterval,
    initialDelay,
    hpMult,
    maxAlive,
    allowedTypes,
    shieldChance: wave >= 4 ? Math.min(0.28, 0.08 + (wave - 4) * 0.04) : 0,
    scoreMult: (isHardcore ? 1.5 : 1) * modifier.scoreMult
  };
}

export function findSafeSpawnPoint(playerX, playerZ, halfArena, obstacles = [], minDist = 11, rng = Math.random) {
  let best = null;
  let bestDist = -1;
  const edgeSpread = Math.max(2, halfArena * 2 - 4);

  for (let attempt = 0; attempt < 20; attempt++) {
    const edge = Math.floor(rng() * 4);
    const offset = (rng() - 0.5) * edgeSpread;
    let x = 0;
    let z = 0;
    if (edge === 0) { x = offset; z = -halfArena + 0.5; }
    else if (edge === 1) { x = offset; z = halfArena - 0.5; }
    else if (edge === 2) { x = -halfArena + 0.5; z = offset; }
    else { x = halfArena - 0.5; z = offset; }

    let blocked = false;
    for (const obs of obstacles) {
      const hw = obs.halfW !== undefined ? obs.halfW + 1.0 : obs.radius + 1.0;
      const hd = obs.halfD !== undefined ? obs.halfD + 1.0 : obs.radius + 1.0;
      if (Math.abs(x - obs.x) < hw && Math.abs(z - obs.z) < hd) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;

    const dist = Math.hypot(x - playerX, z - playerZ);
    if (dist >= minDist) return { x, z };
    if (dist > bestDist) {
      bestDist = dist;
      best = { x, z };
    }
  }

  if (best) return best;
  return {
    x: playerX >= 0 ? -halfArena + 1 : halfArena - 1,
    z: playerZ >= 0 ? -halfArena + 1 : halfArena - 1
  };
}

/**
 * Enemy move speed for a wave. Growth flattens after wave ten and is capped, so
 * a player with no speed upgrades can always outpace regular infected.
 */
export function enemySpeedForWave(baseSpeed, perWave, wave, multiplier = 1, cap = 9) {
  const raw = (baseSpeed + Math.min(wave, 10) * perWave + Math.max(0, wave - 10) * perWave * 0.25) * multiplier;
  return Math.min(cap, raw);
}

/**
 * Angle that sends a shot from the muzzle through the aim point, so rounds land
 * on the cursor even though the gun is held off-centre. Falls back to the
 * body's facing when the target is too close to converge on.
 */
export function convergeAim(muzzleX, muzzleZ, aimX, aimZ, facing, minDistance = 0.9) {
  const dx = aimX - muzzleX;
  const dz = aimZ - muzzleZ;
  if (Math.hypot(dx, dz) < minDistance) return facing;
  const angle = Math.atan2(dx, dz);
  let diff = angle - facing;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return Math.abs(diff) > 0.7 ? facing : angle;
}

/** How many infected climb out of one breach. Packs grow with the wave. */
export function packSize(wave, remaining, rng = Math.random) {
  const max = Math.min(5, 1 + Math.floor((wave + 1) / 2));
  return Math.max(1, Math.min(remaining, 1 + Math.floor(rng() * max)));
}
