/**
 * Earliest t in [0, 1] where segment (x0, z0) -> (x1, z1) intersects
 * the circle centered at (cx, cz) with given radius, or null if no hit.
 */
export function segmentCircleIntersect(x0, z0, x1, z1, cx, cz, radius) {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const fx = x0 - cx;
  const fz = z0 - cz;

  const c = fx * fx + fz * fz - radius * radius;
  if (c <= 0) return 0;

  const a = dx * dx + dz * dz;
  if (a < 1e-12) return null;

  const b = 2 * (fx * dx + fz * dz);
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;

  const sqrtDisc = Math.sqrt(disc);
  const t = (-b - sqrtDisc) / (2 * a);
  if (t >= 0 && t <= 1) return t;
  return null;
}

/**
 * Earliest t in [0, 1] where segment (x0, z0) -> (x1, z1) exits
 * [-halfArena, halfArena] on X or Z, or null if it stays inside.
 */
export function segmentArenaExit(x0, z0, x1, z1, halfArena) {
  let minT = null;
  const dx = x1 - x0;
  const dz = z1 - z0;

  if (x1 > halfArena && dx > 0) {
    const t = Math.max(0, (halfArena - x0) / dx);
    if (minT === null || t < minT) minT = t;
  } else if (x1 < -halfArena && dx < 0) {
    const t = Math.max(0, (-halfArena - x0) / dx);
    if (minT === null || t < minT) minT = t;
  }

  if (z1 > halfArena && dz > 0) {
    const t = Math.max(0, (halfArena - z0) / dz);
    if (minT === null || t < minT) minT = t;
  } else if (z1 < -halfArena && dz < 0) {
    const t = Math.max(0, (-halfArena - z0) / dz);
    if (minT === null || t < minT) minT = t;
  }

  return minT;
}

/**
 * Resolve a swept projectile segment (x0, z0) -> (x1, z1) against arena bounds,
 * obstacles, and target circles in travel order.
 */
export function resolveSweptProjectile({
  x0, z0, x1, z1,
  halfArena,
  obstacles,
  targets,
  targetRadiusPad = 0,
  pierce = false,
  alreadyHit = null
}) {
  let blockT = segmentArenaExit(x0, z0, x1, z1, halfArena);
  let hitObstacle = false;

  for (const obs of obstacles) {
    const t = segmentCircleIntersect(x0, z0, x1, z1, obs.x, obs.z, obs.radius);
    if (t !== null && (blockT === null || t < blockT)) {
      blockT = t;
      hitObstacle = true;
    }
  }

  const candidates = [];
  for (const target of targets) {
    if (alreadyHit && alreadyHit.has(target)) continue;
    const t = segmentCircleIntersect(x0, z0, x1, z1, target.x, target.z, target.radius + targetRadiusPad);
    if (t !== null && (blockT === null || t <= blockT)) {
      candidates.push({
        target,
        t,
        x: x0 + (x1 - x0) * t,
        z: z0 + (z1 - z0) * t
      });
    }
  }

  candidates.sort((a, b) => a.t - b.t);

  const hits = pierce ? candidates : (candidates.length > 0 ? [candidates[0]] : []);
  const stoppedByTarget = !pierce && hits.length > 0;
  const blocked = !stoppedByTarget && blockT !== null;

  return {
    hits,
    blocked,
    hitObstacle: blocked && hitObstacle,
    blockT,
    blockX: blockT !== null ? x0 + (x1 - x0) * blockT : x1,
    blockZ: blockT !== null ? z0 + (z1 - z0) * blockT : z1
  };
}
