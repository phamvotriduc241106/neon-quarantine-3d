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
 * Earliest t in [0, 1] where segment (x0, z0) -> (x1, z1) intersects
 * an axis-aligned box centered at (cx, cz) with half-extents (halfW, halfD).
 * Returns null if there is no intersection.
 */
export function segmentAABBIntersect(x0, z0, x1, z1, cx, cz, halfW, halfD) {
  const minX = cx - halfW;
  const maxX = cx + halfW;
  const minZ = cz - halfD;
  const maxZ = cz + halfD;
  const dx = x1 - x0;
  const dz = z1 - z0;

  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-12) {
    if (x0 < minX || x0 > maxX) return null;
  } else {
    let tx1 = (minX - x0) / dx;
    let tx2 = (maxX - x0) / dx;
    if (tx1 > tx2) [tx1, tx2] = [tx2, tx1];
    tMin = Math.max(tMin, tx1);
    tMax = Math.min(tMax, tx2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dz) < 1e-12) {
    if (z0 < minZ || z0 > maxZ) return null;
  } else {
    let tz1 = (minZ - z0) / dz;
    let tz2 = (maxZ - z0) / dz;
    if (tz1 > tz2) [tz1, tz2] = [tz2, tz1];
    tMin = Math.max(tMin, tz1);
    tMax = Math.min(tMax, tz2);
    if (tMin > tMax) return null;
  }

  return tMin >= 0 && tMin <= 1 ? tMin : null;
}

/**
 * Compute obstacle intersection t (supports both AABB {halfW, halfD} and circle {radius}).
 */
export function segmentObstacleIntersect(x0, z0, x1, z1, obs) {
  if (obs.halfW !== undefined && obs.halfD !== undefined) {
    return segmentAABBIntersect(x0, z0, x1, z1, obs.x, obs.z, obs.halfW, obs.halfD);
  }
  return segmentCircleIntersect(x0, z0, x1, z1, obs.x, obs.z, obs.radius);
}

/**
 * Compute hit surface normal for an obstacle at impact point (hx, hz), used for ricochets.
 */
export function getObstacleNormal(hx, hz, obs) {
  const dx = hx - obs.x;
  const dz = hz - obs.z;
  if (obs.halfW !== undefined && obs.halfD !== undefined) {
    const px = Math.abs(dx) / obs.halfW;
    const pz = Math.abs(dz) / obs.halfD;
    if (px >= pz) return { nx: dx >= 0 ? 1 : -1, nz: 0 };
    return { nx: 0, nz: dz >= 0 ? 1 : -1 };
  }
  const len = Math.hypot(dx, dz) || 1;
  return { nx: dx / len, nz: dz / len };
}

/**
 * Check clear line of sight between (x0, z0) and (x1, z1) against obstacles.
 */
export function hasLineOfSight(x0, z0, x1, z1, obstacles) {
  for (const obs of obstacles) {
    if (segmentObstacleIntersect(x0, z0, x1, z1, obs) !== null) {
      return false;
    }
  }
  return true;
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
 * Determine which arena wall normal is struck at (x, z).
 */
export function getArenaWallNormal(x, z, halfArena) {
  const distX = halfArena - Math.abs(x);
  const distZ = halfArena - Math.abs(z);
  if (distX <= distZ) return { nx: x >= 0 ? -1 : 1, nz: 0 };
  return { nx: 0, nz: z >= 0 ? -1 : 1 };
}

/**
 * Resolve a swept projectile segment (x0, z0) -> (x1, z1) against arena bounds,
 * obstacles (AABB or circle), and target circles in travel order.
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
  let blockObstacle = null;

  for (const obs of obstacles) {
    const t = segmentObstacleIntersect(x0, z0, x1, z1, obs);
    if (t !== null && (blockT === null || t < blockT)) {
      blockT = t;
      hitObstacle = true;
      blockObstacle = obs;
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
  const blockX = blockT !== null ? x0 + (x1 - x0) * blockT : x1;
  const blockZ = blockT !== null ? z0 + (z1 - z0) * blockT : z1;

  let blockNormal = null;
  if (blocked) {
    blockNormal = hitObstacle && blockObstacle
      ? getObstacleNormal(blockX, blockZ, blockObstacle)
      : getArenaWallNormal(blockX, blockZ, halfArena);
  }

  return {
    hits,
    blocked,
    hitObstacle: blocked && hitObstacle,
    blockObstacle: blocked ? blockObstacle : null,
    blockNormal,
    blockT,
    blockX,
    blockZ
  };
}

/**
 * Push an entity out of arena walls and AABB (or circle) obstacles.
 */
export function resolveEntityObstacles(entity, radius, obstacles, halfArena, ignoreObstacles = false) {
  entity.x = Math.max(-halfArena, Math.min(halfArena, entity.x));
  entity.z = Math.max(-halfArena, Math.min(halfArena, entity.z));
  if (ignoreObstacles) return;

  for (const obs of obstacles) {
    if (obs.halfW !== undefined && obs.halfD !== undefined) {
      const closestX = Math.max(obs.x - obs.halfW, Math.min(obs.x + obs.halfW, entity.x));
      const closestZ = Math.max(obs.z - obs.halfD, Math.min(obs.z + obs.halfD, entity.z));
      const dx = entity.x - closestX;
      const dz = entity.z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          entity.x += (dx / dist) * push;
          entity.z += (dz / dist) * push;
        } else {
          const left = entity.x - (obs.x - obs.halfW);
          const right = (obs.x + obs.halfW) - entity.x;
          const top = entity.z - (obs.z - obs.halfD);
          const bottom = (obs.z + obs.halfD) - entity.z;
          const minPen = Math.min(left, right, top, bottom);
          if (minPen === left) entity.x = obs.x - obs.halfW - radius;
          else if (minPen === right) entity.x = obs.x + obs.halfW + radius;
          else if (minPen === top) entity.z = obs.z - obs.halfD - radius;
          else entity.z = obs.z + obs.halfD + radius;
        }
      }
    } else {
      const dx = entity.x - obs.x;
      const dz = entity.z - obs.z;
      const dist = Math.hypot(dx, dz);
      const minDist = radius + obs.radius;
      if (dist < minDist && dist > 0.001) {
        const push = minDist - dist;
        entity.x += (dx / dist) * push;
        entity.z += (dz / dist) * push;
      }
    }
  }

  entity.x = Math.max(-halfArena, Math.min(halfArena, entity.x));
  entity.z = Math.max(-halfArena, Math.min(halfArena, entity.z));
}

/**
 * Spatial-hash separation pass preventing enemies from stacking onto the same spot.
 * Weight pushes lighter enemies more than heavy enemies (using entity.mass || 1).
 */
export function separateEntities(entities, cellSize = 3.0) {
  if (entities.length < 2) return;
  const grid = new Map();

  for (let i = 0; i < entities.length; i++) {
    const e = entities[i];
    if (e.dying) continue;
    const cx = Math.floor(e.x / cellSize);
    const cz = Math.floor(e.z / cellSize);
    const key = `${cx},${cz}`;
    let bucket = grid.get(key);
    if (!bucket) {
      bucket = [];
      grid.set(key, bucket);
    }
    bucket.push(i);
  }

  for (let i = 0; i < entities.length; i++) {
    const a = entities[i];
    if (a.dying) continue;
    const cx = Math.floor(a.x / cellSize);
    const cz = Math.floor(a.z / cellSize);

    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const bucket = grid.get(`${cx + ox},${cz + oz}`);
        if (!bucket) continue;
        for (const j of bucket) {
          if (j <= i) continue;
          const b = entities[j];
          if (b.dying) continue;
          let dx = b.x - a.x;
          let dz = b.z - a.z;
          let dist = Math.hypot(dx, dz);
          const minDist = a.radius + b.radius + 0.08;
          if (dist < minDist) {
            if (dist < 1e-4) {
              const angle = ((i * 2.39996 + j * 1.1) % (Math.PI * 2));
              dx = Math.cos(angle);
              dz = Math.sin(angle);
              dist = 1;
            }
            const nx = dx / dist;
            const nz = dz / dist;
            const overlap = minDist - dist;
            const ma = a.mass || 1;
            const mb = b.mass || 1;
            const totalInv = (1 / ma) + (1 / mb);
            const pushA = overlap * ((1 / ma) / totalInv) * 0.65;
            const pushB = overlap * ((1 / mb) / totalInv) * 0.65;
            a.x -= nx * pushA;
            a.z -= nz * pushA;
            b.x += nx * pushB;
            b.z += nz * pushB;
          }
        }
      }
    }
  }
}

/**
 * Simple obstacle-avoidance steering: if a crate blocks the short ray toward (tx, tz),
 * blend in a tangent vector toward the clearer side so enemies flow around crates.
 */
export function computeObstacleAvoidance(x, z, tx, tz, radius, obstacles, lookAhead = 3.2) {
  const toX = tx - x;
  const toZ = tz - z;
  const dist = Math.hypot(toX, toZ) || 1;
  const dirX = toX / dist;
  const dirZ = toZ / dist;
  const probeDist = Math.min(lookAhead, dist);
  const endX = x + dirX * probeDist;
  const endZ = z + dirZ * probeDist;

  let nearestT = Infinity;
  let blocker = null;
  for (const obs of obstacles) {
    const padded = obs.halfW !== undefined
      ? { x: obs.x, z: obs.z, halfW: obs.halfW + radius * 0.75, halfD: obs.halfD + radius * 0.75 }
      : { x: obs.x, z: obs.z, radius: obs.radius + radius * 0.75 };
    const t = segmentObstacleIntersect(x, z, endX, endZ, padded);
    if (t !== null && t < nearestT) {
      nearestT = t;
      blocker = obs;
    }
  }

  if (!blocker) return { x: dirX, z: dirZ };

  const perpAX = -dirZ;
  const perpAZ = dirX;
  const perpBX = dirZ;
  const perpBZ = -dirX;
  const toObsX = blocker.x - x;
  const toObsZ = blocker.z - z;
  const dotA = perpAX * toObsX + perpAZ * toObsZ;
  const useX = dotA <= 0 ? perpAX : perpBX;
  const useZ = dotA <= 0 ? perpAZ : perpBZ;

  const weight = 1.0 - nearestT * 0.55;
  const sx = dirX * (1 - weight * 0.65) + useX * (weight * 1.1);
  const sz = dirZ * (1 - weight * 0.65) + useZ * (weight * 1.1);
  const slen = Math.hypot(sx, sz) || 1;
  return { x: sx / slen, z: sz / slen };
}

/**
 * Shortest distance between a cursor ray (origin o, unit direction d) and the
 * vertical segment standing at (x, z) from the floor up to `height`.
 * Used to aim at whichever body is actually under the cursor.
 */
export function rayToVerticalAxisDistance(o, d, x, z, height) {
  const flat = d.x * d.x + d.z * d.z;
  let t = flat > 1e-9 ? ((x - o.x) * d.x + (z - o.z) * d.z) / flat : 0;
  let y = o.y + d.y * t;
  const clamped = Math.max(0, Math.min(height, y));
  if (clamped !== y) {
    // Past the head or feet: measure to that end instead.
    t = (x - o.x) * d.x + (clamped - o.y) * d.y + (z - o.z) * d.z;
  }
  t = Math.max(0, t);
  y = o.y + d.y * t;
  return Math.hypot(o.x + d.x * t - x, y - clamped, o.z + d.z * t - z);
}

/**
 * Closest entities to a point that `accept` allows, nearest first.
 */
export function nearestEntities(entities, x, z, radius, count, accept = () => true) {
  const found = [];
  for (const e of entities) {
    if (!accept(e)) continue;
    const d = Math.hypot(e.x - x, e.z - z);
    if (d <= radius) found.push({ e, d });
  }
  found.sort((a, b) => a.d - b.d);
  return found.slice(0, count).map((item) => item.e);
}
