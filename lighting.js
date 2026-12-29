import * as THREE from 'three';
import { instanceModel } from './models.js';
import { COLORS } from './palette.js';

export const LIGHTING_PRESETS = Object.freeze({
  normal: { moonColor: 0xa8ceff, moonIntensity: 2.1, fogDensity: 0.02 },
  fog: { moonColor: 0x88a5b8, moonIntensity: 1.8, fogDensity: 0.042 },
  swarm: { moonColor: 0x86afff, moonIntensity: 2.2, fogDensity: 0.02 },
  scarce: { moonColor: 0xa0a8bb, moonIntensity: 1.7, fogDensity: 0.022 },
  blood: { moonColor: 0xff3953, moonIntensity: 2.3, fogDensity: 0.028 },
  boss: { moonColor: 0x9966ff, moonIntensity: 1.9, fogDensity: 0.025 }
});

export const FIXTURE_SPECS = Object.freeze([
  { x: -10, z: -20.7, color: COLORS.cyan, intensity: 24, yaw: 0 },
  { x: 11, z: -20.7, color: COLORS.hazard, intensity: 24, yaw: 0 },
  { x: 11, z: 20.7, color: COLORS.cyan, intensity: 24, yaw: Math.PI },
  { x: -10, z: 20.7, color: COLORS.amber, intensity: 16, yaw: Math.PI },
  { x: -20.8, z: -9, color: COLORS.cyan, intensity: 24, yaw: Math.PI / 2, isMidpoint: true },
  { x: -20.8, z: 9, color: COLORS.hazard, intensity: 24, yaw: Math.PI / 2, isMidpoint: true },
  { x: 20.8, z: -9, color: COLORS.amber, intensity: 16, yaw: -Math.PI / 2, isMidpoint: true },
  { x: 20.8, z: 9, color: COLORS.cyan, intensity: 24, yaw: -Math.PI / 2, isMidpoint: true }
]);

const FIXTURE_HEIGHT = 3.4;

export function configureRenderer(renderer, pixelRatioCap = 1.5) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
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
    this.hemiLight = new THREE.HemisphereLight(0x6486b0, 0x101521, 0.45);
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
      const pointLight = new THREE.PointLight(spec.color, spec.intensity, 22, 2);
      pointLight.position.set(.7, FIXTURE_HEIGHT, .23);
      group.add(pointLight);
      scene.add(group);
      this.fixtures.push({ spec, pointLight, poolMesh });
    }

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

    this.playerFillLight = fillLight;
    this.playerGroundRing = groundRing;
  }

  applyQualityPreset(presetCfg) {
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
      f.poolMesh.material.dispose();
    }
  }
}
