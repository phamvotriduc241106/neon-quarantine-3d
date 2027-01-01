import * as THREE from 'three';
import { createActor } from './models.js';
import { GpuParticles, DebrisField, PARTICLE_KIND as KIND } from './particles.js';
import { DecalField, GROUND_LAYER } from './ground-fx.js';
export { BoundedRingPool } from './combat-feedback.js';

/** A pressure front: sharp leading edge, soft trailing wash. */
function softRingTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(.55, 'rgba(255,255,255,.03)');
  g.addColorStop(.86, 'rgba(255,255,255,.42)');
  g.addColorStop(.95, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

export class EffectsManager {
  constructor(scene) {
    this.scene = scene;
    this.lightCapacity = 2;
    this.reducedFlash = false;

    // Sparks, droplets, smoke and glows share one GPU-simulated pool.
    this.particles = new GpuParticles(scene);
    this.decals = new DecalField(scene);
    this.casings = new DebrisField(
      scene,
      new THREE.CylinderGeometry(0.035, 0.035, 0.13, 7),
      new THREE.MeshLambertMaterial({ emissive: 0x3a2508, emissiveIntensity: 0.5 }),
      96
    );
    this.chunks = new DebrisField(
      scene,
      new THREE.IcosahedronGeometry(0.11, 0),
      new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0, flatShading: true }),
      120
    );

    // Slash crescent effects
    this.slashes = [];
    this.slashPool = [];

    // Beams (Rail Sniper full path + SMG tracers) & electric arc wisps
    this.beamGeo = new THREE.BoxGeometry(1, 1, 1);
    this.beamPool = [];
    this.beams = [];
    this.electricArcs = [];
    this.arcPool = [];

    // Shockwave rings
    this.ringGeo = new THREE.PlaneGeometry(2, 2);
    this.ringGeo.rotateX(-Math.PI / 2);
    this.ringTex = softRingTexture();
    this.ringPool = [];
    this.shockwaves = [];

    // Flash spheres (explosion core flash)
    this.flashGeo = new THREE.SphereGeometry(1, 10, 10);
    this.flashPool = [];
    this.flashes = [];

    // Shotgun blast cone
    const coneShape = new THREE.Shape();
    coneShape.moveTo(0, 0);
    coneShape.lineTo(-1, 1);
    coneShape.quadraticCurveTo(0, 1.12, 1, 1);
    coneShape.closePath();
    this.coneGeo = new THREE.ShapeGeometry(coneShape, 8);
    this.coneGeo.rotateX(Math.PI / 2);
    this.cones = [];
    this.conePool = [];

    // Dynamic explosion point light pool (max 4)
    this.expLights = [];
    for (let i = 0; i < 4; i++) {
      const light = new THREE.PointLight(0xff8c2b, 0, 15, 2);
      light.castShadow = false;
      // Lights stay in the scene at zero intensity. Toggling visibility changes the
      // light count, which makes three.js recompile every lit shader mid-fight.
      scene.add(light);
      this.expLights.push({ light, life: 0, maxLife: 0.22, intensity: 0, active: false });
    }

    // Dash afterimages (pooled translucent humanoid ghost silhouettes + curved speed ribbons)
    const ribbonGeo1 = new THREE.RingGeometry(0.85, 0.94, 16, 1, Math.PI * .68, Math.PI * .62);
    const ribbonGeo2 = new THREE.RingGeometry(1.12, 1.19, 16, 1, Math.PI * .72, Math.PI * .56);
    this.afterimages = [];
    this.afterimagePool = [];
    for (let i = 0; i < 5; i++) {
      const group = new THREE.Group();
      const bodyMat = new THREE.MeshBasicMaterial({
        color: 0x00dfff, transparent: true, opacity: 0, depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      const ribbonMat = new THREE.MeshBasicMaterial({
        color: 0x8ef7ff, transparent: true, opacity: 0, side: THREE.DoubleSide,
        depthWrite: false, blending: THREE.AdditiveBlending
      });
      const ghost = createActor('operator');
      ghost.update(0, 'Run', i / 5);
      const figure = ghost.root;
      figure.rotation.x = .18;
      figure.traverse((node) => {
        if (!node.isMesh) return;
        node.material = bodyMat;
        node.castShadow = false;
      });

      // Curved speed ribbons sweeping strictly behind the sprinting silhouette (-Z)
      const rib1 = new THREE.Mesh(ribbonGeo1, ribbonMat);
      rib1.rotation.y = -Math.PI / 2;
      rib1.position.set(0, 0.95, -0.22);
      const rib2 = new THREE.Mesh(ribbonGeo2, ribbonMat);
      rib2.rotation.y = -Math.PI / 2;
      rib2.rotation.z = -0.22;
      rib2.position.set(0, 0.82, -0.36);
      group.add(figure, rib1, rib2);

      group.userData = { bodyMat, ribbonMat };
      group.visible = false;
      scene.add(group);
      this.afterimagePool.push(group);
    }

    // Dash trail segments
    this.trails = [];
  }

  applyQualityPreset(presetCfg, reducedFlash = false) {
    this.particles.setCapacity(presetCfg.particleCapacity || 3072);
    this.decals.setCapacity(presetCfg.groundDecals || 90);
    this.lightCapacity = Math.min(4, presetCfg.explosionLights || 2);
    this.reducedFlash = Boolean(reducedFlash);

    for (let i = 0; i < this.expLights.length; i++) {
      const slot = this.expLights[i];
      slot.light.visible = i < this.lightCapacity; // settings change only, never mid-fight
      if (i >= this.lightCapacity) {
        slot.active = false;
        slot.light.intensity = 0;
      }
    }
  }

  clear() {
    this.particles.clear();
    this.decals.clear();
    this.casings.clear();
    this.chunks.clear();

    while (this.slashes.length) {
      const s = this.slashes.pop();
      this.scene.remove(s.group);
      this.slashPool.push(s);
    }
    while (this.beams.length) {
      const b = this.beams.pop();
      this.scene.remove(b.mesh);
      this.beamPool.push(b.mesh);
    }
    while (this.electricArcs.length) {
      const arc = this.electricArcs.pop();
      this.scene.remove(arc.line);
      this.arcPool.push(arc);
    }
    while (this.shockwaves.length) {
      const sw = this.shockwaves.pop();
      this.scene.remove(sw.mesh);
      this.ringPool.push(sw.mesh);
    }
    while (this.flashes.length) {
      const f = this.flashes.pop();
      this.scene.remove(f.mesh);
      this.flashPool.push(f.mesh);
    }
    while (this.cones.length) {
      const c = this.cones.pop();
      this.scene.remove(c.mesh);
      this.conePool.push(c.mesh);
    }
    while (this.afterimages.length) {
      const ai = this.afterimages.pop();
      ai.group.visible = false;
      this.afterimagePool.push(ai.group);
    }
    while (this.trails.length) {
      const tr = this.trails.pop();
      this.scene.remove(tr.mesh);
      this.beamPool.push(tr.mesh);
    }
    for (const el of this.expLights) {
      el.active = false;
      el.light.intensity = 0;
    }
  }

  collectPooledResources(collect) {
    for (const pool of [this.beamPool, this.ringPool, this.flashPool, this.conePool]) {
      for (const mesh of pool) collect(mesh);
    }
    for (const slash of this.slashPool) slash.group.traverse(collect);
    for (const arc of this.arcPool) collect(arc.line);
  }

  getStats() {
    let activeLights = 0;
    for (const l of this.expLights) if (l.active) activeLights++;
    return {
      particles: this.particles.length,
      particleCapacity: this.particles.capacity,
      decals: this.decals.length,
      decalCapacity: this.decals.capacity,
      beams: this.beams.length,
      lights: activeLights,
      lightCapacity: this.lightCapacity
    };
  }

  spawnParticles(x, y, z, color, count = 8, dirX = 0, dirZ = 0, speed = 8.5, isSpark = false) {
    const spread = isSpark ? 1.15 : 1.5;
    for (let i = 0; i < count; i++) {
      const vx = dirX * speed * 0.8 + (Math.random() - 0.5) * speed * spread;
      const vz = dirZ * speed * 0.8 + (Math.random() - 0.5) * speed * spread;
      const vy = (isSpark ? 2.5 : 1.8) + Math.random() * (isSpark ? 6.5 : 4.5);
      if (isSpark) {
        this.particles.emit(KIND.SPARK, x, y, z, vx * 1.35, vy, vz * 1.35, color, 0.13 + Math.random() * 0.1, 0.2 + Math.random() * 0.26, 2.4, 13);
      } else {
        this.particles.emit(KIND.GOO, x, y, z, vx, vy, vz, color, 0.09 + Math.random() * 0.13, 0.42 + Math.random() * 0.4, 1.0, 17);
      }
    }
  }

  spawnGlow(x, y, z, color, size = 1.2, life = 0.16) {
    this.particles.emit(KIND.GLOW, x, y, z, 0, 0, 0, color, this.reducedFlash ? size * 0.6 : size, life, 1, 0, 0.7);
  }

  spawnSmoke(x, y, z, count = 12, size = 1.3, color = 0x39424f) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = Math.random() * 3.2;
      this.particles.emit(KIND.SMOKE, x + Math.cos(a) * 0.4, y + Math.random() * 0.5, z + Math.sin(a) * 0.4,
        Math.cos(a) * v, 0.9 + Math.random() * 1.8, Math.sin(a) * v, color,
        size * (0.6 + Math.random() * 0.7), 0.9 + Math.random() * 0.9, 1.7, -0.5, 1.5);
    }
  }

  spawnShellCasing(x, y, z, angle, weaponId = 'smg') {
    const shell = weaponId === 'shotgun';
    const speed = 2.4 + Math.random() * 2;
    this.casings.spawn(x, y, z,
      Math.cos(angle) * speed + (Math.random() - 0.5), 3 + Math.random() * 1.8, -Math.sin(angle) * speed + (Math.random() - 0.5),
      shell ? 0xff4a3a : weaponId === 'sniper' ? 0x8fe8ff : 0xffc45a, shell ? 1.8 : weaponId === 'sniper' ? 1.6 : 1.05, 9);
  }

  spawnDecal(x, z, radius = 0.45, color = 0x8a1020, options) {
    this.decals.spawn(x, z, radius * 2.9, color, options);
  }

  /** Overkill: the body comes apart into tumbling chunks and a wide splat. */
  spawnBurst(x, z, color, dirX = 0, dirZ = 0, force = 1, size = 1) {
    const count = Math.round(9 * size);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 1.5 + Math.random() * 4.5 * force;
      this.chunks.spawn(x, 0.5 + Math.random() * 1.1 * size, z,
        Math.cos(a) * v + dirX * 6 * force, 3 + Math.random() * 5 * force, Math.sin(a) * v + dirZ * 6 * force,
        i % 3 ? 0x3a3f46 : color, (0.7 + Math.random() * 1.1) * size, 3 + Math.random() * 2);
    }
    this.spawnParticles(x, 1.0, z, color, Math.round(26 * size), dirX, dirZ, 9 * force, false);
    this.spawnGlow(x, 1, z, color, 2.6 * size, 0.2);
    this.spawnDecal(x + dirX * 0.6, z + dirZ * 0.6, 0.75 * size, color);
    this.spawnDecal(x + dirX * 1.9, z + dirZ * 1.9, 0.42 * size, color);
  }

  /** `side` is +1 or -1: which way the blade sweeps. */
  spawnSwordSlash(x, z, aimAngle, range, arcHalfAngle, side = 1) {
    const segments = 32;
    const strengths = [.32, .9, .76, .35];
    let slash = this.slashPool.pop();
    if (!slash) {
      const group = new THREE.Group();
      const layers = [0x0099bb, 0x00dfff, 0xe8ffff, 0x00b8ff].map((color) => {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((segments + 1) * 6), 3)
          .setUsage(THREE.DynamicDrawUsage));
        const indices = [];
        for (let i = 0; i < 2 * segments; i += 2) indices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
        geo.setIndex(indices);
        const mat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(color).multiplyScalar(3.5), transparent: true,
          side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.frustumCulled = false;
        group.add(mesh);
        return mesh;
      });
      slash = { group, layers };
    }
    const reduced = this.reducedFlash ? .55 : 1;
    slash.life = .2;
    slash.side = side;
    slash.group.position.set(x, 1.03, z);
    slash.group.rotation.y = aimAngle;
    for (let layer = 0; layer < slash.layers.length; layer++) {
      const mesh = slash.layers[layer];
      const attribute = mesh.geometry.attributes.position;
      mesh.material.opacity = strengths[layer] * reduced;
      mesh.userData.baseOpacity = mesh.material.opacity;
      for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const taper = Math.pow(Math.sin(t * Math.PI), .57) * (.55 + .45 * (side > 0 ? t : 1 - t));
        const angle = (t * 2 - 1) * arcHalfAngle;
        const edge = range - [0, .085, .105, .48][layer];
        const width = [.46, .24, .057, .073][layer] * taper;
        const y = Math.sin(t * Math.PI) * .23 + layer * .014;
        attribute.setXYZ(i * 2, Math.sin(angle) * edge, y, Math.cos(angle) * edge);
        attribute.setXYZ(i * 2 + 1, Math.sin(angle) * (edge - width), y, Math.cos(angle) * (edge - width));
      }
      attribute.needsUpdate = true;
      mesh.geometry.setDrawRange(0, 0);
    }
    this.scene.add(slash.group);
    this.slashes.push(slash);
  }

  _acquireBeam(color, opacity) {
    let mesh = this.beamPool.pop();
    if (!mesh) {
      mesh = new THREE.Mesh(
        this.beamGeo,
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending })
      );
    }
    mesh.material.color.setHex(color);
    mesh.material.opacity = opacity;
    mesh.visible = true;
    this.scene.add(mesh);
    return mesh;
  }

  _spawnElectricArcWisp(seg, color, opacity, amp, life = 0.2) {
    const dx = seg.x1 - seg.x0;
    const dz = seg.z1 - seg.z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.25) return;
    const steps = Math.max(8, Math.min(28, Math.floor(len * 1.4)));
    const nx = -dz / len;
    const nz = dx / len;
    const arc = this.arcPool.pop() || (() => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(29 * 3), 3).setUsage(THREE.DynamicDrawUsage));
      const mat = new THREE.LineBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      const line = new THREE.Line(geo, mat);
      line.frustumCulled = false;
      return { line, geo, mat };
    })();
    const position = arc.geo.attributes.position;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const envelope = Math.sin(t * Math.PI) * amp;
      const lateral = (Math.random() - .5) * envelope;
      const vertical = (Math.random() - .5) * envelope * .72;
      position.setXYZ(i, seg.x0 + dx*t + nx*lateral, 1.12 + vertical, seg.z0 + dz*t + nz*lateral);
    }
    arc.geo.setDrawRange(0, steps + 1);
    position.needsUpdate = true;
    arc.mat.color.setHex(color).multiplyScalar(1.5);
    arc.mat.opacity = opacity;
    Object.assign(arc, { life, maxLife: life, baseOpacity: opacity });
    this.scene.add(arc.line);
    this.electricArcs.push(arc);
  }

  spawnSniperBeam(segments) {
    if (!segments || segments.length === 0) return;
    const mult = this.reducedFlash ? 0.6 : 1.0;

    // Merge contiguous collinear physics-tick segments into clean straight runs
    const runs = [];
    for (const seg of segments) {
      const dx = seg.x1 - seg.x0;
      const dz = seg.z1 - seg.z0;
      const len = Math.hypot(dx, dz);
      if (len < 0.02) continue;
      const dirX = dx / len;
      const dirZ = dz / len;
      const prev = runs[runs.length - 1];
      if (prev && Math.hypot(seg.x0 - prev.x1, seg.z0 - prev.z1) < 0.15 && (dirX * prev.dirX + dirZ * prev.dirZ) > 0.995) {
        prev.x1 = seg.x1;
        prev.z1 = seg.z1;
      } else {
        runs.push({ x0: seg.x0, z0: seg.z0, x1: seg.x1, z1: seg.z1, dirX, dirZ });
      }
    }

    for (const seg of runs) {
      const dx = seg.x1 - seg.x0;
      const dz = seg.z1 - seg.z0;
      const len = Math.hypot(dx, dz);
      if (len < 0.05) continue;
      const angle = Math.atan2(dx, dz);
      const midX = (seg.x0 + seg.x1) * 0.5;
      const midZ = (seg.z0 + seg.z1) * 0.5;

      const coreMesh = this._acquireBeam(0xe8ffff, 0.96 * mult);
      coreMesh.material.color.multiplyScalar(4.5);
      coreMesh.position.set(midX, 1.12, midZ);
      coreMesh.rotation.set(0, angle, 0);
      coreMesh.scale.set(0.065, 0.065, len);
      this.beams.push({ mesh: coreMesh, life: 0.18, maxLife: 0.18, baseThickness: 0.065, len, expandRate: 0.35, baseOpacity: 0.96 * mult });

      const glowMesh = this._acquireBeam(0x00dfff, 0.65 * mult);
      glowMesh.position.set(midX, 1.12, midZ);
      glowMesh.rotation.set(0, angle, 0);
      glowMesh.scale.set(0.20, 0.20, len);
      this.beams.push({ mesh: glowMesh, life: 0.18, maxLife: 0.18, baseThickness: 0.20, len, expandRate: 0.42, baseOpacity: 0.65 * mult });

      // Smooth crackling electric arc wisps spanning the full straight run
      this._spawnElectricArcWisp(seg, 0x00dfff, 0.92 * mult, 0.22, 0.18);
      this._spawnElectricArcWisp(seg, 0xe8ffff, 0.88 * mult, 0.15, 0.18);
    }
  }

  /** Chain lightning between two bodies. */
  spawnLightning(x0, z0, x1, z1, color = 0x7fd8ff) {
    const seg = { x0, z0, x1, z1 };
    const strength = this.reducedFlash ? 0.5 : 1;
    this._spawnElectricArcWisp(seg, color, strength, 0.7, 0.2);
    this._spawnElectricArcWisp(seg, 0xffffff, strength, 0.45, 0.14);
    this._spawnElectricArcWisp(seg, color, 0.7 * strength, 1.1, 0.16);
    this.spawnBulletTracer(x0, z0, x1, z1, color, 0.05, 0.1);
    this.spawnGlow(x1, 1.1, z1, color, 1.2, 0.14);
  }

  spawnBulletTracer(x0, z0, x1, z1, color = 0xffe484, thickness = 0.055, life = 0.035) {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.max(0.2, Math.hypot(dx, dz));
    const mesh = this._acquireBeam(color, 0.85);
    mesh.material.color.multiplyScalar(2.4);
    mesh.position.set((x0 + x1) * 0.5, 1.12, (z0 + z1) * 0.5);
    mesh.rotation.set(0, Math.atan2(dx, dz), 0);
    mesh.scale.set(thickness, thickness, len);
    this.beams.push({ mesh, life, maxLife: life, baseThickness: thickness, len, expandRate: 0, baseOpacity: 0.85 });
  }

  spawnShotgunCone(x, z, aimAngle, spread) {
    if (!this.coneTex) {
      const cc = document.createElement('canvas');
      cc.width = 128;
      cc.height = 128;
      const ctx = cc.getContext('2d');
      ctx.clearRect(0, 0, 128, 128);
      const grad = ctx.createRadialGradient(64, 122, 4, 64, 52, 86);
      grad.addColorStop(0.0, 'rgba(255,244,200,0.9)');
      grad.addColorStop(0.32, 'rgba(255,154,54,0.55)');
      grad.addColorStop(0.75, 'rgba(255,96,20,0.16)');
      grad.addColorStop(1.0, 'rgba(255,70,0,0.0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(64, 126);
      ctx.quadraticCurveTo(10, 48, 8, 10);
      ctx.quadraticCurveTo(64, -4, 120, 10);
      ctx.quadraticCurveTo(118, 48, 64, 126);
      ctx.closePath();
      ctx.fill();
      this.coneTex = new THREE.CanvasTexture(cc);
      this.coneTex.colorSpace = THREE.SRGBColorSpace;
      this.softConeGeo = new THREE.PlaneGeometry(2.0, 1.0);
      this.softConeGeo.rotateX(-Math.PI / 2);
      this.softConeGeo.translate(0, 0, 0.5);
    }
    const mesh = this.conePool.pop() || new THREE.Mesh(this.softConeGeo, new THREE.MeshBasicMaterial({
      map: this.coneTex, color: 0xffb366, transparent: true,
      side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending
    }));
    mesh.material.opacity = this.reducedFlash ? 0.24 : 0.72;
    mesh.position.set(x, 1.12, z);
    mesh.rotation.y = aimAngle;
    const width = Math.tan(spread / 2) * 3.1;
    mesh.scale.set(width * 0.42, 1, 1.15);
    this.scene.add(mesh);
    this.cones.push({ mesh, width, life: 0.085, maxLife: 0.085, baseOpacity: mesh.material.opacity });
  }

  spawnMuzzleBlast(x, y, z, aimAngle, weaponId = 'smg') {
    const fwdX = Math.sin(aimAngle);
    const fwdZ = Math.cos(aimAngle);
    const rightX = Math.cos(aimAngle);
    const rightZ = -Math.sin(aimAngle);
    const isSniper = weaponId === 'sniper';
    const isShotgun = weaponId === 'shotgun';
    const sparkCount = this.reducedFlash ? 3 : (isShotgun ? 12 : isSniper ? 10 : 6);
    const sparkColor = isSniper ? 0x62f5ff : (isShotgun ? 0xff9b38 : 0xffe082);
    const speedBase = isSniper ? 18 : (isShotgun ? 14 : 11.5);

    for (let i = 0; i < sparkCount; i++) {
      const spread = (Math.random() - 0.5) * (isShotgun ? 0.95 : 0.48);
      const sideJet = i < 2 ? (i === 0 ? 1 : -1) * (0.6 + Math.random() * 0.4) : 0;
      const spd = speedBase * (0.55 + Math.random() * 0.75);
      const dirX = fwdX + rightX * (spread + sideJet * 0.9);
      const dirZ = fwdZ + rightZ * (spread + sideJet * 0.9);
      const len = Math.max(0.001, Math.hypot(dirX, dirZ));
      this.particles.emit(KIND.SPARK, x, y, z, (dirX / len) * spd, (Math.random() - 0.25) * 2.4, (dirZ / len) * spd,
        i % 3 === 0 ? 0xffffff : sparkColor, isShotgun ? 0.17 : 0.12, 0.09 + Math.random() * 0.12, 3, 8);
    }
    this.spawnGlow(x + fwdX * 0.2, y, z + fwdZ * 0.2, sparkColor, isShotgun ? 2.6 : isSniper ? 2.4 : 1.3, 0.07);

    // Propellant smoke drifting off the muzzle
    const puffs = isShotgun ? 4 : (isSniper ? 3 : 1);
    for (let i = 0; i < puffs; i++) {
      const spd = 1.6 + Math.random() * 1.8;
      this.particles.emit(KIND.SMOKE, x + fwdX * i * 0.2, y, z + fwdZ * i * 0.2,
        fwdX * spd + (Math.random() - 0.5), 0.6 + Math.random() * 0.6, fwdZ * spd + (Math.random() - 0.5),
        0x5c6672, isShotgun ? 0.6 : 0.34, 0.45 + Math.random() * 0.3, 2, -0.4, 1.8);
    }

    if (isSniper) {
      // Crisp small plasma muzzle ring expanding around the rail barrel tip
      this.spawnShockwave(x + fwdX * 0.25, z + fwdZ * 0.25, 0.95, 0x35e6ff, 0.16, 0.16);
    }
  }

  spawnShockwave(x, z, targetRadius, color = 0xff7200, duration = 0.35, startRadius = 0.3) {
    let mesh = this.ringPool.pop();
    if (!mesh) {
      mesh = new THREE.Mesh(
        this.ringGeo,
        new THREE.MeshBasicMaterial({ map: this.ringTex, color, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
      );
      mesh.layers.set(GROUND_LAYER);
    }
    mesh.material.color.setHex(color).multiplyScalar(2.2);
    mesh.material.opacity = this.reducedFlash ? 0.48 : 0.9;
    mesh.position.set(x, 0.14, z);
    mesh.scale.set(startRadius, 1, startRadius);
    mesh.visible = true;
    this.scene.add(mesh);
    this.shockwaves.push({ mesh, startRadius, targetRadius, life: duration, maxLife: duration, baseOpacity: mesh.material.opacity });
  }

  spawnExplosionLight(x, z, playerX, playerZ) {
    if (this.lightCapacity <= 0) return;
    let chosen = null;
    for (let i = 0; i < this.lightCapacity; i++) {
      if (!this.expLights[i].active) {
        chosen = this.expLights[i];
        break;
      }
    }
    if (!chosen) {
      // Evict least important based on distance & remaining intensity
      let worstScore = Infinity;
      for (let i = 0; i < this.lightCapacity; i++) {
        const el = this.expLights[i];
        const dist = Math.hypot(el.light.position.x - playerX, el.light.position.z - playerZ);
        const importance = el.light.intensity / (1 + dist * 0.25);
        if (importance < worstScore) {
          worstScore = importance;
          chosen = el;
        }
      }
    }
    if (chosen) {
      chosen.active = true;
      chosen.life = 0.32;
      chosen.maxLife = 0.32;
      chosen.intensity = this.reducedFlash ? 40 : 130;
      chosen.light.color.setHex(0xffa43b);
      chosen.light.position.set(x, 1.8, z);
      chosen.light.intensity = chosen.intensity;
    }
  }

  spawnLayeredExplosion(x, z, radius, playerX, playerZ) {
    // 1. Central emissive flash
    let fMesh = this.flashPool.pop();
    if (!fMesh) {
      fMesh = new THREE.Mesh(
        this.flashGeo,
        new THREE.MeshBasicMaterial({ color: 0xfff2b2, transparent: true, opacity: 0.92, depthWrite: false, blending: THREE.AdditiveBlending })
      );
    }
    fMesh.material.color.setHex(0xfff2b2).multiplyScalar(this.reducedFlash ? 1.3 : 3.0);
    fMesh.material.opacity = this.reducedFlash ? 0.45 : 0.95;
    fMesh.position.set(x, 1.0, z);
    fMesh.scale.setScalar(radius * 0.35);
    fMesh.visible = true;
    this.scene.add(fMesh);
    this.flashes.push({ mesh: fMesh, radius, life: 0.085, maxLife: 0.085, baseOpacity: fMesh.material.opacity });

    // 2. Dual golden-orange expanding shockwaves matching actual damage radius
    this.spawnShockwave(x, z, radius, 0xff7200, 0.35, 0.35);
    this.spawnShockwave(x, z, radius * .84, 0xffe082, 0.27, 0.22);

    // 3. Radial sparks, embers and flung grit
    const sparkCount = this.reducedFlash ? 14 : 34;
    for (let i = 0; i < sparkCount; i++) {
      const angle = (i / sparkCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.2;
      const spd = 9 + Math.random() * 15;
      this.particles.emit(KIND.SPARK, x, 0.8, z, Math.cos(angle) * spd, 2 + Math.random() * 8, Math.sin(angle) * spd,
        i % 3 === 0 ? 0xffe8a0 : 0xff7a1e, 0.2, 0.3 + Math.random() * 0.45, 2.2, 15);
    }
    for (let i = 0; i < 12; i++) {
      this.particles.emit(KIND.GLOW, x + (Math.random() - .5) * radius, 0.4, z + (Math.random() - .5) * radius,
        (Math.random() - .5) * 2, 1.4 + Math.random() * 2.5, (Math.random() - .5) * 2, 0xff8a2a, 0.22, 0.8 + Math.random() * 0.8, 0.6, -0.6);
    }
    for (let i = 0; i < 5; i++) {
      const a = Math.random() * Math.PI * 2;
      this.chunks.spawn(x, 0.4, z, Math.cos(a) * 6, 5 + Math.random() * 4, Math.sin(a) * 6, 0x2b3038, 0.5 + Math.random() * 0.6, 2.4);
    }
    this.spawnGlow(x, 1, z, 0xff9a3c, radius * 2.4, 0.22);

    // 4. Fire-lit smoke
    this.spawnSmoke(x, 0.6, z, 14, radius * 0.5);

    // 5. Temporary dynamic explosion light
    this.spawnExplosionLight(x, z, playerX, playerZ);

    // 6. Pooled scorch decal
    this.spawnDecal(x, z, radius * 0.5, 0x0b0a0c, { scorch: true, glow: 0 });
  }

  spawnDashAfterimage(x, z, rotY) {
    const group = this.afterimagePool.pop();
    if (!group) return;
    group.position.set(x, 0.0, z);
    group.rotation.y = rotY;
    const baseBody = this.reducedFlash ? 0.18 : 0.35;
    const baseRib = this.reducedFlash ? 0.25 : 0.62;
    group.userData.bodyMat.opacity = baseBody;
    group.userData.ribbonMat.opacity = baseRib;
    group.visible = true;
    this.afterimages.push({ group, life: 0.22, maxLife: 0.22, baseBody, baseRib });
  }

  spawnDashTrailSegment(x0, z0, x1, z1) {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) return;
    const mesh = this._acquireBeam(0x00dfff, this.reducedFlash ? 0.25 : 0.48);
    mesh.position.set((x0 + x1) * 0.5, 0.85, (z0 + z1) * 0.5);
    mesh.rotation.set(0, Math.atan2(dx, dz), 0);
    mesh.scale.set(0.18, 0.18, len);
    this.trails.push({ mesh, life: 0.18, maxLife: 0.18, baseOpacity: mesh.material.opacity });
  }

  update(dt) {
    this.particles.update(dt);
    this.decals.update(dt);
    this.casings.update(dt);
    this.chunks.update(dt);

    // Cyber Sword slashes (quadratic-out fade across all layered ribbons)
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const s = this.slashes[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.scene.remove(s.group);
        this.slashPool.push(s);
        this.slashes.splice(i, 1);
        continue;
      }
      const time = s.life / .2;
      // The blade sweeps through the arc, then the trail fades behind it.
      const shown = Math.ceil(32 * Math.min(1, (1 - time) / .32));
      for (const mesh of s.layers) {
        mesh.geometry.setDrawRange(s.side > 0 ? 0 : (32 - shown) * 6, shown * 6);
        mesh.material.opacity = mesh.userData.baseOpacity * Math.min(1, time * time * 1.7);
      }
    }

    // Beams & tracers (exponential decay + optional thickness expansion)
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.scene.remove(b.mesh);
        b.mesh.visible = false;
        this.beamPool.push(b.mesh);
        this.beams.splice(i, 1);
        continue;
      }
      const elapsed = b.maxLife - b.life;
      const thick = b.baseThickness + b.expandRate * elapsed;
      b.mesh.scale.set(thick, thick, b.len);
      b.mesh.material.opacity = b.baseOpacity * Math.exp(-elapsed * 14);
    }

    // Crackling electric arc wisps around Sniper rail beam
    for (let i = this.electricArcs.length - 1; i >= 0; i--) {
      const arc = this.electricArcs[i];
      arc.life -= dt;
      if (arc.life <= 0) {
        this.scene.remove(arc.line);
        this.arcPool.push(arc);
        this.electricArcs.splice(i, 1);
        continue;
      }
      const p = 1 - arc.life / arc.maxLife;
      arc.mat.opacity = arc.baseOpacity * (1 - p) * (1 - p * 0.5);
    }

    // Shotgun blast cones
    for (let i = this.cones.length - 1; i >= 0; i--) {
      const c = this.cones[i];
      c.life -= dt;
      if (c.life <= 0) {
        this.scene.remove(c.mesh);
        this.conePool.push(c.mesh);
        this.cones.splice(i, 1);
        continue;
      }
      const frac = c.life / c.maxLife;
      c.mesh.material.opacity = c.baseOpacity * frac;
      const length = 1.1 + 2.2 * (1 - frac);
      c.mesh.scale.set(c.width * length / 3.3, 1, length);
    }

    // Shockwave rings
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life -= dt;
      if (sw.life <= 0) {
        this.scene.remove(sw.mesh);
        sw.mesh.visible = false;
        this.ringPool.push(sw.mesh);
        this.shockwaves.splice(i, 1);
        continue;
      }
      const p = 1 - sw.life / sw.maxLife;
      const r = sw.startRadius + (sw.targetRadius - sw.startRadius) * (1 - (1 - p) * (1 - p));
      sw.mesh.scale.set(r, 1, r);
      sw.mesh.material.opacity = sw.baseOpacity * (1 - p);
    }

    // Explosion central flashes
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.life -= dt;
      if (f.life <= 0) {
        this.scene.remove(f.mesh);
        f.mesh.visible = false;
        this.flashPool.push(f.mesh);
        this.flashes.splice(i, 1);
        continue;
      }
      const p = 1 - f.life / f.maxLife;
      f.mesh.scale.setScalar(f.radius * (0.35 + p * 0.55));
      f.mesh.material.opacity = f.baseOpacity * (1 - p);
    }

    // Dynamic explosion lights
    for (const el of this.expLights) {
      if (!el.active) continue;
      el.life -= dt;
      if (el.life <= 0) {
        el.active = false;
        el.light.intensity = 0;
        continue;
      }
      el.light.intensity = el.intensity * (el.life / el.maxLife);
    }

    // Dash afterimages (humanoid silhouettes + speed ribbons)
    for (let i = this.afterimages.length - 1; i >= 0; i--) {
      const ai = this.afterimages[i];
      ai.life -= dt;
      if (ai.life <= 0) {
        ai.group.visible = false;
        this.afterimagePool.push(ai.group);
        this.afterimages.splice(i, 1);
        continue;
      }
      const frac = ai.life / ai.maxLife;
      ai.group.userData.bodyMat.opacity = ai.baseBody * frac;
      ai.group.userData.ribbonMat.opacity = ai.baseRib * frac * frac;
    }

    // Dash trails
    for (let i = this.trails.length - 1; i >= 0; i--) {
      const tr = this.trails[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.scene.remove(tr.mesh);
        tr.mesh.visible = false;
        this.beamPool.push(tr.mesh);
        this.trails.splice(i, 1);
        continue;
      }
      tr.mesh.material.opacity = tr.baseOpacity * (tr.life / tr.maxLife);
    }
  }
}
