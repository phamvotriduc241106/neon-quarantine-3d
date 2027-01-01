import * as THREE from 'three';
import { GROUND_LAYER } from './ground-fx.js';

const BOX = 46;
const HEIGHT = 22;

/** GPU rain that wraps around the camera's focus, so it never runs out. */
export class Rain {
  constructor(scene, maxDrops = 2600) {
    this.max = maxDrops;
    const geometry = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.attributes.position);
    const seeds = new Float32Array(maxDrops * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    this.uniforms = {
      uTime: { value: 0 }, uFocus: { value: new THREE.Vector3() },
      uTint: { value: new THREE.Color(0x9fc8e8) }, uOpacity: { value: 0.4 }
    };
    this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec4 aSeed;
        uniform float uTime; uniform vec3 uFocus;
        varying float vV; varying float vA;
        void main() {
          float speed = 24.0 + aSeed.w * 10.0;
          vec3 p;
          p.x = mod(aSeed.x * ${BOX.toFixed(1)} - uFocus.x - uTime * 2.4, ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)} + uFocus.x;
          p.z = mod(aSeed.y * ${BOX.toFixed(1)} - uFocus.z, ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)} + uFocus.z;
          p.y = mod(aSeed.z * ${HEIGHT.toFixed(1)} - uTime * speed, ${HEIGHT.toFixed(1)});
          vec3 fall = normalize(vec3(-2.4, -speed, 0.0));
          vec4 a = viewMatrix * vec4(p, 1.0);
          vec4 b = viewMatrix * vec4(p - fall * (0.55 + aSeed.w * 0.5), 1.0);
          vec2 dir = normalize(b.xy - a.xy + 1e-5);
          vec4 mv = mix(a, b, position.y + 0.5);
          mv.xy += vec2(-dir.y, dir.x) * position.x * 0.034;
          vV = position.y + 0.5;
          // Drops right in front of the lens would read as scratches.
          vA = smoothstep(3.0, 9.0, -mv.z) * (0.45 + 0.55 * aSeed.w);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uTint; uniform float uOpacity;
        varying float vV; varying float vA;
        void main() { gl_FragColor = vec4(uTint * vA * (1.0 - vV) * uOpacity, 0.0); }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 30;
    this.mesh.layers.set(GROUND_LAYER); // keep it out of the mirror pass
    scene.add(this.mesh);
  }

  setDensity(fraction) {
    this.mesh.geometry.instanceCount = Math.round(this.max * fraction);
    this.mesh.visible = fraction > 0;
  }

  update(dt, focusX, focusZ) {
    this.uniforms.uTime.value += dt;
    this.uniforms.uFocus.value.set(focusX, 0, focusZ);
  }
}

/**
 * Soft light shaft under a lamp, or ahead of the player's torch.
 * Points along -Y from its origin.
 */
export function createLightShaft(color, radius, length, strength = 0.16) {
  const geometry = new THREE.ConeGeometry(radius, length, 28, 1, true);
  geometry.translate(0, -length / 2, 0);
  const material = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uStrength: { value: strength }, uLength: { value: length } },
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV; varying float vD;
      uniform float uLength;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalMatrix * normal; vV = -mv.xyz; vD = -position.y / uLength;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uStrength;
      varying vec3 vN; varying vec3 vV; varying float vD;
      void main() {
        float f = pow(abs(dot(normalize(vN), normalize(vV))), 1.7);
        gl_FragColor = vec4(uColor * f * pow(1.0 - vD, 1.6) * uStrength, 0.0);
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 10;
  return mesh;
}
