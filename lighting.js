import * as THREE from 'three';
import { instanceModel } from './models.js';
import { COLORS } from './palette.js';
import { createLightShaft } from './weather.js';
import { GROUND_LAYER } from './ground-fx.js';

export const LIGHTING_PRESETS = Object.freeze({
  normal: { moonColor: 0xa8ceff, moonIntensity: 2.2, fogDensity: 0.013 },
  fog: { moonColor: 0x88a5b8, moonIntensity: 1.7, fogDensity: 0.034 },
  swarm: { moonColor: 0x86afff, moonIntensity: 2.2, fogDensity: 0.013 },
  scarce: { moonColor: 0xa0a8bb, moonIntensity: 1.9, fogDensity: 0.016 },
  blood: { moonColor: 0xff4a5e, moonIntensity: 2.9, fogDensity: 0.018 },
  boss: { moonColor: 0xa884ff, moonIntensity: 2.4, fogDensity: 0.016 }
});

export const FIXTURE_SPECS = Object.freeze([
  { x: -10, z: -20.7, color: COLORS.cyan, intensity: 95, yaw: 0 },
  { x: 11, z: -20.7, color: COLORS.hazard, intensity: 95, yaw: 0 },
  { x: 11, z: 20.7, color: COLORS.cyan, intensity: 95, yaw: Math.PI },
  { x: -10, z: 20.7, color: COLORS.amber, intensity: 75, yaw: Math.PI },
  { x: -20.8, z: -9, color: COLORS.cyan, intensity: 95, yaw: Math.PI / 2, isMidpoint: true },
  { x: -20.8, z: 9, color: COLORS.hazard, intensity: 95, yaw: Math.PI / 2, isMidpoint: true },
  { x: 20.8, z: -9, color: COLORS.amber, intensity: 75, yaw: -Math.PI / 2, isMidpoint: true },
  { x: 20.8, z: 9, color: COLORS.cyan, intensity: 95, yaw: -Math.PI / 2, isMidpoint: true }
]);

const FIXTURE_HEIGHT = 3.4;

export function configureRenderer(renderer, pixelRatioCap = 1.5) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pixelRatioCap));
}

function createGroundGlowTexture(hexColor) {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = new THREE.Color(hexColor).convertLinearToSRGB();
  const r = Math.round(c.r * 255);
  const g = Math.round(c.g * 255);
  const b = Math.round(c.b * 255);
  const pixels = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + .5) / size - .5;
      const v = (y + .5) / size - .5;
      const soft = Math.max(0, 1 - 2.1 * Math.hypot(u, v));
      const offset = Math.sin(v * 17) * .031 + Math.cos(v * 59) * .019;
      const profile = Math.exp(-Math.pow((u + offset) * 12, 2) - Math.pow(v * 3.3, 2));
      const grain = ((x * 11777 ^ y * 19681) * 7901 >>> 24) / 255;
      const ripples = Math.pow(.50 + .50 * Math.sin(y * .78 + x * .38 + Math.sin(y * .45)), 3);
      const sparkle = Math.max(0, (grain - .30) * (1.1 + 1.7 * ripples));
      const index = (y * size + x) * 4;
      pixels.data[index] = r;
      pixels.data[index+1] = g;
      pixels.data[index+2] = b;
      pixels.data[index+3] = 255 * Math.min(1, soft * soft * .30 + profile * soft * sparkle * .79);
    }
  }
  ctx.putImageData(pixels, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class LightingSystem {
  constructor(scene, fog) {
    this.scene = scene;
    this.fog = fog;

    // Global lighting
    this.hemiLight = new THREE.HemisphereLight(0x7d9cc8, 0x1a1626, 0.68);
    scene.add(this.hemiLight);

    this.moonLight = new THREE.DirectionalLight(0xa8ceff, 2.1);
    this.moonLight.position.set(16, 30, 14);
    this.moonLight.castShadow = true;
    this.moonLight.shadow.mapSize.set(2048, 2048);
    this.moonLight.shadow.camera.near = 2;
    this.moonLight.shadow.camera.far = 75;
    const d = 26;
    this.moonLight.shadow.camera.left = -d;
    this.moonLight.shadow.camera.right = d;
    this.moonLight.shadow.camera.top = d;
    this.moonLight.shadow.camera.bottom = -d;
    this.moonLight.shadow.bias = -0.0002;
    this.moonLight.shadow.normalBias = 0.02;
    scene.add(this.moonLight);

    // Baked pools pair with the Blender fixtures and keep the standard light count bounded.
    this.fixtures = [];
    const poolGeo = new THREE.PlaneGeometry(7.2, 10.4);
    for (const spec of FIXTURE_SPECS) {
      const group = new THREE.Group();
      group.position.set(spec.x, 0, spec.z);
      group.rotation.y = spec.yaw;
      instanceModel('lamp', [[0, 0, 0]], group, false);
      for (const child of group.children) {
        if (child.material.emissiveIntensity > 1) {
          child.material = child.material.clone();
          child.material.color.setHex(spec.color);
          child.material.emissive.setHex(spec.color);
        }
      }
      const poolMat = new THREE.MeshBasicMaterial({
        map: createGroundGlowTexture(spec.color), transparent: true, opacity: .42,
        depthWrite: false, blending: THREE.AdditiveBlending
      });
      const poolMesh = new THREE.Mesh(poolGeo, poolMat);
      poolMesh.rotation.x = -Math.PI / 2;
      poolMesh.position.set(.7, .019, 1.05);
      group.add(poolMesh);
      poolMesh.layers.set(GROUND_LAYER);
      const shaft = createLightShaft(spec.color, 2.5, FIXTURE_HEIGHT, .13);
      shaft.position.set(.7, FIXTURE_HEIGHT, .23);
      shaft.rotation.x = -.22;
      group.add(shaft);
      const pointLight = new THREE.PointLight(spec.color, spec.intensity, 24, 2);
      pointLight.position.set(.7, FIXTURE_HEIGHT, .23);
      group.add(pointLight);
      scene.add(group);
      this.fixtures.push({ spec, pointLight, poolMesh, shaft, flicker: spec.color === COLORS.hazard ? 1 : 0 });
    }

    this.time = 0;
    this.stormTimer = 9;
    this.stormAge = Infinity;
    this.reducedFlash = false;

    // Lighting transition state (1.5s exact smooth lerp)
    this.transitionDuration = 1.5;
    this.transitionElapsed = 1.5;
    this.startMoonColor = new THREE.Color(LIGHTING_PRESETS.normal.moonColor);
    this.targetMoonColor = new THREE.Color(LIGHTING_PRESETS.normal.moonColor);
    this.startMoonIntensity = LIGHTING_PRESETS.normal.moonIntensity;
    this.targetMoonIntensity = LIGHTING_PRESETS.normal.moonIntensity;
    this.startFogDensity = LIGHTING_PRESETS.normal.fogDensity;
    this.targetFogDensity = LIGHTING_PRESETS.normal.fogDensity;
  }

  attachPlayerReadability(playerGroup) {
    const fillLight = new THREE.PointLight(0x85d9ff, 8, 8, 2);
    fillLight.position.set(0, 2.8, 0);
    fillLight.castShadow = false;
    playerGroup.add(fillLight);

    const ringGeo = new THREE.RingGeometry(0.78, 0.85, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x00dfff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.35,
      depthWrite: false
    });
    const groundRing = new THREE.Mesh(ringGeo, ringMat);
    groundRing.rotation.x = -Math.PI / 2;
    groundRing.position.y = 0.03;
    playerGroup.add(groundRing);

    groundRing.layers.set(GROUND_LAYER);
    this.playerFillLight = fillLight;
    this.playerGroundRing = groundRing;

    // Weapon torch: throws long shadows of the horde across the wet floor.
    const torch = new THREE.SpotLight(0xe6f3ff, 260, 26, .46, .75, 1.7);
    torch.position.set(.12, 1.75, .35);
    torch.target.position.set(0, .35, 9);
    torch.shadow.mapSize.set(1024, 1024);
    torch.shadow.camera.near = .9;
    torch.shadow.camera.far = 24;
    torch.shadow.bias = -.0006;
    torch.shadow.normalBias = .03;
    playerGroup.add(torch, torch.target);
    const beam = createLightShaft(0xbfe2ff, 1.9, 6.5, .055);
    beam.position.copy(torch.position);
    beam.rotation.x = -Math.PI / 2 + .16;
    playerGroup.add(beam);
    this.torch = torch;
  }

  applyQualityPreset(presetCfg, reducedFlash = false) {
    this.reducedFlash = reducedFlash;
    if (this.torch) this.torch.castShadow = Boolean(presetCfg.torchShadow);
    const useAllLights = presetCfg.envPointLights >= 8;
    for (const f of this.fixtures) {
      if (f.spec.isMidpoint) {
        f.pointLight.visible = useAllLights;
        f.poolMesh.material.opacity = useAllLights ? .35 : .57;
      } else {
        f.pointLight.visible = true;
        f.poolMesh.material.opacity = .43;
      }
    }
    const targetRes = presetCfg.shadowResolution || 2048;
    if (this.moonLight.shadow.mapSize.x !== targetRes) {
      this.moonLight.shadow.mapSize.set(targetRes, targetRes);
      if (this.moonLight.shadow.map) {
        this.moonLight.shadow.map.dispose();
        this.moonLight.shadow.map = null;
      }
    }
  }

  setPreset(presetKey, immediate = false) {
    const preset = LIGHTING_PRESETS[presetKey] || LIGHTING_PRESETS.normal;
    if (immediate) {
      this.moonLight.color.setHex(preset.moonColor);
      this.moonLight.intensity = preset.moonIntensity;
      this.fog.density = preset.fogDensity;
      this.startMoonColor.setHex(preset.moonColor);
      this.targetMoonColor.setHex(preset.moonColor);
      this.startMoonIntensity = preset.moonIntensity;
      this.targetMoonIntensity = preset.moonIntensity;
      this.startFogDensity = preset.fogDensity;
      this.targetFogDensity = preset.fogDensity;
      this.transitionElapsed = this.transitionDuration;
      return;
    }
    this.startMoonColor.copy(this.moonLight.color);
    this.targetMoonColor.setHex(preset.moonColor);
    this.startMoonIntensity = this.moonLight.intensity;
    this.targetMoonIntensity = preset.moonIntensity;
    this.startFogDensity = this.fog.density;
    this.targetFogDensity = preset.fogDensity;
    this.transitionElapsed = 0;
  }

  /** Ambient life: faulty tubes stutter and distant lightning lifts the scene. */
  animate(dt) {
    this.time += dt;
    for (const f of this.fixtures) {
      let level = 1;
      if (f.flicker && !this.reducedFlash) {
        const t = this.time + f.spec.x;
        const fault = Math.sin(t * .7) + Math.sin(t * 1.9 + 2) > 1.45;
        level = fault ? (Math.sin(t * 61) > 0 ? 1 : .35) : 1;
      }
      f.pointLight.intensity = f.spec.intensity * level;
      f.shaft.material.uniforms.uStrength.value = .13 * level;
    }
    this.stormTimer -= dt;
    this.stormAge += dt;
    if (this.stormTimer <= 0 && !this.reducedFlash) {
      this.stormTimer = 14 + Math.random() * 18;
      this.stormAge = 0;
      this.onThunder?.();
    }
    const a = this.stormAge;
    const bolt = a < .7 ? Math.max(Math.exp(-a * 16), a > .13 ? Math.exp(-(a - .13) * 7) * .8 : 0) : 0;
    this.hemiLight.intensity = .68 + bolt * 2.6;
  }

  update(dt) {
    if (this.transitionElapsed >= this.transitionDuration) return;
    this.transitionElapsed = Math.min(this.transitionDuration, this.transitionElapsed + dt);
    const t = this.transitionElapsed / this.transitionDuration;
    const ease = t * t * (3 - 2 * t);
    this.moonLight.color.lerpColors(this.startMoonColor, this.targetMoonColor, ease);
    this.moonLight.intensity = this.startMoonIntensity + (this.targetMoonIntensity - this.startMoonIntensity) * ease;
    this.fog.density = this.startFogDensity + (this.targetFogDensity - this.startFogDensity) * ease;
  }

  dispose() {
    for (const f of this.fixtures) {
      if (f.poolMesh.material.map) f.poolMesh.material.map.dispose();
      f.poolMesh.material.dispose();
      f.shaft.geometry.dispose();
      f.shaft.material.dispose();
    }
  }
}
