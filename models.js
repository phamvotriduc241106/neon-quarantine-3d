import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneRig } from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createShadingUniforms, shadeCharacter } from './character-shading.js';

// Rim colour, rim strength, and how far to lift the painted texture out of the dark.
const RIM = {
  operator: [0x3fdcff, .62, 2.3], shambler: [0x4dffa0, .26, 1.25], runner: [0xff3f73, .42, 1.45], brute: [0xffb52e, .3, 1.35],
  spitter: [0x9dff2e, .34, 1.4], exploder: [0xff7a22, .45, 1.4], phantom: [0xa866ff, .62, 1.6], boss: [0xff3953, .45, 1.5]
};

const assets = new Map();
const atlasTextures = new Map();

/**
 * The operator is authored as ~80 separate armour pieces. They share one rig, so
 * pieces with the same material collapse into a single skinned draw call.
 */
function mergeSkinnedParts(root, keepName) {
  root.updateMatrixWorld(true);
  const keep = root.getObjectByName(keepName);
  const groups = new Map();
  root.traverse((node) => {
    if (!node.isSkinnedMesh) return;
    for (let p = node; p; p = p.parent) if (p === keep) return;
    const signature = Object.entries(node.geometry.attributes)
      .map(([name, a]) => `${name}:${a.itemSize}:${a.array.constructor.name}:${a.normalized}`).sort().join('|');
    const key = `${node.material.uuid}|${signature}|${Boolean(node.geometry.index)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(node);
  });
  for (const parts of groups.values()) {
    if (parts.length < 2) continue;
    const geometry = mergeGeometries(parts.map((part) => part.geometry), false);
    if (!geometry) continue;
    const [first] = parts;
    const merged = new THREE.SkinnedMesh(geometry, first.material);
    merged.name = `${first.name}_merged${parts.length}`;
    merged.castShadow = true;
    merged.receiveShadow = true;
    merged.frustumCulled = false;
    first.parent.add(merged);
    merged.bind(first.skeleton, first.bindMatrix);
    for (const part of parts) {
      part.removeFromParent();
      part.geometry.dispose();
    }
  }
}

export async function loadModels() {
  const loader = new GLTFLoader();
  const names = [
    'operator', 'shambler', 'runner', 'brute', 'spitter', 'exploder', 'phantom', 'boss',
    'sword', 'smg', 'sniper', 'shotgun', 'crate', 'wall', 'gate', 'lamp', 'vent',
    'barrier', 'barrel', 'column', 'conduit', 'cables', 'sign', 'fence', 'skyline'
  ];
  const load = async (name) => {
    const relPath = name === 'operator'
      ? './assets/characters/operator_soldier.glb'
      : `./assets/models/${name}.glb`;
    const gltf = await loader.loadAsync(new URL(relPath, import.meta.url).href);
    gltf.scene.traverse((node) => {
      if (!node.isMesh) return;
      node.castShadow = true;
      node.receiveShadow = true;
      for (const key of ['map', 'roughnessMap', 'metalnessMap', 'normalMap']) {
        const texture = node.material[key];
        if (!texture) continue;
        if (name === 'operator') {
          texture.anisotropy = 4;
          continue;
        }
        if (!texture.name) continue;
        if (!atlasTextures.has(texture.name)) {
          texture.anisotropy = 4;
          atlasTextures.set(texture.name, texture);
        } else {
          node.material[key] = atlasTextures.get(texture.name);
        }
      }
    });
    if (name === 'operator') mergeSkinnedParts(gltf.scene, 'Operator_Rifle');
    return [name, gltf];
  };
  for (let index = 0; index < names.length; index += 5) {
    const entries = await Promise.all(names.slice(index, index + 5).map(load));
    for (const [name, gltf] of entries) assets.set(name, gltf);
  }
}

export function model(name) {
  return assets.get(name).scene.clone(true);
}

export function instanceModel(name, placements, parent, castShadow = true) {
  const template = assets.get(name).scene;
  template.updateMatrixWorld(true);
  const transform = new THREE.Object3D();
  const matrix = new THREE.Matrix4();
  template.traverse((node) => {
    if (!node.isMesh) return;
    const batch = new THREE.InstancedMesh(node.geometry, node.material, placements.length);
    batch.name = `${name} × ${placements.length}`;
    batch.castShadow = castShadow;
    batch.receiveShadow = true;
    placements.forEach(([x, y, z, yaw = 0], i) => {
      transform.position.set(x, y, z);
      transform.rotation.set(0, yaw, 0);
      transform.updateMatrix();
      matrix.multiplyMatrices(transform.matrix, node.matrixWorld);
      batch.setMatrixAt(i, matrix);
    });
    batch.computeBoundingSphere();
    parent.add(batch);
  });
}

export function createActor(name) {
  const asset = assets.get(name);
  const root = cloneRig(asset.scene);
  root.rotation.order = 'YXZ'; // tilt about the body's own axis, whichever way it faces
  const mixer = new THREE.AnimationMixer(root);
  const clips = new Map(asset.animations.map((clip) => [clip.name, clip]));
  const chest = root.getObjectByName('Chest') || root.getObjectByName('chest');
  const hand = root.getObjectByName('Hand_R') || root.getObjectByName('hand.R') || root.getObjectByName('handR');
  const flashMats = [];
  let bossCoreMat = null;
  let pulseMaterial;
  let pulseBase = 0;
  const shading = createShadingUniforms(...RIM[name], name === 'operator' ? 0 : 1);
  if (name !== 'operator') {
    root.traverse((node) => {
      if (!node.isMesh) return;
      node.receiveShadow = false;
      if (node.material.name.includes('weathered')) {
        node.material = shadeCharacter(node.material.clone(), shading);
        flashMats.push({ mat: node.material, baseEmissive: 0, baseEmissiveIntensity: 0 });
      } else if ((name === 'boss' && node.material.name === 'hazard') ||
        (name === 'spitter' && node.material.name === 'toxin') ||
        (name === 'exploder' && node.material.name === 'unstable')) {
        node.material = shadeCharacter(node.material.clone(), shading);
        pulseMaterial = node.material;
        pulseBase = pulseMaterial.emissiveIntensity;
        if (name === 'boss') bossCoreMat = pulseMaterial;
      } else {
        node.material = shadeCharacter(node.material.clone(), shading);
      }
    });
  } else {
    const shaded = new Map();
    root.traverse((node) => {
      if (!node.isMesh) return;
      if (!shaded.has(node.material)) shaded.set(node.material, shadeCharacter(node.material.clone(), shading));
      node.material = shaded.get(node.material);
    });
  }

  let action = null;
  let mode = null;
  let transient = 0;
  const impactEuler = new THREE.Euler();
  const impactQuaternion = new THREE.Quaternion();
  let tilted = false;

  function play(label, phase = 0, once = false) {
    if (label === mode || !clips.has(label)) return;
    const previous = action;
    action = mixer.clipAction(clips.get(label));
    action.reset().setEffectiveTimeScale(1).setEffectiveWeight(1);
    action.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    action.clampWhenFinished = once;
    action.time = once ? 0 : phase * action.getClip().duration;
    action.play();
    if (previous && previous !== action) {
      previous.fadeOut(.08);
      action.fadeIn(.08);
    }
    mode = label;
  }

  return {
    root, hand, flashMats, bossCoreMat, shading,
    pulse(factor) {
      if (pulseMaterial) pulseMaterial.emissiveIntensity = pulseBase * factor;
    },
    update(dt, label, phase = 0, speed = 1) {
      if (transient <= 0) play(label, phase, label === 'Death' || label === 'Anticipate');
      transient -= dt;
      if (action && transient <= 0 && mode !== 'Death') action.setEffectiveTimeScale(speed);
      mixer.update(dt);
    },
    playOnce(label, time = 0) {
      if (label === mode) action.reset().play();
      else play(label, 0, true);
      if (!action) return;
      transient = time || action.getClip().duration;
      action.setEffectiveTimeScale(action.getClip().duration / transient);
    },
    setImpact(x, z) {
      // The mixer writes the authored chest pose before any cosmetic offset.
      if (tilted) chest.quaternion.multiply(impactQuaternion.invert());
      tilted = x !== 0 || z !== 0;
      if (tilted) chest.quaternion.multiply(impactQuaternion.setFromEuler(impactEuler.set(x, 0, z)));
    },
    updateHitPose(dt, label, phase, speed, x, z) {
      this.setImpact(0, 0);
      this.update(dt, label, phase, speed);
      this.setImpact(x, z);
    },
    reset() {
      this.setImpact(0, 0);
      mixer.stopAllAction();
      this.pulse(1);
      shading.uDissolve.value = 0;
      mode = null;
      action = null;
      transient = 0;
    }
  };
}

export function disposeModels(collect) {
  for (const gltf of assets.values()) gltf.scene.traverse(collect);
  assets.clear();
  atlasTextures.clear();
}
