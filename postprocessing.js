import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export const MAX_SCREEN_WAVES = 3;

const ColorGradingShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSaturation: { value: 1.12 },
    uContrast: { value: 1.08 },
    uVignetteStrength: { value: 0.34 },
    uAspect: { value: 1.6 },
    uTime: { value: 0 },
    uGrain: { value: 0.045 },
    uAberration: { value: 0 },
    uHurt: { value: 0 },
    uDrain: { value: 0 },
    uSurge: { value: 0 },
    uWaves: { value: Array.from({ length: MAX_SCREEN_WAVES }, () => new THREE.Vector4(0, 0, 0, 0)) }
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSaturation, uContrast, uVignetteStrength, uAspect, uTime, uGrain, uAberration, uHurt, uDrain, uSurge;
    uniform vec4 uWaves[${MAX_SCREEN_WAVES}]; // centre uv, radius, strength
    varying vec2 vUv;

    float hash(vec2 p) {
      p = fract(p * vec2(443.897, 441.423));
      p += dot(p, p.yx + 19.19);
      return fract((p.x + p.y) * p.x);
    }

    void main() {
      vec2 uv = vUv;
      // Blast fronts bend the picture as they pass.
      for (int i = 0; i < ${MAX_SCREEN_WAVES}; i++) {
        vec4 w = uWaves[i];
        if (w.w <= 0.0) continue;
        vec2 d = (vUv - w.xy) * vec2(uAspect, 1.0);
        float r = length(d);
        float front = smoothstep(0.07, 0.0, abs(r - w.z));
        uv -= d / max(r, 0.001) * front * w.w * vec2(1.0 / uAspect, 1.0);
      }
      vec2 c = uv - 0.5;
      float edge = dot(c, c) * 4.0;
      vec3 color;
      float shift = uAberration * (0.25 + edge) + uSurge * edge * 0.0035;
      if (shift > 0.00005) {
        color.r = texture2D(tDiffuse, uv - c * shift).r;
        color.g = texture2D(tDiffuse, uv).g;
        color.b = texture2D(tDiffuse, uv + c * shift).b;
      } else {
        color = texture2D(tDiffuse, uv).rgb;
      }
      color = max(color, vec3(0.0));

      float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
      color = max(mix(vec3(luma), color, uSaturation * (1.0 - uDrain * 0.75)), vec3(0.0));
      // Contrast around 18% grey in linear light, so dark asphalt never crushes.
      color = pow(max(color, vec3(1e-5)) / 0.18, vec3(uContrast)) * 0.18;
      // Split tone: teal shadows, slightly warm highlights.
      float shade = smoothstep(0.0, 0.5, luma);
      color *= mix(vec3(0.90, 1.0, 1.12), vec3(1.05, 1.0, 0.95), shade);

      float vig = smoothstep(0.25, 1.65, edge);
      color *= 1.0 - vig * uVignetteStrength;
      color += vec3(0.75, 0.03, 0.09) * uHurt * smoothstep(0.25, 1.5, edge);
      float beat = 0.75 + 0.25 * sin(uTime * 7.0);
      color += vec3(0.0, 0.42, 0.55) * uSurge * beat * smoothstep(0.55, 1.9, edge);
      color *= 1.0 + (hash(vUv * 917.0 + fract(uTime) * 13.0) - 0.5) * uGrain * 2.0;
      gl_FragColor = vec4(color, 1.0);
    }
  `
};

export class PostProcessingPipeline {
  constructor(renderer, scene, camera, width, height) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.enabled = false;
    this.bloomEnabled = true;
    this.aoEnabled = false;
    this.gradingEnabled = true;
    this.lastRenderInfo = { calls: 0, triangles: 0, lines: 0, points: 0 };

    // Multisampled HDR target. Rendering through a composer bypasses the canvas's own
    // antialiasing, so without samples here every edge is jagged.
    const target = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.waves = [];
    this.waveVec = new THREE.Vector3();
    this.aberration = 0;
    this.renderPass = new RenderPass(scene, camera);
    const origRenderPass = this.renderPass.render.bind(this.renderPass);
    this.renderPass.render = (...args) => {
      const prevAutoReset = this.renderer.info.autoReset;
      this.renderer.info.autoReset = false;
      this.renderer.info.reset();
      try {
        origRenderPass(...args);
        this.lastRenderInfo.calls = this.renderer.info.render.calls;
        this.lastRenderInfo.triangles = this.renderer.info.render.triangles;
        this.lastRenderInfo.lines = this.renderer.info.render.lines;
        this.lastRenderInfo.points = this.renderer.info.render.points;
      } finally {
        this.renderer.info.autoReset = prevAutoReset;
      }
    };
    this.composer.addPass(this.renderPass);

    // SSAO Pass (High preset only)
    this.ssaoPass = null;
    try {
      this.ssaoPass = new SSAOPass(scene, camera, width, height, 16);
      this.ssaoPass.kernelRadius = 8;
      this.ssaoPass.minDistance = 0.005;
      this.ssaoPass.maxDistance = 0.1;
      this.ssaoPass.enabled = false;
      this.composer.addPass(this.ssaoPass);
    } catch {
      this.ssaoPass = null;
    }

    // HDR Bloom at 50% render resolution (restrained threshold so only emissives/FX bloom)
    const halfW = Math.max(1, Math.floor(width * 0.5));
    const halfH = Math.max(1, Math.floor(height * 0.5));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(halfW, halfH), 0.5, 0.55, 0.9);
    // One specular glint next to a light can be thousands of times brighter than
    // the scene. Cap it, or its bloom whites out the whole screen.
    const highPass = this.bloomPass.materialHighPassFilter;
    highPass.fragmentShader = highPass.fragmentShader.replace(
      'vec4 texel = texture2D( tDiffuse, vUv );',
      'vec4 texel = min( texture2D( tDiffuse, vUv ), vec4( 10.0 ) );');
    this.bloomPass.enabled = true;
    this.composer.addPass(this.bloomPass);

    // Lightweight Color Grading pass
    this.gradingPass = new ShaderPass(ColorGradingShader);
    this.gradingPass.enabled = true;
    this.composer.addPass(this.gradingPass);

    // OutputPass performs tone mapping + sRGB conversion once at end of pipeline
    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);
  }

  applyQualityPreset(presetCfg, reducedFlash = false) {
    this.bloomEnabled = Boolean(presetCfg.bloom);
    this.aoEnabled = Boolean(presetCfg.ambientOcclusion && this.ssaoPass);
    this.gradingEnabled = Boolean(presetCfg.colorGrading);
    this.enabled = this.bloomEnabled || this.aoEnabled || this.gradingEnabled;

    const samples = presetCfg.msaaSamples ?? 4;
    for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      if (rt.samples !== samples) {
        rt.samples = samples;
        rt.dispose();
      }
    }
    if (this.ssaoPass) this.ssaoPass.enabled = this.aoEnabled;
    this.bloomPass.enabled = this.bloomEnabled;
    this.bloomPass.strength = reducedFlash ? 0.24 : 0.5;
    this.gradingPass.enabled = this.gradingEnabled;
  }

  resize(width, height, pixelRatio) {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    // UnrealBloomPass internally halves the composer size for its first mip.
    this.bloomPass.resolution.set(width * pixelRatio * .5, height * pixelRatio * .5);
    this.gradingPass.uniforms.uAspect.value = width / Math.max(1, height);
  }

  /** Bend the picture outwards from a world position. */
  addWave(x, z, strength = 0.02, duration = 0.45, reach = 0.55) {
    if (this.waves.length >= MAX_SCREEN_WAVES) this.waves.shift();
    this.waves.push({ x, z, strength, duration, reach, age: 0 });
  }

  kickAberration(amount) {
    this.aberration = Math.min(0.012, Math.max(this.aberration, amount));
  }

  /** `mood` holds the 0..1 screen states: hurt, drain (low health), surge (adrenaline). */
  update(dt, mood) {
    const u = this.gradingPass.uniforms;
    u.uTime.value = (u.uTime.value + dt) % 1000;
    this.aberration *= Math.exp(-7 * dt);
    if (this.aberration < 0.0001) this.aberration = 0;
    u.uAberration.value = this.aberration;
    u.uHurt.value = mood.hurt;
    u.uDrain.value = mood.drain;
    u.uSurge.value = mood.surge;
    for (const wave of this.waves) wave.age += dt;
    this.waves = this.waves.filter((wave) => wave.age < wave.duration);
    for (let i = 0; i < MAX_SCREEN_WAVES; i++) {
      const wave = this.waves[i];
      const slot = u.uWaves.value[i];
      if (!wave) { slot.w = 0; continue; }
      const k = wave.age / wave.duration;
      this.waveVec.set(wave.x, 0.8, wave.z).project(this.camera);
      slot.set(this.waveVec.x * .5 + .5, this.waveVec.y * .5 + .5, wave.reach * (1 - (1 - k) * (1 - k)), wave.strength * (1 - k));
    }
  }

  getRenderInfo() {
    return this.lastRenderInfo;
  }

  render() {
    if (!this.enabled) {
      this.renderer.render(this.scene, this.camera);
      this.lastRenderInfo.calls = this.renderer.info.render.calls;
      this.lastRenderInfo.triangles = this.renderer.info.render.triangles;
      this.lastRenderInfo.lines = this.renderer.info.render.lines;
      this.lastRenderInfo.points = this.renderer.info.render.points;
      return;
    }
    this.composer.render();
  }

  dispose() {
    this.bloomPass.dispose();
    if (this.ssaoPass && this.ssaoPass.dispose) this.ssaoPass.dispose();
    this.gradingPass.dispose();
    this.outputPass.dispose();
    this.composer.dispose();
  }
}
