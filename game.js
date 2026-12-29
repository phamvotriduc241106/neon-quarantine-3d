import * as THREE from 'three';
import { createAsphaltTextures, createConcreteTexture, createCrateTexture } from './textures.js';
import { sfx } from './audio.js';
import {
  resolveSweptProjectile,
  resolveEntityObstacles,
  separateEntities,
  hasLineOfSight,
  computeObstacleAvoidance
} from './physics.js';
import {
  FIXED_DT,
  advanceFixedTimestep,
  pickUpgradeChoices,
  computeShotgunFalloff,
  isActiveReloadSweetSpot,
  computeWavePlan,
  findSafeSpawnPoint
} from './simulation.js';

const ARENA_SIZE = 44;
const HALF_ARENA = ARENA_SIZE / 2 - 1.2;
const BEST_STORAGE_KEY = 'neon_quarantine_best';

// DOM elements
const container = document.getElementById('game-container');
const hud = document.getElementById('hud');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlayDesc = document.getElementById('overlay-desc');
const bestRecordEl = document.getElementById('best-record');
const newRecordBadge = document.getElementById('new-record-badge');
const finalStats = document.getElementById('final-stats');
const finalScore = document.getElementById('final-score');
const finalWave = document.getElementById('final-wave');
const finalKills = document.getElementById('final-kills');
const finalTime = document.getElementById('final-time');
const finalAcc = document.getElementById('final-acc');
const finalDmg = document.getElementById('final-dmg');
const startBtn = document.getElementById('start-btn');
const hardcoreToggle = document.getElementById('hardcore-toggle');

const hurtVignette = document.getElementById('hurt-vignette');
const worldHud = document.getElementById('world-hud');
const offscreenContainer = document.getElementById('offscreen-indicators');
const hitmarkerEl = document.getElementById('hitmarker');

const hpBar = document.getElementById('hp-bar');
const hpText = document.getElementById('hp-text');
const dashBar = document.getElementById('dash-bar');
const dashPipsEl = document.getElementById('dash-pips');
const waveNum = document.getElementById('wave-num');
const enemiesRemainingEl = document.getElementById('enemies-remaining');
const hardcoreBadge = document.getElementById('hardcore-badge');
const waveModifierEl = document.getElementById('wave-modifier');
const waveBanner = document.getElementById('wave-banner');
const bossBarWrap = document.getElementById('boss-bar-wrap');
const bossNameEl = document.getElementById('boss-name');
const bossHpBar = document.getElementById('boss-hp-bar');
const scoreText = document.getElementById('score-text');
const comboText = document.getElementById('combo-text');
const killsText = document.getElementById('kills-text');
const muteBtn = document.getElementById('mute-btn');
const weaponNameEl = document.getElementById('weapon-name');
const ammoText = document.getElementById('ammo-text');
const reloadBarWrap = document.getElementById('reload-bar-wrap');
const reloadBarFill = document.getElementById('reload-bar-fill');
const reloadHint = document.getElementById('reload-hint');
const weaponSlots = document.querySelectorAll('.weapon-slot');
const buffModal = document.getElementById('buff-modal');
const buffCardsEl = document.getElementById('buff-cards');
const pauseModal = document.getElementById('pause-modal');
const volumeSlider = document.getElementById('volume-slider');
const pauseMuteBtn = document.getElementById('pause-mute-btn');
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
const arenaFog = new THREE.FogExp2(0x04070f, 0.02);
scene.fog = arenaFog;

const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 140);
camera.position.set(0, 25, 18);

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

// Crates (AABB half-extents match visual 2.2x2.2x2.2 geometry exactly)
const crateTex = createCrateTexture();
const crateMat = new THREE.MeshStandardMaterial({ map: crateTex, roughness: 0.45, metalness: 0.4 });
const obstacles = [];
[[-8, -8], [8, -8], [-8, 8], [8, 8], [0, -13], [0, 13], [-13, 0], [13, 0]].forEach(([x, z]) => {
  const crate = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.2, 2.2), crateMat);
  crate.position.set(x, 1.1, z);
  crate.castShadow = true;
  crate.receiveShadow = true;
  scene.add(crate);
  obstacles.push({ x, z, halfW: 1.1, halfD: 1.1 });
});

// Weapons Config — distinct tactical roles
const WEAPONS = [
  { id: 'sword', name: 'CYBER SWORD', type: 'melee', damage: 52, rate: 0.38, range: 2.8, arc: 1.05, moveMult: 1.04, ammo: Infinity, maxAmmo: Infinity, reload: 0, color: 0x00f0ff },
  { id: 'smg', name: 'PULSE SMG', type: 'gun', damage: 16, rate: 0.085, speed: 40, spread: 0.085, pellets: 1, pierce: false, moveMult: 1.1, bonusCrit: 0, ammo: 36, maxAmmo: 36, reload: 1.0, color: 0xffe484 },
  { id: 'sniper', name: 'RAIL SNIPER', type: 'gun', damage: 145, rate: 0.72, speed: 72, spread: 0.004, pellets: 1, pierce: true, moveMult: 0.94, bonusCrit: 0.25, ammo: 6, maxAmmo: 6, reload: 1.45, color: 0x00f0ff },
  { id: 'shotgun', name: 'RIOT SHOTGUN', type: 'gun', damage: 22, rate: 0.6, speed: 36, spread: 0.3, pellets: 6, pierce: false, moveMult: 0.98, bonusCrit: 0, falloff: true, ammo: 8, maxAmmo: 8, reload: 1.25, color: 0xff8c42 }
];

// Humanoid Player Rig with Hip-Pivoted Legs, 4 Distinct Weapon Models & Dash Ring
function createHumanoidPlayer() {
  const group = new THREE.Group();
  const armorMat = new THREE.MeshStandardMaterial({ color: 0x1e2c3d, roughness: 0.45, metalness: 0.55 });
  const clothMat = new THREE.MeshStandardMaterial({ color: 0x2b3642, roughness: 0.75 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xc99c7c, roughness: 0.65 });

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

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.72, 0.36), armorMat);
  torso.position.y = 1.12;
  torso.castShadow = true;
  group.add(torso);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 12), skinMat);
  head.position.y = 1.68;
  head.castShadow = true;
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), armorMat);
  helmet.position.y = 1.71;
  helmet.castShadow = true;
  const visorMat = new THREE.MeshStandardMaterial({ color: 0x00f0ff, emissive: 0x00f0ff, emissiveIntensity: 2.4 });
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.12), visorMat);
  visor.position.set(0, 1.68, 0.2);
  group.add(head, helmet, visor);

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

  // Distinct weapon meshes
  const gunMat = new THREE.MeshStandardMaterial({ color: 0x18202c, metalness: 0.85, roughness: 0.22 });
  const smgMesh = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.72), gunMat);
  smgMesh.position.set(0.28, 1.12, 0.56);
  smgMesh.castShadow = true;

  const sniperMesh = new THREE.Group();
  const sniperBody = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 1.35), gunMat);
  const sniperRail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 1.15), new THREE.MeshBasicMaterial({ color: 0x00f0ff }));
  sniperRail.position.set(0, 0.09, 0.1);
  sniperMesh.add(sniperBody, sniperRail);
  sniperMesh.position.set(0.28, 1.12, 0.75);

  const shotgunMesh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, 0.92), new THREE.MeshStandardMaterial({ color: 0x3b2820, metalness: 0.7, roughness: 0.35 }));
  shotgunMesh.position.set(0.28, 1.12, 0.6);
  shotgunMesh.castShadow = true;

  const swordMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 0.12, 1.45),
    new THREE.MeshStandardMaterial({ color: 0x00f0ff, emissive: 0x00f0ff, emissiveIntensity: 1.4, metalness: 0.9, roughness: 0.1 })
  );
  swordMesh.position.set(0.34, 1.12, 0.85);
  shoulderR.add(swordMesh);
  group.add(smgMesh, sniperMesh, shotgunMesh);

  // Dash i-frame ring indicator
  const dashRing = new THREE.Mesh(
    new THREE.RingGeometry(0.7, 0.92, 24),
    new THREE.MeshBasicMaterial({ color: 0x00f0ff, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
  );
  dashRing.rotation.x = -Math.PI / 2;
  dashRing.position.y = 0.08;
  dashRing.visible = false;
  group.add(dashRing);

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

  group.userData = {
    hipL, hipR, shoulderR, visorMat, dashRing,
    weaponMeshes: { sword: swordMesh, smg: smgMesh, sniper: sniperMesh, shotgun: shotgunMesh },
    muzzleLight, flashMesh, walkPhase: 0, swingTimer: 0
  };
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

let gameState = 'MENU';
let stateBeforePause = 'PLAYING';
let isMouseDown = false;
let isHardcore = false;
let shakeIntensity = 0;
let accumulator = 0;
let flashTimer = 0;
let waveBannerTimer = 0;
let hurtFlashTimer = 0;
let hitmarkerTimer = 0;
let hitmarkerCrit = false;

const tutorialDone = { move: false, aim: false, shoot: false, reload: false, dash: false, switch: false };
let aimOrigin = null;

// Shared geometries, materials, and object pools
const SHARED_GEO = {
  bulletNormal: new THREE.BoxGeometry(0.08, 0.08, 0.78),
  bulletPierce: new THREE.BoxGeometry(0.08, 0.08, 1.65),
  enemyBullet: new THREE.SphereGeometry(0.2, 6, 6),
  particle: new THREE.BoxGeometry(0.12, 0.12, 0.12),
  casing: new THREE.CylinderGeometry(0.03, 0.03, 0.1, 6),
  pickup: new THREE.OctahedronGeometry(0.36),
  ring: new THREE.RingGeometry(0.82, 1.0, 24),
  tracer: new THREE.BoxGeometry(0.08, 0.08, 1.0)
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

const ringMatCache = new Map();
function getRingMat(color) {
  let mat = ringMatCache.get(color);
  if (!mat) {
    mat = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.72 });
    ringMatCache.set(color, mat);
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
  pickups: [],
  rings: [],
  tracers: []
};

function acquirePooledMesh(pool, geometry, material) {
  const mesh = pool.pop() || new THREE.Mesh(geometry, material);
  mesh.geometry = geometry;
  mesh.material = material;
  mesh.visible = true;
  mesh.scale.set(1, 1, 1);
  mesh.rotation.set(0, 0, 0);
  scene.add(mesh);
  return mesh;
}

function releasePooledMesh(pool, mesh) {
  scene.remove(mesh);
  mesh.visible = false;
  pool.push(mesh);
}

// Persistent Records
function loadBestRecord() {
  try {
    const raw = localStorage.getItem(BEST_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveBestRecord(rec) {
  try { localStorage.setItem(BEST_STORAGE_KEY, JSON.stringify(rec)); } catch {}
}

function renderBestRecordOnMenu() {
  const best = loadBestRecord();
  if (best && best.score > 0) {
    bestRecordEl.textContent = `PERSONAL BEST: ${best.score.toLocaleString()} PTS • WAVE ${best.wave} • ${best.kills} KILLS${best.hardcore ? ' (HC)' : ''}`;
    bestRecordEl.classList.remove('hidden');
  } else {
    bestRecordEl.classList.add('hidden');
  }
}

function syncAudioUI() {
  volumeSlider.value = String(sfx.volume);
  muteBtn.textContent = sfx.muted ? 'MUTED' : 'SFX';
  muteBtn.classList.toggle('muted', sfx.muted);
  pauseMuteBtn.textContent = sfx.muted ? 'UNMUTE' : 'MUTE';
  pauseMuteBtn.classList.toggle('muted', sfx.muted);
}

// Player & Run State
const player = {
  x: 0, z: 0, vx: 0, vz: 0,
  hp: 100, maxHp: 100, speed: 8.5,
  weaponIdx: 1, swapTimer: 0,
  reloading: false, reloadTimer: 0, reloadDuration: 1, activeReloadLocked: false, activeReloadBoost: false,
  fireCooldown: 0,
  dashCharges: 1, maxDashCharges: 1, dashRechargeTimer: 0, dashMaxCooldown: 2.2,
  dashTimer: 0, dashDirX: 0, dashDirZ: 0, dashInvulnTimer: 0, dashHitSet: new Set(),
  dmgMult: 1, rateMult: 1, reloadMult: 1,
  pierceAll: false, ricochetCount: 0, explosiveLevel: 0,
  lifesteal: 0, dashShock: false, swordArcMult: 1, swordRangeMult: 1, swordDmgMult: 1,
  critChance: 0.08, frostLevel: 0, secondWindReady: false
};

let score = 0, kills = 0, wave = 1;
let wavePlan = computeWavePlan(1, false);
let zombiesToSpawn = 0, spawnTimer = 0;
let comboCount = 0, comboTimer = 0;
let timeSurvived = 0, shotsFired = 0, shotsHit = 0, damageDealt = 0;
let perkStacks = {};
let activeBuffChoices = [];

const bullets = [], enemyBullets = [], zombies = [], particles = [], pickups = [];
const pendingSpawns = [], tracers = [], floatingTexts = [];
const enemyHpBarEls = new Map();
const offscreenPool = [];
const floatingTextPool = [];
const projVec = new THREE.Vector3();

function clearDomOverlays() {
  for (const el of enemyHpBarEls.values()) el.remove();
  enemyHpBarEls.clear();
  while (floatingTexts.length) floatingTexts.pop().el.remove();
  while (floatingTextPool.length) floatingTextPool.pop().remove();
  while (offscreenPool.length) offscreenPool.pop().remove();
  offscreenContainer.innerHTML = '';
}

function clearAllEntities() {
  while (bullets.length) releasePooledMesh(pools.bullets, bullets.pop().mesh);
  while (enemyBullets.length) releasePooledMesh(pools.enemyBullets, enemyBullets.pop().mesh);
  while (particles.length) {
    const pt = particles.pop();
    releasePooledMesh(pt.isCasing ? pools.casings : pools.particles, pt.mesh);
  }
  while (pickups.length) releasePooledMesh(pools.pickups, pickups.pop().mesh);
  while (pendingSpawns.length) releasePooledMesh(pools.rings, pendingSpawns.pop().ringMesh);
  while (tracers.length) releasePooledMesh(pools.tracers, tracers.pop().mesh);
  while (zombies.length) releaseZombieMesh(zombies.pop());
  clearDomOverlays();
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
  if (Object.values(tutorialDone).every(Boolean)) tutorialPromptsEl.classList.add('hidden');
}

function selectWeapon(idx, isUserSwitch = false) {
  if (idx < 0 || idx >= WEAPONS.length) return;
  if (isUserSwitch && idx === player.weaponIdx) return;
  if (isUserSwitch) {
    markTutorialDone('switch');
    player.swapTimer = 0.18;
    player.activeReloadBoost = false;
    player.activeReloadLocked = false;
  }
  player.weaponIdx = idx;
  player.reloading = false;
  player.reloadTimer = 0;
  reloadHint.classList.add('hidden');
  reloadBarWrap.classList.add('hidden');
  weaponSlots.forEach((el, i) => {
    el.classList.toggle('active', i === idx);
    const wSlot = WEAPONS[i];
    el.classList.toggle('empty', wSlot.type === 'gun' && wSlot.ammo === 0);
  });
  const w = WEAPONS[idx];
  Object.entries(playerMesh.userData.weaponMeshes).forEach(([id, mesh]) => {
    mesh.visible = id === w.id;
  });
  updateHUD();
}

weaponSlots.forEach((el, idx) => el.addEventListener('click', () => {
  if (gameState === 'PLAYING') selectWeapon(idx, true);
}));

muteBtn.addEventListener('click', () => { sfx.toggleMute(); syncAudioUI(); });
pauseMuteBtn.addEventListener('click', () => { sfx.toggleMute(); syncAudioUI(); });
volumeSlider.addEventListener('input', (e) => {
  sfx.setVolume(e.target.value);
  if (sfx.muted && Number(e.target.value) > 0) sfx.setMuted(false);
  syncAudioUI();
});

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if ((k === 'escape' || k === 'p') && !e.repeat) {
    if (gameState === 'PLAYING' || gameState === 'BUFF') { pauseGame(); return; }
    if (gameState === 'PAUSED') { resumeGame(); return; }
  }
  if (gameState === 'BUFF' && !e.repeat) {
    const num = Number(k);
    if (num >= 1 && num <= activeBuffChoices.length) {
      applyBuffChoice(activeBuffChoices[num - 1]);
      return;
    }
  }
  keys[k] = true;
  if (gameState === 'PLAYING') {
    if (k === 'w' || k === 'a' || k === 's' || k === 'd' ||
        k === 'arrowup' || k === 'arrowdown' || k === 'arrowleft' || k === 'arrowright') {
      markTutorialDone('move');
    }
    if (k === '1') selectWeapon(0, true);
    if (k === '2') selectWeapon(1, true);
    if (k === '3') selectWeapon(2, true);
    if (k === '4') selectWeapon(3, true);
    if (k === 'r' && !e.repeat) {
      if (player.reloading) tryActiveReload();
      else {
        const w = WEAPONS[player.weaponIdx];
        if (w.type === 'gun' && w.ammo < w.maxAmmo) startReload();
      }
    }
    if (k === ' ') { e.preventDefault(); tryDash(); }
  }
});
window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
window.addEventListener('mousemove', (e) => {
  mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
  mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
  hitmarkerEl.style.left = `${e.clientX}px`;
  hitmarkerEl.style.top = `${e.clientY}px`;
  if (gameState === 'PLAYING' && !tutorialDone.aim) {
    if (!aimOrigin) aimOrigin = { x: e.clientX, y: e.clientY };
    else if (Math.hypot(e.clientX - aimOrigin.x, e.clientY - aimOrigin.y) >= 24) markTutorialDone('aim');
  }
});
window.addEventListener('mousedown', (e) => { if (e.button === 0) isMouseDown = true; });
window.addEventListener('mouseup', (e) => { if (e.button === 0) isMouseDown = false; });
window.addEventListener('blur', () => {
  clearHeldInputs();
  if (gameState === 'PLAYING') pauseGame();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearHeldInputs();
    if (gameState === 'PLAYING') pauseGame();
    else sfx.pauseMusic();
  }
});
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
  hurtFlashTimer = 0;
  hitmarkerTimer = 0;
  shakeIntensity = 0;
  arenaFog.density = 0.02;

  player.x = 0; player.z = 0; player.vx = 0; player.vz = 0;
  player.hp = 100; player.maxHp = 100; player.speed = 8.5;
  player.swapTimer = 0;
  player.reloading = false; player.reloadTimer = 0; player.reloadDuration = 1;
  player.activeReloadLocked = false; player.activeReloadBoost = false;
  player.fireCooldown = 0;
  player.dashCharges = 1; player.maxDashCharges = 1; player.dashRechargeTimer = 0; player.dashMaxCooldown = 2.2;
  player.dashTimer = 0; player.dashInvulnTimer = 0; player.dashHitSet.clear();
  player.dmgMult = 1; player.rateMult = 1; player.reloadMult = 1;
  player.pierceAll = false; player.ricochetCount = 0; player.explosiveLevel = 0;
  player.lifesteal = 0; player.dashShock = false;
  player.swordArcMult = 1; player.swordRangeMult = 1; player.swordDmgMult = 1;
  player.critChance = 0.08; player.frostLevel = 0; player.secondWindReady = false;

  playerMesh.position.set(0, 0, 0);
  playerMesh.rotation.y = 0;
  playerMesh.userData.flashMesh.visible = false;
  playerMesh.userData.muzzleLight.intensity = 0;
  playerMesh.userData.swingTimer = 0;
  playerMesh.userData.shoulderR.rotation.y = 0;
  playerMesh.userData.hipL.rotation.x = 0;
  playerMesh.userData.hipR.rotation.x = 0;
  playerMesh.userData.dashRing.visible = false;
  playerMesh.userData.visorMat.emissive.setHex(0x00f0ff);

  WEAPONS.forEach((w) => { if (w.type === 'gun') w.ammo = w.maxAmmo; });
  score = 0; kills = 0; wave = 1;
  comboCount = 0; comboTimer = 0;
  timeSurvived = 0; shotsFired = 0; shotsHit = 0; damageDealt = 0;
  perkStacks = {};
  activeBuffChoices = [];
  zombiesToSpawn = 0; spawnTimer = 0;
  hurtVignette.style.opacity = '0';
  hitmarkerEl.classList.remove('active', 'crit');
  bossBarWrap.classList.add('hidden');
  waveModifierEl.classList.add('hidden');
  newRecordBadge.classList.add('hidden');
}

function startGame() {
  isHardcore = Boolean(hardcoreToggle?.checked);
  resetRunState();
  sfx.startMusic();
  gameState = 'PLAYING';
  stateBeforePause = 'PLAYING';
  overlay.classList.add('hidden');
  buffModal.classList.add('hidden');
  pauseModal.classList.add('hidden');
  hud.classList.remove('hidden');
  hardcoreBadge.classList.toggle('hidden', !isHardcore);

  selectWeapon(1, false);
  resetTutorialPrompts();
  startWave(1);
  updateHUD();
  lastTime = performance.now();
}

function pauseGame() {
  if (gameState !== 'PLAYING' && gameState !== 'BUFF') return;
  stateBeforePause = gameState;
  gameState = 'PAUSED';
  clearHeldInputs();
  sfx.pauseMusic();
  pauseModal.classList.remove('hidden');
}

function resumeGame() {
  if (gameState !== 'PAUSED') return;
  pauseModal.classList.add('hidden');
  clearHeldInputs();
  gameState = stateBeforePause;
  if (gameState === 'PLAYING') sfx.resumeMusic();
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
  renderBestRecordOnMenu();
}

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function gameOver() {
  if (gameState === 'GAMEOVER') return;
  sfx.stopMusic();
  sfx.playGameOver();
  gameState = 'GAMEOVER';
  clearHeldInputs();
  hud.classList.add('hidden');
  buffModal.classList.add('hidden');
  pauseModal.classList.add('hidden');
  overlay.classList.remove('hidden');
  overlayTitle.innerHTML = 'SECTOR<br/>OVERRUN';
  overlayDesc.textContent = 'Your vitals flatlined. Ready for redeployment?';

  const best = loadBestRecord();
  const isNewRecord = !best || score > best.score;
  if (isNewRecord && score > 0) {
    saveBestRecord({ score, wave, kills, hardcore: isHardcore });
    newRecordBadge.classList.remove('hidden');
  } else {
    newRecordBadge.classList.add('hidden');
  }
  renderBestRecordOnMenu();

  finalStats.classList.remove('hidden');
  finalScore.textContent = score.toLocaleString();
  finalWave.textContent = wave;
  finalKills.textContent = kills;
  finalTime.textContent = formatTime(timeSurvived);
  const acc = shotsFired > 0 ? Math.round((shotsHit / shotsFired) * 100) : 0;
  finalAcc.textContent = `${acc}%`;
  finalDmg.textContent = Math.round(damageDealt).toLocaleString();
  startBtn.textContent = 'REDEPLOY';
}

function startWave(w) {
  wave = w;
  wavePlan = computeWavePlan(w, isHardcore);
  zombiesToSpawn = wavePlan.totalSpawns;
  spawnTimer = wavePlan.initialDelay;
  arenaFog.density = wavePlan.modifier.fogDensity;

  if (wavePlan.modifier.name) {
    waveModifierEl.textContent = `${wavePlan.modifier.name} — ${wavePlan.modifier.desc}`;
    waveModifierEl.classList.remove('hidden');
  } else {
    waveModifierEl.classList.add('hidden');
  }

  waveNum.textContent = String(w).padStart(2, '0');
  if (wavePlan.isBossWave) {
    waveBanner.textContent = `WAVE ${String(w).padStart(2, '0')} // APEX WARDEN`;
    queueSpawn('boss');
  } else if (isHardcore) {
    waveBanner.textContent = `WAVE ${String(w).padStart(2, '0')} // HARDCORE`;
  } else {
    waveBanner.textContent = `WAVE ${String(w).padStart(2, '0')} INCOMING`;
  }
  waveBanner.classList.remove('hidden');
  waveBannerTimer = 2.4;
}

const BUFF_POOL = [
  { id: 'dmg', rarity: 'common', maxStacks: 5, title: '+20% WEAPON DAMAGE', desc: 'All weapons deal 20% more damage.', apply: () => { player.dmgMult += 0.2; } },
  { id: 'rate', rarity: 'common', maxStacks: 4, title: '+18% FIRE & SWING RATE', desc: 'Attack and slash 18% faster.', apply: () => { player.rateMult /= 1.18; } },
  { id: 'hp', rarity: 'common', maxStacks: 5, title: '+35 MAX HP & HEAL', desc: 'Increase max health by 35 and restore full vitals.', apply: () => { player.maxHp += 35; player.hp = player.maxHp; } },
  { id: 'speed', rarity: 'common', maxStacks: 3, title: '+15% MOVE SPEED', desc: 'Sprint faster to kite hordes.', apply: () => { player.speed *= 1.15; } },
  { id: 'reload', rarity: 'common', maxStacks: 3, title: '+30% RELOAD SPEED', desc: 'Reload all firearms faster.', apply: () => { player.reloadMult /= 1.3; } },
  { id: 'crit', rarity: 'common', maxStacks: 4, title: 'WEAK-POINT OPTICS', desc: '+15% critical hit chance (2× damage).', apply: () => { player.critChance += 0.15; } },
  { id: 'pierce', rarity: 'rare', maxStacks: 1, title: 'PIERCING ROUNDS', desc: 'All bullets pierce through multiple enemies.', apply: () => { player.pierceAll = true; } },
  { id: 'ricochet', rarity: 'rare', maxStacks: 2, title: 'RICOCHET ROUNDS', desc: 'Bullets bounce off walls and crates (+1 bounce).', apply: () => { player.ricochetCount += 1; } },
  { id: 'lifesteal', rarity: 'rare', maxStacks: 3, title: 'SIPHON NANITES', desc: 'Restore +3 HP on every enemy kill.', apply: () => { player.lifesteal += 3; } },
  { id: 'dash_charge', rarity: 'rare', maxStacks: 2, title: 'TWIN THRUSTERS', desc: '+1 dash charge and 15% faster recharge.', apply: () => { player.maxDashCharges += 1; player.dashCharges += 1; player.dashMaxCooldown *= 0.85; } },
  { id: 'dash_shock', rarity: 'rare', maxStacks: 1, title: 'PHASE SURGE', desc: 'Dashing shocks and knocks back nearby zombies.', apply: () => { player.dashShock = true; } },
  { id: 'sword_arc', rarity: 'rare', maxStacks: 2, title: 'PLASMA CLEAVE', desc: '+25% sword range, +30% arc, +25% melee damage.', apply: () => { player.swordRangeMult *= 1.25; player.swordArcMult *= 1.3; player.swordDmgMult += 0.25; } },
  { id: 'frost', rarity: 'rare', maxStacks: 2, title: 'CRYO ROUNDS', desc: 'Hits slow enemies by 30% for 2 seconds.', apply: () => { player.frostLevel += 1; } },
  { id: 'explosive', rarity: 'epic', maxStacks: 2, title: 'EXPLOSIVE ROUNDS', desc: 'Shots detonate in a small blast hurting nearby foes.', apply: () => { player.explosiveLevel += 1; } },
  { id: 'second_wind', rarity: 'epic', maxStacks: 1, title: 'SECOND WIND', desc: 'Once per run, survive lethal damage at 40% HP.', apply: () => { player.secondWindReady = true; } }
];

function applyBuffChoice(b) {
  if (!b) return;
  b.apply();
  perkStacks[b.id] = (perkStacks[b.id] || 0) + 1;
  activeBuffChoices = [];
  buffModal.classList.add('hidden');
  gameState = 'PLAYING';
  sfx.resumeMusic();
  startWave(wave + 1);
  updateHUD();
  lastTime = performance.now();
}

function showBuffSelection() {
  const waveBonus = Math.round(wave * 150 * wavePlan.scoreMult);
  score += waveBonus;
  spawnPickup(player.x + (Math.random() - 0.5) * 3, player.z + (Math.random() - 0.5) * 3, true);
  spawnFloatingText(player.x, 2.2, player.z, `WAVE BONUS +${waveBonus}`, 'info');
  sfx.playWaveClear();
  sfx.pauseMusic();

  gameState = 'BUFF';
  clearHeldInputs();
  buffCardsEl.innerHTML = '';
  activeBuffChoices = pickUpgradeChoices(BUFF_POOL, perkStacks, 3);
  if (activeBuffChoices.length === 0) {
    applyBuffChoice(BUFF_POOL[0]);
    return;
  }
  activeBuffChoices.forEach((b, idx) => {
    const stack = perkStacks[b.id] || 0;
    const card = document.createElement('div');
    card.className = `buff-card rarity-${b.rarity}`;
    card.innerHTML = `
      <div class="buff-card-meta">
        <span class="buff-rarity">${b.rarity.toUpperCase()} [${idx + 1}]</span>
        <span class="buff-stack">STACK ${stack}/${b.maxStacks}</span>
      </div>
      <h3>${b.title}</h3>
      <p>${b.desc}</p>
    `;
    card.onclick = () => applyBuffChoice(b);
    buffCardsEl.appendChild(card);
  });
  buffModal.classList.remove('hidden');
  updateHUD();
}

function tryDash() {
  if (player.dashCharges <= 0 || player.dashTimer > 0) return;
  markTutorialDone('dash');
  player.dashCharges--;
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
  player.dashInvulnTimer = 0.2;
  player.dashHitSet.clear();
  sfx.playDash();
  spawnParticles(player.x, 0.8, player.z, 0x00f0ff, 12);
}

function startReload() {
  const w = WEAPONS[player.weaponIdx];
  if (w.type !== 'gun') return;
  markTutorialDone('reload');
  player.reloading = true;
  player.activeReloadLocked = false;
  player.activeReloadBoost = false;
  player.reloadDuration = Math.max(0.25, w.reload * player.reloadMult);
  player.reloadTimer = player.reloadDuration;
  reloadBarWrap.classList.remove('hidden');
  reloadHint.textContent = 'RELOADING [R IN GOLD]';
  reloadHint.classList.remove('hidden');
  sfx.playReload();
}

function tryActiveReload() {
  if (!player.reloading || player.activeReloadLocked) return;
  const progress = 1 - (player.reloadTimer / player.reloadDuration);
  if (isActiveReloadSweetSpot(progress)) {
    player.reloading = false;
    player.fireCooldown = 0;
    player.activeReloadBoost = true;
    WEAPONS[player.weaponIdx].ammo = WEAPONS[player.weaponIdx].maxAmmo;
    weaponSlots[player.weaponIdx]?.classList.remove('empty');
    reloadBarWrap.classList.add('hidden');
    reloadHint.classList.add('hidden');
    sfx.playActiveReload();
    spawnFloatingText(player.x, 2.1, player.z, 'ACTIVE RELOAD +15%', 'info');
    updateHUD();
  } else {
    player.activeReloadLocked = true;
    reloadHint.textContent = 'MISSED — RELOADING...';
  }
}

function damagePlayer(amount) {
  if (player.dashInvulnTimer > 0 || gameState !== 'PLAYING') return false;
  player.hp -= amount;
  hurtFlashTimer = 0.35;
  shakeIntensity = Math.min(0.65, shakeIntensity + 0.35);
  sfx.playPlayerHurt();
  spawnParticles(player.x, 1.0, player.z, 0xff2a6d, 10);

  if (player.hp <= 0) {
    if (player.secondWindReady) {
      player.secondWindReady = false;
      player.hp = Math.round(player.maxHp * 0.4);
      player.dashInvulnTimer = 1.2;
      spawnFloatingText(player.x, 2.4, player.z, 'SECOND WIND!', 'info');
      triggerExplosion(player.x, player.z, 5.5, 90, false);
      return true;
    }
    player.hp = 0;
    gameOver();
  }
  return true;
}

function triggerHitmarker(isCritOrKill) {
  hitmarkerTimer = 0.12;
  hitmarkerCrit = hitmarkerCrit || isCritOrKill;
  hitmarkerEl.classList.add('active');
  hitmarkerEl.classList.toggle('crit', hitmarkerCrit);
}

function spawnFloatingText(x, y, z, text, kind = '') {
  if (floatingTexts.length > 40) {
    const old = floatingTexts.shift();
    old.el.style.display = 'none';
    floatingTextPool.push(old.el);
  }
  const el = floatingTextPool.pop() || document.createElement('div');
  el.className = `dmg-num${kind ? ` ${kind}` : ''}`;
  el.textContent = text;
  el.style.display = 'block';
  if (!el.parentNode) worldHud.appendChild(el);
  floatingTexts.push({ el, x, y, z, life: 0.65, maxLife: 0.65, vy: 1.9 });
}

function spawnTracer(x0, z0, x1, z1, color) {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  if (len < 0.2) return;
  const mesh = acquirePooledMesh(pools.tracers, SHARED_GEO.tracer, getBasicMat(color));
  mesh.position.set((x0 + x1) / 2, 1.12, (z0 + z1) / 2);
  mesh.scale.set(1, 1, len);
  mesh.rotation.y = Math.atan2(dx, dz);
  tracers.push({ mesh, life: 0.08 });
}

function attack() {
  if (player.reloading || player.fireCooldown > 0 || player.swapTimer > 0) return;
  const w = WEAPONS[player.weaponIdx];
  markTutorialDone('shoot');

  if (w.type === 'melee') {
    player.fireCooldown += w.rate * player.rateMult;
    playerMesh.userData.swingTimer = 0.18;
    sfx.playSwordSlash();

    const aimAngle = playerMesh.rotation.y;
    const range = w.range * player.swordRangeMult;
    const arc = Math.min(Math.PI * 0.9, w.arc * player.swordArcMult);
    const dmg = w.damage * player.dmgMult * player.swordDmgMult;

    for (let j = zombies.length - 1; j >= 0; j--) {
      const z = zombies[j];
      if (z.dying) continue;
      const dx = z.x - player.x;
      const dz = z.z - player.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= range + z.radius) {
        const angleToZ = Math.atan2(dx, dz);
        let diff = Math.abs(angleToZ - aimAngle);
        if (diff > Math.PI) diff = Math.PI * 2 - diff;
        if (diff <= arc && hasLineOfSight(player.x, player.z, z.x, z.z, obstacles)) {
          const isCrit = Math.random() < player.critChance;
          const kbImpulse = (11.5 / z.mass) / (1 + z.staggerResist * 0.8);
          z.staggerResist = Math.min(3.5, z.staggerResist + 0.65);
          damageZombie(z, isCrit ? dmg * 2 : dmg, (dx / (dist || 1)) * kbImpulse, (dz / (dist || 1)) * kbImpulse, isCrit);
        }
      }
    }
    return;
  }

  if (w.ammo <= 0) { startReload(); return; }
  w.ammo--;
  if (w.ammo === 0) weaponSlots[player.weaponIdx]?.classList.add('empty');
  player.fireCooldown += w.rate * player.rateMult;
  sfx.playShoot(w.id);

  const baseAngle = playerMesh.rotation.y;
  const bulletGeo = w.pierce ? SHARED_GEO.bulletPierce : SHARED_GEO.bulletNormal;
  const bulletMat = getBasicMat(w.color);
  const boostMult = player.activeReloadBoost ? 1.15 : 1.0;

  for (let p = 0; p < w.pellets; p++) {
    shotsFired++;
    const angle = baseAngle + (Math.random() - 0.5) * w.spread;
    const bx = player.x + Math.sin(angle) * 1.1 + Math.cos(angle) * 0.28;
    const bz = player.z + Math.cos(angle) * 1.1 - Math.sin(angle) * 0.28;

    const mesh = acquirePooledMesh(pools.bullets, bulletGeo, bulletMat);
    mesh.position.set(bx, 1.12, bz);
    mesh.rotation.y = angle;

    bullets.push({
      mesh, x: bx, z: bz, startX: bx, startZ: bz,
      vx: Math.sin(angle) * w.speed, vz: Math.cos(angle) * w.speed,
      damage: w.damage * player.dmgMult * boostMult,
      pierce: w.pierce || player.pierceAll,
      bouncesLeft: player.ricochetCount,
      bonusCrit: w.bonusCrit || 0,
      falloff: Boolean(w.falloff),
      weaponId: w.id,
      hitSet: new Set(),
      life: 1.35
    });
  }

  playerMesh.userData.muzzleLight.intensity = 9;
  playerMesh.userData.flashMesh.visible = true;
  playerMesh.userData.flashMesh.rotation.z = Math.random() * Math.PI;
  flashTimer = 0.038;
  spawnShellCasing(player.x, 1.15, player.z, baseAngle);
  shakeIntensity = Math.min(shakeIntensity + (w.id === 'shotgun' ? 0.16 : w.id === 'sniper' ? 0.18 : 0.07), 0.42);

  if (w.ammo === 0) startReload();
  updateHUD();
}

function triggerExplosion(x, z, radius, damage, hitsPlayer = true, sourceZombie = null) {
  sfx.playExplosion();
  spawnParticles(x, 1.0, z, 0xff5500, 24);
  shakeIntensity = Math.max(shakeIntensity, 0.52);

  if (hitsPlayer && Math.hypot(player.x - x, player.z - z) < radius) damagePlayer(28);

  for (let i = zombies.length - 1; i >= 0; i--) {
    const z2 = zombies[i];
    if (z2 === sourceZombie || z2.dying) continue;
    const dist = Math.hypot(z2.x - x, z2.z - z);
    if (dist < radius + z2.radius) {
      const falloff = Math.max(0.4, 1 - dist / (radius + z2.radius));
      const nx = (z2.x - x) / (dist || 1);
      const nz = (z2.z - z) / (dist || 1);
      damageZombie(z2, damage * falloff, nx * (8 / z2.mass), nz * (8 / z2.mass), false);
    }
  }
}

function damageZombie(z, dmg, knockVx = 0, knockVz = 0, isCrit = false) {
  if (!z || z.dying) return;
  if (player.frostLevel > 0) z.slowTimer = Math.max(z.slowTimer, 1.5 + player.frostLevel * 0.5);
  let remaining = dmg;
  if (z.shieldHp > 0) {
    const absorbed = Math.min(z.shieldHp, remaining);
    z.shieldHp -= absorbed;
    remaining -= absorbed;
    spawnParticles(z.x, 1.3, z.z, 0x00f0ff, 5);
  }
  z.hp -= remaining;
  z.knockVx += knockVx;
  z.knockVz += knockVz;
  damageDealt += dmg;

  if (isCrit) sfx.playCrit();
  else sfx.playHit();

  triggerHitmarker(isCrit || z.hp <= 0);
  spawnFloatingText(z.x + (Math.random() - 0.5) * 0.4, 2.0, z.z, `${Math.round(dmg)}${isCrit ? '!' : ''}`, isCrit ? 'crit' : '');
  spawnParticles(z.x, 1.1, z.z, z.shieldHp > 0 ? 0x00f0ff : 0x8a0303, 5);

  if (z.hp <= 0) {
    z.dying = true;
    z.deathTimer = 0.28;
    if (z.dangerRing) { releasePooledMesh(pools.rings, z.dangerRing); z.dangerRing = null; }
    if (z.shieldRing) { releasePooledMesh(pools.rings, z.shieldRing); z.shieldRing = null; }

    comboCount = Math.min(30, comboCount + 1);
    comboTimer = 3.5;
    const comboMult = Math.min(4, 1 + Math.floor(comboCount / 4) * 0.5);
    score += Math.round(z.score * comboMult * wavePlan.scoreMult);
    kills++;

    if (player.lifesteal > 0 && player.hp > 0) player.hp = Math.min(player.maxHp, player.hp + player.lifesteal);

    if (z.type === 'exploder') {
      triggerExplosion(z.x, z.z, 3.8, 70, true, z);
    } else if (z.type === 'boss') {
      triggerExplosion(z.x, z.z, 5.2, 60, false, z);
      spawnPickup(z.x - 0.7, z.z, true);
      spawnPickup(z.x + 0.7, z.z, true);
      spawnFloatingText(z.x, 2.6, z.z, 'WARDEN DEFEATED!', 'crit');
    } else {
      spawnParticles(z.x, 0.9, z.z, z.eyeColor, 10);
      spawnPickup(z.x, z.z, false);
    }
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
  shambler: { hp: 50, speed: 4.1, speedWave: 0.16, scale: 1.0, mass: 1.0, skin: 0x4c6b53, cloth: 0x26313a, eye: 0x39ff14, score: 100, dmg: 16, atkCd: 0.85 },
  runner:   { hp: 32, speed: 7.0, speedWave: 0.2, scale: 0.88, mass: 0.7, skin: 0x6e434a, cloth: 0x361e24, eye: 0xff2a6d, score: 150, dmg: 14, atkCd: 0.75 },
  brute:    { hp: 175, speed: 2.9, speedWave: 0.12, scale: 1.45, mass: 3.5, skin: 0x575240, cloth: 0x2b2924, eye: 0xffb800, score: 300, dmg: 26, atkCd: 1.2 },
  spitter:  { hp: 42, speed: 3.8, speedWave: 0.14, scale: 0.95, mass: 0.9, skin: 0x3d6e42, cloth: 0x1a331d, eye: 0x8cff00, score: 200, dmg: 12, atkCd: 1.0 },
  exploder: { hp: 46, speed: 5.3, speedWave: 0.16, scale: 1.1, mass: 1.15, skin: 0x6e3a1a, cloth: 0x3d1905, eye: 0xff5500, score: 250, dmg: 28, atkCd: 1.0 },
  phantom:  { hp: 40, speed: 6.2, speedWave: 0.18, scale: 0.95, mass: 0.9, skin: 0x4d346b, cloth: 0x231438, eye: 0xc800ff, score: 220, dmg: 17, atkCd: 0.85 },
  boss:     { hp: 900, speed: 3.2, speedWave: 0.1, scale: 2.15, mass: 6.0, skin: 0x4b1d28, cloth: 0x1c141c, eye: 0xff2a6d, score: 1500, dmg: 34, atkCd: 1.15 }
};

const zombieSharedMats = {
  boot: new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 }),
  wound: new THREE.MeshStandardMaterial({ color: 0x5c0a0a, roughness: 0.4, metalness: 0.1 }),
  armor: new THREE.MeshStandardMaterial({ color: 0x2b2d33, metalness: 0.8, roughness: 0.35 }),
  sac: new THREE.MeshStandardMaterial({ color: 0x8cff00, emissive: 0x55aa00, emissiveIntensity: 1.4, roughness: 0.3 }),
  core: new THREE.MeshStandardMaterial({ color: 0xff5500, emissive: 0xff4400, emissiveIntensity: 2.2, roughness: 0.2 }),
  hood: new THREE.MeshStandardMaterial({ color: 0x160c24, roughness: 0.9 }),
  bossCore: new THREE.MeshStandardMaterial({ color: 0xff2a6d, emissive: 0xff2a6d, emissiveIntensity: 2.6, roughness: 0.2 })
};

const zombieTypeAssets = new Map();
const zombiePools = new Map();

function getZombieAssets(type) {
  let assets = zombieTypeAssets.get(type);
  if (assets) return assets;
  const cfg = ZOMBIE_CONFIG[type];
  const s = cfg.scale;
  const isPhantom = type === 'phantom';
  assets = {
    skinMat: new THREE.MeshStandardMaterial({ color: cfg.skin, roughness: 0.72, metalness: 0.05, transparent: isPhantom, opacity: isPhantom ? 0.78 : 1 }),
    clothMat: new THREE.MeshStandardMaterial({ color: cfg.cloth, roughness: 0.88, transparent: isPhantom, opacity: isPhantom ? 0.72 : 1 }),
    eyeMat: getBasicMat(cfg.eye),
    legGeo: new THREE.CapsuleGeometry(0.11 * s, 0.46 * s, 6, 10),
    bootGeo: new THREE.BoxGeometry(0.18 * s, 0.14 * s, 0.28 * s),
    torsoGeo: new THREE.CylinderGeometry(0.28 * s, 0.23 * s, 0.68 * s, 10),
    headGeo: new THREE.SphereGeometry(0.21 * s, 14, 14),
    jawGeo: new THREE.BoxGeometry(0.22 * s, 0.12 * s, 0.2 * s),
    eyeGeo: new THREE.SphereGeometry(0.042 * s, 8, 8),
    armGeo: new THREE.CapsuleGeometry(0.085 * s, 0.48 * s, 6, 8),
    woundGeo: type === 'shambler' ? new THREE.BoxGeometry(0.24 * s, 0.22 * s, 0.06 * s) : null,
    pauldronGeo: (type === 'brute' || type === 'boss') ? new THREE.SphereGeometry(0.22 * s, 10, 10) : null,
    chestPlateGeo: (type === 'brute' || type === 'boss') ? new THREE.BoxGeometry(0.54 * s, 0.42 * s, 0.38 * s) : null,
    sac1Geo: type === 'spitter' ? new THREE.SphereGeometry(0.18 * s, 10, 10) : null,
    sac2Geo: type === 'spitter' ? new THREE.SphereGeometry(0.15 * s, 10, 10) : null,
    coreGeo: (type === 'exploder' || type === 'boss') ? new THREE.SphereGeometry(0.28 * s, 12, 12) : null,
    hoodGeo: isPhantom ? new THREE.ConeGeometry(0.34 * s, 0.55 * s, 8) : null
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
    rig.group.scale.set(1, 1, 1);
    rig.group.rotation.set(0, 0, 0);
    if (rig.accent) rig.accent.scale.setScalar(1);
    scene.add(rig.group);
    return rig;
  }

  const s = ZOMBIE_CONFIG[type].scale;
  const group = new THREE.Group();

  const hipL = new THREE.Group();
  hipL.position.set(-0.17 * s, 0.74 * s, 0);
  const legL = new THREE.Mesh(assets.legGeo, assets.clothMat);
  legL.position.y = -0.32 * s; legL.castShadow = true;
  const bootL = new THREE.Mesh(assets.bootGeo, zombieSharedMats.boot);
  bootL.position.set(0, -0.64 * s, 0.04 * s);
  hipL.add(legL, bootL);

  const hipR = new THREE.Group();
  hipR.position.set(0.17 * s, 0.74 * s, 0);
  const legR = new THREE.Mesh(assets.legGeo, assets.clothMat);
  legR.position.y = -0.32 * s; legR.castShadow = true;
  const bootR = new THREE.Mesh(assets.bootGeo, zombieSharedMats.boot);
  bootR.position.set(0, -0.64 * s, 0.04 * s);
  hipR.add(legR, bootR);
  group.add(hipL, hipR);

  const torso = new THREE.Mesh(assets.torsoGeo, assets.clothMat);
  torso.position.y = 1.08 * s; torso.scale.set(1.1, 1, 0.72); torso.castShadow = true;
  group.add(torso);

  const head = new THREE.Mesh(assets.headGeo, assets.skinMat);
  head.position.y = 1.62 * s; head.scale.set(0.92, 1.05, 0.98); head.castShadow = true;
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
  armL.rotation.x = type === 'runner' ? -Math.PI / 3.2 : -Math.PI / 2.2; armL.castShadow = true;
  const armR = new THREE.Mesh(assets.armGeo, assets.skinMat);
  armR.position.set(0.35 * s, 1.2 * s, 0.3 * s);
  armR.rotation.x = type === 'runner' ? -Math.PI / 3.2 : -Math.PI / 2.2; armR.castShadow = true;
  group.add(armL, armR);

  let accent = null;
  if (type === 'shambler') {
    const wound = new THREE.Mesh(assets.woundGeo, zombieSharedMats.wound);
    wound.position.set(0.05 * s, 1.12 * s, 0.18 * s);
    group.add(wound);
  } else if (type === 'brute' || type === 'boss') {
    const pauldronL = new THREE.Mesh(assets.pauldronGeo, zombieSharedMats.armor);
    pauldronL.position.set(-0.38 * s, 1.38 * s, 0);
    const pauldronR = new THREE.Mesh(assets.pauldronGeo, zombieSharedMats.armor);
    pauldronR.position.set(0.38 * s, 1.38 * s, 0);
    const chestPlate = new THREE.Mesh(assets.chestPlateGeo, zombieSharedMats.armor);
    chestPlate.position.set(0, 1.16 * s, 0);
    group.add(pauldronL, pauldronR, chestPlate);
    if (type === 'boss') {
      accent = new THREE.Mesh(assets.coreGeo, zombieSharedMats.bossCore);
      accent.position.set(0, 1.15 * s, 0.2 * s);
      group.add(accent);
    }
  } else if (type === 'spitter') {
    const sac1 = new THREE.Mesh(assets.sac1Geo, zombieSharedMats.sac);
    sac1.position.set(-0.14 * s, 1.24 * s, -0.22 * s);
    const sac2 = new THREE.Mesh(assets.sac2Geo, zombieSharedMats.sac);
    sac2.position.set(0.16 * s, 1.12 * s, -0.20 * s);
    group.add(sac1, sac2);
    accent = sac1;
  } else if (type === 'exploder') {
    accent = new THREE.Mesh(assets.coreGeo, zombieSharedMats.core);
    accent.position.set(0, 1.08 * s, 0.08 * s);
    group.add(accent);
  } else if (type === 'phantom') {
    const hood = new THREE.Mesh(assets.hoodGeo, zombieSharedMats.hood);
    hood.position.set(0, 1.72 * s, -0.02 * s);
    group.add(hood);
  }

  scene.add(group);
  return { group, hipL, hipR, accent };
}

function releaseZombieMesh(z) {
  scene.remove(z.mesh);
  if (z.dangerRing) { releasePooledMesh(pools.rings, z.dangerRing); z.dangerRing = null; }
  if (z.shieldRing) { releasePooledMesh(pools.rings, z.shieldRing); z.shieldRing = null; }
  const hpEl = enemyHpBarEls.get(z);
  if (hpEl) { hpEl.remove(); enemyHpBarEls.delete(z); }
  z.mesh.visible = false;
  const pool = zombiePools.get(z.type);
  if (pool) pool.push({ group: z.mesh, hipL: z.hipL, hipR: z.hipR, accent: z.accent });
}

function pickEnemyType() {
  const allowed = wavePlan.allowedTypes;
  const roll = Math.random();
  if (allowed.includes('exploder') && roll > 0.85) return 'exploder';
  if (allowed.includes('spitter') && roll > 0.68) return 'spitter';
  if (allowed.includes('phantom') && roll > 0.56) return 'phantom';
  if (allowed.includes('brute') && roll > 0.45) return 'brute';
  if (allowed.includes('runner') && roll > 0.25 && allowed.length <= 2) return 'runner';
  if (allowed.includes('runner') && roll > 0.28) return 'runner';
  return 'shambler';
}

function queueSpawn(forcedType = null) {
  const type = forcedType || pickEnemyType();
  const pos = findSafeSpawnPoint(player.x, player.z, HALF_ARENA, obstacles, 11);
  const color = type === 'boss' ? 0xff2a6d : type === 'exploder' ? 0xff5500 : type === 'phantom' ? 0xc800ff : 0xffb800;
  const ringMesh = acquirePooledMesh(pools.rings, SHARED_GEO.ring, getRingMat(color));
  ringMesh.rotation.x = -Math.PI / 2;
  ringMesh.position.set(pos.x, 0.06, pos.z);
  pendingSpawns.push({ type, x: pos.x, z: pos.z, timer: type === 'boss' ? 1.15 : 0.85, maxTimer: type === 'boss' ? 1.15 : 0.85, ringMesh });
}

function materializeZombie(type, x, z) {
  const cfg = ZOMBIE_CONFIG[type];
  const s = cfg.scale;
  const { group, hipL, hipR, accent } = acquireZombieRig(type);
  const shielded = type !== 'boss' && Math.random() < wavePlan.shieldChance;
  const hpMult = wavePlan.hpMult * (type === 'boss' ? (1 + Math.floor(wave / 5 - 1) * 0.65) : 1);
  const maxHp = Math.round(cfg.hp * hpMult);
  const maxShield = shielded ? Math.round(maxHp * 0.45) : 0;

  let dangerRing = null;
  if (type === 'exploder') {
    dangerRing = acquirePooledMesh(pools.rings, SHARED_GEO.ring, getRingMat(0xff5500));
    dangerRing.rotation.x = -Math.PI / 2;
    dangerRing.scale.set(3.8, 3.8, 1);
    dangerRing.position.set(x, 0.05, z);
    dangerRing.visible = false;
  }

  let shieldRing = null;
  if (shielded) {
    shieldRing = acquirePooledMesh(pools.rings, SHARED_GEO.ring, getRingMat(0x00f0ff));
    shieldRing.rotation.x = -Math.PI / 2;
    shieldRing.scale.set(0.95 * s, 0.95 * s, 1);
    shieldRing.position.set(x, 0.1, z);
  }

  group.position.set(x, 0, z);
  zombies.push({
    mesh: group, hipL, hipR, accent, type, x, z,
    hp: maxHp, maxHp, shieldHp: maxShield, maxShield,
    speed: (cfg.speed + wave * cfg.speedWave) * wavePlan.modifier.speedMult,
    mass: cfg.mass, radius: 0.6 * s,
    score: cfg.score, eyeColor: cfg.eye, dmg: cfg.dmg, atkCd: cfg.atkCd,
    phase: Math.random() * Math.PI * 2,
    surroundAngle: Math.random() * Math.PI * 2,
    surroundRadius: type === 'shambler' ? 1.4 + Math.random() * 1.1 : 0.4,
    strafeSign: Math.random() < 0.5 ? 1 : -1,
    knockVx: 0, knockVz: 0, staggerResist: 0, slowTimer: 0,
    attackCooldown: 0, slamWindup: 0,
    spitTimer: 1.2 + Math.random() * 1.0, spitWindup: 0,
    blinkTimer: 2.5 + Math.random() * 1.5, blinkWindup: 0, blinkTarget: null,
    fuseTimer: 0,
    dangerRing, shieldRing,
    dying: false, deathTimer: 0
  });
}

function spawnParticles(x, y, z, color, count = 8) {
  const mat = getBasicMat(color);
  for (let i = 0; i < count; i++) {
    const mesh = acquirePooledMesh(pools.particles, SHARED_GEO.particle, mat);
    mesh.position.set(x, y, z);
    particles.push({ mesh, isCasing: false, vx: (Math.random() - 0.5) * 9, vy: 2 + Math.random() * 5, vz: (Math.random() - 0.5) * 9, life: 0.38 + Math.random() * 0.25 });
  }
}

function spawnPickup(x, z, forced = false) {
  if (!forced && Math.random() > 0.24 * wavePlan.modifier.dropMult) return;
  const needHealth = player.hp < player.maxHp * 0.9;
  const isHealth = needHealth && Math.random() < 0.62;
  const mat = isHealth ? SHARED_MAT.pickupHealth : SHARED_MAT.pickupAmmo;
  const mesh = acquirePooledMesh(pools.pickups, SHARED_GEO.pickup, mat);
  mesh.position.set(x, 0.7, z);
  pickups.push({ mesh, x, z, isHealth, life: 13 });
}

function aliveZombieCount() {
  let count = 0;
  for (const z of zombies) if (!z.dying) count++;
  return count;
}

const hudCache = {
  hpWidth: '', hpText: '', dashWidth: '', dashPips: -1, dashMax: -1,
  waveRem: '', scoreText: '', combo: '', killsText: '', weaponName: '', ammoHtml: ''
};

function updateHUD() {
  const hpWidth = `${Math.max(0, (player.hp / player.maxHp) * 100)}%`;
  if (hudCache.hpWidth !== hpWidth) { hudCache.hpWidth = hpWidth; hpBar.style.width = hpWidth; }

  const nextHpText = `${Math.max(0, Math.ceil(player.hp))} / ${player.maxHp}`;
  if (hudCache.hpText !== nextHpText) { hudCache.hpText = nextHpText; hpText.textContent = nextHpText; }

  const dashPct = player.dashCharges >= player.maxDashCharges
    ? 100
    : Math.max(0, (1 - player.dashRechargeTimer / player.dashMaxCooldown) * 100);
  const dashWidth = `${dashPct}%`;
  if (hudCache.dashWidth !== dashWidth) { hudCache.dashWidth = dashWidth; dashBar.style.width = dashWidth; }

  if (hudCache.dashPips !== player.dashCharges || hudCache.dashMax !== player.maxDashCharges) {
    hudCache.dashPips = player.dashCharges;
    hudCache.dashMax = player.maxDashCharges;
    dashPipsEl.innerHTML = '';
    for (let i = 0; i < player.maxDashCharges; i++) {
      const pip = document.createElement('span');
      pip.className = `dash-pip${i < player.dashCharges ? ' ready' : ''}`;
      dashPipsEl.appendChild(pip);
    }
  }

  const remaining = zombiesToSpawn + pendingSpawns.length + aliveZombieCount();
  const nextRem = `${remaining} LEFT`;
  if (hudCache.waveRem !== nextRem) { hudCache.waveRem = nextRem; enemiesRemainingEl.textContent = nextRem; }

  const nextScore = String(score).padStart(6, '0');
  if (hudCache.scoreText !== nextScore) { hudCache.scoreText = nextScore; scoreText.textContent = nextScore; }

  const comboMult = Math.min(4, 1 + Math.floor(comboCount / 4) * 0.5);
  const nextCombo = comboCount >= 4 ? `${comboMult.toFixed(1)}×` : '';
  if (hudCache.combo !== nextCombo) {
    hudCache.combo = nextCombo;
    comboText.textContent = nextCombo;
    comboText.classList.toggle('hidden', !nextCombo);
  }

  const nextKills = `${kills} KILLS`;
  if (hudCache.killsText !== nextKills) { hudCache.killsText = nextKills; killsText.textContent = nextKills; }

  const w = WEAPONS[player.weaponIdx];
  const nextWeaponName = `${w.name} [1-4]`;
  if (hudCache.weaponName !== nextWeaponName) { hudCache.weaponName = nextWeaponName; weaponNameEl.textContent = nextWeaponName; }

  const nextAmmoHtml = w.type === 'melee' ? '∞' : `${w.ammo} <span class="muted">/ ${w.maxAmmo}</span>`;
  if (hudCache.ammoHtml !== nextAmmoHtml) { hudCache.ammoHtml = nextAmmoHtml; ammoText.innerHTML = nextAmmoHtml; }

  if (player.reloading) {
    const pct = Math.min(100, Math.max(0, (1 - player.reloadTimer / player.reloadDuration) * 100));
    reloadBarFill.style.width = `${pct}%`;
  }

  const boss = zombies.find((z) => z.type === 'boss' && !z.dying);
  if (boss) {
    bossBarWrap.classList.remove('hidden');
    bossNameEl.textContent = `APEX WARDEN // WAVE ${String(wave).padStart(2, '0')}`;
    bossHpBar.style.width = `${Math.max(0, (boss.hp / boss.maxHp) * 100)}%`;
  } else {
    bossBarWrap.classList.add('hidden');
  }
}

function updateWorldHUD(dt) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const activeBars = new Set();

  for (const z of zombies) {
    if (z.dying || z.type === 'boss') continue;
    if (!(z.type === 'brute' || z.maxShield > 0 || z.hp < z.maxHp)) continue;
    activeBars.add(z);

    projVec.set(z.x, z.type === 'brute' ? 3.1 : 2.2, z.z).project(camera);
    const sx = (projVec.x * 0.5 + 0.5) * w;
    const sy = (-projVec.y * 0.5 + 0.5) * h;

    let el = enemyHpBarEls.get(z);
    if (!el) {
      el = document.createElement('div');
      el.className = 'enemy-hp-bar';
      el.innerHTML = '<div class="fill"></div><div class="shield"></div>';
      worldHud.appendChild(el);
      enemyHpBarEls.set(z, el);
    }
    if (projVec.z > 1 || sx < -50 || sx > w + 50 || sy < -50 || sy > h + 50) {
      el.style.display = 'none';
    } else {
      el.style.display = 'block';
      el.style.left = `${sx}px`;
      el.style.top = `${sy}px`;
      el.children[0].style.width = `${Math.max(0, (z.hp / z.maxHp) * 100)}%`;
      el.children[1].style.width = z.maxShield > 0 ? `${Math.max(0, (z.shieldHp / z.maxShield) * 100)}%` : '0%';
    }
  }

  for (const [z, el] of enemyHpBarEls.entries()) {
    if (!activeBars.has(z)) { el.remove(); enemyHpBarEls.delete(z); }
  }

  for (let i = floatingTexts.length - 1; i >= 0; i--) {
    const ft = floatingTexts[i];
    ft.life -= dt;
    ft.y += ft.vy * dt;
    if (ft.life <= 0) {
      ft.el.style.display = 'none';
      floatingTextPool.push(ft.el);
      floatingTexts.splice(i, 1);
      continue;
    }
    projVec.set(ft.x, ft.y, ft.z).project(camera);
    ft.el.style.left = `${(projVec.x * 0.5 + 0.5) * w}px`;
    ft.el.style.top = `${(-projVec.y * 0.5 + 0.5) * h}px`;
    ft.el.style.opacity = String(Math.min(1, (ft.life / ft.maxLife) * 1.4));
  }

  const pad = 28;
  const offTargets = [];
  for (const z of zombies) {
    if (z.dying) continue;
    projVec.set(z.x, 1.0, z.z).project(camera);
    const sx = (projVec.x * 0.5 + 0.5) * w;
    const sy = (-projVec.y * 0.5 + 0.5) * h;
    if (sx < 0 || sx > w || sy < 0 || sy > h || projVec.z > 1) offTargets.push({ sx, sy, spawn: false });
  }
  for (const ps of pendingSpawns) {
    projVec.set(ps.x, 0.2, ps.z).project(camera);
    const sx = (projVec.x * 0.5 + 0.5) * w;
    const sy = (-projVec.y * 0.5 + 0.5) * h;
    if (sx < 0 || sx > w || sy < 0 || sy > h || projVec.z > 1) offTargets.push({ sx, sy, spawn: true });
  }

  const count = Math.min(10, offTargets.length);
  while (offscreenPool.length < count) {
    const arrow = document.createElement('div');
    arrow.className = 'offscreen-arrow';
    offscreenContainer.appendChild(arrow);
    offscreenPool.push(arrow);
  }
  for (let i = 0; i < offscreenPool.length; i++) {
    const arrow = offscreenPool[i];
    if (i >= count) { arrow.style.display = 'none'; continue; }
    const t = offTargets[i];
    const cx = w / 2, cy = h / 2;
    const angle = Math.atan2(t.sy - cy, t.sx - cx);
    const rx = (cx - pad) / Math.max(0.01, Math.abs(Math.cos(angle)));
    const ry = (cy - pad) / Math.max(0.01, Math.abs(Math.sin(angle)));
    const dist = Math.min(rx, ry);
    arrow.style.display = 'block';
    arrow.classList.toggle('spawn', t.spawn);
    arrow.style.left = `${cx + Math.cos(angle) * dist}px`;
    arrow.style.top = `${cy + Math.sin(angle) * dist}px`;
    arrow.style.transform = `rotate(${angle + Math.PI * 0.75}rad)`;
  }
}

function stepSimulation(dt) {
  timeSurvived += dt;

  if (waveBannerTimer > 0) {
    waveBannerTimer -= dt;
    if (waveBannerTimer <= 0) waveBanner.classList.add('hidden');
  }
  if (flashTimer > 0) {
    flashTimer -= dt;
    if (flashTimer <= 0) playerMesh.userData.flashMesh.visible = false;
  }
  if (comboTimer > 0) {
    comboTimer -= dt;
    if (comboTimer <= 0) comboCount = 0;
  }
  if (hurtFlashTimer > 0) hurtFlashTimer = Math.max(0, hurtFlashTimer - dt);
  if (hitmarkerTimer > 0) {
    hitmarkerTimer -= dt;
    if (hitmarkerTimer <= 0) {
      hitmarkerCrit = false;
      hitmarkerEl.classList.remove('active', 'crit');
    }
  }

  player.swapTimer = Math.max(0, player.swapTimer - dt);
  player.fireCooldown -= dt;
  if (!isMouseDown || player.reloading) player.fireCooldown = Math.max(0, player.fireCooldown);
  player.dashInvulnTimer = Math.max(0, player.dashInvulnTimer - dt);
  playerMesh.userData.dashRing.visible = player.dashInvulnTimer > 0;
  playerMesh.userData.visorMat.emissive.setHex(player.dashInvulnTimer > 0 ? 0xffffff : 0x00f0ff);
  playerMesh.userData.muzzleLight.intensity = Math.max(0, playerMesh.userData.muzzleLight.intensity - dt * 65);

  if (player.dashCharges < player.maxDashCharges) {
    player.dashRechargeTimer += dt;
    if (player.dashRechargeTimer >= player.dashMaxCooldown) {
      player.dashRechargeTimer = 0;
      player.dashCharges++;
    }
  } else {
    player.dashRechargeTimer = 0;
  }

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
      player.activeReloadBoost = false;
      const cw = WEAPONS[player.weaponIdx];
      cw.ammo = cw.maxAmmo;
      weaponSlots[player.weaponIdx]?.classList.remove('empty');
      reloadHint.classList.add('hidden');
      reloadBarWrap.classList.add('hidden');
    }
  }

  const prevPx = player.x, prevPz = player.z;
  const activeWeapon = WEAPONS[player.weaponIdx];
  let isMoving = false;

  if (player.dashTimer > 0) {
    player.dashTimer -= dt;
    player.x += player.dashDirX * 24 * dt;
    player.z += player.dashDirZ * 24 * dt;
    isMoving = true;
    spawnParticles(player.x, 0.7, player.z, 0x00f0ff, 1);

    if (player.dashShock) {
      for (const z of zombies) {
        if (z.dying || player.dashHitSet.has(z)) continue;
        const dist = Math.hypot(z.x - player.x, z.z - player.z);
        if (dist < 2.4 + z.radius) {
          player.dashHitSet.add(z);
          damageZombie(z, 38 * player.dmgMult, ((z.x - player.x) / (dist || 1)) * 10 / z.mass, ((z.z - player.z) / (dist || 1)) * 10 / z.mass, false);
        }
      }
    }
  } else {
    let mx = 0, mz = 0;
    if (keys['w'] || keys['arrowup']) mz -= 1;
    if (keys['s'] || keys['arrowdown']) mz += 1;
    if (keys['a'] || keys['arrowleft']) mx -= 1;
    if (keys['d'] || keys['arrowright']) mx += 1;
    if (mx !== 0 || mz !== 0) {
      isMoving = true;
      const len = Math.hypot(mx, mz);
      const spd = player.speed * (activeWeapon.moveMult || 1);
      player.x += (mx / len) * spd * dt;
      player.z += (mz / len) * spd * dt;
    }
  }
  resolveEntityObstacles(player, 0.6, obstacles, HALF_ARENA, false);
  player.vx = (player.x - prevPx) / dt;
  player.vz = (player.z - prevPz) / dt;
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
    while (player.fireCooldown <= 0 && !player.reloading && player.swapTimer <= 0 && gameState === 'PLAYING') {
      attack();
      if (player.reloading) break;
    }
  }

  for (let i = pendingSpawns.length - 1; i >= 0; i--) {
    const ps = pendingSpawns[i];
    ps.timer -= dt;
    const progress = 1 - Math.max(0, ps.timer / ps.maxTimer);
    const scale = (ps.type === 'boss' ? 2.4 : 1.15) * (0.4 + progress * 0.8);
    ps.ringMesh.scale.set(scale, scale, 1);
    if (ps.timer <= 0) {
      materializeZombie(ps.type, ps.x, ps.z);
      releasePooledMesh(pools.rings, ps.ringMesh);
      pendingSpawns.splice(i, 1);
    }
  }

  const alive = aliveZombieCount();
  if (zombiesToSpawn > 0) {
    spawnTimer -= dt;
    if (spawnTimer <= 0 && alive + pendingSpawns.length < wavePlan.maxAlive) {
      queueSpawn();
      zombiesToSpawn--;
      spawnTimer = wavePlan.spawnInterval;
    }
  } else if (alive === 0 && pendingSpawns.length === 0) {
    showBuffSelection();
    return;
  }

  // Player Bullets
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    const prevX = b.x, prevZ = b.z;
    b.x += b.vx * dt; b.z += b.vz * dt; b.life -= dt;
    b.mesh.position.set(b.x, 1.12, b.z);

    const aliveTargets = zombies.filter((z) => !z.dying);
    const res = resolveSweptProjectile({
      x0: prevX, z0: prevZ, x1: b.x, z1: b.z,
      halfArena: HALF_ARENA, obstacles, targets: aliveTargets,
      targetRadiusPad: 0.25, pierce: b.pierce, alreadyHit: b.hitSet
    });

    if (b.weaponId === 'sniper' && (res.hits.length > 0 || res.blocked)) {
      const endX = res.hits.length > 0 ? res.hits[res.hits.length - 1].x : res.blockX;
      const endZ = res.hits.length > 0 ? res.hits[res.hits.length - 1].z : res.blockZ;
      spawnTracer(prevX, prevZ, endX, endZ, 0x00f0ff);
    }

    for (const hit of res.hits) {
      if (!b.hitSet.has(hit.target)) {
        b.hitSet.add(hit.target);
        shotsHit++;
        let dmg = b.damage;
        if (b.falloff) dmg *= computeShotgunFalloff(Math.hypot(hit.x - b.startX, hit.z - b.startZ));
        const isCrit = Math.random() < (player.critChance + b.bonusCrit);
        if (isCrit) dmg *= 2;
        const speed = Math.hypot(b.vx, b.vz) || 1;
        damageZombie(hit.target, dmg, (b.vx / speed) * (2.6 / hit.target.mass), (b.vz / speed) * (2.6 / hit.target.mass), isCrit);
        if (player.explosiveLevel > 0) {
          triggerExplosion(hit.x, hit.z, 2.2 + player.explosiveLevel * 0.5, 22 * player.explosiveLevel, false, hit.target);
        }
      }
    }

    let remove = b.life <= 0 || (!b.pierce && res.hits.length > 0);
    if (res.blocked) {
      if (res.hitObstacle) spawnParticles(res.blockX, 1.1, res.blockZ, 0xffe484, 4);
      if (!remove && b.bouncesLeft > 0 && res.blockNormal) {
        const { nx, nz } = res.blockNormal;
        const dot = b.vx * nx + b.vz * nz;
        b.vx -= 2 * dot * nx;
        b.vz -= 2 * dot * nz;
        b.x = res.blockX + nx * 0.08;
        b.z = res.blockZ + nz * 0.08;
        b.mesh.position.set(b.x, 1.12, b.z);
        b.mesh.rotation.y = Math.atan2(b.vx, b.vz);
        b.bouncesLeft--;
        b.hitSet.clear();
      } else {
        remove = true;
      }
    }

    if (remove) {
      releasePooledMesh(pools.bullets, b.mesh);
      bullets.splice(i, 1);
    }
  }

  // Spitter Acid Projectiles
  for (let i = enemyBullets.length - 1; i >= 0; i--) {
    const eb = enemyBullets[i];
    const prevX = eb.x, prevZ = eb.z;
    eb.x += eb.vx * dt; eb.z += eb.vz * dt; eb.life -= dt;
    eb.mesh.position.set(eb.x, 1.0, eb.z);

    const res = resolveSweptProjectile({
      x0: prevX, z0: prevZ, x1: eb.x, z1: eb.z,
      halfArena: HALF_ARENA, obstacles,
      targets: [{ x: player.x, z: player.z, radius: 0.72 }], pierce: false
    });

    let remove = eb.life <= 0 || res.blocked;
    if (res.hitObstacle) spawnParticles(res.blockX, 1.0, res.blockZ, 0x8cff00, 4);
    if (res.hits.length > 0) {
      remove = true;
      damagePlayer(14);
    }
    if (remove) {
      releasePooledMesh(pools.enemyBullets, eb.mesh);
      enemyBullets.splice(i, 1);
    }
  }

  // Zombies
  for (let i = zombies.length - 1; i >= 0; i--) {
    const z = zombies[i];
    if (z.dying) {
      z.deathTimer -= dt;
      const frac = Math.max(0, z.deathTimer / 0.28);
      z.mesh.scale.set(0.6 + frac * 0.4, frac, 0.6 + frac * 0.4);
      z.mesh.rotation.x = (1 - frac) * 1.1;
      if (z.deathTimer <= 0) {
        releaseZombieMesh(z);
        zombies.splice(i, 1);
      }
      continue;
    }

    z.attackCooldown = Math.max(0, z.attackCooldown - dt);
    z.staggerResist = Math.max(0, z.staggerResist - dt * 0.45);
    z.slowTimer = Math.max(0, z.slowTimer - dt);
    const speedFactor = z.slowTimer > 0 ? 0.7 : 1.0;

    if (Math.abs(z.knockVx) > 0.01 || Math.abs(z.knockVz) > 0.01) {
      z.x += z.knockVx * dt;
      z.z += z.knockVz * dt;
      const damp = Math.exp(-10 * dt);
      z.knockVx *= damp;
      z.knockVz *= damp;
    }

    const dx = player.x - z.x, dz = player.z - z.z;
    const dist = Math.hypot(dx, dz) || 1;
    const hasLOS = hasLineOfSight(z.x, z.z, player.x, player.z, obstacles);

    if (z.type === 'spitter') {
      if (z.spitWindup > 0) {
        z.spitWindup -= dt;
        if (z.accent) z.accent.scale.setScalar(1 + Math.sin(z.spitWindup * 26) * 0.35 + 0.3);
        if (z.spitWindup <= 0) {
          if (z.accent) z.accent.scale.setScalar(1);
          const leadT = wave >= 3 ? Math.min(0.45, dist / 28) : 0;
          const baseAngle = Math.atan2(player.x + player.vx * leadT - z.x, player.z + player.vz * leadT - z.z);
          const shots = wave >= 5 ? [-0.14, 0, 0.14] : [0];
          for (const offset of shots) {
            const ang = baseAngle + offset;
            const mesh = acquirePooledMesh(pools.enemyBullets, SHARED_GEO.enemyBullet, SHARED_MAT.enemyBullet);
            mesh.position.set(z.x, 1.1, z.z);
            enemyBullets.push({ mesh, x: z.x, z: z.z, vx: Math.sin(ang) * 14, vz: Math.cos(ang) * 14, life: 2.2 });
          }
          z.spitTimer = 2.1;
        }
      } else if (dist < 13.5 && hasLOS) {
        const moveX = dist < 6.5 ? -dx / dist : (-dz / dist) * z.strafeSign * 0.7;
        const moveZ = dist < 6.5 ? -dz / dist : (dx / dist) * z.strafeSign * 0.7;
        z.x += moveX * z.speed * speedFactor * dt;
        z.z += moveZ * z.speed * speedFactor * dt;
        z.spitTimer -= dt;
        if (z.spitTimer <= 0) z.spitWindup = 0.35;
      } else {
        const steer = computeObstacleAvoidance(z.x, z.z, player.x, player.z, z.radius, obstacles);
        z.x += steer.x * z.speed * speedFactor * dt;
        z.z += steer.z * z.speed * speedFactor * dt;
      }
    } else if (z.type === 'phantom') {
      if (z.blinkWindup > 0) {
        z.blinkWindup -= dt;
        if (z.blinkWindup <= 0 && z.blinkTarget) {
          spawnParticles(z.x, 1.0, z.z, 0xc800ff, 8);
          z.x = z.blinkTarget.x;
          z.z = z.blinkTarget.z;
          z.blinkTarget = null;
          sfx.playBlink();
          spawnParticles(z.x, 1.0, z.z, 0xc800ff, 10);
          z.blinkTimer = 3.6 + Math.random() * 1.4;
        }
      } else {
        z.blinkTimer -= dt;
        if (z.blinkTimer <= 0 && dist > 4.5 && dist < 16) {
          const flankAng = playerMesh.rotation.y + Math.PI + (Math.random() - 0.5) * 1.1;
          z.blinkTarget = {
            x: Math.max(-HALF_ARENA + 1, Math.min(HALF_ARENA - 1, player.x + Math.sin(flankAng) * 3.8)),
            z: Math.max(-HALF_ARENA + 1, Math.min(HALF_ARENA - 1, player.z + Math.cos(flankAng) * 3.8))
          };
          z.blinkWindup = 0.4;
        } else {
          z.x += (dx / dist) * z.speed * speedFactor * dt;
          z.z += (dz / dist) * z.speed * speedFactor * dt;
        }
      }
    } else if (z.type === 'exploder') {
      if (z.fuseTimer > 0) {
        z.fuseTimer -= dt;
        if (z.dangerRing) { z.dangerRing.visible = true; z.dangerRing.position.set(z.x, 0.05, z.z); }
        if (z.accent) z.accent.scale.setScalar(1 + Math.sin(z.fuseTimer * 40) * 0.35 + 0.25);
        if (z.fuseTimer <= 0) { z.hp = 0; damageZombie(z, 999); continue; }
      } else {
        const steer = computeObstacleAvoidance(z.x, z.z, player.x, player.z, z.radius, obstacles);
        z.x += steer.x * z.speed * speedFactor * dt;
        z.z += steer.z * z.speed * speedFactor * dt;
        if (dist < 2.8) z.fuseTimer = 0.55;
        if (z.dangerRing) { z.dangerRing.visible = dist < 5.5; z.dangerRing.position.set(z.x, 0.05, z.z); }
      }
    } else {
      let targetX = player.x, targetZ = player.z;
      if (z.type === 'shambler' && dist > z.surroundRadius + 1.4) {
        targetX += Math.cos(z.surroundAngle) * z.surroundRadius;
        targetZ += Math.sin(z.surroundAngle) * z.surroundRadius;
      } else if (z.type === 'runner' && dist > 2.2) {
        targetX += player.vx * 0.32;
        targetZ += player.vz * 0.32;
      }
      const steer = computeObstacleAvoidance(z.x, z.z, targetX, targetZ, z.radius, obstacles);
      const moveScale = z.slamWindup > 0 ? 0.2 : 1.0;
      z.x += steer.x * z.speed * speedFactor * moveScale * dt;
      z.z += steer.z * z.speed * speedFactor * moveScale * dt;
    }

    resolveEntityObstacles(z, z.radius, obstacles, HALF_ARENA, z.type === 'phantom');
    if (z.shieldRing) { z.shieldRing.visible = z.shieldHp > 0; z.shieldRing.position.set(z.x, 0.1, z.z); }

    z.phase += dt * z.speed * speedFactor * 2.4;
    const swing = Math.sin(z.phase) * 0.7;
    z.hipL.rotation.x = swing; z.hipR.rotation.x = -swing;
    z.mesh.position.set(z.x, 0, z.z);
    z.mesh.rotation.y = Math.atan2(dx, dz);

    const hitRange = z.radius + 0.65;
    if ((z.type === 'brute' || z.type === 'boss') && z.slamWindup > 0) {
      z.slamWindup -= dt;
      if (z.slamWindup <= 0) {
        const slamRange = z.type === 'boss' ? 3.2 : 2.1;
        spawnParticles(z.x, 0.4, z.z, 0xff2a6d, z.type === 'boss' ? 18 : 10);
        if (Math.hypot(player.x - z.x, player.z - z.z) < slamRange) damagePlayer(z.dmg);
        z.attackCooldown = z.atkCd;
      }
    } else if (dist < hitRange && z.attackCooldown <= 0 && z.type !== 'exploder') {
      if (z.type === 'brute' || z.type === 'boss') {
        z.slamWindup = 0.34;
        sfx.playEnemyAttack();
      } else {
        z.attackCooldown = z.atkCd;
        sfx.playEnemyAttack();
        damagePlayer(z.dmg);
      }
    }
  }

  separateEntities(zombies, 3.0);
  for (const z of zombies) {
    if (!z.dying) {
      resolveEntityObstacles(z, z.radius, obstacles, HALF_ARENA, z.type === 'phantom');
      z.mesh.position.set(z.x, 0, z.z);
      if (z.shieldRing) z.shieldRing.position.set(z.x, 0.1, z.z);
      if (z.dangerRing) z.dangerRing.position.set(z.x, 0.05, z.z);
    }
  }

  for (let i = pickups.length - 1; i >= 0; i--) {
    const p = pickups[i];
    p.life -= dt;
    p.mesh.rotation.y += dt * 2.5;
    const dx = player.x - p.x, dz = player.z - p.z;
    const dist = Math.hypot(dx, dz) || 0.001;
    if (dist < 4.0) {
      const pull = (1 - dist / 4.0) * 14;
      p.x += (dx / dist) * pull * dt;
      p.z += (dz / dist) * pull * dt;
      p.mesh.position.set(p.x, 0.7, p.z);
    }
    if (dist < 1.25) {
      if (p.isHealth) {
        player.hp = Math.min(player.maxHp, player.hp + 25);
        spawnFloatingText(player.x, 2.0, player.z, '+25 HP', 'heal');
      } else {
        let refilled = false;
        WEAPONS.forEach((w, idx) => {
          if (w.type === 'gun' && w.ammo < w.maxAmmo) {
            w.ammo = w.maxAmmo;
            weaponSlots[idx]?.classList.remove('empty');
            refilled = true;
          }
        });
        if (refilled) spawnFloatingText(player.x, 2.0, player.z, 'ALL AMMO FULL', 'info');
        else { score += 75; spawnFloatingText(player.x, 2.0, player.z, '+75 BONUS', 'info'); }
      }
      sfx.playPickup();
      releasePooledMesh(pools.pickups, p.mesh);
      pickups.splice(i, 1);
      continue;
    }
    if (p.life <= 0) { releasePooledMesh(pools.pickups, p.mesh); pickups.splice(i, 1); }
  }

  for (let i = tracers.length - 1; i >= 0; i--) {
    const tr = tracers[i];
    tr.life -= dt;
    if (tr.life <= 0) { releasePooledMesh(pools.tracers, tr.mesh); tracers.splice(i, 1); }
  }

  for (let i = particles.length - 1; i >= 0; i--) {
    const pt = particles[i];
    pt.life -= dt; pt.vy -= 14 * dt;
    pt.mesh.position.x += pt.vx * dt;
    pt.mesh.position.y = Math.max(0.05, pt.mesh.position.y + pt.vy * dt);
    pt.mesh.position.z += pt.vz * dt;
    if (pt.life <= 0) { releasePooledMesh(pt.isCasing ? pools.casings : pools.particles, pt.mesh); particles.splice(i, 1); }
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
    updateWorldHUD(frameDt);
    const lowHpPulse = player.hp / player.maxHp <= 0.3 ? (0.28 + Math.sin(now * 0.008) * 0.16) : 0;
    hurtVignette.style.opacity = String(Math.max(hurtFlashTimer * 2.1, lowHpPulse));
  } else {
    hurtVignette.style.opacity = '0';
  }

  shakeIntensity = Math.max(0, shakeIntensity - frameDt * 1.8);
  const smooth = 1 - Math.exp(-8 * frameDt);
  camera.position.x += (player.x * 0.85 - camera.position.x) * smooth + (Math.random() - 0.5) * shakeIntensity;
  camera.position.z += (player.z * 0.85 + 18 - camera.position.z) * smooth + (Math.random() - 0.5) * shakeIntensity;
  camera.position.y += (25 - camera.position.y) * smooth;
  camera.lookAt(player.x * 0.85, 0, player.z * 0.85);

  renderer.render(scene, camera);
}

syncAudioUI();
renderBestRecordOnMenu();
requestAnimationFrame(animate);
