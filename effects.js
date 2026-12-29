import * as THREE from 'three';
export { BoundedRingPool } from './combat-feedback.js';

export class EffectsManager {
  constructor(scene) {
    this.scene = scene;
    this.particleCapacity = 1024;
    this.decalCapacity = 48;
    this.lightCapacity = 2;
    this.reducedFlash = false;

    // Shared basic geometries & scratch math objects
    this.tempVec = new THREE.Vector3();
    this.tempVelDir = new THREE.Vector3();
    this.zAxis = new THREE.Vector3(0, 0, 1);
    this.tempMatrix = new THREE.Matrix4();
    this.tempQuat = new THREE.Quaternion();
    this.tempScale = new THREE.Vector3();
    this.tempColor = new THREE.Color();

    // Instanced particle system (sparks, directional debris, smoke)
    this.maxParticlesCap = 2048;
    this.particleGeo = new THREE.BoxGeometry(0.12, 0.12, 0.12);
    this.particleMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.particleInstanced = new THREE.InstancedMesh(this.particleGeo, this.particleMat, this.maxParticlesCap);
    this.particleInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleInstanced.frustumCulled = false;
    this.particleInstanced.count = 0;
    scene.add(this.particleInstanced);
    this.particles = [];

    // Separate instanced smoke pool for soft dark puffs
    this.maxSmokeCap = 256;
    this.smokeGeo = new THREE.SphereGeometry(0.32, 6, 6);
    this.smokeMat = new THREE.MeshBasicMaterial({ color: 0x3b3f4a, transparent: true, opacity: 0.42, depthWrite: false });
    this.smokeInstanced = new THREE.InstancedMesh(this.smokeGeo, this.smokeMat, this.maxSmokeCap);
    this.smokeInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.smokeInstanced.frustumCulled = false;
    this.smokeInstanced.count = 0;
    scene.add(this.smokeInstanced);
    this.smokes = [];

    // Shell casings pool
    this.casingGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.1, 6);
    this.casingMat = new THREE.MeshStandardMaterial({ color: 0xd4a438, metalness: 0.9, roughness: 0.2 });
    this.casingPool = [];
    this.casings = [];

    // Ground decals pool (max 96)
    this.decalGeo = new THREE.CircleGeometry(1.0, 14);
    this.decalGeo.rotateX(-Math.PI / 2);
    this.decalPool = [];
    this.decals = [];

    // Slash crescent effects
    this.slashes = [];

    // Beams (Rail Sniper full path + SMG tracers) & electric arc wisps
    this.beamGeo = new THREE.BoxGeometry(1, 1, 1);
    this.beamPool = [];
    this.beams = [];
    this.electricArcs = [];

    // Shockwave rings
    this.ringGeo = new THREE.RingGeometry(0.84, 1.0, 36);
    this.ringGeo.rotateX(-Math.PI / 2);
    this.ringPool = [];
    this.shockwaves = [];

    // Flash spheres (explosion core flash)
    this.flashGeo = new THREE.SphereGeometry(1, 10, 10);
    this.flashPool = [];
    this.flashes = [];

    // Shotgun blast cone
    this.coneGeo = new THREE.ConeGeometry(0.55, 0.8, 12, 1, true);
    this.coneGeo.rotateX(Math.PI / 2);
    this.cones = [];

    // Dynamic explosion point light pool (max 4)
    this.expLights = [];
    for (let i = 0; i < 4; i++) {
      const light = new THREE.PointLight(0xff8c2b, 0, 12, 2);
      light.castShadow = false;
      light.visible = false;
      scene.add(light);
      this.expLights.push({ light, life: 0, maxLife: 0.22, intensity: 0, active: false });
    }

    // Dash afterimages (pooled translucent humanoid ghost silhouettes + curved speed ribbons)
    const ghostHeadGeo = new THREE.SphereGeometry(0.19, 8, 8);
    const ghostTorsoGeo = new THREE.BoxGeometry(0.46, 0.62, 0.26);
    const ghostLimbGeo = new THREE.CapsuleGeometry(0.09, 0.44, 3, 6);
    const ribbonGeo1 = new THREE.RingGeometry(0.85, 0.94, 16, 1, Math.PI * 0.68, Math.PI * 0.62);
    const ribbonGeo2 = new THREE.RingGeometry(1.12, 1.19, 16, 1, Math.PI * 0.72, Math.PI * 0.56);
    this.afterimages = [];
    this.afterimagePool = [];
    for (let i = 0; i < 8; i++) {
      const group = new THREE.Group();
      const bodyMat = new THREE.MeshBasicMaterial({
        color: 0x1ee6ff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      const ribbonMat = new THREE.MeshBasicMaterial({
        color: 0x8ef7ff,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      const figure = new THREE.Group();
      figure.rotation.x = 0.26; // forward sprint lean
      const head = new THREE.Mesh(ghostHeadGeo, bodyMat);
      head.position.set(0, 1.48, 0.04);
      const torso = new THREE.Mesh(ghostTorsoGeo, bodyMat);
      torso.position.set(0, 1.0, 0);
      const legL = new THREE.Mesh(ghostLimbGeo, bodyMat);
      legL.position.set(-0.15, 0.42, 0.14); legL.rotation.x = -0.35;
      const legR = new THREE.Mesh(ghostLimbGeo, bodyMat);
      legR.position.set(0.15, 0.42, -0.18); legR.rotation.x = 0.45;
      const armL = new THREE.Mesh(ghostLimbGeo, bodyMat);
      armL.scale.set(0.82, 0.78, 0.82);
      armL.position.set(-0.32, 1.04, -0.14); armL.rotation.x = 0.55;
      const armR = new THREE.Mesh(ghostLimbGeo, bodyMat);
      armR.scale.set(0.82, 0.78, 0.82);
      armR.position.set(0.32, 1.04, -0.2); armR.rotation.x = 0.7;
      figure.add(head, torso, legL, legR, armL, armR);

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
    this.particleCapacity = Math.min(this.maxParticlesCap, presetCfg.particleCapacity || 1024);
    this.decalCapacity = presetCfg.groundDecals || 48;
    this.lightCapacity = Math.min(4, presetCfg.explosionLights || 2);
    this.reducedFlash = Boolean(reducedFlash);

    while (this.particles.length > this.particleCapacity) this.particles.shift();
    while (this.decals.length > this.decalCapacity) {
      const oldest = this.decals.shift();
      this.scene.remove(oldest.mesh);
      oldest.mesh.visible = false;
      this.decalPool.push(oldest.mesh);
    }
    for (let i = this.lightCapacity; i < this.expLights.length; i++) {
      this.expLights[i].active = false;
      this.expLights[i].light.visible = false;
      this.expLights[i].light.intensity = 0;
    }
  }

  clear() {
    this.particles.length = 0;
    this.particleInstanced.count = 0;
    this.smokes.length = 0;
    this.smokeInstanced.count = 0;

    while (this.casings.length) {
      const c = this.casings.pop();
      this.scene.remove(c.mesh);
      this.casingPool.push(c.mesh);
    }
    while (this.decals.length) {
      const d = this.decals.pop();
      this.scene.remove(d.mesh);
      this.decalPool.push(d.mesh);
    }
    while (this.slashes.length) {
      const s = this.slashes.pop();
      this.scene.remove(s.group);
      for (const d of s.disposables) d.dispose();
    }
    while (this.beams.length) {
      const b = this.beams.pop();
      this.scene.remove(b.mesh);
      this.beamPool.push(b.mesh);
    }
    while (this.electricArcs.length) {
      const arc = this.electricArcs.pop();
      this.scene.remove(arc.line);
      arc.geo.dispose();
      arc.mat.dispose();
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
      c.mesh.material.dispose();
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
      el.light.visible = false;
      el.light.intensity = 0;
    }
  }

  getStats() {
    let activeLights = 0;
    for (const l of this.expLights) if (l.active) activeLights++;
    return {
      particles: this.particles.length,
      particleCapacity: this.particleCapacity,
      smoke: this.smokes.length,
      decals: this.decals.length,
      decalCapacity: this.decalCapacity,
      beams: this.beams.length,
      lights: activeLights,
      lightCapacity: this.lightCapacity
    };
  }

  spawnParticles(x, y, z, color, count = 8, dirX = 0, dirZ = 0, speed = 8.5, isSpark = false) {
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= this.particleCapacity) {
        this.particles.shift();
      }
      const spread = isSpark ? 1.15 : 1.8;
      const vx = dirX * (speed * 0.75) + (Math.random() - 0.5) * speed * spread;
      const vz = dirZ * (speed * 0.75) + (Math.random() - 0.5) * speed * spread;
      const vy = (isSpark ? 3.5 : 2.0) + Math.random() * (isSpark ? 6.5 : 4.5);
      this.particles.push({
        x, y, z, vx, vy, vz,
        color,
        scale: isSpark ? 0.65 : (0.8 + Math.random() * 0.5),
        life: isSpark ? (0.22 + Math.random() * 0.16) : (0.36 + Math.random() * 0.24),
        maxLife: isSpark ? 0.38 : 0.6,
        isSpark
      });
    }
  }

  spawnSmoke(x, y, z, count = 12) {
    for (let i = 0; i < count; i++) {
      if (this.smokes.length >= this.maxSmokeCap) this.smokes.shift();
      this.smokes.push({
        x: x + (Math.random() - 0.5) * 1.1,
        y: y + Math.random() * 0.5,
        z: z + (Math.random() - 0.5) * 1.1,
        vx: (Math.random() - 0.5) * 2.2,
        vy: 1.3 + Math.random() * 1.9,
        vz: (Math.random() - 0.5) * 2.2,
        scale: 0.7 + Math.random() * 0.9,
        life: 1.2,
        maxLife: 1.2
      });
    }
  }

  spawnShellCasing(x, y, z, angle) {
    const mesh = this.casingPool.pop() || new THREE.Mesh(this.casingGeo, this.casingMat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(Math.random(), Math.random(), Math.random());
    mesh.visible = true;
    this.scene.add(mesh);
    this.casings.push({
      mesh,
      vx: Math.cos(angle) * (3 + Math.random() * 2),
      vy: 2.5 + Math.random() * 1.5,
      vz: -Math.sin(angle) * (3 + Math.random() * 2),
      life: 0.55
    });
  }

  spawnDecal(x, z, radius = 0.45, color = 0x160c0e) {
    const r = Math.max(0.25, Math.min(0.8, radius));
    let mesh;
    if (this.decals.length >= this.decalCapacity) {
      const oldest = this.decals.shift();
      mesh = oldest.mesh;
    } else {
      mesh = this.decalPool.pop() || new THREE.Mesh(
        this.decalGeo,
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.52, depthWrite: false })
      );
      this.scene.add(mesh);
    }
    mesh.material.color.setHex(color);
    mesh.material.opacity = 0.52;
    mesh.position.set(x, 0.015, z);
    mesh.scale.set(r, 1, r);
    mesh.visible = true;
    this.decals.push({ mesh, life: 30, fadeDur: 5, baseOpacity: 0.52 });
  }

  spawnSwordSlash(x, z, aimAngle, range, arcHalfAngle) {
    const segments = 32;
    const startTheta = -arcHalfAngle;
    const thetaLen = arcHalfAngle * 2;
    const mult = this.reducedFlash ? 0.55 : 1.0;

    const layers = [
      { rIn: Math.max(0.3, range - 0.62), rOut: range + 0.08, color: 0x0088ff, opacity: 0.48 * mult, y: -0.02 },
      { rIn: Math.max(0.35, range - 0.36), rOut: range + 0.03, color: 0x00e5ff, opacity: 0.88 * mult, y: 0.0 },
      { rIn: Math.max(0.4, range - 0.14), rOut: range + 0.02, color: 0xf0ffff, opacity: 0.96 * mult, y: 0.02 },
      // Two trailing speed ribbon streaks sweeping behind main crescent
      { rIn: Math.max(0.3, range - 0.86), rOut: Math.max(0.36, range - 0.78), color: 0x58e4ff, opacity: 0.55 * mult, y: 0.04, start: startTheta * 0.9, len: thetaLen * 0.78 },
      { rIn: Math.max(0.3, range - 1.15), rOut: Math.max(0.36, range - 1.09), color: 0x2098ff, opacity: 0.42 * mult, y: -0.04, start: startTheta * 0.72, len: thetaLen * 0.72 }
    ];

    const group = new THREE.Group();
    const matEntries = [];
    const disposables = [];
    for (const l of layers) {
      const geo = new THREE.RingGeometry(l.rIn, l.rOut, segments, 1, l.start ?? startTheta, l.len ?? thetaLen);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        color: l.color,
        transparent: true,
        opacity: l.opacity,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = l.y;
      group.add(mesh);
      matEntries.push({ mat, baseOpacity: l.opacity });
      disposables.push(geo, mat);
    }

    group.position.set(x, 1.05, z);
    // RingGeometry theta=0 points along +X; rotate so center faces aimAngle (where 0 = +Z)
    group.rotation.y = aimAngle - Math.PI / 2;
    this.scene.add(group);
    this.slashes.push({ group, matEntries, disposables, life: 0.18, maxLife: 0.18 });

    // Radiating directional arc sparks along the sword crescent
    const sparkCount = this.reducedFlash ? 8 : 14;
    for (let i = 0; i < sparkCount; i++) {
      const t = (i / (sparkCount - 1)) * 2 - 1;
      const a = aimAngle + t * arcHalfAngle * 0.92;
      const sx = x + Math.sin(a) * (range * 0.92);
      const sz = z + Math.cos(a) * (range * 0.92);
      const dx = Math.sin(a);
      const dz = Math.cos(a);
      this.spawnParticles(sx, 1.05 + (Math.random() - 0.5) * 0.2, sz, i % 2 === 0 ? 0xe8ffff : 0x00dfff, 1, dx, dz, 10.5, true);
    }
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
    const points = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const env = Math.sin(t * Math.PI); // pin endpoints strictly onto beam start/end
      const lateral = (i === 0 || i === steps) ? 0 : (Math.random() - 0.5) * 2 * amp * (0.4 + env * 0.6);
      const vertical = (i === 0 || i === steps) ? 0 : (Math.random() - 0.5) * amp * 0.9 * env;
      points.push(new THREE.Vector3(
        seg.x0 + dx * t + nx * lateral,
        1.12 + vertical,
        seg.z0 + dz * t + nz * lateral
      ));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(points);
    const mat = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this.electricArcs.push({ line, geo, mat, life, maxLife: life, baseOpacity: opacity });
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

      const coreMesh = this._acquireBeam(0xf0ffff, 0.96 * mult);
      coreMesh.position.set(midX, 1.12, midZ);
      coreMesh.rotation.set(0, angle, 0);
      coreMesh.scale.set(0.075, 0.075, len);
      this.beams.push({ mesh: coreMesh, life: 0.22, maxLife: 0.22, baseThickness: 0.075, len, expandRate: 0.35, baseOpacity: 0.96 * mult });

      const glowMesh = this._acquireBeam(0x00dfff, 0.65 * mult);
      glowMesh.position.set(midX, 1.12, midZ);
      glowMesh.rotation.set(0, angle, 0);
      glowMesh.scale.set(0.24, 0.24, len);
      this.beams.push({ mesh: glowMesh, life: 0.22, maxLife: 0.22, baseThickness: 0.24, len, expandRate: 0.42, baseOpacity: 0.65 * mult });

      // Smooth crackling electric arc wisps spanning the full straight run
      this._spawnElectricArcWisp(seg, 0x00dfff, 0.92 * mult, 0.48, 0.25);
      this._spawnElectricArcWisp(seg, 0xe8ffff, 0.88 * mult, 0.28, 0.22);
    }
  }

  spawnBulletTracer(x0, z0, x1, z1, color = 0xffe484, thickness = 0.055, life = 0.035) {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.max(0.2, Math.hypot(dx, dz));
    const mesh = this._acquireBeam(color, 0.85);
    mesh.position.set((x0 + x1) * 0.5, 1.12, (z0 + z1) * 0.5);
    mesh.rotation.set(0, Math.atan2(dx, dz), 0);
    mesh.scale.set(thickness, thickness, len);
    this.beams.push({ mesh, life, maxLife: life, baseThickness: thickness, len, expandRate: 0, baseOpacity: 0.85 });
  }

  spawnShotgunCone(x, z, aimAngle) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xff8c42,
      transparent: true,
      opacity: this.reducedFlash ? 0.32 : 0.68,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const mesh = new THREE.Mesh(this.coneGeo, mat);
    mesh.position.set(x + Math.sin(aimAngle) * 1.45, 1.12, z + Math.cos(aimAngle) * 1.45);
    mesh.rotation.y = aimAngle;
    this.scene.add(mesh);
    this.cones.push({ mesh, life: 0.055, maxLife: 0.055, baseOpacity: mat.opacity });
  }

  spawnShockwave(x, z, targetRadius, color = 0xff7200, duration = 0.35, startRadius = 0.3) {
    let mesh = this.ringPool.pop();
    if (!mesh) {
      mesh = new THREE.Mesh(
        this.ringGeo,
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
      );
    }
    mesh.material.color.setHex(color);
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
      chosen.life = 0.22;
      chosen.maxLife = 0.22;
      chosen.intensity = this.reducedFlash ? 22 : 58;
      chosen.light.color.setHex(0xffa43b);
      chosen.light.position.set(x, 1.8, z);
      chosen.light.intensity = chosen.intensity;
      chosen.light.visible = true;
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
    fMesh.material.color.setHex(0xfff2b2);
    fMesh.material.opacity = this.reducedFlash ? 0.45 : 0.95;
    fMesh.position.set(x, 1.0, z);
    fMesh.scale.setScalar(radius * 0.35);
    fMesh.visible = true;
    this.scene.add(fMesh);
    this.flashes.push({ mesh: fMesh, radius, life: 0.085, maxLife: 0.085, baseOpacity: fMesh.material.opacity });

    // 2. Dual golden-orange expanding shockwaves matching actual damage radius
    this.spawnShockwave(x, z, radius, 0xffaa2b, 0.35, 0.35);
    this.spawnShockwave(x, z, radius * 1.12, 0xffe082, 0.42, 0.22);

    // 3. 32 crisp 360° radiating directional streak sparks
    const sparkCount = this.reducedFlash ? 16 : 32;
    for (let i = 0; i < sparkCount; i++) {
      if (this.particles.length >= this.particleCapacity) this.particles.shift();
      const angle = (i / sparkCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.12;
      const spd = 12 + Math.random() * 9;
      this.particles.push({
        x: x + Math.cos(angle) * 0.4,
        y: 0.65 + Math.random() * 0.45,
        z: z + Math.sin(angle) * 0.4,
        vx: Math.cos(angle) * spd,
        vy: 1.6 + Math.random() * 3.8,
        vz: Math.sin(angle) * spd,
        color: i % 3 === 0 ? 0xffe8a0 : 0xff922b,
        scale: 0.85,
        life: 0.24 + Math.random() * 0.14,
        maxLife: 0.38,
        isSpark: true
      });
    }

    // 4. Short-lived smoke puffs (1.20s)
    this.spawnSmoke(x, 0.8, z, 12);

    // 5. Temporary dynamic explosion light
    this.spawnExplosionLight(x, z, playerX, playerZ);

    // 6. Pooled scorch decal
    this.spawnDecal(x, z, Math.min(0.8, radius * 0.25), 0x100c0b);
  }

  spawnDashAfterimage(x, z, rotY) {
    const group = this.afterimagePool.pop();
    if (!group) return;
    group.position.set(x, 0.0, z);
    group.rotation.y = rotY;
    const baseBody = this.reducedFlash ? 0.22 : 0.42;
    const baseRib = this.reducedFlash ? 0.25 : 0.62;
    group.userData.bodyMat.opacity = baseBody;
    group.userData.ribbonMat.opacity = baseRib;
    group.visible = true;
    this.afterimages.push({ group, life: 0.24, maxLife: 0.24, baseBody, baseRib });
  }

  spawnDashTrailSegment(x0, z0, x1, z1) {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) return;
    const mesh = this._acquireBeam(0x00dfff, this.reducedFlash ? 0.25 : 0.48);
    mesh.position.set((x0 + x1) * 0.5, 0.85, (z0 + z1) * 0.5);
    mesh.rotation.set(0, Math.atan2(dx, dz), 0);
    mesh.scale.set(0.14, 0.14, len);
    this.trails.push({ mesh, life: 0.18, maxLife: 0.18, baseOpacity: mesh.material.opacity });
  }

  update(dt) {
    // Instanced particles (sparks orient along velocity vector as crisp streaks)
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= 14 * dt;
      p.x += p.vx * dt;
      p.y = Math.max(0.05, p.y + p.vy * dt);
      p.z += p.vz * dt;
      const frac = p.life / p.maxLife;
      const sc = p.scale * (0.4 + frac * 0.6);
      this.tempVec.set(p.x, p.y, p.z);
      if (p.isSpark) {
        const vLen = Math.hypot(p.vx, p.vy, p.vz);
        if (vLen > 0.01) {
          this.tempVelDir.set(p.vx / vLen, p.vy / vLen, p.vz / vLen);
          this.tempQuat.setFromUnitVectors(this.zAxis, this.tempVelDir);
        } else {
          this.tempQuat.identity();
        }
        this.tempScale.set(sc * 0.45, sc * 0.45, sc * 4.4);
      } else {
        this.tempQuat.identity();
        this.tempScale.set(sc, sc, sc);
      }
      this.tempMatrix.compose(this.tempVec, this.tempQuat, this.tempScale);
      this.particleInstanced.setMatrixAt(i, this.tempMatrix);
      this.tempColor.setHex(p.color);
      this.particleInstanced.setColorAt(i, this.tempColor);
    }
    this.particleInstanced.count = this.particles.length;
    this.particleInstanced.instanceMatrix.needsUpdate = true;
    if (this.particleInstanced.instanceColor) this.particleInstanced.instanceColor.needsUpdate = true;

    // Instanced smoke
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const s = this.smokes[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.smokes.splice(i, 1);
        continue;
      }
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      const frac = s.life / s.maxLife;
      const sc = s.scale * (1.0 + (1 - frac) * 1.4);
      this.tempVec.set(s.x, s.y, s.z);
      this.tempQuat.identity();
      this.tempScale.setScalar(sc * frac);
      this.tempMatrix.compose(this.tempVec, this.tempQuat, this.tempScale);
      this.smokeInstanced.setMatrixAt(i, this.tempMatrix);
    }
    this.smokeInstanced.count = this.smokes.length;
    this.smokeInstanced.instanceMatrix.needsUpdate = true;

    // Casings
    for (let i = this.casings.length - 1; i >= 0; i--) {
      const c = this.casings[i];
      c.life -= dt;
      c.vy -= 14 * dt;
      c.mesh.position.x += c.vx * dt;
      c.mesh.position.y = Math.max(0.04, c.mesh.position.y + c.vy * dt);
      c.mesh.position.z += c.vz * dt;
      c.mesh.rotation.x += dt * 8;
      if (c.life <= 0) {
        this.scene.remove(c.mesh);
        c.mesh.visible = false;
        this.casingPool.push(c.mesh);
        this.casings.splice(i, 1);
      }
    }

    // Decals (30s life, 5s fade-out)
    for (let i = this.decals.length - 1; i >= 0; i--) {
      const d = this.decals[i];
      d.life -= dt;
      if (d.life <= 0) {
        this.scene.remove(d.mesh);
        d.mesh.visible = false;
        this.decalPool.push(d.mesh);
        this.decals.splice(i, 1);
        continue;
      }
      if (d.life < d.fadeDur) {
        d.mesh.material.opacity = d.baseOpacity * (d.life / d.fadeDur);
      }
    }

    // Cyber Sword slashes (quadratic-out fade across all layered ribbons)
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const s = this.slashes[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.scene.remove(s.group);
        for (const d of s.disposables) d.dispose();
        this.slashes.splice(i, 1);
        continue;
      }
      const p = 1 - s.life / s.maxLife;
      const fade = (1 - p) * (1 - p);
      for (const me of s.matEntries) {
        me.mat.opacity = me.baseOpacity * fade;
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
        arc.geo.dispose();
        arc.mat.dispose();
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
        c.mesh.material.dispose();
        this.cones.splice(i, 1);
        continue;
      }
      const frac = c.life / c.maxLife;
      c.mesh.material.opacity = c.baseOpacity * frac;
      c.mesh.scale.set(1 + (1 - frac) * 0.45, 1 + (1 - frac) * 0.3, 1 + (1 - frac) * 0.35);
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
      const r = sw.startRadius + (sw.targetRadius - sw.startRadius) * p;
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
        el.light.visible = false;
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
