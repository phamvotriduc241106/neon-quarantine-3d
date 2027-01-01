export const SHAKE_PRESETS = Object.freeze({
  smg: { px: 1.5, duration: 0.06 },
  sword: { px: 3.0, duration: 0.11 },
  sniper: { px: 5.0, duration: 0.16 },
  shotgun: { px: 6.0, duration: 0.17 },
  explosion: { px: 9.0, duration: 0.22 },
  playerDamaged: { px: 7.0, duration: 0.18 },
  bossDefeated: { px: 12.0, duration: 0.35 }
});

const SHAKE_DAMPING = 14.0;
const MAX_SHAKE_PX = 12.0;

/**
 * Separates a stable logical camera (input/aim raycasting) from a presentation
 * camera (cosmetic damped impulse shake & render interpolation).
 */
export class CameraController {
  constructor(logicalCamera, presentationCamera) {
    this.logical = logicalCamera;
    this.presentation = presentationCamera;
    this.enabled = true;
    this.impulses = [];
    this.prevTrackX = 0;
    this.prevTrackZ = 0;
    this.currTrackX = 0;
    this.currTrackZ = 0;
    this.baseY = 18.6;
    this.baseZOffset = 13.6;
    this.leadX = 0;
    this.leadZ = 0;
    this.punch = 0;
    this.currentShakePx = 0;
  }

  reset(x = 0, z = 0) {
    this.prevTrackX = x * 0.85;
    this.prevTrackZ = z * 0.85;
    this.currTrackX = x * 0.85;
    this.currTrackZ = z * 0.85;
    this.impulses.length = 0;
    this.currentShakePx = 0;
    this.leadX = 0;
    this.leadZ = 0;
    this.punch = 0;
    this._applyLogical(this.currTrackX, this.currTrackZ);
    this.presentation.position.copy(this.logical.position);
    this.presentation.quaternion.copy(this.logical.quaternion);
    this.presentation.updateMatrixWorld();
  }

  addImpulse(presetKey, dirX = 0, dirZ = 0, scale = 1.0) {
    if (!this.enabled) return;
    const preset = SHAKE_PRESETS[presetKey];
    if (!preset) return;
    const len = Math.hypot(dirX, dirZ);
    let nx = len > 1e-4 ? dirX / len : Math.sin(this.impulses.length * 2.1 + 0.5);
    let nz = len > 1e-4 ? dirZ / len : Math.cos(this.impulses.length * 2.1 + 0.5);
    this.impulses.push({
      initialAmp: preset.px * scale,
      elapsed: 0,
      duration: preset.duration,
      dirX: nx,
      dirZ: nz
    });
    if (this.impulses.length > 16) this.impulses.shift();
  }

  /** Brief zoom, in degrees. Positive pushes in, negative pulls out. */
  addPunch(degrees) {
    if (this.enabled) this.punch = Math.max(-5, Math.min(5, this.punch + degrees));
  }

  /** `aimX` / `aimY` are the cursor in -1..1 screen space: look where you aim. */
  stepSimulation(playerX, playerZ, dt, aimX = 0, aimY = 0) {
    this.prevTrackX = this.currTrackX;
    this.prevTrackZ = this.currTrackZ;
    const lead = 1 - Math.exp(-4 * dt);
    this.leadX += (aimX * 2.6 - this.leadX) * lead;
    this.leadZ += (-aimY * 2.0 - this.leadZ) * lead;
    const smooth = 1 - Math.exp(-8 * dt);
    this.currTrackX += (playerX * 0.88 + this.leadX - this.currTrackX) * smooth;
    this.currTrackZ += (playerZ * 0.88 + this.leadZ - this.currTrackZ) * smooth;
    this._applyLogical(this.currTrackX, this.currTrackZ);
  }

  _applyLogical(tx, tz) {
    this.logical.position.set(tx, this.baseY, tz + this.baseZOffset);
    this.logical.lookAt(tx, 0, tz);
    this.logical.updateMatrixWorld();
  }

  updatePresentation(alpha, frameDt, viewportHeight = 1080) {
    const tx = this.prevTrackX + (this.currTrackX - this.prevTrackX) * alpha;
    const tz = this.prevTrackZ + (this.currTrackZ - this.prevTrackZ) * alpha;
    this._applyLogical(tx, tz);

    let sx = 0;
    let sz = 0;
    for (let i = this.impulses.length - 1; i >= 0; i--) {
      const imp = this.impulses[i];
      imp.elapsed += frameDt;
      if (imp.elapsed >= imp.duration) {
        this.impulses.splice(i, 1);
        continue;
      }
      const amp = imp.initialAmp * Math.exp(-SHAKE_DAMPING * imp.elapsed);
      const osc = Math.cos(imp.elapsed * 78);
      sx += imp.dirX * amp * osc;
      sz += imp.dirZ * amp * osc;
    }

    const totalPx = Math.hypot(sx, sz);
    const vpScale = viewportHeight / 1080;
    const clampedPx = Math.min(MAX_SHAKE_PX, totalPx) * vpScale;
    this.currentShakePx = Math.min(MAX_SHAKE_PX, totalPx);

    let worldOffsetX = 0;
    let worldOffsetZ = 0;
    if (totalPx > 1e-4 && clampedPx > 0) {
      const worldPerPx = (2 * this.baseY * Math.tan((this.logical.fov * Math.PI) / 360)) / Math.max(1, viewportHeight);
      worldOffsetX = (sx / totalPx) * clampedPx * worldPerPx;
      worldOffsetZ = (sz / totalPx) * clampedPx * worldPerPx;
    }

    this.punch *= Math.exp(-6.5 * frameDt);
    this.presentation.fov = this.logical.fov - this.punch;
    this.presentation.aspect = this.logical.aspect;
    this.presentation.position.set(
      this.logical.position.x + worldOffsetX,
      this.logical.position.y,
      this.logical.position.z + worldOffsetZ
    );
    this.presentation.lookAt(tx + worldOffsetX, 0, tz + worldOffsetZ);
    this.presentation.updateProjectionMatrix();
    this.presentation.updateMatrixWorld();
  }

  resize(width, height) {
    const aspect = width / Math.max(1, height);
    this.logical.aspect = aspect;
    this.logical.updateProjectionMatrix();
    this.presentation.aspect = aspect;
    this.presentation.updateProjectionMatrix();
  }
}

export function interpolateValue(prev, curr, alpha) {
  return prev + (curr - prev) * alpha;
}

export function interpolateAngle(prev, curr, alpha) {
  let diff = curr - prev;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return prev + diff * alpha;
}

export function snapEntityInterpolation(entity) {
  entity.prevX = entity.x;
  entity.prevZ = entity.z;
}
