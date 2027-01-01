import * as THREE from 'three';
import { createActor, model } from './models.js';
import { COLORS } from './palette.js';

let cachedFlashTextures = null;
function getMuzzleFlashTextures() {
  if (cachedFlashTextures) return cachedFlashTextures;

  // 1. Directional flame lance texture (hot white crown -> golden jagged petals -> smooth fade)
  const lc = document.createElement('canvas');
  lc.width = 256;
  lc.height = 128;
  const lctx = lc.getContext('2d');
  lctx.clearRect(0, 0, 256, 128);
  const grad = lctx.createRadialGradient(28, 64, 4, 98, 64, 148);
  grad.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  grad.addColorStop(0.22, 'rgba(255,244,200,0.92)');
  grad.addColorStop(0.55, 'rgba(255,180,68,0.52)');
  grad.addColorStop(1.0, 'rgba(255,110,20,0.0)');
  lctx.fillStyle = grad;
  // Tapered multi-petal burst pointing right (+X -> mapped along +Z barrel)
  lctx.beginPath();
  lctx.moveTo(0, 64);
  lctx.lineTo(28, 30);
  lctx.lineTo(80, 44);
  lctx.lineTo(145, 22);
  lctx.lineTo(175, 48);
  lctx.lineTo(252, 64);
  lctx.lineTo(175, 80);
  lctx.lineTo(145, 106);
  lctx.lineTo(80, 84);
  lctx.lineTo(28, 98);
  lctx.closePath();
  lctx.fill();
  // Incandescent inner lance core
  const cGrad = lctx.createRadialGradient(24, 64, 2, 70, 64, 92);
  cGrad.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  cGrad.addColorStop(0.45, 'rgba(255,250,232,0.88)');
  cGrad.addColorStop(1.0, 'rgba(255,220,140,0.0)');
  lctx.fillStyle = cGrad;
  lctx.beginPath();
  lctx.ellipse(66, 64, 72, 22, 0, 0, Math.PI * 2);
  lctx.fill();

  const lanceTex = new THREE.CanvasTexture(lc);
  lanceTex.colorSpace = THREE.SRGBColorSpace;

  // 2. Soft radial muzzle-crown star core disc
  const cc = document.createElement('canvas');
  cc.width = 128;
  cc.height = 128;
  const cctx = cc.getContext('2d');
  cctx.clearRect(0, 0, 128, 128);
  const rGrad = cctx.createRadialGradient(64, 64, 2, 64, 64, 60);
  rGrad.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  rGrad.addColorStop(0.28, 'rgba(255,244,210,0.82)');
  rGrad.addColorStop(0.65, 'rgba(255,180,85,0.22)');
  rGrad.addColorStop(1.0, 'rgba(255,140,40,0.0)');
  cctx.fillStyle = rGrad;
  cctx.fillRect(0, 0, 128, 128);
  // Subtle crisp 4-point crown spike
  cctx.fillStyle = 'rgba(255,255,255,0.88)';
  for (const ang of [0, Math.PI / 2]) {
    cctx.save();
    cctx.translate(64, 64);
    cctx.rotate(ang);
    cctx.beginPath();
    cctx.moveTo(-58, 0);
    cctx.quadraticCurveTo(0, -8, 58, 0);
    cctx.quadraticCurveTo(0, 8, -58, 0);
    cctx.fill();
    cctx.restore();
  }
  const coreTex = new THREE.CanvasTexture(cc);
  coreTex.colorSpace = THREE.SRGBColorSpace;

  cachedFlashTextures = { lanceTex, coreTex };
  return cachedFlashTextures;
}

const MUZZLE_PROFILES = {
  smg: {
    lanceColor: 0xffc65c, coreColor: 0xffffff, lightColor: 0xffc86b,
    length: 0.72, width: 0.44, ventWidth: 0.56, coreSize: 0.36,
    duration: 0.055, lightPeak: 18, lightDist: 6.5
  },
  sniper: {
    lanceColor: 0x35e6ff, coreColor: 0xf0ffff, lightColor: 0x62f0ff,
    length: 1.55, width: 0.52, ventWidth: 0.88, coreSize: 0.52,
    duration: 0.095, lightPeak: 30, lightDist: 8.5
  },
  shotgun: {
    lanceColor: 0xff7b29, coreColor: 0xfff5d6, lightColor: 0xff9238,
    length: 1.25, width: 0.92, ventWidth: 0.98, coreSize: 0.64,
    duration: 0.09, lightPeak: 34, lightDist: 9.5
  }
};

function createMuzzleFlashRig() {
  const { lanceTex, coreTex } = getMuzzleFlashTextures();
  const group = new THREE.Group();
  group.name = 'MuzzleFlashRig';
  group.visible = false;

  const lanceMat = new THREE.MeshBasicMaterial({
    map: lanceTex, color: 0xffc65c, transparent: true, opacity: 1,
    side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending
  });
  const coreMat = new THREE.MeshBasicMaterial({
    map: coreTex, color: 0xffffff, transparent: true, opacity: 1,
    side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending
  });

  // Forward directional flame lance: 3 crossed planes around +Z barrel axis
  const lanceGeo = new THREE.PlaneGeometry(1, 1);
  lanceGeo.rotateY(-Math.PI / 2); // local +X of texture -> +Z barrel downrange
  lanceGeo.translate(0, 0, 0.48); // anchor crown at origin z=0
  const lances = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const p = new THREE.Mesh(lanceGeo, lanceMat);
    p.rotation.z = (i * Math.PI) / 3;
    lances.add(p);
  }

  // Twin side muzzle-brake vents blowing ±X (perpendicular to barrel, slight aft sweep)
  const ventGeo = new THREE.PlaneGeometry(1, 0.65);
  const vents = new THREE.Group();
  for (const s of [-1, 1]) {
    const vg = ventGeo.clone();
    vg.translate(0.46, 0, 0);
    const vMeshH = new THREE.Mesh(vg, lanceMat);
    vMeshH.rotation.y = s > 0 ? 0.14 : Math.PI - 0.14;
    const vMeshV = new THREE.Mesh(vg, lanceMat);
    vMeshV.rotation.x = Math.PI / 2;
    vMeshV.rotation.z = s > 0 ? -0.14 : Math.PI + 0.14;
    vents.add(vMeshH, vMeshV);
  }
  vents.position.z = 0.04;

  // Bright crown halo + 4-point star facing forward/up
  const coreGeo = new THREE.PlaneGeometry(1, 1);
  const coreA = new THREE.Mesh(coreGeo, coreMat);
  coreA.position.z = 0.03;
  const coreB = new THREE.Mesh(coreGeo, coreMat);
  coreB.rotation.x = Math.PI / 2;
  coreB.position.z = 0.04;

  group.add(lances, vents, coreA, coreB);
  group.userData = { lanceMat, coreMat, lances, vents, coreA, coreB };
  return group;
}

export function makeOperative() {
  const actor = createActor('operator');
  const { root, hand } = actor;
  const builtinRifle = root.getObjectByName('Operator_Rifle');
  // Apply Aim frame 0 once before reading hand/muzzle rest world transforms.
  actor.update(0, 'Aim', 0, 1);
  root.updateMatrixWorld(true);

  const anchor = new THREE.Group();
  anchor.name = 'WeaponGrip';
  anchor.quaternion.copy(hand.getWorldQuaternion(new THREE.Quaternion()).invert());
  hand.add(anchor);

  const weaponMeshes = {};
  const weaponBasePos = {};
  const muzzles = {};
  const logicalMuzzles = {};
  const muzzlePosition = new THREE.Vector3();

  for (const id of ['sword', 'smg', 'sniper', 'shotgun']) {
    const weapon = model(id);
    // Keep built-in articulated Operator_Rifle visible for the default carbine ('smg') slot.
    weapon.visible = id === 'smg' && !builtinRifle;
    anchor.add(weapon);
    weaponMeshes[id] = weapon;
    weaponBasePos[id] = { z: 0 };
    weapon.traverse((node) => {
      if (node.name.startsWith('Muzzle')) muzzles[id] = node;
    });
    if (muzzles[id]) logicalMuzzles[id] = muzzles[id].getWorldPosition(muzzlePosition).clone();
  }

  if (builtinRifle) {
    // Support multi-primitive GLB Group or single Mesh for Operator_Rifle.
    const rifleBox = new THREE.Box3().setFromObject(builtinRifle);
    const muzzleWorld = new THREE.Vector3(
      (rifleBox.min.x + rifleBox.max.x) * 0.5,
      (rifleBox.min.y + rifleBox.max.y) * 0.55,
      rifleBox.max.z
    );
    const rifleMuzzle = new THREE.Object3D();
    rifleMuzzle.name = 'Muzzle_Operator_Rifle';
    builtinRifle.add(rifleMuzzle);
    builtinRifle.worldToLocal(muzzleWorld);
    rifleMuzzle.position.copy(muzzleWorld);
    muzzles.smg = rifleMuzzle;
    builtinRifle.updateMatrixWorld(true);
    logicalMuzzles.smg = rifleMuzzle.getWorldPosition(muzzlePosition).clone();
    builtinRifle.visible = true;
  }

  const dashRing = new THREE.Mesh(
    new THREE.RingGeometry(.7, .88, 32),
    new THREE.MeshBasicMaterial({ color: COLORS.cyan, side: THREE.DoubleSide, transparent: true, opacity: .7 })
  );
  dashRing.rotation.x = -Math.PI / 2;
  dashRing.position.y = .06;
  dashRing.visible = false;
  root.add(dashRing);

  const flashMesh = createMuzzleFlashRig();
  const muzzleLight = new THREE.PointLight(COLORS.amber, 0, 6.5, 2);
  // The light belongs to the body, not the gun. Hanging it on a weapon that gets
  // hidden changes the scene's light count, and three.js then rebuilds every lit shader.
  root.add(muzzleLight);
  function placeMuzzleLight(id) {
    const m = logicalMuzzles[id];
    if (m) muzzleLight.position.set(m.x, m.y, m.z + 0.14);
  }
  placeMuzzleLight('smg');
  if (muzzles.smg) muzzles.smg.add(flashMesh);

  let flashAge = 0;
  let flashDuration = 0.055;
  let flashProfile = MUZZLE_PROFILES.smg;
  let flashLightPeak = 0;
  let flashBaseOpacity = 1;
  let flashSpin = 0;

  let visorMat;
  root.traverse((node) => {
    if (!node.isMesh || !node.material) return;
    if (/visor/i.test(node.material.name || '')) {
      node.material = node.material.clone();
      if (!visorMat || node.name.includes('VisorSlit')) visorMat = node.material;
    } else if (node.material.name && node.material.name.startsWith('Mat_')) {
      // Soften high-metalness black crush in dim moody arena lighting (no bright HDR envMap on dark walls)
      if (node.material.metalness > 0.32) node.material.metalness = 0.32;
      if (node.material.envMapIntensity !== undefined) node.material.envMapIntensity = 1.25;
    }
  });

  function triggerMuzzleFlash(weaponId, reducedFlash = false) {
    flashProfile = MUZZLE_PROFILES[weaponId] || MUZZLE_PROFILES.smg;
    flashDuration = flashProfile.duration;
    flashAge = flashDuration;
    flashBaseOpacity = reducedFlash ? 0.52 : 1.0;
    flashLightPeak = reducedFlash ? flashProfile.lightPeak * 0.42 : flashProfile.lightPeak;
    flashSpin = Math.random() * Math.PI * 2;
    const { lanceMat, coreMat, lances, vents, coreA, coreB } = flashMesh.userData;
    lanceMat.color.setHex(flashProfile.lanceColor);
    coreMat.color.setHex(flashProfile.coreColor);
    lanceMat.opacity = flashBaseOpacity;
    coreMat.opacity = flashBaseOpacity;
    muzzleLight.color.setHex(flashProfile.lightColor);
    muzzleLight.distance = flashProfile.lightDist;
    muzzleLight.intensity = flashLightPeak;
    const jitter = 0.88 + Math.random() * 0.28;
    lances.rotation.z = flashSpin;
    lances.scale.set(flashProfile.width * jitter, flashProfile.width * jitter, flashProfile.length * jitter);
    vents.scale.set(flashProfile.ventWidth * jitter, flashProfile.width * 0.58 * jitter, 1);
    const cs = flashProfile.coreSize * (0.9 + Math.random() * 0.25);
    coreA.scale.set(cs, cs, 1);
    coreB.scale.set(cs, cs, 1);
    flashMesh.visible = true;
  }

  function updateMuzzleFlash(dt) {
    if (flashAge <= 0) return;
    flashAge = Math.max(0, flashAge - dt);
    if (flashAge <= 0) {
      flashMesh.visible = false;
      muzzleLight.intensity = 0;
      return;
    }
    const frac = flashAge / flashDuration; // 1 -> 0
    const fade = frac * frac;
    const { lanceMat, coreMat, lances, vents, coreA, coreB } = flashMesh.userData;
    lanceMat.opacity = flashBaseOpacity * fade;
    coreMat.opacity = flashBaseOpacity * Math.min(1, frac * 1.15);
    // Punch outward briefly on first frame then taper down cleanly
    const stretch = 0.65 + 0.45 * frac;
    const pinch = 0.55 + 0.5 * frac;
    lances.scale.set(flashProfile.width * pinch, flashProfile.width * pinch, flashProfile.length * stretch);
    vents.scale.set(flashProfile.ventWidth * stretch, flashProfile.width * 0.52 * pinch, 1);
    const cs = flashProfile.coreSize * (0.45 + 0.65 * frac);
    coreA.scale.set(cs, cs, 1);
    coreB.scale.set(cs, cs, 1);
    muzzleLight.intensity = flashLightPeak * fade;
  }

  Object.assign(root.userData, {
    actor, dashRing, visorMat, flashMesh, muzzleLight, weaponMeshes, weaponBasePos, logicalMuzzles,
    triggerMuzzleFlash, updateMuzzleFlash,
    equip(id) {
      if (builtinRifle) builtinRifle.visible = id === 'smg';
      for (const [name, mesh] of Object.entries(weaponMeshes)) {
        mesh.visible = name === id && !(name === 'smg' && builtinRifle);
      }
      if (muzzles[id]) muzzles[id].add(flashMesh);
      placeMuzzleLight(id);
      flashAge = 0;
      flashMesh.visible = false;
      muzzleLight.intensity = 0;
    }
  });
  return root;
}
