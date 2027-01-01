import * as THREE from 'three';

/** Render layer for anything lying on the floor. The reflection pass skips it. */
export const GROUND_LAYER = 1;

const KINDS = { telegraph: 0, spawn: 1, aura: 2, wave: 3, lane: 4 };

const ringShader = {
  vertexShader: /* glsl */ `
    varying vec2 vP;
    void main() {
      vP = position.xy;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 uColor;
    uniform float uProgress;
    uniform float uKind;
    uniform float uTime;
    uniform float uOpacity;
    varying vec2 vP;
    float band(float r, float at, float w) { return smoothstep(w, 0.0, abs(r - at)); }
    void main() {
      if (uKind > 3.5) {
        // Charge lane: chevrons race towards the far end as the wind-up completes.
        float v = vP.y * 0.5 + 0.5;
        float chev = step(0.55, fract(v * 5.0 - abs(vP.x) * 0.5 - uTime * 2.4));
        float side = smoothstep(0.80, 0.98, abs(vP.x));
        float lane = 0.10 + chev * 0.30 + side * 1.1 + step(v, uProgress) * 0.22;
        gl_FragColor = vec4(uColor * lane * uOpacity * 1.6 * smoothstep(1.0, 0.85, v), 0.0);
        return;
      }
      float r = length(vP);
      if (r > 1.0) discard;
      float ang = atan(vP.y, vP.x);
      float glow = 0.0;
      if (uKind < 0.5) {
        // Danger zone: the fill reaches the border at the moment of impact.
        float fill = step(r, uProgress) * (0.10 + 0.22 * r);
        float sweep = band(r, uProgress, 0.05) * 0.9;
        float hatch = step(0.5, fract((vP.x + vP.y) * 5.0 - uTime * 0.6)) * 0.07;
        glow = fill + sweep + hatch + band(r, 0.965, 0.035) * 1.5;
      } else if (uKind < 1.5) {
        // Breach: counter-rotating broken arcs around a boiling core.
        float a1 = step(0.35, fract(ang * 0.95493 + uTime * 0.7));
        float a2 = step(0.5, fract(ang * 1.59155 - uTime * 1.1));
        float core = pow(max(0.0, 1.0 - r * 1.25), 2.0) * uProgress;
        glow = band(r, 0.93, 0.05) * a1 + band(r, 0.70, 0.04) * a2 * 0.8 + core * 1.6
          + band(r, fract(uTime * 0.9) * 0.9, 0.05) * 0.35;
      } else if (uKind < 2.5) {
        float dash = 0.55 + 0.45 * step(0.4, fract(ang * 1.90986 + uTime * 0.35));
        glow = band(r, 0.93, 0.06) * dash + smoothstep(0.55, 1.0, r) * 0.12;
      } else {
        float body = smoothstep(0.62, 0.97, r) * smoothstep(1.0, 0.965, r);
        glow = body * 1.5 + band(r, 0.965, 0.03) * 1.6;
      }
      gl_FragColor = vec4(uColor * glow * uOpacity * 1.9, 0.0);
    }`
};

/** Pool of glowing floor markers. Scale a marker by its world radius. */
export class GroundMarkers {
  constructor(scene) {
    this.scene = scene;
    this.free = [];
    this.live = new Set();
    this.time = { value: 0 };
    this.geometry = new THREE.PlaneGeometry(2, 2);
  }

  acquire(kind, color, x, z, radius = 1) {
    let mesh = this.free.pop();
    if (!mesh) {
      mesh = new THREE.Mesh(this.geometry, new THREE.ShaderMaterial({
        ...ringShader,
        uniforms: {
          uColor: { value: new THREE.Color() }, uProgress: { value: 0 }, uKind: { value: 0 },
          uOpacity: { value: 1 }, uTime: this.time
        },
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor
      }));
      mesh.rotation.x = -Math.PI / 2;
      mesh.layers.set(GROUND_LAYER);
      mesh.renderOrder = 4;
    }
    const u = mesh.material.uniforms;
    u.uKind.value = KINDS[kind];
    u.uColor.value.setHex(color);
    u.uProgress.value = 0;
    u.uOpacity.value = 1;
    mesh.position.set(x, 0.06, z);
    mesh.scale.set(radius, radius, 1);
    mesh.visible = true;
    this.scene.add(mesh);
    this.live.add(mesh);
    return mesh;
  }

  release(mesh) {
    if (!mesh || !this.live.delete(mesh)) return;
    this.scene.remove(mesh);
    this.free.push(mesh);
  }

  clear() {
    for (const mesh of [...this.live]) this.release(mesh);
  }

  update(dt) {
    this.time.value += dt;
  }
}

function splatAtlas() {
  const cell = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = cell * 2;
  const ctx = canvas.getContext('2d');
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const blob = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); };
  for (let c = 0; c < 4; c++) {
    const ox = (c % 2) * cell + cell / 2;
    const oy = Math.floor(c / 2) * cell + cell / 2;
    if (c === 3) {
      // Scorch: soft char with radial streaks.
      const g = ctx.createRadialGradient(ox, oy, 4, ox, oy, 118);
      g.addColorStop(0, 'rgba(255,255,255,.95)');
      g.addColorStop(.45, 'rgba(255,255,255,.6)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      blob(ox, oy, 118);
      ctx.strokeStyle = 'rgba(255,255,255,.35)';
      for (let i = 0; i < 46; i++) {
        const a = rnd() * Math.PI * 2;
        const r0 = 30 + rnd() * 25, r1 = 70 + rnd() * 50;
        ctx.lineWidth = 1 + rnd() * 4;
        ctx.beginPath();
        ctx.moveTo(ox + Math.cos(a) * r0, oy + Math.sin(a) * r0);
        ctx.lineTo(ox + Math.cos(a) * r1, oy + Math.sin(a) * r1);
        ctx.stroke();
      }
      continue;
    }
    ctx.fillStyle = '#fff';
    for (let i = 0; i < 9; i++) blob(ox + (rnd() - .5) * 60, oy + (rnd() - .5) * 60, 14 + rnd() * 26);
    // Thrown droplets with tails pointing back at the impact.
    for (let i = 0; i < 26; i++) {
      const a = rnd() * Math.PI * 2;
      const d = 46 + rnd() * 66;
      const r = 1.5 + rnd() * 7 * (1 - d / 130);
      const x = ox + Math.cos(a) * d, y = oy + Math.sin(a) * d;
      blob(x, y, r + 1);
      ctx.lineWidth = r;
      ctx.strokeStyle = 'rgba(255,255,255,.85)';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(ox + Math.cos(a) * d * .55, oy + Math.sin(a) * d * .55);
      ctx.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  return texture;
}

/** Splats and scorch marks: one draw call, faded on the GPU. */
export class DecalField {
  constructor(scene, maxCapacity = 220) {
    this.max = maxCapacity;
    this.capacity = maxCapacity;
    this.cursor = 0;
    this.time = 0;
    this.expiry = new Float32Array(maxCapacity).fill(-1);
    this.color = new THREE.Color();
    const geometry = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    quad.rotateX(-Math.PI / 2);
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.attributes.position);
    geometry.setAttribute('uv', quad.attributes.uv);
    const attr = (name, size) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(maxCapacity * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, a);
      return a;
    };
    this.aPlace = attr('aPlace', 4);
    this.aTint = attr('aTint', 3);
    this.aAge = attr('aAge', 4);
    this.aAge.array.fill(-1000);
    this.uniforms = { uTime: { value: 0 }, uMap: { value: splatAtlas() } };
    this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec4 aPlace; // x, z, rotation, size
        attribute vec3 aTint;
        attribute vec4 aAge;   // birth, life, atlas cell, glow
        uniform float uTime;
        varying vec2 vUv; varying vec3 vTint; varying float vA; varying float vGlow;
        void main() {
          float age = uTime - aAge.x;
          if (age < 0.0 || age >= aAge.y) { gl_Position = vec4(2.0,2.0,2.0,1.0); return; }
          float c = cos(aPlace.z), s = sin(aPlace.z);
          float grow = 0.55 + 0.45 * smoothstep(0.0, 0.12, age);
          vec2 p = mat2(c, s, -s, c) * position.xz * aPlace.w * grow;
          vUv = (uv + vec2(mod(aAge.z, 2.0), 1.0 - floor(aAge.z / 2.0))) * 0.5;
          vTint = aTint;
          vA = smoothstep(0.0, 4.0, aAge.y - age);
          vGlow = aAge.w * exp(-age * 0.55);
          float lift = 0.018 + fract(aAge.x * 7.13) * 0.012;
          gl_Position = projectionMatrix * viewMatrix * vec4(aPlace.x + p.x, lift, aPlace.y + p.y, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        varying vec2 vUv; varying vec3 vTint; varying float vA; varying float vGlow;
        void main() {
          float a = texture2D(uMap, vUv).a * vA;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vTint * (0.10 + vGlow * 0.62 * (0.55 + 0.45 * a)) * a, a * 0.84);
        }`,
      transparent: true, depthWrite: false, blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.layers.set(GROUND_LAYER);
    scene.add(this.mesh);
  }

  setCapacity(capacity) {
    this.capacity = Math.min(this.max, capacity);
    this.mesh.geometry.instanceCount = this.capacity;
    this.cursor %= this.capacity;
  }

  get length() {
    let n = 0;
    for (let i = 0; i < this.capacity; i++) if (this.expiry[i] > this.time) n++;
    return n;
  }

  spawn(x, z, size, color, { scorch = false, glow = 1, life = 30 } = {}) {
    const i = this.cursor;
    this.cursor = (i + 1) % this.capacity;
    this.color.setHex(color);
    this.aPlace.setXYZW(i, x, z, Math.random() * Math.PI * 2, size);
    this.aTint.setXYZ(i, this.color.r, this.color.g, this.color.b);
    this.aAge.setXYZW(i, this.time, life, scorch ? 3 : Math.floor(Math.random() * 3), glow);
    this.expiry[i] = this.time + life;
    this.aPlace.needsUpdate = this.aTint.needsUpdate = this.aAge.needsUpdate = true;
  }

  update(dt) {
    this.time += dt;
    this.uniforms.uTime.value = this.time;
  }

  clear() {
    this.aAge.array.fill(-1000);
    this.expiry.fill(-1);
    this.aAge.needsUpdate = true;
  }
}
