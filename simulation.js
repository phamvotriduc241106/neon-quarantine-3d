export const FIXED_DT = 1 / 60;

/**
 * In-place Fisher-Yates shuffle returning a new shuffled copy.
 */
export function shuffleFisherYates(items, rng = Math.random) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Select upgrade choices using Fisher-Yates, excluding already-acquired unique upgrades.
 */
export function pickUpgradeChoices(pool, pierceAll, count = 3, rng = Math.random) {
  const eligible = pierceAll ? pool.filter((b) => b.id !== 'pierce') : pool;
  return shuffleFisherYates(eligible, rng).slice(0, count);
}

/**
 * Advance a fixed-timestep accumulator loop, clamping frameDeltaSeconds to maxFrameDt.
 * Returns the remaining accumulator value.
 */
export function advanceFixedTimestep(accumulator, frameDeltaSeconds, stepFn, fixedDt = FIXED_DT, maxFrameDt = 0.1) {
  const clamped = Math.min(Math.max(0, frameDeltaSeconds), maxFrameDt);
  let acc = accumulator + clamped;
  while (acc >= fixedDt) {
    stepFn(fixedDt);
    acc -= fixedDt;
  }
  return acc;
}
