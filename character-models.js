import * as THREE from 'three';
import { createActor, model } from './models.js';
import { COLORS } from './palette.js';

export function makeOperative() {
  const actor = createActor('operator');
  const { root, hand } = actor;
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
    weapon.visible = id === 'smg';
    anchor.add(weapon);
    weaponMeshes[id] = weapon;
    weaponBasePos[id] = { z: 0 };
    weapon.traverse((node) => {
      if (node.name.startsWith('Muzzle')) muzzles[id] = node;
    });
    if (muzzles[id]) logicalMuzzles[id] = muzzles[id].getWorldPosition(muzzlePosition).clone();
  }

  const dashRing = new THREE.Mesh(
    new THREE.RingGeometry(.7, .88, 32),
    new THREE.MeshBasicMaterial({ color: COLORS.cyan, side: THREE.DoubleSide, transparent: true, opacity: .7 })
  );
  dashRing.rotation.x = -Math.PI / 2;
  dashRing.position.y = .06;
  dashRing.visible = false;
  root.add(dashRing);

  const flashMesh = new THREE.Mesh(
    new THREE.ConeGeometry(.125, .42, 7),
    new THREE.MeshBasicMaterial({ color: 0xfff4cb, transparent: true, opacity: .92, depthWrite: false })
  );
  flashMesh.rotation.x = Math.PI / 2;
  flashMesh.position.z = .18;
  flashMesh.visible = false;
  const muzzleLight = new THREE.PointLight(COLORS.amber, 0, 5, 2);
  muzzleLight.position.z = .08;
  muzzles.smg.add(flashMesh, muzzleLight);

  let visorMat;
  root.traverse((node) => {
    if (node.isMesh && node.material.name === 'visor' && node.isSkinnedMesh) {
      node.material = node.material.clone();
      visorMat = node.material;
    }
  });

  Object.assign(root.userData, {
    actor, dashRing, visorMat, flashMesh, muzzleLight, weaponMeshes, weaponBasePos, logicalMuzzles,
    equip(id) {
      for (const [name, mesh] of Object.entries(weaponMeshes)) mesh.visible = name === id;
      if (muzzles[id]) muzzles[id].add(flashMesh, muzzleLight);
      flashMesh.visible = false;
      muzzleLight.intensity = 0;
    }
  });
  return root;
}
