export const HIT_REACTION_DEG = Object.freeze({
  shambler: 18,
  runner: 24,
  brute: 8,
  spitter: 15,
  exploder: 14,
  phantom: 20,
  boss: 5
});

export const DEATH_DURATIONS = Object.freeze({
  shambler: 0.45,
  runner: 0.35,
  brute: 0.7,
  spitter: 0.45,
  exploder: 0.3,
  phantom: 0.4,
  boss: 1.5
});

export const WEAPON_RECOIL_SPECS = Object.freeze({
  smg: { back: 0.07, pitchRad: (3 * Math.PI) / 180, rise: 0.012, recover: 0.065 },
  sniper: { back: 0.18, pitchRad: (7 * Math.PI) / 180, rise: 0.02, recover: 0.17 },
  shotgun: { back: 0.22, pitchRad: (9 * Math.PI) / 180, rise: 0.025, recover: 0.18 }
});

function easeOutCubic(t) {
  return 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
}

function easeInOutQuad(t) {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

/**
 * 3-stage Cyber Sword swing: 40ms anticipation, 90ms strike, 70ms recovery (200ms total).
 */
export class SwordSwingAnimator {
  constructor() {
    this.active = false;
    this.elapsed = 0;
    this.anticipation = 0.04;
    this.strike = 0.09;
    this.recovery = 0.07;
    this.total = 0.2;
  }

  trigger() {
    this.active = true;
    this.elapsed = 0;
  }

  reset() {
    this.active = false;
    this.elapsed = 0;
  }

  update(dt, shoulderR, torso) {
    if (!this.active) {
      shoulderR.rotation.y = 0;
      shoulderR.rotation.x = 0;
      if (torso) torso.rotation.y = 0;
      return;
    }
    this.elapsed += dt;
    let shoulderYaw = 0;
    let shoulderPitch = 0;
    let torsoYaw = 0;

    if (this.elapsed < this.anticipation) {
      const p = easeOutCubic(this.elapsed / this.anticipation);
      shoulderYaw = -1.05 * p;
      shoulderPitch = -0.18 * p;
      torsoYaw = -0.28 * p;
    } else if (this.elapsed < this.anticipation + this.strike) {
      const p = easeInOutQuad((this.elapsed - this.anticipation) / this.strike);
      shoulderYaw = -1.05 + 2.45 * p;
      shoulderPitch = -0.18 + 0.34 * p;
      torsoYaw = -0.28 + 0.62 * p;
    } else if (this.elapsed < this.total) {
      const p = easeOutCubic((this.elapsed - this.anticipation - this.strike) / this.recovery);
      shoulderYaw = 1.4 * (1 - p);
      shoulderPitch = 0.16 * (1 - p);
      torsoYaw = 0.34 * (1 - p);
    } else {
      this.active = false;
      this.elapsed = 0;
    }

    shoulderR.rotation.y = shoulderYaw;
    shoulderR.rotation.x = shoulderPitch;
    if (torso) torso.rotation.y = torsoYaw;
  }
}

/**
 * Weapon-local recoil animator (never touches logical aim).
 */
export class WeaponRecoilAnimator {
  constructor() {
    this.states = {};
    for (const id of Object.keys(WEAPON_RECOIL_SPECS)) {
      this.states[id] = { active: false, elapsed: 0 };
    }
  }

  trigger(weaponId) {
    const st = this.states[weaponId];
    if (!st) return;
    st.active = true;
    st.elapsed = 0;
  }

  reset() {
    for (const st of Object.values(this.states)) {
      st.active = false;
      st.elapsed = 0;
    }
  }

  update(dt, weaponMeshes, basePositions) {
    for (const [id, spec] of Object.entries(WEAPON_RECOIL_SPECS)) {
      const mesh = weaponMeshes[id];
      const base = basePositions[id];
      const st = this.states[id];
      if (!mesh || !base || !st) continue;

      if (!st.active) {
        mesh.position.z = base.z;
        mesh.rotation.x = 0;
        continue;
      }
      st.elapsed += dt;
      let f = 0;
      if (st.elapsed < spec.rise) {
        f = easeOutCubic(st.elapsed / spec.rise);
      } else if (st.elapsed < spec.rise + spec.recover) {
        f = 1 - easeOutCubic((st.elapsed - spec.rise) / spec.recover);
      } else {
        st.active = false;
        st.elapsed = 0;
      }
      mesh.position.z = base.z - spec.back * f;
      mesh.rotation.x = -spec.pitchRad * f;
    }
  }
}

/**
 * Reset pooled zombie visual state completely so stale rotations/flashes never leak.
 */
export function resetZombieVisualState(z) {
  z.animState = 'idle';
  z.hitReactTimer = 0;
  z.hitTiltX = 0;
  z.hitTiltZ = 0;
  z.flashTimer = 0;
  z.flashColor = 0xffffff;
  z.deathTimer = 0;
  z.deathDuration = DEATH_DURATIONS[z.type] || 0.45;
  z.deathDirX = 0;
  z.deathDirZ = 1;
  z.dying = false;

  if (z.mesh) {
    z.mesh.visible = true;
    z.mesh.scale.set(1, 1, 1);
    z.mesh.rotation.set(0, 0, 0);
    z.mesh.position.y = 0;
  }
  if (z.upperBody) {
    z.upperBody.rotation.set(0, 0, 0);
  }
  if (z.hipL) z.hipL.rotation.set(0, 0, 0);
  if (z.hipR) z.hipR.rotation.set(0, 0, 0);
  if (z.accent) z.accent.scale.setScalar(1);
  z.model?.reset();
  if (z.flashMats) {
    for (const fm of z.flashMats) {
      fm.mat.emissive.setHex(fm.baseEmissive);
      fm.mat.emissiveIntensity = fm.baseEmissiveIntensity;
    }
  }
}

export function triggerEnemyHitReaction(z, dirX, dirZ, flashColor = 0xffffff, flashDuration = 0.08) {
  const deg = HIT_REACTION_DEG[z.type] ?? 16;
  const maxRad = (deg * Math.PI) / 180;
  const len = Math.hypot(dirX, dirZ) || 1;
  const nx = dirX / len;
  const nz = dirZ / len;
  z.hitTiltX = nz * maxRad * 0.85;
  z.hitTiltZ = -nx * maxRad * 0.85;
  z.hitReactTimer = 0.14;
  z.flashTimer = Math.max(z.flashTimer, flashDuration);
  z.flashColor = flashColor;
  if (!z.dying) z.animState = 'hit';
}

export function updateEnemyAnimation(z, dt, speedFactor, isMoving, isAttacking) {
  // Per-instance hit flash without touching shared materials
  if (z.flashTimer > 0) {
    z.flashTimer = Math.max(0, z.flashTimer - dt);
    if (z.flashMats) {
      for (const fm of z.flashMats) {
        if (z.flashTimer > 0) {
          fm.mat.emissive.setHex(z.flashColor);
          fm.mat.emissiveIntensity = z.flashStrength ?? 1.85;
        } else {
          fm.mat.emissive.setHex(fm.baseEmissive);
          fm.mat.emissiveIntensity = fm.baseEmissiveIntensity;
        }
      }
    }
  }

  // Death animation FSM (never delays wave progression)
  if (z.dying) {
    z.animState = 'death';
    z.deathTimer -= dt;
    z.model?.updateHitPose(dt, 'Death', 0, 1, 0, 0);
    const progress = 1 - Math.max(0, z.deathTimer / z.deathDuration);
    const ease = easeOutCubic(progress);

    if (z.type === 'runner') {
      z.mesh.rotation.x = ease * 1.5;
      z.mesh.position.y = -ease * 0.35;
      z.mesh.scale.setScalar(1 - ease * 0.25);
    } else if (z.type === 'brute') {
      if (progress < 0.45) {
        const k = progress / 0.45;
        z.mesh.position.y = -k * 0.45;
        if (z.upperBody) z.upperBody.rotation.x = k * 0.5;
      } else {
        const k = (progress - 0.45) / 0.55;
        z.mesh.rotation.x = easeOutCubic(k) * 1.45;
        z.mesh.position.y = -0.45 - k * 0.3;
      }
    } else if (z.type === 'phantom') {
      z.mesh.position.y = ease * 0.4;
      const sc = Math.max(0.01, 1 - ease);
      z.mesh.scale.set(sc, 1 + ease * 0.5, sc);
    } else if (z.type === 'exploder') {
      const pulse = 1 + Math.sin(progress * Math.PI) * 0.45;
      const fade = Math.max(0.01, 1 - Math.max(0, (progress - 0.4) / 0.6));
      z.mesh.scale.setScalar(pulse * fade);
    } else if (z.type === 'boss') {
      if (progress < 0.2) {
        // 0-300ms: critical core failure
        z.model?.pulse(1.3 + Math.sin(progress * 90) * .45);
      } else if (progress < 0.47) {
        // 300-700ms: staged sparks & jitter
        z.mesh.rotation.z = Math.sin(progress * 110) * 0.14;
      } else if (progress < 0.67) {
        // 700-1000ms: collapse
        const k = easeOutCubic((progress - 0.47) / 0.2);
        z.mesh.rotation.x = k * 1.35;
        z.mesh.position.y = -k * 0.5;
      } else {
        // 1000-1500ms: final shockwave & fade
        const k = (progress - 0.67) / 0.33;
        z.mesh.scale.setScalar(Math.max(0.01, 1 - k));
      }
    } else {
      // Shambler & Spitter directional collapse
      z.mesh.rotation.x = ease * 1.48;
      z.mesh.position.y = -ease * 0.22;
      if (progress > 0.7) {
        const k = (progress - 0.7) / 0.3;
        z.mesh.scale.setScalar(Math.max(0.01, 1 - k * 0.35));
      }
    }
    return z.deathTimer <= 0;
  }

  // Living animation state transitions
  if (z.hitReactTimer > 0) {
    z.hitReactTimer = Math.max(0, z.hitReactTimer - dt);
    const f = z.hitReactTimer / 0.14;
    if (z.upperBody) {
      z.upperBody.rotation.x = -z.hitTiltX * f;
      z.upperBody.rotation.z = -z.hitTiltZ * f;
    }
  } else if (z.upperBody) {
    z.upperBody.rotation.x = 0;
    z.upperBody.rotation.z = 0;
  }

  if (z.slamWindup > 0 || z.spitWindup > 0 || z.blinkWindup > 0) {
    z.animState = 'anticipation';
    if (z.upperBody && z.slamWindup > 0) {
      z.upperBody.rotation.x = -0.35;
    }
  } else if (isAttacking) {
    z.animState = 'attacking';
  } else if (z.staggerResist > 2.0) {
    z.animState = 'stagger';
  } else if (isMoving) {
    z.animState = z.speed >= 6 ? 'running' : 'walking';
  } else {
    z.animState = 'idle';
  }

  const take = {
    anticipation: 'Anticipate', attacking: 'Attack', stagger: 'Stagger',
    running: 'Run', walking: 'Walk', idle: 'Idle'
  }[z.animState];
  const impact = z.hitReactTimer / .14;
  z.model?.updateHitPose(dt, take, z.phase, isMoving ? Math.max(.45, speedFactor) : 1,
    z.slamWindup > 0 ? -.25 : -z.hitTiltX * impact, -z.hitTiltZ * impact);

  return false;
}
