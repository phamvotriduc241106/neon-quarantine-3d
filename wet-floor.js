import * as THREE from 'three';
import { GROUND_LAYER } from './ground-fx.js';

/**
 * Turns the asphalt into a rain-soaked surface: a low-resolution mirror render
 * of the arena is blurred into the wet asphalt and stays sharp in the puddles.
 */
export class WetFloor {
  constructor(floor, wetnessMap) {
    this.floor = floor;
    floor.layers.set(GROUND_LAYER);
    this.scale = 0;
    this.camera = new THREE.PerspectiveCamera();
    this.camera.layers.set(0);
    this.target = new THREE.WebGLRenderTarget(16, 16, {
      type: THREE.HalfFloatType, generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter
    });
    this.uniforms = {
      uMirror: { value: this.target.texture },
      uMirrorMatrix: { value: new THREE.Matrix4() },
      uWet: { value: wetnessMap },
      uTime: { value: 0 },
      uMirrorOn: { value: 0 },
      uRain: { value: 1 },
      uHalf: { value: floor.geometry.parameters.width / 2 }
    };
    this.look = new THREE.Vector3();
    this.dir = new THREE.Vector3();
    this.size = new THREE.Vector2();
    this._patch(floor.material);
  }

  _patch(material) {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          uniform mat4 uMirrorMatrix;
          varying vec4 vMirror;
          varying vec2 vFloor;`)
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec4 nqWorld = modelMatrix * vec4(transformed, 1.0);
          vMirror = uMirrorMatrix * nqWorld;
          vFloor = nqWorld.xz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform sampler2D uMirror;
          uniform sampler2D uWet;
          uniform float uTime;
          uniform float uMirrorOn;
          uniform float uRain;
          uniform float uHalf;
          varying vec4 vMirror;
          varying vec2 vFloor;
          float fHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
          float fNoise(vec2 p) {
            vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(fHash(i), fHash(i + vec2(1,0)), f.x), mix(fHash(i + vec2(0,1)), fHash(i + vec2(1,1)), f.x), f.y);
          }
          vec2 fRipple(vec2 p, float t) {
            vec2 n = vec2(0.0);
            for (int i = 0; i < 2; i++) {
              vec2 q = p * (1.15 + float(i) * 0.7) + float(i) * 17.3;
              vec2 c = floor(q);
              float h = fHash(c + float(i) * 7.1);
              float ph = fract(t * (0.75 + h * 0.5) + h * 9.0);
              vec2 d = fract(q) - 0.5 - (vec2(fHash(c + 3.1), fHash(c + 8.7)) - 0.5) * 0.4;
              float r = length(d);
              n += d / (r + 0.001) * sin((r - ph * 0.42) * 55.0) * smoothstep(0.08, 0.0, abs(r - ph * 0.42)) * (1.0 - ph);
            }
            return n;
          }`)
        .replace('#include <map_fragment>', `#include <map_fragment>
          float fGrain = fNoise(vFloor * 26.0) * 0.6 + fNoise(vFloor * 61.0) * 0.4;
          float fPatch = fNoise(vFloor * 0.42 + 9.0) * 0.6 + fNoise(vFloor * 1.7) * 0.4;
          float fWetRaw = texture2D(uWet, vMapUv).r;
          float fPuddle = smoothstep(0.50, 0.66, fWetRaw * 0.62 + (fPatch - 0.42) * 0.95 + (fNoise(vFloor * 4.3) - 0.5) * 0.16);
          diffuseColor.rgb *= mix(0.62 + 0.76 * fGrain, 0.6, fPuddle) * (0.55 + 0.4 * fPatch);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(clamp(roughnessFactor * (0.72 + 0.4 * fGrain), 0.05, 1.0), 0.08, fPuddle);`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          vec2 fRip = fRipple(vFloor, uTime) * uRain;
          normal = normalize(normal + (viewMatrix * vec4(fRip.x, 0.0, fRip.y, 0.0)).xyz * 0.32 * fPuddle);`)
        .replace('#include <opaque_fragment>', `
          if (uMirrorOn > 0.5) {
            vec2 mUv = vMirror.xy / vMirror.w;
            vec2 wob = fRip * 0.012 * fPuddle + (vec2(fGrain, fPatch) - 0.5) * 0.022 * (1.0 - fPuddle);
            float lod = mix(4.2, 0.6, fPuddle);
            // Rough wet asphalt smears highlights towards the viewer.
            vec3 mirror = textureLod(uMirror, mUv + wob, lod).rgb * 0.4;
            mirror += textureLod(uMirror, mUv + wob + vec2(0.0, 0.022) * (1.0 - fPuddle * 0.9), lod).rgb * 0.33;
            mirror += textureLod(uMirror, mUv + wob + vec2(0.0, 0.055) * (1.0 - fPuddle * 0.9), lod + 0.6).rgb * 0.27;
            vec2 edge = smoothstep(vec2(0.0), vec2(0.05), mUv) * smoothstep(vec2(0.0), vec2(0.05), 1.0 - mUv);
            // Overcast sky glow: without it, water reflecting empty sky reads as a hole.
            float cloud = fNoise(vFloor * 0.16 + vec2(uTime * 0.03, 4.0));
            mirror += vec3(0.020, 0.036, 0.058) * (0.4 + cloud);
            mirror = min(mirror, vec3(6.0)) * mix(0.35, 1.0, edge.x * edge.y);
            float amount = mix(0.42 + 0.25 * fPatch, 0.95, fPuddle);
            outgoingLight = outgoingLight * (1.0 - fPuddle * 0.3) + mirror * amount;
          }
          #include <opaque_fragment>`);
    };
    material.customProgramCacheKey = () => 'nq-wet-floor';
    material.needsUpdate = true;
  }

  setQuality(scale) {
    this.scale = scale;
    this.uniforms.uMirrorOn.value = scale > 0 ? 1 : 0;
  }

  render(renderer, scene, source) {
    if (this.scale <= 0) return;
    renderer.getDrawingBufferSize(this.size);
    const w = Math.max(16, Math.floor(this.size.x * this.scale));
    const h = Math.max(16, Math.floor(this.size.y * this.scale));
    if (this.target.width !== w || this.target.height !== h) this.target.setSize(w, h);

    // Mirror the camera through y = 0.
    const cam = this.camera;
    source.getWorldDirection(this.dir);
    this.look.copy(source.position).add(this.dir);
    cam.position.set(source.position.x, -source.position.y, source.position.z);
    cam.up.set(0, -1, 0);
    cam.lookAt(this.look.x, -this.look.y, this.look.z);
    cam.near = source.near;
    cam.far = source.far;
    cam.projectionMatrix.copy(source.projectionMatrix);
    cam.projectionMatrixInverse.copy(source.projectionMatrixInverse);
    cam.updateMatrixWorld();
    this.uniforms.uMirrorMatrix.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1)
      .multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);

    const previous = renderer.getRenderTarget();
    const shadowUpdate = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false; // reuse the main pass's shadow maps
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, cam);
    renderer.setRenderTarget(previous);
    renderer.shadowMap.autoUpdate = shadowUpdate;
  }

  update(dt) {
    this.uniforms.uTime.value += dt;
  }

  dispose() {
    this.target.dispose();
  }
}
