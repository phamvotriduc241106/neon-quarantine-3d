import * as THREE from 'three';

export const PARTICLE_KIND = Object.freeze({ SPARK: 0, SMOKE: 1, GOO: 2, GLOW: 3 });

const vertexShader = /* glsl */ `
  attribute vec3 aPos;
  attribute vec3 aVel;
  attribute vec3 aCol;
  attribute vec4 aLife;   // birth, lifetime, size, kind
  attribute vec4 aMotion; // drag, gravity, growth, seed
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vCol;
  varying float vK;
  varying float vKind;
  varying float vSeed;

  void main() {
    float age = uTime - aLife.x;
    float k = age / aLife.y;
    vUv = position.xy * 2.0;
    vCol = aCol;
    vK = k;
    vKind = aLife.w;
    vSeed = aMotion.w;
    if (age < 0.0 || k < 0.0 || k >= 1.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    float drag = max(aMotion.x, 0.001);
    float decay = exp(-drag * age);
    vec3 p = aPos + aVel * (1.0 - decay) / drag;
    p.y -= 0.5 * aMotion.y * age * age;
    vec3 v = aVel * decay;
    v.y -= aMotion.y * age;
    if (p.y < 0.05) {
      p.y = 0.05;
      v = vec3(v.x, 0.0, v.z) * 0.25;
    }
    vec4 mv = viewMatrix * vec4(p, 1.0);
    vec2 corner = position.xy;
    float size = aLife.z;
    if (aLife.w < 0.5 || (aLife.w > 1.5 && aLife.w < 2.5)) {
      // Streaks: stretch along the on-screen velocity.
      vec2 dir = (viewMatrix * vec4(v, 0.0)).xy;
      float speed = length(dir);
      vec2 along = speed > 0.01 ? dir / speed : vec2(0.0, 1.0);
      vec2 across = vec2(-along.y, along.x);
      bool goo = aLife.w > 1.5;
      float reach = goo ? size * (1.0 + min(speed, 12.0) * 0.07) : size + speed * 0.055;
      float thick = goo ? size : size * 0.42;
      float shrink = 1.0 - k * k;
      mv.xy += (along * corner.y * reach + across * corner.x * thick) * shrink;
    } else {
      float s = size * (1.0 + aMotion.z * k);
      float a = aMotion.w * 6.2831 + k * (aMotion.w - 0.5) * 1.6;
      mv.xy += mat2(cos(a), sin(a), -sin(a), cos(a)) * corner * s;
    }
    gl_Position = projectionMatrix * mv;
    if ((aLife.w > 0.5 && aLife.w < 1.5) || aLife.w > 2.5) {
      // Soft sprites test depth nearer the camera, so the floor never slices them.
      vec4 near = projectionMatrix * (mv + vec4(0.0, 0.0, size * (1.0 + aMotion.z) * 0.6, 0.0));
      gl_Position.z = near.z / near.w * gl_Position.w;
    }
  }
`;

const fragmentShader = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vCol;
  varying float vK;
  varying float vKind;
  varying float vSeed;
  void main() {
    float r = length(vUv);
    float fade = 1.0 - vK;
    // Premultiplied output: alpha 0 adds light, alpha 1 covers what is behind.
    if (vKind < 0.5) {
      float body = smoothstep(1.0, 0.0, abs(vUv.x)) * smoothstep(1.0, 0.15, abs(vUv.y));
      gl_FragColor = vec4(mix(vCol, vec3(1.0), body * 0.35) * body * fade * 4.2, 0.0);
    } else if (vKind < 1.5) {
      if (r > 1.0) discard;
      float wob = sin(vUv.x * 4.0 + vSeed * 40.0) * sin(vUv.y * 5.0 - vSeed * 23.0) * 0.18;
      float a = smoothstep(1.0, 0.0, r + wob) * smoothstep(0.0, 0.12, vK) * fade * 0.34;
      float hot = pow(max(0.0, 1.0 - vK * 3.2), 2.0);
      gl_FragColor = vec4(vCol * a + vec3(1.0, 0.42, 0.12) * hot * a * 3.0, a);
    } else if (vKind < 2.5) {
      if (r > 1.0) discard;
      float a = smoothstep(1.0, 0.72, r) * smoothstep(0.0, 0.25, fade);
      float shine = smoothstep(0.45, 0.0, length(vUv - vec2(-0.28, 0.32)));
      gl_FragColor = vec4((vCol * (0.55 + 0.9 * fade) + shine * 0.5) * a, a);
    } else {
      float a = exp(-r * r * 4.0) * fade * fade * step(r, 1.0);
      gl_FragColor = vec4(vCol * a * 2.6, 0.0);
    }
  }
`;

/**
 * Ring-buffered particles simulated entirely on the GPU. Spawning writes one
 * instance; nothing is touched per frame, so thousands cost a single draw call.
 */
export class GpuParticles {
  constructor(scene, maxCapacity = 6144) {
    this.max = maxCapacity;
    this.capacity = maxCapacity;
    this.cursor = 0;
    this.time = 0;
    this.expiry = new Float32Array(maxCapacity).fill(-1);
    this.color = new THREE.Color();
    this.dirtyFrom = Infinity;
    this.dirtyTo = -1;

    const geometry = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.attributes.position);
    const attr = (name, size) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(maxCapacity * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, a);
      return a;
    };
    this.attributes = [attr('aPos', 3), attr('aVel', 3), attr('aCol', 3), attr('aLife', 4), attr('aMotion', 4)];
    [this.aPos, this.aVel, this.aCol, this.aLife, this.aMotion] = this.attributes;
    this.aLife.array.fill(-1000);
    geometry.instanceCount = maxCapacity;

    this.uniforms = { uTime: { value: 0 } };
    const material = new THREE.ShaderMaterial({
      vertexShader, fragmentShader, uniforms: this.uniforms,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    scene.add(this.mesh);
  }

  setCapacity(capacity) {
    this.capacity = Math.min(this.max, capacity);
    this.mesh.geometry.instanceCount = this.capacity;
    this.cursor %= this.capacity;
  }

  /** Live particle count. Scans the pool, so call it for diagnostics only. */
  get length() {
    let n = 0;
    for (let i = 0; i < this.capacity; i++) if (this.expiry[i] > this.time) n++;
    return n;
  }

  emit(kind, x, y, z, vx, vy, vz, color, size, life, drag = 1.5, gravity = 14, growth = 0) {
    const i = this.cursor;
    this.cursor = (i + 1) % this.capacity;
    this.aPos.setXYZ(i, x, y, z);
    this.aVel.setXYZ(i, vx, vy, vz);
    this.color.setHex(color);
    this.aCol.setXYZ(i, this.color.r, this.color.g, this.color.b);
    this.aLife.setXYZW(i, this.time, life, size, kind);
    this.aMotion.setXYZW(i, drag, gravity, growth, Math.random());
    this.expiry[i] = this.time + life;
    this.dirtyFrom = Math.min(this.dirtyFrom, i);
    this.dirtyTo = Math.max(this.dirtyTo, i);
  }

  update(dt) {
    this.time += dt;
    this.uniforms.uTime.value = this.time;
    if (this.dirtyTo < 0) return;
    const start = this.dirtyFrom;
    const count = this.dirtyTo - start + 1;
    for (const a of this.attributes) {
      a.clearUpdateRanges();
      a.addUpdateRange(start * a.itemSize, count * a.itemSize);
      a.needsUpdate = true;
    }
    this.dirtyFrom = Infinity;
    this.dirtyTo = -1;
  }

  clear() {
    this.aLife.array.fill(-1000);
    this.expiry.fill(-1);
    this.dirtyFrom = 0;
    this.dirtyTo = this.max - 1;
    this.update(0);
  }
}

/**
 * Small physical props (spent casings, body chunks) that bounce, settle and
 * then sink out of view. One instanced draw call per field.
 */
export class DebrisField {
  constructor(scene, geometry, material, capacity) {
    this.capacity = capacity;
    this.items = [];
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color(0xffffff));
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.castShadow = false;
    scene.add(this.mesh);
    this.dummy = new THREE.Object3D();
    this.color = new THREE.Color();
  }

  spawn(x, y, z, vx, vy, vz, color, scale, life) {
    if (this.items.length >= this.capacity) this.items.shift();
    this.items.push({
      x, y, z, vx, vy, vz, color, scale, life,
      rx: Math.random() * 6, ry: Math.random() * 6, rz: Math.random() * 6,
      spin: 8 + Math.random() * 14
    });
  }

  update(dt) {
    let write = 0;
    for (const item of this.items) {
      item.life -= dt;
      if (item.life <= 0) continue;
      const rest = 0.045 * Math.max(1, item.scale);
      if (item.y > rest || item.vy > 0) {
        item.vy -= 20 * dt;
        item.x += item.vx * dt;
        item.y += item.vy * dt;
        item.z += item.vz * dt;
        item.rx += item.spin * dt;
        item.rz += item.spin * 0.7 * dt;
        if (item.y <= rest) {
          item.y = rest;
          item.vy = item.vy < -1.6 ? -item.vy * 0.36 : 0;
          item.vx *= 0.55;
          item.vz *= 0.55;
          item.spin *= 0.5;
        }
      }
      this.items[write] = item;
      this.dummy.position.set(item.x, item.y - Math.max(0, 0.4 - item.life) * 0.4, item.z);
      this.dummy.rotation.set(item.rx, item.ry, item.rz);
      this.dummy.scale.setScalar(item.scale);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(write, this.dummy.matrix);
      this.mesh.setColorAt(write, this.color.setHex(item.color));
      write++;
    }
    this.items.length = write;
    this.mesh.count = write;
    if (write) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor.needsUpdate = true;
    }
  }

  clear() {
    this.items.length = 0;
    this.mesh.count = 0;
  }
}
