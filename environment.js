import * as THREE from 'three';
import { instanceModel } from './models.js';
import { createAsphaltTextures } from './textures.js';
import { WetFloor } from './wet-floor.js';
import { COLORS } from './palette.js';

export const CRATE_LOCATIONS = Object.freeze([
  [-8, -8], [8, -8], [-8, 8], [8, 8], [0, -13], [0, 13], [-13, 0], [13, 0]
]);

function makeFloor(width, depth) {
  const maps = createAsphaltTextures();
  const asphalt = new THREE.Mesh(
    new THREE.PlaneGeometry(width, depth),
    new THREE.MeshStandardMaterial({
      map: maps.map, normalMap: maps.normalMap, roughnessMap: maps.roughnessMap,
      metalnessMap: maps.metalnessMap, roughness: .85, metalness: .1, envMapIntensity: .82,
      normalScale: new THREE.Vector2(.35, .35)
    })
  );
  asphalt.rotation.x = -Math.PI / 2;
  asphalt.receiveShadow = true;
  asphalt.userData.wetnessMap = maps.wetnessMap;
  return new WetFloor(asphalt, maps.wetnessMap);
}

function stencil(text, subtitle, color = '#adbcc3') {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.font = '700 104px "Chakra Petch"';
  ctx.fillText(text, 256, 119, 486);
  ctx.font = '700 32px "Chakra Petch"';
  ctx.fillText(subtitle, 256, 171, 484);
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 220; i++) {
    ctx.globalAlpha = .12 + (i % 5) * .11;
    ctx.fillRect((i * 1531) % 512, (i * 359) % 256, 1 + i % 9, 1 + i % 3);
  }
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(
    new THREE.PlaneGeometry(3, 1.5),
    new THREE.MeshStandardMaterial({ map: texture, transparent: true, opacity: .75, roughness: .88, depthWrite: false })
  );
}

/** Neon tubing along the wall tops. Its long reflections are what sell the wet floor. */
function makeNeonTubes(half) {
  const pattern = [COLORS.cyan, COLORS.cyan, COLORS.hazard, null, null, COLORS.hazard, COLORS.cyan, COLORS.cyan];
  const placements = [];
  for (let side = 0; side < 4; side++) {
    pattern.forEach((color, i) => {
      // Middle bays hold the north and south gates; the side walls get amber there.
      const tint = color ?? (side % 2 ? COLORS.amber : null);
      if (tint !== null) placements.push({ side, u: (i - 3.5) * 5.5, tint: side === 2 && tint === COLORS.cyan ? COLORS.phantom : tint });
    });
  }
  const tubes = new THREE.InstancedMesh(
    new THREE.CapsuleGeometry(.045, 4.5, 3, 8).rotateZ(Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffffff }), placements.length
  );
  const o = new THREE.Object3D();
  const c = new THREE.Color();
  placements.forEach(({ side, u, tint }, i) => {
    const yaw = side * Math.PI / 2;
    const d = -half + .72;
    o.position.set(u * Math.cos(yaw) + d * Math.sin(yaw), 2.28, -u * Math.sin(yaw) + d * Math.cos(yaw));
    o.rotation.y = yaw;
    o.updateMatrix();
    tubes.setMatrixAt(i, o.matrix);
    tubes.setColorAt(i, c.setHex(tint).multiplyScalar(3.4));
  });
  tubes.computeBoundingSphere();
  return tubes;
}

export function createArena(scene, size) {
  const half = size / 2;
  const wetFloor = makeFloor(size, size);
  scene.add(wetFloor.floor);
  const walls = [];
  for (let i = 0; i < 8; i++) {
    const a = (i - 3.5) * 5.5;
    walls.push([a, 0, -half], [a, 0, half, Math.PI], [-half, 0, a, Math.PI / 2], [half, 0, a, -Math.PI / 2]);
  }
  instanceModel('wall', walls, scene);
  instanceModel('crate', CRATE_LOCATIONS.map(([x, z]) => [x, 0, z]), scene);
  instanceModel('gate', [[0, 0, -half + .12], [0, 0, half - .12, Math.PI]], scene);
  scene.add(makeNeonTubes(half));
  const fence = walls.filter(([x, , z]) => !(Math.abs(z) === half && Math.abs(x) < 4));
  instanceModel('fence', fence.map(([x, , z, yaw]) => [x, 2.35, z, yaw]), scene, false);
  instanceModel('vent', [[-15, 2.19, -half], [15, 2.19, -half], [15, 2.19, half, Math.PI], [-15, 2.19, half, Math.PI]], scene);
  const columns = [], pipes = [], cables = [];
  for (let side = 0; side < 4; side++) {
    const yaw = side * Math.PI / 2;
    const put = (u, y, depth) => [u * Math.cos(yaw) + depth * Math.sin(yaw), y, -u * Math.sin(yaw) + depth * Math.cos(yaw), yaw];
    columns.push(put(-13, 0, -half), put(13, 0, -half));
    pipes.push(put(-8, 1.45, -half + .59), put(8, 1.45, -half + .59));
    cables.push(put(-12, .014, -half + 1), put(0, .014, -half + 1), put(12, .014, -half + 1));
  }
  instanceModel('column', columns, scene);
  instanceModel('conduit', pipes, scene, false);
  instanceModel('cables', cables, scene, false);
  instanceModel('sign', [[-5, 1.64, -half+.67], [5, 1.64, -half+.67], [-5, 1.64, half-.67, Math.PI], [5, 1.64, half-.67, Math.PI]], scene, false);
  instanceModel('barrel', [[-20, 0, -21.05], [-19.23, 0, -21.05], [-18.46, 0, -21.05],
    [20, 0, 21.05], [19.23, 0, 21.05], [18.46, 0, 21.05]], scene);
  for (const [id, x, z, yaw] of [['Q-07', -7, -half + .68, 0], ['A-03', 7, half - .68, Math.PI]]) {
    const mark = stencil(id, 'BIOHAZARD CONTAINMENT');
    mark.position.set(x, 1.51, z);
    mark.rotation.y = yaw;
    scene.add(mark);
  }
  return { wetFloor, obstacles: CRATE_LOCATIONS.map(([x, z]) => ({ x, z, halfW: 1.1, halfD: 1.1 })) };
}

export function addMenuSet(parent) {
  // This set is visible exclusively in the title screen.
  instanceModel('skyline', [[-4, -.88, -41], [19, -.32, -46]], parent, false);
  instanceModel('barrier', [[-5.04, 0, -18.7, -.15], [5.1, 0, -18.8, .26]], parent);
  instanceModel('lamp', [[-5.8, 0, -21.0], [4.8, 0, -21.0]], parent);
  instanceModel('crate', [[5.4, 0, -17.5, .14], [-6.8, 0, -20, -.06]], parent);
  for (const [x, color] of [[-4.0,0x00dfff],[3.5,0xff3953],[-2.1,0xff3953],[5.1,0x00dfff]]) {
    const light = new THREE.PointLight(color, 25, 14, 2);
    light.position.set(x, 2.99, -20.7);
    parent.add(light);
  }
}

export function makeNightSky() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 576;
  const ctx = c.getContext('2d');
  const sky = ctx.createLinearGradient(0, 0, 0, c.height);
  sky.addColorStop(0, '#0c1522');
  sky.addColorStop(.45, '#23384c');
  sky.addColorStop(1, '#080d14');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, c.width, c.height);
  const moonX = 851, moonY = 67;
  const halo = ctx.createRadialGradient(moonX,moonY,9,moonX,moonY,97);
  halo.addColorStop(0, 'rgba(174,218,255,.54)');
  halo.addColorStop(.30, 'rgba(124,185,235,.20)');
  halo.addColorStop(1, 'rgba(87,156,210,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(moonX-97,0,194,164);
  ctx.beginPath();
  ctx.arc(moonX,moonY,15,0,2*Math.PI);
  ctx.fillStyle = '#cfe5ef';
  ctx.fill();
  for (let i = 0; i < 23; i++) {
    const x = i * 197 % 1024;
    const y = 22 + (i * 137 % 160);
    const rc = ctx.createRadialGradient(x,y,0,x,y,80+i%5*16);
    rc.addColorStop(0,'rgba(83,109,132,.15)');
    rc.addColorStop(1,'rgba(44,61,81,0)');
    ctx.save();
    ctx.translate(x,y);
    ctx.scale(1.35,.29);
    ctx.translate(-x,-y);
    ctx.fillStyle = rc;
    ctx.fillRect(x-180,y-180,360,360);
    ctx.restore();
  }
  const skyMap = new THREE.CanvasTexture(c);
  skyMap.colorSpace = THREE.SRGBColorSpace;
  return skyMap;
}
