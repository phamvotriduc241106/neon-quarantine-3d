import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const ColorGradingShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSaturation: { value: 1.08 },
    uContrast: { value: 1.1 },
    uVignetteStrength: { value: 0.12 },
    uVignetteInner: { value: 0.45 },
    uVignetteOuter: { value: 0.9 }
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
    uniform float uSaturation;
    uniform float uContrast;
    uniform float uVignetteStrength;
    uniform float uVignetteInner;
    uniform float uVignetteOuter;
    varying vec2 vUv;
    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 color = max(texel.rgb, vec3(0.0));
      float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
      color = max(mix(vec3(luma), color, uSaturation), vec3(0.0));
      // Linear-safe perceptual contrast around 18% middle gray (prevents crushing dark asphalt & shadows)
      color = pow(max(color, vec3(1e-5)) / 0.18, vec3(uContrast)) * 0.18;
      float dist = distance(vUv, vec2(0.5)) * 1.41421356;
      float vig = smoothstep(uVignetteInner, uVignetteOuter, dist);
      color *= 1.0 - vig * uVignetteStrength;
      gl_FragColor = vec4(color, texel.a);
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

    this.composer = new EffectComposer(renderer);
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
      this.ssaoPass = new SSAOPass(scene, camera, width, height);
      this.ssaoPass.kernelSize = 16;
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
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(halfW, halfH), 0.52, 0.36, 1.05);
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

    if (this.ssaoPass) this.ssaoPass.enabled = this.aoEnabled;
    this.bloomPass.enabled = this.bloomEnabled;
    this.bloomPass.strength = reducedFlash ? 0.28 : 0.52;
    this.gradingPass.enabled = this.gradingEnabled;
  }

  resize(width, height, pixelRatio) {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    const halfW = Math.max(1, Math.floor(width * 0.5));
    const halfH = Math.max(1, Math.floor(height * 0.5));
    this.bloomPass.resolution.set(halfW, halfH);
    if (this.ssaoPass) {
      this.ssaoPass.setSize(width, height);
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
    this.composer.dispose();
  }
}
