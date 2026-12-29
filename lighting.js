import * as THREE from 'three';

export const LIGHTING_PRESETS = Object.freeze({
  normal: { moonColor: 0xa8ceff, moonIntensity: 2.1, fogDensity: 0.02 },
  fog: { moonColor: 0x88a5b8, moonIntensity: 1.8, fogDensity: 0.042 },
  swarm: { moonColor: 0x86afff, moonIntensity: 2.2, fogDensity: 0.02 },
  scarce: { moonColor: 0xa0a8bb, moonIntensity: 1.7, fogDensity: 0.022 },
  blood: { moonColor: 0xff3953, moonIntensity: 2.3, fogDensity: 0.028 },
  boss: { moonColor: 0x9966ff, moonIntensity: 1.9, fogDensity: 0.025 }
});

export const FIXTURE_SPECS = Object.freeze([
  { x: -18, z: -18, color: 0x00dfff, intensity: 36, distance: 24, isMidpoint: false },
  { x: 18, z: -18, color: 0xff286c, intensity: 36, distance: 24, isMidpoint: false },
  { x: 18, z: 18, color: 0x00dfff, intensity: 36, distance: 24, isMidpoint: false },
  { x: -18, z: 18, color: 0xffb52e, intensity: 32, distance: 24, isMidpoint: false },
  { x: 0, z: -20, color: 0x297dff, intensity: 24, distance: 18, isMidpoint: true },
  { x: 0, z: 20, color: 0x297dff, intensity: 24, distance: 18, isMidpoint: true },
  { x: -20, z: 0, color: 0xff286c, intensity: 24, distance: 18, isMidpoint: true },
  { x: 20, z: 0, color: 0x00dfff, intensity: 24, distance: 18, isMidpoint: true }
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
  const c = new THREE.Color(hexColor);
  const r = Math.round(c.r * 255);
  const g = Math.round(c.g * 255);
  const b = Math.round(c.b * 255);
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, `rgba(${r},${g},${b},0.42)`);
  grad.addColorStop(0.5, `rgba(${r},${g},${b},0.14)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class LightingSystem {
  constructor(scene, fog) {
    this.scene = scene;
    this.fog = fog;

    // Global lighting
    this.hemiLight = new THREE.HemisphereLight(0x7ca0cc, 0x1a2333, 0.65);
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

    // 8 Industrial neon fixtures
    this.fixtures = [];
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x1a222d, metalness: 0.85, roughness: 0.32 });
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x3b4858, metalness: 0.9, roughness: 0.25 });
    const baseGeo = new THREE.CylinderGeometry(0.32, 0.42, 0.55, 8);
    const poleGeo = new THREE.CylinderGeometry(0.14, 0.18, FIXTURE_HEIGHT, 8);
    const capGeo = new THREE.BoxGeometry(0.75, 0.18, 0.75);
    const tubeGeo = new THREE.CylinderGeometry(0.11, 0.11, 1.4, 10);
    const ribGeo = new THREE.TorusGeometry(0.24, 0.03, 6, 10);
    const poolGeo = new THREE.PlaneGeometry(13, 13);
    const beaconGeo = new THREE.BoxGeometry(0.56, 0.14, 0.56);

    for (const spec of FIXTURE_SPECS) {
      const group = new THREE.Group();
      group.position.set(spec.x, 0, spec.z);

      const base = new THREE.Mesh(baseGeo, housingMat);
      base.position.y = 0.275;
      base.castShadow = true;
      base.receiveShadow = true;

      const pole = new THREE.Mesh(poleGeo, housingMat);
      pole.position.y = FIXTURE_HEIGHT / 2;
      pole.castShadow = true;

      const cap = new THREE.Mesh(capGeo, frameMat);
      cap.position.y = FIXTURE_HEIGHT + 0.09;

      const tubeMat = new THREE.MeshStandardMaterial({
        color: spec.color,
        emissive: spec.color,
        emissiveIntensity: 2.5,
        roughness: 0.15,
        metalness: 0.1
      });
      const tube = new THREE.Mesh(tubeGeo, tubeMat);
      tube.position.y = FIXTURE_HEIGHT - 0.7;

      const topBeacon = new THREE.Mesh(beaconGeo, tubeMat);
      topBeacon.position.y = FIXTURE_HEIGHT + 0.22;

      const rib1 = new THREE.Mesh(ribGeo, frameMat);
      rib1.rotation.x = Math.PI / 2;
      rib1.position.y = FIXTURE_HEIGHT - 0.2;
      const rib2 = new THREE.Mesh(ribGeo, frameMat);
      rib2.rotation.x = Math.PI / 2;
      rib2.position.y = FIXTURE_HEIGHT - 1.2;

      group.add(base, pole, cap, tube, topBeacon, rib1, rib2);

      // Baked ground light gradient pool
      const poolTex = createGroundGlowTexture(spec.color);
      const poolMat = new THREE.MeshBasicMaterial({
        map: poolTex,
        transparent: true,
        opacity: 0.6,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      const poolMesh = new THREE.Mesh(poolGeo, poolMat);
      poolMesh.rotation.x = -Math.PI / 2;
      poolMesh.position.y = 0.025;
      group.add(poolMesh);

      const pointLight = new THREE.PointLight(spec.color, spec.intensity, spec.distance, 2);
      pointLight.position.set(0, FIXTURE_HEIGHT - 0.35, 0);
      pointLight.castShadow = false;
      group.add(pointLight);

      scene.add(group);
      this.fixtures.push({ spec, group, pointLight, poolMesh, tubeMat });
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
        f.poolMesh.material.opacity = useAllLights ? 0.45 : 0.72;
      } else {
        f.pointLight.visible = true;
        f.poolMesh.material.opacity = 0.52;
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
      f.tubeMat.dispose();
    }
  }
}
