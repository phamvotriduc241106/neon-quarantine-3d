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
  return shuffleFisherYates(eligible, rng).slice(0, count);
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
    totalSpawns = 12 + wave * 7;
    spawnInterval = Math.max(0.18, 0.75 - wave * 0.06) * modifier.spawnMult;
    initialDelay = 0.4;
    hpMult = 1 + (wave - 1) * 0.25;
    maxAlive = 50;
    allowedTypes = wave === 1
      ? ['shambler', 'runner', 'spitter', 'exploder']
      : ['shambler', 'runner', 'spitter', 'exploder', 'brute', 'phantom'];
  } else {
    totalSpawns = 5 + wave * 3;
    spawnInterval = Math.max(0.32, 1.35 - wave * 0.1) * modifier.spawnMult;
    initialDelay = 0.8;
    hpMult = 1 + (wave - 1) * 0.18;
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
