import * as THREE from 'three';
import { createAsphaltTextures, createConcreteTexture, createCrateTexture } from './textures.js';
import { sfx } from './audio.js';
import { resolveSweptProjectile } from './physics.js';
import { FIXED_DT, advanceFixedTimestep, pickUpgradeChoices } from './simulation.js';

const ARENA_SIZE = 44;
const HALF_ARENA = ARENA_SIZE / 2 - 1.2;

// DOM elements
const container = document.getElementById('game-container');
const hud = document.getElementById('hud');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlayDesc = document.getElementById('overlay-desc');
const finalStats = document.getElementById('final-stats');
const finalScore = document.getElementById('final-score');
const finalWave = document.getElementById('final-wave');
const finalKills = document.getElementById('final-kills');
const startBtn = document.getElementById('start-btn');
const hardcoreToggle = document.getElementById('hardcore-toggle');

const hpBar = document.getElementById('hp-bar');
const hpText = document.getElementById('hp-text');
const dashBar = document.getElementById('dash-bar');
const waveNum = document.getElementById('wave-num');
const waveBanner = document.getElementById('wave-banner');
const scoreText = document.getElementById('score-text');
const killsText = document.getElementById('kills-text');
const weaponNameEl = document.getElementById('weapon-name');
const ammoText = document.getElementById('ammo-text');
const reloadHint = document.getElementById('reload-hint');
const weaponSlots = document.querySelectorAll('.weapon-slot');
const buffModal = document.getElementById('buff-modal');
const buffCardsEl = document.getElementById('buff-cards');
const pauseModal = document.getElementById('pause-modal');
const resumeBtn = document.getElementById('resume-btn');
const restartBtn = document.getElementById('restart-btn');
const quitBtn = document.getElementById('quit-btn');
const tutorialPromptsEl = document.getElementById('tutorial-prompts');
const tutorialPromptEls = new Map(
  Array.from(document.querySelectorAll('.tutorial-prompt')).map((el) => [el.dataset.prompt, el])
);

// Three.js setup
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x04070f);
scene.fog = new THREE.FogExp2(0x04070f, 0.02);

const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 120);
camera.position.set(0, 22, 16);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
container.appendChild(renderer.domElement);

// Lighting
scene.add(new THREE.HemisphereLight(0x4b749f, 0x0b101b, 0.85));

const moonLight = new THREE.DirectionalLight(0x8ec5ff, 1.6);
moonLight.position.set(16, 30, 14);
moonLight.castShadow = true;
moonLight.shadow.mapSize.set(2048, 2048);
moonLight.shadow.camera.near = 2;
moonLight.shadow.camera.far = 75;
const d = 28;
moonLight.shadow.camera.left = -d;
moonLight.shadow.camera.right = d;
moonLight.shadow.camera.top = d;
moonLight.shadow.camera.bottom = -d;
scene.add(moonLight);

const cornerColors = [0x00f0ff, 0xff2a6d, 0x00f0ff, 0xffb800];
const cornerCoords = [[-18, 4.8, -18], [18, 4.8, -18], [18, 4.8, 18], [-18, 4.8, 18]];
cornerCoords.forEach((pos, idx) => {
  const light = new THREE.PointLight(cornerColors[idx], 22, 28, 1.5);
  light.position.set(...pos);
  scene.add(light);

  const beacon = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.25, 5.2, 8),
    new THREE.MeshStandardMaterial({ color: 0x151c28, emissive: cornerColors[idx], emissiveIntensity: 0.65, metalness: 0.7, roughness: 0.3 })
  );
  beacon.position.set(pos[0], 2.6, pos[2]);
  scene.add(beacon);
});

// Arena Floor
const { map: asphaltMap, roughnessMap: asphaltRough } = createAsphaltTextures();
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(ARENA_SIZE, ARENA_SIZE),
  new THREE.MeshStandardMaterial({ map: asphaltMap, roughnessMap: asphaltRough, roughness: 0.85, metalness: 0.15 })
);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

// Walls
const concreteTex = createConcreteTexture();
const wallMat = new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.85 });
[
  [0, 1.2, -ARENA_SIZE / 2, ARENA_SIZE, 2.4, 1.2],
  [0, 1.2, ARENA_SIZE / 2, ARENA_SIZE, 2.4, 1.2],
  [-ARENA_SIZE / 2, 1.2, 0, 1.2, 2.4, ARENA_SIZE],
  [ARENA_SIZE / 2, 1.2, 0, 1.2, 2.4, ARENA_SIZE]
].forEach(([x, y, z, w, h, dep]) => {
  const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, dep), wallMat);
  wall.position.set(x, y, z);
  wall.castShadow = true;
  wall.receiveShadow = true;
  scene.add(wall);
});

// Crates
const crateTex = createCrateTexture();
const crateMat = new THREE.MeshStandardMaterial({ map: crateTex, roughness: 0.45, metalness: 0.4 });
const obstacles = [];
[[-8, -8], [8, -8], [-8, 8], [8, 8], [0, -13], [0, 13], [-13, 0], [13, 0]].forEach(([x, z]) => {
  const crate = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.2, 2.2), crateMat);
  crate.position.set(x, 1.1, z);
  crate.castShadow = true;
  crate.receiveShadow = true;
  scene.add(crate);
  obstacles.push({ x, z, radius: 1.45 });
});

// Weapons Config
const WEAPONS = [
  { name: 'CYBER SWORD', type: 'melee', damage: 65, rate: 0.34, range: 3.4, arc: 1.35, ammo: Infinity, maxAmmo: Infinity, reload: 0, color: 0x00f0ff },
  { name: 'PULSE SMG', type: 'gun', damage: 18, rate: 0.085, speed: 38, spread: 0.09, pellets: 1, pierce: false, ammo: 36, maxAmmo: 36, reload: 1.0, color: 0xffe484 },
  { name: 'RAIL SNIPER', type: 'gun', damage: 135, rate: 0.72, speed: 62, spread: 0.005, pellets: 1, pierce: true, ammo: 6, maxAmmo: 6, reload: 1.45, color: 0x00f0ff },
  { name: 'RIOT SHOTGUN', type: 'gun', damage: 20, rate: 0.58, speed: 34, spread: 0.28, pellets: 7, pierce: false, ammo: 8, maxAmmo: 8, reload: 1.25, color: 0xff8c42 }
];

// Humanoid Player Rig with Hip-Pivoted Legs
function createHumanoidPlayer() {
  const group = new THREE.Group();
  const armorMat = new THREE.MeshStandardMaterial({ color: 0x1e2c3d, roughness: 0.45, metalness: 0.55 });
  const clothMat = new THREE.MeshStandardMaterial({ color: 0x2b3642, roughness: 0.75 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xc99c7c, roughness: 0.65 });

  // Hip-pivoted legs
  const hipL = new THREE.Group();
  hipL.position.set(-0.18, 0.75, 0);
  const legL = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.52, 4, 8), clothMat);
  legL.position.y = -0.35;
  legL.castShadow = true;
  hipL.add(legL);

  const hipR = new THREE.Group();
  hipR.position.set(0.18, 0.75, 0);
  const legR = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.52, 4, 8), clothMat);
  legR.position.y = -0.35;
  legR.castShadow = true;
  hipR.add(legR);
  group.add(hipL, hipR);

  // Torso
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.72, 0.36), armorMat);
  torso.position.y = 1.12;
  torso.castShadow = true;
  group.add(torso);

  // Head + Helmet + Visor
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 12), skinMat);
  head.position.y = 1.68;
  head.castShadow = true;
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), armorMat);
  helmet.position.y = 1.71;
  helmet.castShadow = true;
  const visor = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.1, 0.12),
    new THREE.MeshStandardMaterial({ color: 0x00f0ff, emissive: 0x00f0ff, emissiveIntensity: 2.4 })
  );
  visor.position.set(0, 1.68, 0.2);
  group.add(head, helmet, visor);

  // Arms
  const armGeo = new THREE.CapsuleGeometry(0.1, 0.45, 4, 8);
  const armL = new THREE.Mesh(armGeo, clothMat);
  armL.position.set(-0.38, 1.15, 0.22);
  armL.rotation.x = -Math.PI / 3;
  armL.castShadow = true;

  const shoulderR = new THREE.Group();
  shoulderR.position.set(0.36, 1.32, 0);
  const armR = new THREE.Mesh(armGeo, clothMat);
  armR.position.set(0, -0.18, 0.24);
  armR.rotation.x = -Math.PI / 2.4;
  armR.castShadow = true;
  shoulderR.add(armR);
  group.add(armL, shoulderR);

  // Weapon meshes
  const gunMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.18, 0.95),
    new THREE.MeshStandardMaterial({ color: 0x10151d, metalness: 0.85, roughness: 0.2 })
  );
  gunMesh.position.set(0.28, 1.12, 0.62);
  gunMesh.castShadow = true;

  const swordMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 0.12, 1.45),
    new THREE.MeshStandardMaterial({ color: 0x00f0ff, emissive: 0x00f0ff, emissiveIntensity: 1.4, metalness: 0.9, roughness: 0.1 })
  );
  swordMesh.position.set(0.34, 1.12, 0.85);
  shoulderR.add(swordMesh);
  group.add(gunMesh);

  // Muzzle Flash + Light
  const flashMesh = new THREE.Mesh(
    new THREE.ConeGeometry(0.22, 0.55, 6),
    new THREE.MeshBasicMaterial({ color: 0xffd27d, transparent: true, opacity: 0.9 })
  );
  flashMesh.rotation.x = Math.PI / 2;
  flashMesh.position.set(0.28, 1.12, 1.25);
  flashMesh.visible = false;
  group.add(flashMesh);

  const muzzleLight = new THREE.PointLight(0xffb84d, 0, 10);
  muzzleLight.position.set(0.28, 1.15, 1.2);
  group.add(muzzleLight);

  group.userData = { hipL, hipR, shoulderR, gunMesh, swordMesh, muzzleLight, flashMesh, walkPhase: 0, swingTimer: 0 };
  scene.add(group);
  return group;
}

const playerMesh = createHumanoidPlayer();

// State
const keys = {};
const mouse = new THREE.Vector2();
const raycaster = new THREE.Raycaster();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const aimPoint = new THREE.Vector3();

let gameState = 'MENU'; // 'MENU' | 'PLAYING' | 'PAUSED' | 'BUFF' | 'GAMEOVER'
let isMouseDown = false;
let isHardcore = false;
let shakeIntensity = 0;
let accumulator = 0;
let flashTimer = 0;
let waveBannerTimer = 0;

const tutorialDone = { move: false, aim: false, shoot: false, reload: false, dash: false };
let aimOrigin = null;

// Shared geometries, materials, and object pools to prevent GPU/memory leaks
const SHARED_GEO = {
  bulletNormal: new THREE.BoxGeometry(0.08, 0.08, 0.75),
  bulletPierce: new THREE.BoxGeometry(0.08, 0.08, 1.4),
  enemyBullet: new THREE.SphereGeometry(0.18, 6, 6),
  particle: new THREE.BoxGeometry(0.12, 0.12, 0.12),
  casing: new THREE.CylinderGeometry(0.03, 0.03, 0.1, 6),
  pickup: new THREE.OctahedronGeometry(0.35)
};

const basicMatCache = new Map();
function getBasicMat(color) {
  let mat = basicMatCache.get(color);
  if (!mat) {
    mat = new THREE.MeshBasicMaterial({ color });
    basicMatCache.set(color, mat);
  }
  return mat;
}

const SHARED_MAT = {
  casing: new THREE.MeshStandardMaterial({ color: 0xd4a438, metalness: 0.9, roughness: 0.2 }),
  pickupHealth: new THREE.MeshStandardMaterial({ color: 0x39ff14, emissive: 0x39ff14, emissiveIntensity: 1.2 }),
  pickupAmmo: new THREE.MeshStandardMaterial({ color: 0xffb800, emissive: 0xffb800, emissiveIntensity: 1.2 }),
  enemyBullet: getBasicMat(0x8cff00)
};

const pools = {
  bullets: [],
  enemyBullets: [],
  particles: [],
  casings: [],
  pickups: []
};

function acquirePooledMesh(pool, geometry, material) {
  const mesh = pool.pop() || new THREE.Mesh(geometry, material);
  mesh.geometry = geometry;
  mesh.material = material;
  mesh.visible = true;
  scene.add(mesh);
  return mesh;
}

function releasePooledMesh(pool, mesh) {
  scene.remove(mesh);
  mesh.visible = false;
  pool.push(mesh);
}

function clearHeldInputs() {
  for (const k of Object.keys(keys)) keys[k] = false;
  isMouseDown = false;
}

function resetTutorialPrompts() {
  aimOrigin = null;
  if (isHardcore) {
    for (const key of Object.keys(tutorialDone)) tutorialDone[key] = true;
    tutorialPromptsEl.classList.add('hidden');
    return;
  }
  for (const key of Object.keys(tutorialDone)) {
    tutorialDone[key] = false;
    const el = tutorialPromptEls.get(key);
    if (el) el.classList.remove('done');
  }
  tutorialPromptsEl.classList.remove('hidden');
}

function markTutorialDone(name) {
  if (gameState !== 'PLAYING' || tutorialDone[name]) return;
  tutorialDone[name] = true;
  const el = tutorialPromptEls.get(name);
  if (el) el.classList.add('done');
  if (Object.values(tutorialDone).every(Boolean)) {
    tutorialPromptsEl.classList.add('hidden');
  }
}

const player = {
  x: 0, z: 0, hp: 100, maxHp: 100, speed: 8.5,
  weaponIdx: 0, reloading: false, reloadTimer: 0, fireCooldown: 0,
  dashCooldown: 0, dashMaxCooldown: 2.2, dashTimer: 0, dashDirX: 0, dashDirZ: 0, invulnTimer: 0,
  dmgMult: 1, rateMult: 1, reloadMult: 1, pierceAll: false
};

let score = 0, kills = 0, wave = 1;
let zombiesToSpawn = 0, spawnTimer = 0;

const bullets = [], enemyBullets = [], zombies = [], particles = [], pickups = [];

function clearAllEntities() {
  while (bullets.length) releasePooledMesh(pools.bullets, bullets.pop().mesh);
  while (enemyBullets.length) releasePooledMesh(pools.enemyBullets, enemyBullets.pop().mesh);
  while (particles.length) {
    const pt = particles.pop();
    releasePooledMesh(pt.isCasing ? pools.casings : pools.particles, pt.mesh);
  }
  while (pickups.length) releasePooledMesh(pools.pickups, pickups.pop().mesh);
  while (zombies.length) {
    const z = zombies.pop();
    releaseZombieMesh(z);
  }
}

function selectWeapon(idx) {
  player.weaponIdx = idx;
  player.reloading = false;
  reloadHint.classList.add('hidden');
  weaponSlots.forEach((el, i) => el.classList.toggle('active', i === idx));
  const w = WEAPONS[idx];
  playerMesh.userData.swordMesh.visible = w.type === 'melee';
  playerMesh.userData.gunMesh.visible = w.type === 'gun';
  updateHUD();
}

weaponSlots.forEach((el, idx) => el.addEventListener('click', () => {
  if (gameState === 'PLAYING') selectWeapon(idx);
}));

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if ((k === 'escape' || k === 'p') && !e.repeat) {
    if (gameState === 'PLAYING') { pauseGame(); return; }
    if (gameState === 'PAUSED') { resumeGame(); return; }
  }
  keys[k] = true;
  if (gameState === 'PLAYING') {
    if (k === 'w' || k === 'a' || k === 's' || k === 'd' ||
        k === 'arrowup' || k === 'arrowdown' || k === 'arrowleft' || k === 'arrowright') {
      markTutorialDone('move');
    }
    if (k === '1') selectWeapon(0);
    if (k === '2') selectWeapon(1);
    if (k === '3') selectWeapon(2);
    if (k === '4') selectWeapon(3);
    if (k === 'r' && !player.reloading) {
      const w = WEAPONS[player.weaponIdx];
      if (w.type === 'gun' && w.ammo < w.maxAmmo) startReload();
    }
    if (k === ' ') { e.preventDefault(); tryDash(); }
  }
});
window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
window.addEventListener('mousemove', (e) => {
  mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
  mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
  if (gameState === 'PLAYING' && !tutorialDone.aim) {
    if (!aimOrigin) {
      aimOrigin = { x: e.clientX, y: e.clientY };
    } else if (Math.hypot(e.clientX - aimOrigin.x, e.clientY - aimOrigin.y) >= 24) {
      markTutorialDone('aim');
    }
  }
});
window.addEventListener('mousedown', (e) => { if (e.button === 0) isMouseDown = true; });
window.addEventListener('mouseup', (e) => { if (e.button === 0) isMouseDown = false; });
window.addEventListener('blur', clearHeldInputs);
document.addEventListener('visibilitychange', () => { if (document.hidden) clearHeldInputs(); });
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

startBtn.addEventListener('click', startGame);
resumeBtn.addEventListener('click', resumeGame);
restartBtn.addEventListener('click', startGame);
quitBtn.addEventListener('click', quitToMenu);

function resetRunState() {
  clearHeldInputs();
  clearAllEntities();

  accumulator = 0;
  flashTimer = 0;
  waveBannerTimer = 0;
  shakeIntensity = 0;

  player.x = 0;
  player.z = 0;
  player.hp = 100;
  player.maxHp = 100;
  player.speed = 8.5;
  player.dmgMult = 1;
  player.rateMult = 1;
  player.reloadMult = 1;
  player.pierceAll = false;
  player.reloading = false;
  player.reloadTimer = 0;
  player.fireCooldown = 0;
  player.dashCooldown = 0;
  player.dashTimer = 0;
  player.invulnTimer = 0;

  playerMesh.position.set(0, 0, 0);
  playerMesh.rotation.y = 0;
  playerMesh.userData.flashMesh.visible = false;
  playerMesh.userData.muzzleLight.intensity = 0;
  playerMesh.userData.swingTimer = 0;
  playerMesh.userData.shoulderR.rotation.y = 0;
  playerMesh.userData.hipL.rotation.x = 0;
  playerMesh.userData.hipR.rotation.x = 0;

  WEAPONS.forEach((w) => { if (w.type === 'gun') w.ammo = w.maxAmmo; });
  score = 0;
  kills = 0;
  wave = 1;
  zombiesToSpawn = 0;
  spawnTimer = 0;
}

function startGame() {
  sfx.startMusic();
  isHardcore = Boolean(hardcoreToggle?.checked);
  resetRunState();
  gameState = 'PLAYING';
  overlay.classList.add('hidden');
  buffModal.classList.add('hidden');
  pauseModal.classList.add('hidden');
  hud.classList.remove('hidden');

  selectWeapon(1);
  resetTutorialPrompts();
  startWave(1);
  updateHUD();
  lastTime = performance.now();
}

function pauseGame() {
  if (gameState !== 'PLAYING') return;
  gameState = 'PAUSED';
  clearHeldInputs();
  pauseModal.classList.remove('hidden');
}

function resumeGame() {
  if (gameState !== 'PAUSED') return;
  pauseModal.classList.add('hidden');
  clearHeldInputs();
  gameState = 'PLAYING';
  lastTime = performance.now();
}

function quitToMenu() {
  sfx.stopMusic();
  resetRunState();
  gameState = 'MENU';
  pauseModal.classList.add('hidden');
  buffModal.classList.add('hidden');
  hud.classList.add('hidden');
  overlay.classList.remove('hidden');
  overlayTitle.innerHTML = 'NEON<br/>QUARANTINE';
  overlayDesc.textContent = 'Survive the bio-mechanical outbreak. Hold the perimeter under neon rain.';
  finalStats.classList.add('hidden');
  startBtn.textContent = 'DEPLOY TO SECTOR';
}

function gameOver() {
  sfx.stopMusic();
  gameState = 'GAMEOVER';
  clearHeldInputs();
  hud.classList.add('hidden');
  buffModal.classList.add('hidden');
  pauseModal.classList.add('hidden');
  overlay.classList.remove('hidden');
  overlayTitle.innerHTML = 'SECTOR<br/>OVERRUN';
  overlayDesc.textContent = 'Your vitals flatlined. Ready for redeployment?';
  finalStats.classList.remove('hidden');
  finalScore.textContent = score.toLocaleString();
  finalWave.textContent = wave;
  finalKills.textContent = kills;
  startBtn.textContent = 'REDEPLOY';
}

function startWave(w) {
  wave = w;
  if (isHardcore) {
    zombiesToSpawn = 12 + w * 7;
    spawnTimer = 0.4;
    waveBanner.textContent = `WAVE ${String(w).padStart(2, '0')} // HARDCORE`;
  } else {
    zombiesToSpawn = 5 + w * 3;
    spawnTimer = 0.8;
    waveBanner.textContent = `WAVE ${String(w).padStart(2, '0')} INCOMING`;
  }
  waveNum.textContent = String(w).padStart(2, '0');
  waveBanner.classList.remove('hidden');
  waveBannerTimer = 2.2;
}

const BUFF_POOL = [
  { id: 'dmg', title: '+25% WEAPON DAMAGE', desc: 'All weapons deal 25% more damage.', apply: () => { player.dmgMult += 0.25; } },
  { id: 'rate', title: '+20% FIRE & SWING RATE', desc: 'Attack and slash 20% faster.', apply: () => { player.rateMult /= 1.2; } },
  { id: 'hp', title: '+35 MAX HP & FULL HEAL', desc: 'Increase max health by 35 and restore full vitals.', apply: () => { player.maxHp += 35; player.hp = player.maxHp; } },
  { id: 'speed', title: '+20% MOVE SPEED', desc: 'Sprint faster to kite hordes.', apply: () => { player.speed *= 1.2; } },
  { id: 'reload', title: '+35% RELOAD SPEED', desc: 'Reload all firearms much faster.', apply: () => { player.reloadMult /= 1.35; } },
  { id: 'pierce', title: 'PIERCING ROUNDS', desc: 'All bullets pierce through multiple zombies.', apply: () => { player.pierceAll = true; } }
];

function showBuffSelection() {
  gameState = 'BUFF';
  clearHeldInputs();
  buffCardsEl.innerHTML = '';
  const choices = pickUpgradeChoices(BUFF_POOL, player.pierceAll, 3);
  choices.forEach((b) => {
    const card = document.createElement('div');
    card.className = 'buff-card';
    card.innerHTML = `<h3>${b.title}</h3><p>${b.desc}</p>`;
    card.onclick = () => {
      b.apply();
      buffModal.classList.add('hidden');
      gameState = 'PLAYING';
      startWave(wave + 1);
      updateHUD();
      lastTime = performance.now();
    };
    buffCardsEl.appendChild(card);
  });
  buffModal.classList.remove('hidden');
}

function tryDash() {
  if (player.dashCooldown > 0 || player.dashTimer > 0) return;
  markTutorialDone('dash');
  let dx = 0, dz = 0;
  if (keys['w'] || keys['arrowup']) dz -= 1;
  if (keys['s'] || keys['arrowdown']) dz += 1;
  if (keys['a'] || keys['arrowleft']) dx -= 1;
  if (keys['d'] || keys['arrowright']) dx += 1;
  if (dx === 0 && dz === 0) {
    dx = Math.sin(playerMesh.rotation.y);
    dz = Math.cos(playerMesh.rotation.y);
  }
  const len = Math.hypot(dx, dz) || 1;
  player.dashDirX = dx / len;
  player.dashDirZ = dz / len;
  player.dashTimer = 0.16;
  player.dashCooldown = player.dashMaxCooldown;
  player.invulnTimer = 0.22;
  sfx.playDash();
  spawnParticles(player.x, 0.8, player.z, 0x00f0ff, 10);
}

function startReload() {
  const w = WEAPONS[player.weaponIdx];
  if (w.type !== 'gun') return;
  markTutorialDone('reload');
  player.reloading = true;
  player.reloadTimer = w.reload * player.reloadMult;
  reloadHint.classList.remove('hidden');
  sfx.playReload();
}

function attack() {
  if (player.reloading || player.fireCooldown > 0) return;
  const w = WEAPONS[player.weaponIdx];
  markTutorialDone('shoot');

  if (w.type === 'melee') {
    player.fireCooldown += w.rate * player.rateMult;
    playerMesh.userData.swingTimer = 0.18;
    sfx.playDash();

    const aimAngle = playerMesh.rotation.y;
    for (let j = zombies.length - 1; j >= 0; j--) {
      const z = zombies[j];
      const dx = z.x - player.x;
      const dz = z.z - player.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= w.range + z.radius) {
        const angleToZ = Math.atan2(dx, dz);
        let diff = Math.abs(angleToZ - aimAngle);
        if (diff > Math.PI) diff = Math.PI * 2 - diff;
        if (diff <= w.arc) {
          damageZombie(j, w.damage * player.dmgMult, dx / (dist || 1) * 1.5, dz / (dist || 1) * 1.5);
        }
      }
    }
    return;
  }

  if (w.ammo <= 0) { startReload(); return; }
  w.ammo--;
  player.fireCooldown += w.rate * player.rateMult;
  sfx.playShoot();

  const baseAngle = playerMesh.rotation.y;
  const bulletGeo = w.pierce ? SHARED_GEO.bulletPierce : SHARED_GEO.bulletNormal;
  const bulletMat = getBasicMat(w.color);
  for (let p = 0; p < w.pellets; p++) {
    const angle = baseAngle + (Math.random() - 0.5) * w.spread;
    const bx = player.x + Math.sin(angle) * 1.1 + Math.cos(angle) * 0.28;
    const bz = player.z + Math.cos(angle) * 1.1 - Math.sin(angle) * 0.28;

    const mesh = acquirePooledMesh(pools.bullets, bulletGeo, bulletMat);
    mesh.position.set(bx, 1.12, bz);
    mesh.rotation.y = angle;

    bullets.push({
      mesh, x: bx, z: bz,
      vx: Math.sin(angle) * w.speed, vz: Math.cos(angle) * w.speed,
      damage: w.damage * player.dmgMult,
      pierce: w.pierce || player.pierceAll,
      hitSet: new Set(),
      life: 1.3
    });
  }

  playerMesh.userData.muzzleLight.intensity = 9;
  playerMesh.userData.flashMesh.visible = true;
  playerMesh.userData.flashMesh.rotation.z = Math.random() * Math.PI;
  flashTimer = 0.038;
  spawnShellCasing(player.x, 1.15, player.z, baseAngle);
  shakeIntensity = Math.min(shakeIntensity + 0.1, 0.38);

  if (w.ammo === 0) startReload();
  updateHUD();
}

function damageZombie(index, dmg, knockX = 0, knockZ = 0) {
  const z = zombies[index];
  if (!z) return;
  z.hp -= dmg;
  z.x += knockX;
  z.z += knockZ;
  sfx.playHit();
  spawnParticles(z.x, 1.1, z.z, 0x8a0303, 6);

  if (z.hp <= 0) {
    score += z.score;
    kills++;
    if (z.type === 'exploder') {
      spawnParticles(z.x, 1.0, z.z, 0xff5500, 22);
      shakeIntensity = 0.5;
      if (Math.hypot(player.x - z.x, player.z - z.z) < 3.6 && player.invulnTimer <= 0) {
        player.hp -= 28;
        player.invulnTimer = 0.5;
        if (player.hp <= 0) gameOver();
      }
    } else {
      spawnParticles(z.x, 0.9, z.z, z.eyeColor, 12);
    }
    spawnPickup(z.x, z.z);
    releaseZombieMesh(z);
    zombies.splice(index, 1);
  }
}

function spawnShellCasing(x, y, z, angle) {
  const mesh = acquirePooledMesh(pools.casings, SHARED_GEO.casing, SHARED_MAT.casing);
  mesh.position.set(x, y, z);
  particles.push({
    mesh, isCasing: true, vx: Math.cos(angle) * (3 + Math.random() * 2),
    vy: 2.5 + Math.random() * 1.5, vz: -Math.sin(angle) * (3 + Math.random() * 2), life: 0.55
  });
}

const ZOMBIE_CONFIG = {
  shambler: { hp: 50, speed: 4.2, speedWave: 0.18, scale: 1.0, skin: 0x4c6b53, cloth: 0x26313a, eye: 0x39ff14, score: 100 },
  runner:   { hp: 32, speed: 7.2, speedWave: 0.22, scale: 0.88, skin: 0x6e434a, cloth: 0x361e24, eye: 0xff2a6d, score: 150 },
  brute:    { hp: 165, speed: 2.9, speedWave: 0.12, scale: 1.45, skin: 0x575240, cloth: 0x2b2924, eye: 0xffb800, score: 300 },
  spitter:  { hp: 40, speed: 3.6, speedWave: 0.14, scale: 0.95, skin: 0x3d6e42, cloth: 0x1a331d, eye: 0x8cff00, score: 200 },
  exploder: { hp: 45, speed: 5.4, speedWave: 0.18, scale: 1.1, skin: 0x6e3a1a, cloth: 0x3d1905, eye: 0xff5500, score: 250 },
  phantom:  { hp: 38, speed: 6.5, speedWave: 0.2, scale: 0.95, skin: 0x4d346b, cloth: 0x231438, eye: 0xc800ff, score: 220 }
};

const zombieSharedMats = {
  boot: new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 }),
  wound: new THREE.MeshStandardMaterial({ color: 0x5c0a0a, roughness: 0.4, metalness: 0.1 }),
  armor: new THREE.MeshStandardMaterial({ color: 0x2b2d33, metalness: 0.8, roughness: 0.35 }),
  sac: new THREE.MeshStandardMaterial({ color: 0x8cff00, emissive: 0x55aa00, emissiveIntensity: 1.4, roughness: 0.3 }),
  core: new THREE.MeshStandardMaterial({ color: 0xff5500, emissive: 0xff4400, emissiveIntensity: 2.2, roughness: 0.2 }),
  hood: new THREE.MeshStandardMaterial({ color: 0x160c24, roughness: 0.9 })
};

const zombieTypeAssets = new Map();
const zombiePools = new Map();

function getZombieAssets(type) {
  let assets = zombieTypeAssets.get(type);
  if (assets) return assets;
  const cfg = ZOMBIE_CONFIG[type];
  const s = cfg.scale;
  assets = {
    skinMat: new THREE.MeshStandardMaterial({ color: cfg.skin, roughness: 0.72, metalness: 0.05 }),
    clothMat: new THREE.MeshStandardMaterial({ color: cfg.cloth, roughness: 0.88 }),
    eyeMat: getBasicMat(cfg.eye),
    legGeo: new THREE.CapsuleGeometry(0.11 * s, 0.46 * s, 6, 10),
    bootGeo: new THREE.BoxGeometry(0.18 * s, 0.14 * s, 0.28 * s),
    torsoGeo: new THREE.CylinderGeometry(0.28 * s, 0.23 * s, 0.68 * s, 10),
    headGeo: new THREE.SphereGeometry(0.21 * s, 14, 14),
    jawGeo: new THREE.BoxGeometry(0.22 * s, 0.12 * s, 0.2 * s),
    eyeGeo: new THREE.SphereGeometry(0.042 * s, 8, 8),
    armGeo: new THREE.CapsuleGeometry(0.085 * s, 0.48 * s, 6, 8),
    woundGeo: type === 'shambler' ? new THREE.BoxGeometry(0.24 * s, 0.22 * s, 0.06 * s) : null,
    pauldronGeo: type === 'brute' ? new THREE.SphereGeometry(0.22 * s, 10, 10) : null,
    chestPlateGeo: type === 'brute' ? new THREE.BoxGeometry(0.54 * s, 0.42 * s, 0.38 * s) : null,
    sac1Geo: type === 'spitter' ? new THREE.SphereGeometry(0.18 * s, 10, 10) : null,
    sac2Geo: type === 'spitter' ? new THREE.SphereGeometry(0.15 * s, 10, 10) : null,
    coreGeo: type === 'exploder' ? new THREE.SphereGeometry(0.28 * s, 12, 12) : null,
    hoodGeo: type === 'phantom' ? new THREE.ConeGeometry(0.34 * s, 0.55 * s, 8) : null
  };
  zombieTypeAssets.set(type, assets);
  zombiePools.set(type, []);
  return assets;
}

function acquireZombieRig(type) {
  const assets = getZombieAssets(type);
  const pool = zombiePools.get(type);
  if (pool.length > 0) {
    const rig = pool.pop();
    rig.group.visible = true;
    scene.add(rig.group);
    return rig;
  }

  const s = ZOMBIE_CONFIG[type].scale;
  const group = new THREE.Group();

  const hipL = new THREE.Group();
  hipL.position.set(-0.17 * s, 0.74 * s, 0);
  const legL = new THREE.Mesh(assets.legGeo, assets.clothMat);
  legL.position.y = -0.32 * s;
  legL.castShadow = true;
  const bootL = new THREE.Mesh(assets.bootGeo, zombieSharedMats.boot);
  bootL.position.set(0, -0.64 * s, 0.04 * s);
  hipL.add(legL, bootL);

  const hipR = new THREE.Group();
  hipR.position.set(0.17 * s, 0.74 * s, 0);
  const legR = new THREE.Mesh(assets.legGeo, assets.clothMat);
  legR.position.y = -0.32 * s;
  legR.castShadow = true;
  const bootR = new THREE.Mesh(assets.bootGeo, zombieSharedMats.boot);
  bootR.position.set(0, -0.64 * s, 0.04 * s);
  hipR.add(legR, bootR);
  group.add(hipL, hipR);

  const torso = new THREE.Mesh(assets.torsoGeo, assets.clothMat);
  torso.position.y = 1.08 * s;
  torso.scale.set(1.1, 1, 0.72);
  torso.castShadow = true;
  group.add(torso);

  const head = new THREE.Mesh(assets.headGeo, assets.skinMat);
  head.position.y = 1.62 * s;
  head.scale.set(0.92, 1.05, 0.98);
  head.castShadow = true;
  const jaw = new THREE.Mesh(assets.jawGeo, assets.skinMat);
  jaw.position.set(0, 1.48 * s, 0.06 * s);
  group.add(head, jaw);

  const eyeL = new THREE.Mesh(assets.eyeGeo, assets.eyeMat);
  eyeL.position.set(-0.075 * s, 1.64 * s, 0.18 * s);
  const eyeR = new THREE.Mesh(assets.eyeGeo, assets.eyeMat);
  eyeR.position.set(0.075 * s, 1.64 * s, 0.18 * s);
  group.add(eyeL, eyeR);

  const armL = new THREE.Mesh(assets.armGeo, assets.skinMat);
  armL.position.set(-0.35 * s, 1.2 * s, 0.3 * s);
  armL.rotation.x = type === 'runner' ? -Math.PI / 3.2 : -Math.PI / 2.2;
  armL.castShadow = true;
  const armR = new THREE.Mesh(assets.armGeo, assets.skinMat);
  armR.position.set(0.35 * s, 1.2 * s, 0.3 * s);
  armR.rotation.x = type === 'runner' ? -Math.PI / 3.2 : -Math.PI / 2.2;
  armR.castShadow = true;
  group.add(armL, armR);

  if (type === 'shambler') {
    const wound = new THREE.Mesh(assets.woundGeo, zombieSharedMats.wound);
    wound.position.set(0.05 * s, 1.12 * s, 0.18 * s);
    group.add(wound);
  } else if (type === 'brute') {
    const pauldronL = new THREE.Mesh(assets.pauldronGeo, zombieSharedMats.armor);
    pauldronL.position.set(-0.38 * s, 1.38 * s, 0);
    const pauldronR = new THREE.Mesh(assets.pauldronGeo, zombieSharedMats.armor);
    pauldronR.position.set(0.38 * s, 1.38 * s, 0);
    const chestPlate = new THREE.Mesh(assets.chestPlateGeo, zombieSharedMats.armor);
    chestPlate.position.set(0, 1.16 * s, 0);
    group.add(pauldronL, pauldronR, chestPlate);
  } else if (type === 'spitter') {
    const sac1 = new THREE.Mesh(assets.sac1Geo, zombieSharedMats.sac);
    sac1.position.set(-0.14 * s, 1.24 * s, -0.22 * s);
    const sac2 = new THREE.Mesh(assets.sac2Geo, zombieSharedMats.sac);
    sac2.position.set(0.16 * s, 1.12 * s, -0.20 * s);
    group.add(sac1, sac2);
  } else if (type === 'exploder') {
    const core = new THREE.Mesh(assets.coreGeo, zombieSharedMats.core);
    core.position.set(0, 1.08 * s, 0.08 * s);
    group.add(core);
  } else if (type === 'phantom') {
    const hood = new THREE.Mesh(assets.hoodGeo, zombieSharedMats.hood);
    hood.position.set(0, 1.72 * s, -0.02 * s);
    group.add(hood);
  }

  scene.add(group);
  return { group, hipL, hipR };
}

function releaseZombieMesh(z) {
  scene.remove(z.mesh);
  z.mesh.visible = false;
  const pool = zombiePools.get(z.type);
  if (pool) pool.push({ group: z.mesh, hipL: z.hipL, hipR: z.hipR });
}

function spawnZombie() {
  const edge = Math.floor(Math.random() * 4);
  let x = 0, z = 0;
  const offset = (Math.random() - 0.5) * (ARENA_SIZE - 6);
  if (edge === 0) { x = offset; z = -HALF_ARENA; }
  else if (edge === 1) { x = offset; z = HALF_ARENA; }
  else if (edge === 2) { x = -HALF_ARENA; z = offset; }
  else { x = HALF_ARENA; z = offset; }

  const roll = Math.random();
  let type = 'shambler';
  if (!isHardcore && wave === 1) {
    if (roll > 0.75) type = 'runner';
  } else {
    if (roll > 0.86) type = 'exploder';
    else if (roll > 0.70) type = 'spitter';
    else if (roll > 0.52) type = 'runner';
    else if (wave >= 2 && roll > 0.38) type = 'phantom';
    else if (wave >= 2 && roll > 0.25) type = 'brute';
  }

  const mult = isHardcore ? 1 + (wave - 1) * 0.25 : 1 + (wave - 1) * 0.18;
  const cfg = ZOMBIE_CONFIG[type];
  const s = cfg.scale;
  const { group, hipL, hipR } = acquireZombieRig(type);

  group.position.set(x, 0, z);
  zombies.push({
    mesh: group, hipL, hipR, type, x, z,
    hp: cfg.hp * mult, speed: cfg.speed + wave * cfg.speedWave, radius: 0.6 * s,
    score: cfg.score, eyeColor: cfg.eye, phase: Math.random() * Math.PI * 2,
    spitTimer: 1.5 + Math.random() * 1.5
  });
}

function spawnParticles(x, y, z, color, count = 8) {
  const mat = getBasicMat(color);
  for (let i = 0; i < count; i++) {
    const mesh = acquirePooledMesh(pools.particles, SHARED_GEO.particle, mat);
    mesh.position.set(x, y, z);
    particles.push({ mesh, isCasing: false, vx: (Math.random() - 0.5) * 9, vy: 2 + Math.random() * 5, vz: (Math.random() - 0.5) * 9, life: 0.42 + Math.random() * 0.25 });
  }
}

function spawnPickup(x, z) {
  if (Math.random() > 0.24) return;
  const isHealth = Math.random() < 0.5;
  const mat = isHealth ? SHARED_MAT.pickupHealth : SHARED_MAT.pickupAmmo;
  const mesh = acquirePooledMesh(pools.pickups, SHARED_GEO.pickup, mat);
  mesh.position.set(x, 0.7, z);
  mesh.rotation.y = 0;
  pickups.push({ mesh, x, z, isHealth, life: 12 });
}

function resolveObstacles(entity, radius) {
  entity.x = Math.max(-HALF_ARENA, Math.min(HALF_ARENA, entity.x));
  entity.z = Math.max(-HALF_ARENA, Math.min(HALF_ARENA, entity.z));
  for (const obs of obstacles) {
    const dx = entity.x - obs.x, dz = entity.z - obs.z;
    const dist = Math.hypot(dx, dz), minDist = radius + obs.radius;
    if (dist < minDist && dist > 0.001) {
      const push = minDist - dist;
      entity.x += (dx / dist) * push;
      entity.z += (dz / dist) * push;
    }
  }
}

const hudCache = {
  hpWidth: '',
  hpText: '',
  dashWidth: '',
  scoreText: '',
  killsText: '',
  weaponName: '',
  ammoHtml: ''
};

function updateHUD() {
  const hpWidth = `${Math.max(0, (player.hp / player.maxHp) * 100)}%`;
  if (hudCache.hpWidth !== hpWidth) {
    hudCache.hpWidth = hpWidth;
    hpBar.style.width = hpWidth;
  }

  const nextHpText = `${Math.max(0, Math.ceil(player.hp))} / ${player.maxHp}`;
  if (hudCache.hpText !== nextHpText) {
    hudCache.hpText = nextHpText;
    hpText.textContent = nextHpText;
  }

  const dashWidth = `${(1 - Math.max(0, player.dashCooldown / player.dashMaxCooldown)) * 100}%`;
  if (hudCache.dashWidth !== dashWidth) {
    hudCache.dashWidth = dashWidth;
    dashBar.style.width = dashWidth;
  }

  const nextScore = String(score).padStart(6, '0');
  if (hudCache.scoreText !== nextScore) {
    hudCache.scoreText = nextScore;
    scoreText.textContent = nextScore;
  }

  const nextKills = `${kills} KILLS`;
  if (hudCache.killsText !== nextKills) {
    hudCache.killsText = nextKills;
    killsText.textContent = nextKills;
  }

  const w = WEAPONS[player.weaponIdx];
  const nextWeaponName = `${w.name} [1-4]`;
  if (hudCache.weaponName !== nextWeaponName) {
    hudCache.weaponName = nextWeaponName;
    weaponNameEl.textContent = nextWeaponName;
  }

  const nextAmmoHtml = w.type === 'melee' ? '∞' : `${w.ammo} <span class="muted">/ ${w.maxAmmo}</span>`;
  if (hudCache.ammoHtml !== nextAmmoHtml) {
    hudCache.ammoHtml = nextAmmoHtml;
    ammoText.innerHTML = nextAmmoHtml;
  }
}

function stepSimulation(dt) {
  if (waveBannerTimer > 0) {
    waveBannerTimer -= dt;
    if (waveBannerTimer <= 0) waveBanner.classList.add('hidden');
  }

  if (flashTimer > 0) {
    flashTimer -= dt;
    if (flashTimer <= 0) playerMesh.userData.flashMesh.visible = false;
  }

  player.fireCooldown -= dt;
  if (!isMouseDown || player.reloading) {
    player.fireCooldown = Math.max(0, player.fireCooldown);
  }
  player.dashCooldown = Math.max(0, player.dashCooldown - dt);
  player.invulnTimer = Math.max(0, player.invulnTimer - dt);
  playerMesh.userData.muzzleLight.intensity = Math.max(0, playerMesh.userData.muzzleLight.intensity - dt * 65);

  if (playerMesh.userData.swingTimer > 0) {
    playerMesh.userData.swingTimer -= dt;
    playerMesh.userData.shoulderR.rotation.y = Math.sin(playerMesh.userData.swingTimer * 30) * 1.4;
  } else {
    playerMesh.userData.shoulderR.rotation.y = 0;
  }

  if (player.reloading) {
    player.reloadTimer -= dt;
    if (player.reloadTimer <= 0) {
      player.reloading = false;
      player.fireCooldown = 0;
      WEAPONS[player.weaponIdx].ammo = WEAPONS[player.weaponIdx].maxAmmo;
      reloadHint.classList.add('hidden');
    }
  }

  let isMoving = false;
  if (player.dashTimer > 0) {
    player.dashTimer -= dt;
    player.x += player.dashDirX * 24 * dt;
    player.z += player.dashDirZ * 24 * dt;
    isMoving = true;
  } else {
    let mx = 0, mz = 0;
    if (keys['w'] || keys['arrowup']) mz -= 1;
    if (keys['s'] || keys['arrowdown']) mz += 1;
    if (keys['a'] || keys['arrowleft']) mx -= 1;
    if (keys['d'] || keys['arrowright']) mx += 1;
    if (mx !== 0 || mz !== 0) {
      isMoving = true;
      const len = Math.hypot(mx, mz);
      player.x += (mx / len) * player.speed * dt;
      player.z += (mz / len) * player.speed * dt;
    }
  }
  resolveObstacles(player, 0.6);
  playerMesh.position.set(player.x, 0, player.z);

  if (isMoving) {
    playerMesh.userData.walkPhase += dt * 15;
    const swing = Math.sin(playerMesh.userData.walkPhase) * 0.7;
    playerMesh.userData.hipL.rotation.x = swing;
    playerMesh.userData.hipR.rotation.x = -swing;
  } else {
    playerMesh.userData.hipL.rotation.x = 0;
    playerMesh.userData.hipR.rotation.x = 0;
  }

  raycaster.setFromCamera(mouse, camera);
  if (raycaster.ray.intersectPlane(groundPlane, aimPoint)) {
    playerMesh.rotation.y = Math.atan2(aimPoint.x - player.x, aimPoint.z - player.z);
  }

  if (isMouseDown) {
    while (player.fireCooldown <= 0 && !player.reloading && gameState === 'PLAYING') {
      attack();
      if (player.reloading) break;
    }
  }

  if (zombiesToSpawn > 0) {
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnZombie();
      zombiesToSpawn--;
      spawnTimer = isHardcore
        ? Math.max(0.18, 0.75 - wave * 0.06)
        : Math.max(0.32, 1.35 - wave * 0.1);
    }
  } else if (zombies.length === 0) {
    showBuffSelection();
  }

  // Player Bullets
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    const prevX = b.x;
    const prevZ = b.z;
    b.x += b.vx * dt;
    b.z += b.vz * dt;
    b.life -= dt;
    b.mesh.position.set(b.x, 1.12, b.z);

    const res = resolveSweptProjectile({
      x0: prevX,
      z0: prevZ,
      x1: b.x,
      z1: b.z,
      halfArena: HALF_ARENA,
      obstacles,
      targets: zombies,
      targetRadiusPad: 0.25,
      pierce: b.pierce,
      alreadyHit: b.hitSet
    });

    for (const hit of res.hits) {
      const idx = zombies.indexOf(hit.target);
      if (idx !== -1 && !b.hitSet.has(hit.target)) {
        b.hitSet.add(hit.target);
        damageZombie(idx, b.damage);
      }
    }

    if (res.hitObstacle) {
      spawnParticles(res.blockX, 1.1, res.blockZ, 0xffe484, 5);
    }

    const remove = b.life <= 0 || res.blocked || (!b.pierce && res.hits.length > 0);
    if (remove) {
      releasePooledMesh(pools.bullets, b.mesh);
      bullets.splice(i, 1);
    }
  }

  // Spitter Acid Projectiles
  for (let i = enemyBullets.length - 1; i >= 0; i--) {
    const eb = enemyBullets[i];
    const prevX = eb.x;
    const prevZ = eb.z;
    eb.x += eb.vx * dt;
    eb.z += eb.vz * dt;
    eb.life -= dt;
    eb.mesh.position.set(eb.x, 1.0, eb.z);

    const res = resolveSweptProjectile({
      x0: prevX,
      z0: prevZ,
      x1: eb.x,
      z1: eb.z,
      halfArena: HALF_ARENA,
      obstacles,
      targets: [{ x: player.x, z: player.z, radius: 0.75 }],
      pierce: false
    });

    let remove = eb.life <= 0 || res.blocked;
    if (res.hitObstacle) {
      spawnParticles(res.blockX, 1.0, res.blockZ, 0x8cff00, 4);
    }
    if (res.hits.length > 0) {
      remove = true;
      if (player.invulnTimer <= 0) {
        player.hp -= 14;
        player.invulnTimer = 0.4;
        shakeIntensity = 0.35;
        if (player.hp <= 0) gameOver();
      }
    }
    if (remove) {
      releasePooledMesh(pools.enemyBullets, eb.mesh);
      enemyBullets.splice(i, 1);
    }
  }

  // Zombies
  for (const z of zombies) {
    const dx = player.x - z.x, dz = player.z - z.z;
    const dist = Math.hypot(dx, dz) || 1;

    if (z.type === 'spitter' && dist < 13) {
      z.spitTimer -= dt;
      if (z.spitTimer <= 0) {
        z.spitTimer = 2.2;
        const mesh = acquirePooledMesh(pools.enemyBullets, SHARED_GEO.enemyBullet, SHARED_MAT.enemyBullet);
        mesh.position.set(z.x, 1.1, z.z);
        enemyBullets.push({ mesh, x: z.x, z: z.z, vx: (dx / dist) * 14, vz: (dz / dist) * 14, life: 2.0 });
      }
    } else {
      z.x += (dx / dist) * z.speed * dt;
      z.z += (dz / dist) * z.speed * dt;
      resolveObstacles(z, z.radius);
    }

    z.phase += dt * z.speed * 2.5;
    const swing = Math.sin(z.phase) * 0.7;
    z.hipL.rotation.x = swing;
    z.hipR.rotation.x = -swing;
    z.mesh.position.set(z.x, 0, z.z);
    z.mesh.rotation.y = Math.atan2(dx, dz);

    if (dist < z.radius + 0.65 && player.invulnTimer <= 0) {
      player.hp -= z.type === 'brute' ? 24 : 18;
      player.invulnTimer = 0.5;
      shakeIntensity = 0.45;
      spawnParticles(player.x, 1.0, player.z, 0xff2a6d, 10);
      if (player.hp <= 0) { gameOver(); break; }
    }
  }

  for (let i = pickups.length - 1; i >= 0; i--) {
    const p = pickups[i];
    p.life -= dt;
    p.mesh.rotation.y += dt * 2.5;
    if (Math.hypot(player.x - p.x, player.z - p.z) < 1.2) {
      if (p.isHealth) player.hp = Math.min(player.maxHp, player.hp + 25);
      else {
        const w = WEAPONS[player.weaponIdx];
        if (w.type === 'gun') w.ammo = w.maxAmmo;
      }
      sfx.playPickup();
      releasePooledMesh(pools.pickups, p.mesh);
      pickups.splice(i, 1);
      continue;
    }
    if (p.life <= 0) {
      releasePooledMesh(pools.pickups, p.mesh);
      pickups.splice(i, 1);
    }
  }

  for (let i = particles.length - 1; i >= 0; i--) {
    const pt = particles[i];
    pt.life -= dt;
    pt.vy -= 14 * dt;
    pt.mesh.position.x += pt.vx * dt;
    pt.mesh.position.y = Math.max(0.05, pt.mesh.position.y + pt.vy * dt);
    pt.mesh.position.z += pt.vz * dt;
    if (pt.life <= 0) {
      releasePooledMesh(pt.isCasing ? pools.casings : pools.particles, pt.mesh);
      particles.splice(i, 1);
    }
  }

  updateHUD();
}

let lastTime = performance.now();

function animate(now) {
  requestAnimationFrame(animate);
  const frameDt = Math.min((now - lastTime) / 1000, 0.1);
  lastTime = now;

  if (gameState === 'PLAYING') {
    accumulator = advanceFixedTimestep(accumulator, frameDt, stepSimulation, FIXED_DT);
  }

  shakeIntensity = Math.max(0, shakeIntensity - frameDt * 1.8);
  camera.position.x += (player.x * 0.85 - camera.position.x) * 0.1 + (Math.random() - 0.5) * shakeIntensity;
  camera.position.z += (player.z * 0.85 + 15 - camera.position.z) * 0.1 + (Math.random() - 0.5) * shakeIntensity;
  camera.lookAt(player.x * 0.85, 0, player.z * 0.85);

  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
