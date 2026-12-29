import * as THREE from 'three';
import { createProceduralEnvMap } from './textures.js';
import { createArena, addMenuSet, makeNightSky } from './environment.js';
import { COLORS } from './palette.js';
import { loadModels, createActor, disposeModels } from './models.js';
import { makeOperative } from './character-models.js';
import { perkIcon, weaponIcon, updateVolumeLabel } from './ui.js';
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
import { loadSettings, saveSettings, getPresetConfig } from './quality.js';
import {
  COMBAT_EVENTS,
  CombatFeedbackBus,
  HitStopController,
  PelletAggregator,
  ComboAnnouncer
} from './combat-feedback.js';
import {
  CameraController,
  interpolateValue,
  interpolateAngle,
  snapEntityInterpolation
} from './camera.js';
import { configureRenderer, LightingSystem } from './lighting.js';
import { PostProcessingPipeline } from './postprocessing.js';
import { EffectsManager } from './effects.js';
import {
  WeaponRecoilAnimator,
  resetZombieVisualState,
  triggerEnemyHitReaction,
  updateEnemyAnimation,
  DEATH_DURATIONS
} from './animation.js';

const ARENA_SIZE = 44;
const HALF_ARENA = ARENA_SIZE / 2 - 1.2;
const BEST_STORAGE_KEY = 'neon_quarantine_best';

// DOM elements
const container = document.getElementById('game-container');
const hud = document.getElementById('hud');
const overlay = document.getElementById('overlay');
const resultModal = document.getElementById('game-over');
const settingsModal = document.getElementById('settings-modal');
const closeSettingsBtn = document.getElementById('close-settings-btn');
const resultBest = document.getElementById('result-best');
const retryBtn = document.getElementById('retry-btn');
const bestRecordEl = document.getElementById('best-record');
const newRecordBadge = document.getElementById('new-record-badge');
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
const crosshairEl = document.getElementById('crosshair');
const hitmarkerEl = document.getElementById('hitmarker');
const perfOverlay = document.getElementById('perf-overlay');

const hpBar = document.getElementById('hp-bar');
const hpText = document.getElementById('hp-text');
const dashBar = document.getElementById('dash-bar');
const dashPipsEl = document.getElementById('dash-pips');
const waveNum = document.getElementById('wave-num');
const enemiesRemainingEl = document.getElementById('enemies-remaining');
const hardcoreBadge = document.getElementById('hardcore-badge');
const waveModifierEl = document.getElementById('wave-modifier');
const waveBanner = document.getElementById('wave-banner');
const comboAnnounceEl = document.getElementById('combo-announce');
const bossPhaseWarnEl = document.getElementById('boss-phase-warn');
const bossBarWrap = document.getElementById('boss-bar-wrap');
const bossNameEl = document.getElementById('boss-name');
const bossHpBar = document.getElementById('boss-hp-bar');
const scoreText = document.getElementById('score-text');
const comboText = document.getElementById('combo-text');
const killsText = document.getElementById('kills-text');
const muteBtn = document.getElementById('mute-btn');
const enhancedAmmoBadge = document.getElementById('enhanced-ammo-badge');
const weaponNameEl = document.getElementById('weapon-name');
const ammoText = document.getElementById('ammo-text');
const reloadBarWrap = document.getElementById('reload-bar-wrap');
const reloadBarFill = document.getElementById('reload-bar-fill');
const reloadHint = document.getElementById('reload-hint');
const weaponSlots = document.querySelectorAll('.weapon-slot');
const currentWeaponIcon = document.getElementById('current-weapon-icon');
const buffModal = document.getElementById('buff-modal');
const buffCardsEl = document.getElementById('buff-cards');
const pauseModal = document.getElementById('pause-modal');
const presetBtns = document.querySelectorAll('.preset-btn');
const optShake = document.getElementById('opt-shake');
const optHitStop = document.getElementById('opt-hitstop');
const optDmgNums = document.getElementById('opt-dmgnums');
const optBloom = document.getElementById('opt-bloom');
const optReducedFlash = document.getElementById('opt-reduced-flash');
const musicSlider = document.getElementById('music-slider');
const volumeSlider = document.getElementById('volume-slider');
const pauseMuteBtn = document.getElementById('pause-mute-btn');
const resumeBtn = document.getElementById('resume-btn');
const restartBtn = document.getElementById('restart-btn');
const quitBtn = document.getElementById('quit-btn');
const tutorialPromptsEl = document.getElementById('tutorial-prompts');
const tutorialPromptEls = new Map(
  Array.from(document.querySelectorAll('.tutorial-prompt')).map((el) => [el.dataset.prompt, el])
);

// Settings & core systems
const settings = loadSettings();
const feedback = new CombatFeedbackBus();
const hitStop = new HitStopController(80, 250);
const comboAnnouncer = new ComboAnnouncer();
const recoilAnim = new WeaponRecoilAnimator();
const pelletAgg = new PelletAggregator();

// Three.js scene & renderer
const loading = document.getElementById('loading-screen');
try {
  await Promise.all([document.fonts.load('700 76px "Chakra Petch"'), loadModels()]);
} catch (error) {
  loading.querySelector('p').textContent = 'Sector assets failed to load.';
  loading.querySelector('button').classList.remove('hidden');
  loading.querySelector('button').onclick = () => location.reload();
  throw error;
}

const scene = new THREE.Scene();
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const arenaBackground = new THREE.Color(COLORS.void);
const menuBackground = makeNightSky();
scene.background = menuBackground;
const arenaFog = new THREE.FogExp2(COLORS.void, 0.02);
scene.fog = arenaFog;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
configureRenderer(renderer, getPresetConfig(settings).pixelRatioCap);
container.appendChild(renderer.domElement);

// Keep the render target so its reflection texture and framebuffer release together.
let environmentTarget;
try {
  environmentTarget = createProceduralEnvMap(renderer);
  scene.environment = environmentTarget.texture;
} catch {
  scene.environment = null;
}

// Dual logical / presentation cameras
const logicalCamera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 140);
const presentationCamera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 140);
const cameraCtrl = new CameraController(logicalCamera, presentationCamera);
cameraCtrl.reset(0, 0);

// Lighting, post-processing, effects
const lighting = new LightingSystem(scene, arenaFog);
const postFX = new PostProcessingPipeline(renderer, scene, presentationCamera, window.innerWidth, window.innerHeight);
const effects = new EffectsManager(scene);

const obstacles = createArena(scene, ARENA_SIZE);
const menuSet = new THREE.Group();
addMenuSet(menuSet);
scene.add(menuSet);

// Weapons Config
const WEAPONS = [
  { id: 'sword', name: 'CYBER SWORD', type: 'melee', damage: 52, rate: 0.38, range: 2.8, arc: 1.05, moveMult: 1.04, ammo: Infinity, maxAmmo: Infinity, reload: 0, color: 0x00dfff },
  { id: 'smg', name: 'PULSE SMG', type: 'gun', damage: 16, rate: 0.085, speed: 40, spread: 0.085, pellets: 1, pierce: false, moveMult: 1.1, bonusCrit: 0, ammo: 36, maxAmmo: 36, reload: 1.0, color: 0xffe484 },
  { id: 'sniper', name: 'RAIL SNIPER', type: 'gun', damage: 145, rate: 0.72, speed: 72, spread: 0.004, pellets: 1, pierce: true, moveMult: 0.94, bonusCrit: 0.25, ammo: 6, maxAmmo: 6, reload: 1.45, color: 0x00dfff },
  { id: 'shotgun', name: 'RIOT SHOTGUN', type: 'gun', damage: 22, rate: 0.6, speed: 36, spread: 0.3, pellets: 6, pierce: false, moveMult: 0.98, bonusCrit: 0, falloff: true, ammo: 8, maxAmmo: 8, reload: 1.25, color: 0xff8c42 }
];

const playerMesh = makeOperative();
lighting.attachPlayerReadability(playerMesh);
scene.add(playerMesh);
const menuOperative = makeOperative();
menuOperative.position.set(1.55, 0, -17.9);
menuOperative.rotation.y = -.34;
menuSet.add(menuOperative);

// Combat-feedback event wiring (audio, camera, UI respond independently!)
function computeSpatialAudio(worldX, worldZ) {
  const dist = Math.hypot(worldX - player.x, worldZ - player.z);
  projVec.set(worldX, 1, worldZ).project(presentationCamera);
  const pan = Math.max(-0.85, Math.min(0.85, projVec.x));
  return { pan, dist };
}

feedback.on(COMBAT_EVENTS.WEAPON_FIRED, (e) => {
  sfx.playShoot(e.weaponType);
  const d = e.direction || { x: 0, z: 1 };
  if (e.weaponType === 'smg') cameraCtrl.addImpulse('smg', -d.x, -d.z);
  else if (e.weaponType === 'sniper') cameraCtrl.addImpulse('sniper', -d.x, -d.z);
  else if (e.weaponType === 'shotgun') cameraCtrl.addImpulse('shotgun', -d.x, -d.z);
  recoilAnim.trigger(e.weaponType);
  playerMesh.userData.actor.playOnce('Recoil', e.weaponType === 'smg' ? .12 : .18);
  crosshairFiringTimer = 0.08;
});

feedback.on(COMBAT_EVENTS.MELEE_SWING, () => {
  sfx.playSwordSlash();
  playerMesh.userData.actor.playOnce('Slash', .2);
});

feedback.on(COMBAT_EVENTS.ENEMY_HIT, (e) => {
  const sp = e.position ? computeSpatialAudio(e.position.x, e.position.z) : { pan: 0, dist: 0 };
  if (e.weaponType === 'sword') sfx.playSwordImpact();
  else sfx.playHit(sp.pan, sp.dist);
  triggerHitmarker(e.isCrit ? 'crit' : 'hit');
});

feedback.on(COMBAT_EVENTS.CRITICAL_HIT, () => {
  sfx.playCrit();
  triggerHitmarker('crit');
});

feedback.on(COMBAT_EVENTS.SHIELD_BROKEN, (e) => {
  sfx.playShieldBreak();
  triggerHitmarker('shield');
  if (e.position) effects.spawnShockwave(e.position.x, e.position.z, 1.4, 0x35dfff, 0.2, 0.3);
});

feedback.on(COMBAT_EVENTS.ENEMY_KILLED, (e) => {
  sfx.playKill();
  triggerHitmarker('kill');
  const label = comboAnnouncer.check(comboCount);
  if (label) {
    comboAnnounceEl.textContent = label;
    comboAnnounceEl.classList.remove('hidden');
    comboAnnounceTimer = 0.8;
  }
});

feedback.on(COMBAT_EVENTS.EXPLOSION, (e) => {
  const pos = e.position || { x: player.x, z: player.z };
  const sp = computeSpatialAudio(pos.x, pos.z);
  sfx.playExplosion(sp.pan, sp.dist);
  effects.spawnLayeredExplosion(pos.x, pos.z, e.radius || 3.8, player.x, player.z);
  const scale = Math.max(0.2, 1 - sp.dist / 24);
  cameraCtrl.addImpulse('explosion', player.x - pos.x, player.z - pos.z, scale);
});

feedback.on(COMBAT_EVENTS.PLAYER_DAMAGED, () => {
  sfx.playPlayerHurt();
  cameraCtrl.addImpulse('playerDamaged', 0, 1);
  hurtFlashTimer = settings.reducedFlash ? 0.16 : 0.32;
});

feedback.on(COMBAT_EVENTS.DASH_STARTED, (e) => {
  sfx.playDash();
  if (e.position) effects.spawnShockwave(e.position.x, e.position.z, 1.8, 0x00dfff, 0.22, 0.35);
});

feedback.on(COMBAT_EVENTS.ACTIVE_RELOAD_SUCCESS, () => {
  sfx.playActiveReload();
  ammoFlashTimer = 0.3;
  ammoText.classList.add('perfect-flash');
  spawnFloatingText(player.x, 2.2, player.z, 'PERFECT RELOAD', 'info');
});

feedback.on(COMBAT_EVENTS.PICKUP_COLLECTED, () => {
  sfx.playPickup();
});

feedback.on(COMBAT_EVENTS.BOSS_PHASE_CHANGED, (e) => {
  sfx.playBossPhase();
  bossPhaseWarnEl.textContent = `PHASE ${e.phase} — ${e.phase === 2 ? 'SHOCKWAVE PROTOCOL' : 'ENRAGED OVERDRIVE'}`;
  bossPhaseWarnEl.classList.remove('hidden');
  bossPhaseWarnTimer = 1.0;
});

feedback.on(COMBAT_EVENTS.BOSS_DEFEATED, (e) => {
  sfx.playExplosion(0, 0);
  cameraCtrl.addImpulse('bossDefeated', 0, 1);
  if (e.position) effects.spawnLayeredExplosion(e.position.x, e.position.z, 5.2, player.x, player.z);
});

feedback.on(COMBAT_EVENTS.WAVE_CLEARED, () => {
  sfx.playWaveClear();
});

// State
const keys = {};
const mouse = new THREE.Vector2();
const raycaster = new THREE.Raycaster();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const aimPoint = new THREE.Vector3();

let gameState = 'MENU';
let playerMoving = false;
let stateBeforePause = 'PLAYING';
let isMouseDown = false;
let isHardcore = false;
let accumulator = 0;
let flashTimer = 0;
let muzzleLightTimer = 0;
let muzzleLightDuration = 0.055;
let muzzleLightPeak = 12;
let waveBannerTimer = 0;
let hurtFlashTimer = 0;
let ammoFlashTimer = 0;
let comboAnnounceTimer = 0;
let bossPhaseWarnTimer = 0;
let crosshairFiringTimer = 0;
let hitmarkerTimer = 0;
let hitmarkerLevel = 0; // 0 none, 1 hit, 2 crit, 3 shield, 4 kill
let waveClearTriggered = false;
let showPerfOverlay = false;
let lastPerfUpdate = 0;
let perfMetrics = { frameMs: 16.6, simMs: 0, submitMs: 0 };

const tutorialDone = { move: false, aim: false, shoot: false, reload: false, dash: false, switch: false };
let aimOrigin = null;

// Pools for bullets, enemy bullets, pickups, rings
const SHARED_GEO = {
  bulletNormal: new THREE.BoxGeometry(0.055, 0.055, 0.85),
  bulletPierce: new THREE.BoxGeometry(0.075, 0.075, 1.55),
  enemyBullet: new THREE.SphereGeometry(0.2, 6, 6),
  pickup: new THREE.OctahedronGeometry(0.36),
  ring: new THREE.RingGeometry(0.82, 1.0, 28)
};

const basicMatCache = new Map();
function getBasicMat(color) {
  let mat = basicMatCache.get(color);
  if (!mat) { mat = new THREE.MeshBasicMaterial({ color }); basicMatCache.set(color, mat); }
  return mat;
}
const ringMatCache = new Map();
function getRingMat(color) {
  let mat = ringMatCache.get(color);
  if (!mat) {
    mat = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.72, depthWrite: false });
    ringMatCache.set(color, mat);
  }
  return mat;
}

const SHARED_MAT = {
  pickupHealth: new THREE.MeshStandardMaterial({ color: 0x39ff14, emissive: 0x39ff14, emissiveIntensity: 2.2 }),
  pickupAmmo: new THREE.MeshStandardMaterial({ color: 0xffb52e, emissive: 0xffb52e, emissiveIntensity: 2.0 }),
  enemyBullet: getBasicMat(0x8cff00)
};

const pools = { bullets: [], enemyBullets: [], pickups: [], rings: [] };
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

// Settings UI & application
function applySettings() {
  const cfg = getPresetConfig(settings);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cfg.pixelRatioCap));
  lighting.applyQualityPreset(cfg);
  postFX.applyQualityPreset(cfg, settings.reducedFlash);
  postFX.resize(window.innerWidth, window.innerHeight, renderer.getPixelRatio());
  effects.applyQualityPreset(cfg, settings.reducedFlash);
  cameraCtrl.enabled = settings.cameraShake;
  hitStop.enabled = settings.hitStop;
  sfx.setMusicVolume(settings.musicVolume);
  sfx.setSfxVolume(settings.sfxVolume);

  presetBtns.forEach((btn) => {
    const active = btn.dataset.preset === settings.preset;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  optShake.checked = settings.cameraShake;
  optHitStop.checked = settings.hitStop;
  optDmgNums.checked = settings.damageNumbers;
  optBloom.checked = settings.bloom;
  optReducedFlash.checked = settings.reducedFlash;
  musicSlider.value = String(settings.musicVolume);
  volumeSlider.value = String(settings.sfxVolume);
  updateVolumeLabel(musicSlider);
  updateVolumeLabel(volumeSlider);
  muteBtn.textContent = sfx.muted ? 'MUTED' : 'SFX';
  muteBtn.classList.toggle('muted', sfx.muted);
  pauseMuteBtn.textContent = sfx.muted ? 'UNMUTE' : 'MUTE';
  pauseMuteBtn.classList.toggle('muted', sfx.muted);
  saveSettings(settings);
}

presetBtns.forEach((btn) => btn.addEventListener('click', () => {
  settings.preset = btn.dataset.preset;
  applySettings();
}));
optShake.addEventListener('change', () => { settings.cameraShake = optShake.checked; applySettings(); });
optHitStop.addEventListener('change', () => { settings.hitStop = optHitStop.checked; applySettings(); });
optDmgNums.addEventListener('change', () => { settings.damageNumbers = optDmgNums.checked; applySettings(); });
optBloom.addEventListener('change', () => { settings.bloom = optBloom.checked; applySettings(); });
optReducedFlash.addEventListener('change', () => { settings.reducedFlash = optReducedFlash.checked; applySettings(); });
musicSlider.addEventListener('input', () => { settings.musicVolume = Number(musicSlider.value); applySettings(); });
volumeSlider.addEventListener('input', () => {
  settings.sfxVolume = Number(volumeSlider.value);
  if (sfx.muted && settings.sfxVolume > 0) sfx.setMuted(false);
  applySettings();
});
muteBtn.addEventListener('click', () => { sfx.toggleMute(); applySettings(); });
pauseMuteBtn.addEventListener('click', () => { sfx.toggleMute(); applySettings(); });

// Records
function loadBestRecord() {
  try { const raw = localStorage.getItem(BEST_STORAGE_KEY); return raw ? JSON.parse(raw) : null; }
  catch { return null; }
}
function saveBestRecord(rec) {
  try { localStorage.setItem(BEST_STORAGE_KEY, JSON.stringify(rec)); } catch {}
}
function renderBestRecordOnMenu() {
  const best = loadBestRecord();
  const formatted = String(best?.score ?? 0).padStart(6, '0');
  bestRecordEl.textContent = formatted;
  resultBest.textContent = formatted;
}

// Player & Run State
const player = {
  x: 0, z: 0, prevX: 0, prevZ: 0, vx: 0, vz: 0, rotY: 0, prevRotY: 0,
  hp: 100, maxHp: 100, speed: 8.5,
  weaponIdx: 1, swapTimer: 0,
  reloading: false, reloadTimer: 0, reloadDuration: 1, activeReloadLocked: false, activeReloadBoost: false,
  fireCooldown: 0,
  dashCharges: 1, maxDashCharges: 1, dashRechargeTimer: 0, dashMaxCooldown: 2.2,
  dashTimer: 0, dashAfterimageTimer: 0, dashImages: 0, dashDirX: 0, dashDirZ: 0, dashInvulnTimer: 0, dashHitSet: new Set(),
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

const bullets = [], enemyBullets = [], zombies = [], pickups = [], pendingSpawns = [], bossShockwaves = [];
const floatingTexts = [], floatingTextPool = [], offscreenPool = [];
const enemyHpBarEls = new Map();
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
  effects.clear();
  while (bullets.length) releasePooledMesh(pools.bullets, bullets.pop().mesh);
  while (enemyBullets.length) releasePooledMesh(pools.enemyBullets, enemyBullets.pop().mesh);
  while (pickups.length) releasePooledMesh(pools.pickups, pickups.pop().mesh);
  while (pendingSpawns.length) releasePooledMesh(pools.rings, pendingSpawns.pop().ringMesh);
  while (bossShockwaves.length) releasePooledMesh(pools.rings, bossShockwaves.pop().mesh);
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

function triggerHitmarker(kind) {
  const map = { hit: { lvl: 1, dur: 0.09 }, crit: { lvl: 2, dur: 0.13 }, shield: { lvl: 3, dur: 0.18 }, kill: { lvl: 4, dur: 0.16 } };
  const spec = map[kind] || map.hit;
  if (spec.lvl >= hitmarkerLevel || hitmarkerTimer <= 0) {
    hitmarkerLevel = spec.lvl;
    hitmarkerTimer = spec.dur;
    hitmarkerEl.classList.remove('crit', 'shield', 'kill');
    hitmarkerEl.classList.add('active');
    if (kind !== 'hit') hitmarkerEl.classList.add(kind);
    crosshairEl.classList.remove('hit', 'crit', 'kill');
    if (kind === 'kill') crosshairEl.classList.add('kill');
    else if (kind === 'crit') crosshairEl.classList.add('crit');
    else crosshairEl.classList.add('hit');
  }
}

function spawnFloatingText(x, y, z, text, kind = '') {
  if (!settings.damageNumbers && (kind === '' || kind === 'crit')) return;
  if (floatingTexts.length >= 40) {
    const old = floatingTexts.shift();
    old.el.style.display = 'none';
    floatingTextPool.push(old.el);
  }
  const el = floatingTextPool.pop() || document.createElement('div');
  el.className = `dmg-num${kind ? ` ${kind}` : ''}`;
  el.textContent = text;
  el.style.display = 'block';
  if (!el.parentNode) worldHud.appendChild(el);
  const maxLife = kind === 'crit' ? 0.75 : 0.55;
  floatingTexts.push({ el, x, y, z, life: maxLife, maxLife, isCrit: kind === 'crit', baseY: y });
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
  crosshairEl.classList.remove('reloading');
  weaponSlots.forEach((el, i) => {
    el.classList.toggle('active', i === idx);
    el.setAttribute('aria-pressed', String(i === idx));
    const wSlot = WEAPONS[i];
    el.classList.toggle('empty', wSlot.type === 'gun' && wSlot.ammo === 0);
  });
  const w = WEAPONS[idx];
  playerMesh.userData.equip(w.id);
  currentWeaponIcon.innerHTML = weaponIcon(w.id);
  enhancedAmmoBadge.classList.toggle('hidden', !player.activeReloadBoost || w.type === 'melee');
  updateHUD();
}

weaponSlots.forEach((el, idx) => {
  el.querySelector('kbd').insertAdjacentHTML('afterend', weaponIcon(WEAPONS[idx].id));
  el.addEventListener('click', () => {
    if (gameState === 'PLAYING') selectWeapon(idx, true);
  });
});

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (e.key === 'F3') {
    e.preventDefault();
    showPerfOverlay = !showPerfOverlay;
    perfOverlay.classList.toggle('hidden', !showPerfOverlay);
    return;
  }
  if (!settingsModal.classList.contains('hidden')) {
    if (k === 'escape') { e.preventDefault(); closeSettings(); }
    return;
  }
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
        k === 'arrowup' || k === 'arrowdown' || k === 'arrowleft' || k === 'arrowright') markTutorialDone('move');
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
  crosshairEl.style.left = `${e.clientX}px`;
  crosshairEl.style.top = `${e.clientY}px`;
  hitmarkerEl.style.left = `${e.clientX}px`;
  hitmarkerEl.style.top = `${e.clientY}px`;
  if (gameState === 'PLAYING' && !tutorialDone.aim) {
    if (!aimOrigin) aimOrigin = { x: e.clientX, y: e.clientY };
    else if (Math.hypot(e.clientX - aimOrigin.x, e.clientY - aimOrigin.y) >= 24) markTutorialDone('aim');
  }
});
renderer.domElement.addEventListener('mousedown', (e) => { if (e.button === 0) isMouseDown = true; });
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
  const w = window.innerWidth;
  const h = window.innerHeight;
  cameraCtrl.resize(w, h);
  renderer.setSize(w, h);
  postFX.resize(w, h, renderer.getPixelRatio());
});

startBtn.addEventListener('click', startGame);
resumeBtn.addEventListener('click', resumeGame);
restartBtn.addEventListener('click', startGame);
quitBtn.addEventListener('click', quitToMenu);
retryBtn.addEventListener('click', startGame);
document.getElementById('result-menu-btn').addEventListener('click', quitToMenu);
for (const id of ['settings-btn', 'pause-settings-btn']) {
  document.getElementById(id).addEventListener('click', openSettings);
}
closeSettingsBtn.addEventListener('click', closeSettings);

let settingsTrigger;
function openSettings(event) {
  settingsTrigger = event.currentTarget;
  settingsModal.classList.remove('hidden');
  (gameState === 'PAUSED' ? pauseModal : overlay).inert = true;
  closeSettingsBtn.focus();
}

function closeSettings() {
  settingsModal.classList.add('hidden');
  (gameState === 'PAUSED' ? pauseModal : overlay).inert = false;
  settingsTrigger?.focus();
}

window.addEventListener('keydown', (event) => {
  if (event.key !== 'Tab') return;
  const dialog = [settingsModal, pauseModal, buffModal, resultModal]
    .find((screen) => !screen.classList.contains('hidden'));
  if (!dialog) return;
  const buttons = [...dialog.querySelectorAll('button, input')]
    .filter((control) => !control.disabled && control.getClientRects().length);
  if (!buttons.length) return;
  const edge = event.shiftKey ? buttons[0] : buttons.at(-1);
  if (document.activeElement === edge || !dialog.contains(document.activeElement)) {
    event.preventDefault();
    (event.shiftKey ? buttons.at(-1) : buttons[0]).focus();
  }
});

function resetRunState() {
  clearHeldInputs();
  clearAllEntities();
  hitStop.reset();
  comboAnnouncer.reset();
  playerMesh.userData.actor.reset();
  recoilAnim.reset();
  lighting.setPreset('normal', true);

  accumulator = 0;
  flashTimer = 0;
  muzzleLightTimer = 0;
  waveBannerTimer = 0;
  hurtFlashTimer = 0;
  ammoFlashTimer = 0;
  comboAnnounceTimer = 0;
  bossPhaseWarnTimer = 0;
  hitmarkerTimer = 0;
  hitmarkerLevel = 0;
  waveClearTriggered = false;

  player.x = 0; player.z = 0; player.vx = 0; player.vz = 0;
  player.rotY = 0; player.prevRotY = 0;
  snapEntityInterpolation(player);
  player.hp = 100; player.maxHp = 100; player.speed = 8.5;
  player.swapTimer = 0;
  player.reloading = false; player.reloadTimer = 0; player.reloadDuration = 1;
  player.activeReloadLocked = false; player.activeReloadBoost = false;
  player.fireCooldown = 0;
  player.dashCharges = 1; player.maxDashCharges = 1; player.dashRechargeTimer = 0; player.dashMaxCooldown = 2.2;
  player.dashTimer = 0; player.dashAfterimageTimer = 0; player.dashInvulnTimer = 0; player.dashHitSet.clear();
  player.dmgMult = 1; player.rateMult = 1; player.reloadMult = 1;
  player.pierceAll = false; player.ricochetCount = 0; player.explosiveLevel = 0;
  player.lifesteal = 0; player.dashShock = false;
  player.swordArcMult = 1; player.swordRangeMult = 1; player.swordDmgMult = 1;
  player.critChance = 0.08; player.frostLevel = 0; player.secondWindReady = false;

  playerMesh.position.set(0, 0, 0);
  playerMesh.rotation.y = 0;
  playerMesh.userData.flashMesh.visible = false;
  playerMesh.userData.muzzleLight.intensity = 0;
  playerMesh.userData.dashRing.visible = false;
  playerMesh.userData.visorMat.emissive.setHex(0x00dfff);

  cameraCtrl.reset(0, 0);
  WEAPONS.forEach((w) => { if (w.type === 'gun') w.ammo = w.maxAmmo; });
  score = 0; kills = 0; wave = 1;
  comboCount = 0; comboTimer = 0;
  timeSurvived = 0; shotsFired = 0; shotsHit = 0; damageDealt = 0;
  perkStacks = {};
  activeBuffChoices = [];
  zombiesToSpawn = 0; spawnTimer = 0;
  hurtVignette.style.opacity = '0';
  hitmarkerEl.classList.remove('active', 'crit', 'shield', 'kill');
  ammoText.classList.remove('perfect-flash');
  enhancedAmmoBadge.classList.add('hidden');
  comboAnnounceEl.classList.add('hidden');
  bossPhaseWarnEl.classList.add('hidden');
  bossBarWrap.classList.add('hidden');
  waveModifierEl.classList.add('hidden');
  newRecordBadge.classList.add('hidden');
}

function setReticleVisible(visible) {
  crosshairEl.classList.toggle('hidden', !visible);
  container.classList.toggle('custom-reticle', visible);
}

function startGame() {
  isHardcore = Boolean(hardcoreToggle?.checked);
  resetRunState();
  sfx.startMusic();
  sfx.setMusicIntensity(0, false);
  gameState = 'PLAYING';
  stateBeforePause = 'PLAYING';
  overlay.classList.add('hidden');
  resultModal.classList.add('hidden');
  buffModal.classList.add('hidden');
  buffModal.inert = false;
  pauseModal.classList.add('hidden');
  hud.classList.remove('hidden');
  hardcoreBadge.classList.toggle('hidden', !isHardcore);
  setReticleVisible(true);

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
  setReticleVisible(false);
  pauseModal.classList.remove('hidden');
  buffModal.inert = true;
  resumeBtn.focus();
}

function resumeGame() {
  if (gameState !== 'PAUSED') return;
  pauseModal.classList.add('hidden');
  clearHeldInputs();
  gameState = stateBeforePause;
  buffModal.inert = false;
  if (gameState === 'PLAYING') {
    sfx.resumeMusic();
    setReticleVisible(true);
  } else {
    buffCardsEl.querySelector('button')?.focus({ preventScroll: true });
  }
  lastTime = performance.now();
}

function quitToMenu() {
  sfx.stopMusic();
  resetRunState();
  gameState = 'MENU';
  setReticleVisible(false);
  pauseModal.classList.add('hidden');
  buffModal.classList.add('hidden');
  hud.classList.add('hidden');
  buffModal.inert = false;
  resultModal.classList.add('hidden');
  overlay.classList.remove('hidden');
  startBtn.focus();
  renderBestRecordOnMenu();
}

function formatTime(sec) {
  return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
}

function gameOver() {
  if (gameState === 'GAMEOVER') return;
  sfx.stopMusic();
  sfx.playGameOver();
  gameState = 'GAMEOVER';
  setReticleVisible(false);
  clearHeldInputs();
  hud.classList.add('hidden');
  buffModal.classList.add('hidden');
  pauseModal.classList.add('hidden');
  resultModal.classList.remove('hidden');
  retryBtn.focus();

  const best = loadBestRecord();
  if ((!best || score > best.score) && score > 0) {
    saveBestRecord({ score, wave, kills, hardcore: isHardcore });
    newRecordBadge.classList.remove('hidden');
  } else {
    newRecordBadge.classList.add('hidden');
  }
  renderBestRecordOnMenu();

  finalScore.textContent = score.toLocaleString();
  finalWave.textContent = wave;
  finalKills.textContent = kills;
  finalTime.textContent = formatTime(timeSurvived);
  const acc = shotsFired > 0 ? Math.min(100, Math.round((shotsHit / shotsFired) * 100)) : 0;
  finalAcc.textContent = `${acc}%`;
  finalDmg.textContent = Math.round(damageDealt).toLocaleString();
}

function startWave(w) {
  wave = w;
  waveClearTriggered = false;
  wavePlan = computeWavePlan(w, isHardcore);
  zombiesToSpawn = wavePlan.totalSpawns;
  spawnTimer = wavePlan.initialDelay;

  // Smooth 1.5s wave-dependent lighting transition
  const lightingKey = wavePlan.isBossWave ? 'boss' : (wavePlan.modifier.id || 'normal');
  lighting.setPreset(lightingKey, false);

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
  setReticleVisible(true);
  sfx.resumeMusic();
  startWave(wave + 1);
  updateHUD();
  lastTime = performance.now();
}

function showBuffSelection() {
  if (waveClearTriggered || gameState !== 'PLAYING') return;
  waveClearTriggered = true;
  const waveBonus = Math.round(wave * 150 * wavePlan.scoreMult);
  score += waveBonus;
  spawnPickup(player.x + (Math.random() - 0.5) * 3, player.z + (Math.random() - 0.5) * 3, true, player.hp < player.maxHp);
  spawnFloatingText(player.x, 2.2, player.z, `WAVE BONUS +${waveBonus}`, 'info');
  feedback.emit(COMBAT_EVENTS.WAVE_CLEARED, { position: { x: player.x, z: player.z } });
  sfx.pauseMusic();
  setReticleVisible(false);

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
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `buff-card rarity-${b.rarity}`;
    card.innerHTML = `
      <div class="buff-card-meta">
        <span class="buff-rarity">${b.rarity.toUpperCase()}</span>
        <span class="buff-stack">STACK ${stack}/${b.maxStacks}</span>
      </div>
      <h3>${b.title}</h3>
      ${perkIcon(b.id)}
      <p>${b.desc}</p>
      <kbd>[${idx + 1}]</kbd>
    `;
    card.onclick = () => applyBuffChoice(b);
    buffCardsEl.appendChild(card);
  });
  document.getElementById('buff-heading').textContent = `WAVE ${String(wave).padStart(2,'0')} CLEARED`;
  document.getElementById('upgrade-wave').textContent = String(wave).padStart(2,'0');
  document.getElementById('upgrade-kills').textContent = String(kills).padStart(4,'0');
  document.getElementById('upgrade-score').textContent = String(score).padStart(6,'0');
  buffModal.classList.remove('hidden');
  buffCardsEl.querySelector('button')?.focus({ preventScroll: true });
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
    dx = Math.sin(player.rotY);
    dz = Math.cos(player.rotY);
  }
  const len = Math.hypot(dx, dz) || 1;
  player.dashDirX = dx / len;
  player.dashDirZ = dz / len;
  player.dashTimer = 0.16;
  player.dashAfterimageTimer = 0;
  player.dashImages = 0;
  player.dashInvulnTimer = 0.2;
  player.dashHitSet.clear();
  feedback.emit(COMBAT_EVENTS.DASH_STARTED, { position: { x: player.x, z: player.z }, direction: { x: player.dashDirX, z: player.dashDirZ } });
  effects.spawnParticles(player.x, 0.8, player.z, 0x00dfff, 10, -player.dashDirX, -player.dashDirZ, 6, true);
}

function startReload() {
  const w = WEAPONS[player.weaponIdx];
  if (w.type !== 'gun') return;
  markTutorialDone('reload');
  player.reloading = true;
  player.activeReloadLocked = false;
  player.activeReloadBoost = false;
  enhancedAmmoBadge.classList.add('hidden');
  player.reloadDuration = Math.max(0.25, w.reload * player.reloadMult);
  player.reloadTimer = player.reloadDuration;
  reloadBarWrap.classList.remove('hidden');
  reloadHint.textContent = 'RELOADING [R IN GOLD]';
  reloadHint.classList.remove('hidden');
  crosshairEl.classList.add('reloading');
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
    crosshairEl.classList.remove('reloading');
    enhancedAmmoBadge.classList.remove('hidden');
    feedback.emit(COMBAT_EVENTS.ACTIVE_RELOAD_SUCCESS, { position: { x: player.x, z: player.z } });
    updateHUD();
  } else {
    player.activeReloadLocked = true;
    reloadHint.textContent = 'MISSED — RELOADING...';
  }
}

function damagePlayer(amount) {
  if (player.dashInvulnTimer > 0 || gameState !== 'PLAYING') return false;
  player.hp -= amount;
  feedback.emit(COMBAT_EVENTS.PLAYER_DAMAGED, { position: { x: player.x, z: player.z }, damage: amount });
  effects.spawnParticles(player.x, 1.0, player.z, 0xff286c, 10, 0, 0, 8, false);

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

let shotSeq = 1;
function attack() {
  if (player.reloading || player.fireCooldown > 0 || player.swapTimer > 0) return;
  const w = WEAPONS[player.weaponIdx];
  markTutorialDone('shoot');
  const currentShotId = `shot_${shotSeq++}`;

  if (w.type === 'melee') {
    player.fireCooldown += w.rate * player.rateMult;
    const aimAngle = player.rotY;
    const range = w.range * player.swordRangeMult;
    const arc = Math.min(Math.PI * 0.9, w.arc * player.swordArcMult);
    const dmg = w.damage * player.dmgMult * player.swordDmgMult;

    feedback.emit(COMBAT_EVENTS.MELEE_SWING, {
      position: { x: player.x, z: player.z },
      direction: { x: Math.sin(aimAngle), z: Math.cos(aimAngle) },
      weaponType: 'sword'
    });
    effects.spawnSwordSlash(player.x, player.z, aimAngle, range, arc);

    let hitAny = false;
    for (let j = zombies.length - 1; j >= 0; j--) {
      const z = zombies[j];
      if (z.dying) continue;
      const dx = z.x - player.x, dz = z.z - player.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= range + z.radius) {
        let diff = Math.abs(Math.atan2(dx, dz) - aimAngle);
        if (diff > Math.PI) diff = Math.PI * 2 - diff;
        if (diff <= arc && hasLineOfSight(player.x, player.z, z.x, z.z, obstacles)) {
          hitAny = true;
          const isCrit = Math.random() < player.critChance;
          const nx = dx / (dist || 1), nz = dz / (dist || 1);
          const kbImpulse = (11.5 / z.mass) / (1 + z.staggerResist * 0.8);
          z.staggerResist = Math.min(3.5, z.staggerResist + 0.65);
          damageZombie(z, isCrit ? dmg * 2 : dmg, nx * kbImpulse, nz * kbImpulse, isCrit, 'sword', currentShotId, 16, 8);
        }
      }
    }
    if (hitAny) {
      hitStop.request(40, performance.now(), currentShotId);
      cameraCtrl.addImpulse('sword', Math.sin(aimAngle), Math.cos(aimAngle));
    }
    return;
  }

  if (w.ammo <= 0) { startReload(); return; }
  w.ammo--;
  if (w.ammo === 0) weaponSlots[player.weaponIdx]?.classList.add('empty');
  player.fireCooldown += w.rate * player.rateMult;

  const baseAngle = player.rotY;
  const muzzle = playerMesh.userData.logicalMuzzles[w.id];
  const muzzleX = player.x + Math.sin(baseAngle) * muzzle.z + Math.cos(baseAngle) * muzzle.x;
  const muzzleZ = player.z + Math.cos(baseAngle) * muzzle.z - Math.sin(baseAngle) * muzzle.x;
  const clearMuzzle = Math.abs(muzzleX) < HALF_ARENA && Math.abs(muzzleZ) < HALF_ARENA &&
    hasLineOfSight(player.x, player.z, muzzleX, muzzleZ, obstacles);
  const bx = clearMuzzle ? muzzleX : player.x;
  const bz = clearMuzzle ? muzzleZ : player.z;
  const aimDirX = Math.sin(baseAngle), aimDirZ = Math.cos(baseAngle);
  feedback.emit(COMBAT_EVENTS.WEAPON_FIRED, {
    position: { x: player.x, z: player.z },
    direction: { x: aimDirX, z: aimDirZ },
    weaponType: w.id
  });

  const bulletGeo = w.pierce ? SHARED_GEO.bulletPierce : SHARED_GEO.bulletNormal;
  const bulletMat = getBasicMat(w.color);
  const boostMult = player.activeReloadBoost ? 1.15 : 1.0;

  for (let p = 0; p < w.pellets; p++) {
    shotsFired++;
    const angle = baseAngle + (Math.random() - 0.5) * w.spread;

    const mesh = acquirePooledMesh(pools.bullets, bulletGeo, bulletMat);
    mesh.position.set(bx, 1.12, bz);
    mesh.rotation.y = angle;

    bullets.push({
      mesh, x: bx, z: bz, prevX: bx, prevZ: bz, startX: bx, startZ: bz,
      pathSegments: [],
      vx: Math.sin(angle) * w.speed, vz: Math.cos(angle) * w.speed,
      damage: w.damage * player.dmgMult * boostMult,
      pierce: w.pierce || player.pierceAll,
      bouncesLeft: player.ricochetCount,
      bonusCrit: w.bonusCrit || 0,
      falloff: Boolean(w.falloff),
      weaponId: w.id,
      shotId: currentShotId,
      countedHit: false,
      hitSet: new Set(),
      life: 1.35
    });
  }

  // Tuned muzzle flashes & lights per weapon
  const fm = playerMesh.userData.flashMesh;
  const ml = playerMesh.userData.muzzleLight;
  if (w.id === 'smg') {
    fm.scale.set(0.85, 1.0, 0.85);
    fm.material.color.setHex(0xfff4cb);
    flashTimer = 0.025;
    muzzleLightPeak = settings.reducedFlash ? 5 : 12;
    muzzleLightDuration = 0.055;
    ml.distance = 5;
  } else if (w.id === 'sniper') {
    fm.scale.set(1.2, 1.6, 1.2);
    fm.material.color.setHex(0xe8ffff);
    flashTimer = 0.055;
    muzzleLightPeak = settings.reducedFlash ? 10 : 24;
    muzzleLightDuration = 0.09;
    ml.distance = 7;
  } else {
    fm.scale.set(2.2, 1.9, 2.2);
    fm.material.color.setHex(0xfff2ca);
    flashTimer = 0.055;
    muzzleLightPeak = settings.reducedFlash ? 11 : 28;
    muzzleLightDuration = 0.1;
    ml.distance = 8;
    effects.spawnShotgunCone(bx, bz, baseAngle, w.spread);
  }
  fm.visible = true;
  fm.rotation.y = Math.random() * Math.PI;
  ml.intensity = muzzleLightPeak;
  muzzleLightTimer = muzzleLightDuration;
  effects.spawnShellCasing(player.x, 1.15, player.z, baseAngle);

  if (w.ammo === 0) {
    player.activeReloadBoost = false;
    enhancedAmmoBadge.classList.add('hidden');
    startReload();
  }
  updateHUD();
}

function triggerExplosion(x, z, radius, damage, hitsPlayer = true, sourceZombie = null) {
  feedback.emit(COMBAT_EVENTS.EXPLOSION, { position: { x, z }, radius, damage });
  if (hitsPlayer && Math.hypot(player.x - x, player.z - z) < radius) damagePlayer(28);

  for (let i = zombies.length - 1; i >= 0; i--) {
    const z2 = zombies[i];
    if (z2 === sourceZombie || z2.dying) continue;
    const dist = Math.hypot(z2.x - x, z2.z - z);
    if (dist < radius + z2.radius) {
      const falloff = Math.max(0.4, 1 - dist / (radius + z2.radius));
      const nx = (z2.x - x) / (dist || 1), nz = (z2.z - z) / (dist || 1);
      damageZombie(z2, damage * falloff, nx * (8 / z2.mass), nz * (8 / z2.mass), false, 'explosion', null, 6, 4);
    }
  }
}

function damageZombie(z, dmg, knockVx = 0, knockVz = 0, isCrit = false, weaponId = 'smg', shotId = null, particleCount = 5, sparkCount = 4, suppressText = false) {
  if (!z || z.dying) return false;
  if (player.frostLevel > 0) z.slowTimer = Math.max(z.slowTimer, 1.5 + player.frostLevel * 0.5);

  let remaining = dmg;
  let flashColor = isCrit ? 0xffd166 : 0xffffff;
  let hitShield = false;
  let brokeShield = false;
  if (z.shieldHp > 0) {
    hitShield = true;
    flashColor = 0x35dfff;
    const absorbed = Math.min(z.shieldHp, remaining);
    z.shieldHp -= absorbed;
    remaining -= absorbed;
    if (z.shieldHp <= 0) {
      brokeShield = true;
      feedback.emit(COMBAT_EVENTS.SHIELD_BROKEN, { position: { x: z.x, z: z.z }, enemyType: z.type });
    }
  }

  z.hp -= remaining;
  z.knockVx += knockVx;
  z.knockVz += knockVz;
  damageDealt += dmg;

  const kLen = Math.hypot(knockVx, knockVz) || 1;
  z.flashStrength = settings.reducedFlash ? .44 : 1.85;
  triggerEnemyHitReaction(z, knockVx / kLen, knockVz / kLen, flashColor, hitShield ? .08 : isCrit ? .10 : .05);

  if (isCrit) feedback.emit(COMBAT_EVENTS.CRITICAL_HIT, { position: { x: z.x, z: z.z }, damage: dmg, weaponType: weaponId, enemyType: z.type, isCrit: true });
  else if (!brokeShield) feedback.emit(COMBAT_EVENTS.ENEMY_HIT, { position: { x: z.x, z: z.z }, damage: dmg, weaponType: weaponId, enemyType: z.type, isCrit: false });

  if (!suppressText) {
    spawnFloatingText(z.x + (Math.random() - 0.5) * 0.4, 2.0, z.z, `${Math.round(dmg)}${isCrit ? '!' : ''}`, isCrit ? 'crit' : '');
  }

  effects.spawnParticles(z.x, 1.1, z.z, hitShield ? 0x35dfff : 0x8a0303, particleCount, knockVx / kLen, knockVz / kLen, 8.5, false);
  if (sparkCount > 0) {
    effects.spawnParticles(z.x, 1.15, z.z, isCrit ? 0xffd166 : 0xffd27d, sparkCount, knockVx / kLen, knockVz / kLen, 10.5, true);
  }
  if (!hitShield && Math.random() < 0.35) {
    effects.spawnDecal(z.x + (Math.random() - 0.5) * 0.5, z.z + (Math.random() - 0.5) * 0.5, 0.25 + Math.random() * 0.28, 0x26090e);
  }

  if (z.hp <= 0) {
    z.dying = true;
    z.deathDuration = DEATH_DURATIONS[z.type] || 0.45;
    z.deathTimer = z.deathDuration;
    z.model.playOnce('Death', z.deathDuration);
    if (z.dangerRing) { releasePooledMesh(pools.rings, z.dangerRing); z.dangerRing = null; }
    if (z.shieldRing) { releasePooledMesh(pools.rings, z.shieldRing); z.shieldRing = null; }
    if (z.slamRing) { releasePooledMesh(pools.rings, z.slamRing); z.slamRing = null; }

    comboCount = Math.min(30, comboCount + 1);
    comboTimer = 3.5;
    const comboMult = Math.min(4, 1 + Math.floor(comboCount / 4) * 0.5);
    score += Math.round(z.score * comboMult * wavePlan.scoreMult);
    kills++;
    feedback.emit(COMBAT_EVENTS.ENEMY_KILLED, { position: { x: z.x, z: z.z }, enemyType: z.type });

    if (player.lifesteal > 0 && player.hp > 0) player.hp = Math.min(player.maxHp, player.hp + player.lifesteal);

    if (z.type === 'exploder') {
      triggerExplosion(z.x, z.z, 3.8, 70, true, z);
    } else if (z.type === 'spitter') {
      effects.spawnParticles(z.x, 1.0, z.z, 0x8cff00, 14, 0, 0, 8, false);
      spawnPickup(z.x, z.z, false);
    } else if (z.type === 'phantom') {
      effects.spawnParticles(z.x, 1.1, z.z, 0xc800ff, 16, 0, 0, 9, true);
      spawnPickup(z.x, z.z, false);
    } else if (z.type === 'boss') {
      if (!z.rewardsAwarded) {
        z.rewardsAwarded = true;
        feedback.emit(COMBAT_EVENTS.BOSS_DEFEATED, { position: { x: z.x, z: z.z }, enemyType: 'boss' });
        spawnPickup(z.x - 0.8, z.z, true, true);
        spawnPickup(z.x + 0.8, z.z, true, false);
        spawnFloatingText(z.x, 2.7, z.z, 'WARDEN DEFEATED!', 'crit');
      }
    } else {
      effects.spawnParticles(z.x, 0.9, z.z, z.eyeColor, 10);
      spawnPickup(z.x, z.z, false);
    }
    return true;
  }
  return false;
}

const ZOMBIE_CONFIG = {
  shambler: { hp: 50, speed: 4.1, speedWave: 0.16, scale: 1.0, mass: 1.0, skin: 0x4c6b53, cloth: 0x26313a, eye: 0x39ff14, score: 100, dmg: 16, atkCd: 0.85 },
  runner:   { hp: 32, speed: 7.0, speedWave: 0.2, scale: 0.88, mass: 0.7, skin: 0x6e434a, cloth: 0x361e24, eye: 0xff286c, score: 150, dmg: 14, atkCd: 0.75 },
  brute:    { hp: 175, speed: 2.9, speedWave: 0.12, scale: 1.45, mass: 3.5, skin: 0x575240, cloth: 0x2b2924, eye: 0xffb52e, score: 300, dmg: 26, atkCd: 1.2 },
  spitter:  { hp: 42, speed: 3.8, speedWave: 0.14, scale: 0.95, mass: 0.9, skin: 0x3d6e42, cloth: 0x1a331d, eye: 0x8cff00, score: 200, dmg: 12, atkCd: 1.0 },
  exploder: { hp: 46, speed: 5.3, speedWave: 0.16, scale: 1.1, mass: 1.15, skin: 0x6e3a1a, cloth: 0x3d1905, eye: 0xff5500, score: 250, dmg: 28, atkCd: 1.0 },
  phantom:  { hp: 40, speed: 6.2, speedWave: 0.18, scale: 0.95, mass: 0.9, skin: 0x4d346b, cloth: 0x231438, eye: 0xc800ff, score: 220, dmg: 17, atkCd: 0.85 },
  boss:     { hp: 900, speed: 3.2, speedWave: 0.1, scale: 2.15, mass: 6.0, skin: 0x4b1d28, cloth: 0x1c141c, eye: 0xff286c, score: 1500, dmg: 34, atkCd: 1.15 }
};

const zombiePools = new Map();
let zombiePhase = 0;

function acquireZombieRig(type) {
  if (!zombiePools.has(type)) zombiePools.set(type, []);
  const model = zombiePools.get(type).pop() || createActor(type);
  scene.add(model.root);
  return model;
}

function releaseZombieMesh(z) {
  scene.remove(z.mesh);
  if (z.dangerRing) { releasePooledMesh(pools.rings, z.dangerRing); z.dangerRing = null; }
  if (z.shieldRing) { releasePooledMesh(pools.rings, z.shieldRing); z.shieldRing = null; }
  if (z.slamRing) { releasePooledMesh(pools.rings, z.slamRing); z.slamRing = null; }
  const hpEl = enemyHpBarEls.get(z);
  if (hpEl) { hpEl.remove(); enemyHpBarEls.delete(z); }
  z.mesh.visible = false;
  const pool = zombiePools.get(z.type);
  if (pool) pool.push(z.model);
}

function pickEnemyType() {
  const allowed = wavePlan.allowedTypes;
  const roll = Math.random();
  if (allowed.includes('exploder') && roll > 0.85) return 'exploder';
  if (allowed.includes('spitter') && roll > 0.68) return 'spitter';
  if (allowed.includes('phantom') && roll > 0.56) return 'phantom';
  if (allowed.includes('brute') && roll > 0.45) return 'brute';
  if (allowed.includes('runner') && roll > (allowed.length <= 2 ? 0.25 : 0.28)) return 'runner';
  return 'shambler';
}

function queueSpawn(forcedType = null) {
  const type = forcedType || pickEnemyType();
  const pos = findSafeSpawnPoint(player.x, player.z, HALF_ARENA, obstacles, 11);
  const color = type === 'boss' ? 0xff286c : type === 'exploder' ? 0xff5500 : type === 'phantom' ? 0xc800ff : 0xffb52e;
  const ringMesh = acquirePooledMesh(pools.rings, SHARED_GEO.ring, getRingMat(color));
  ringMesh.rotation.x = -Math.PI / 2;
  ringMesh.position.set(pos.x, 0.06, pos.z);
  pendingSpawns.push({ type, x: pos.x, z: pos.z, timer: type === 'boss' ? 1.15 : 0.85, maxTimer: type === 'boss' ? 1.15 : 0.85, ringMesh });
}

function materializeZombie(type, x, z) {
  const cfg = ZOMBIE_CONFIG[type];
  const s = cfg.scale;
  const rig = acquireZombieRig(type);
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
    shieldRing = acquirePooledMesh(pools.rings, SHARED_GEO.ring, getRingMat(0x35dfff));
    shieldRing.rotation.x = -Math.PI / 2;
    shieldRing.scale.set(0.95 * s, 0.95 * s, 1);
    shieldRing.position.set(x, 0.1, z);
  }

  let slamRing = null;
  if (type === 'brute' || type === 'boss') {
    slamRing = acquirePooledMesh(pools.rings, SHARED_GEO.ring, getRingMat(0xff286c));
    slamRing.rotation.x = -Math.PI / 2;
    const slamR = type === 'boss' ? 3.2 : 2.1;
    slamRing.scale.set(slamR, slamR, 1);
    slamRing.visible = false;
  }

  if (rig.bossCoreMat) rig.bossCoreMat.emissiveIntensity = 2.6;
  rig.root.position.set(x, 0, z);

  const zObj = {
    mesh: rig.root, model: rig,
    bossCoreMat: rig.bossCoreMat, flashMats: rig.flashMats,
    type, x, z, prevX: x, prevZ: z, rotY: 0, prevRotY: 0,
    hp: maxHp, maxHp, shieldHp: maxShield, maxShield,
    speed: (cfg.speed + wave * cfg.speedWave) * wavePlan.modifier.speedMult,
    mass: cfg.mass, radius: 0.6 * s,
    score: cfg.score, eyeColor: cfg.eye, dmg: cfg.dmg, atkCd: cfg.atkCd,
    phase: (zombiePhase++ * .61803398875) % 1,
    surroundAngle: Math.random() * Math.PI * 2,
    surroundRadius: type === 'shambler' ? 1.4 + Math.random() * 1.1 : 0.4,
    strafeSign: Math.random() < 0.5 ? 1 : -1,
    knockVx: 0, knockVz: 0, staggerResist: 0, slowTimer: 0,
    attackCooldown: 0, slamWindup: 0,
    spitTimer: 1.2 + Math.random() * 1.0, spitWindup: 0,
    blinkTimer: 2.5 + Math.random() * 1.5, blinkWindup: 0, blinkTarget: null,
    fuseTimer: 0,
    bossPhase: 1, shockwaveTimer: 4.5, shockwaveWindup: 0, rewardsAwarded: false,
    dangerRing, shieldRing, slamRing,
    dying: false, deathTimer: 0
  };
  resetZombieVisualState(zObj);
  zombies.push(zObj);
}

function spawnPickup(x, z, forced = false, forceHealth = null) {
  if (!forced && Math.random() > 0.24 * wavePlan.modifier.dropMult) return;
  const needHealth = player.hp < player.maxHp * 0.9;
  const isHealth = forceHealth !== null ? forceHealth : (needHealth && Math.random() < 0.62);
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
  if (hudCache.hpWidth !== hpWidth) {
    hudCache.hpWidth = hpWidth;
    hpBar.style.width = hpWidth;
    hpBar.classList.toggle('low', player.hp <= player.maxHp * .3);
  }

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
  const nextWeaponName = w.name;
  if (hudCache.weaponName !== nextWeaponName) { hudCache.weaponName = nextWeaponName; weaponNameEl.textContent = nextWeaponName; }

  const nextAmmoHtml = w.type === 'melee' ? '' : `${w.ammo} <span class="muted">/ ${w.maxAmmo}</span>`;
  if (hudCache.ammoHtml !== nextAmmoHtml) { hudCache.ammoHtml = nextAmmoHtml; ammoText.innerHTML = nextAmmoHtml; }

  if (player.reloading) {
    const pct = Math.min(100, Math.max(0, (1 - player.reloadTimer / player.reloadDuration) * 100));
    reloadBarFill.style.width = `${pct}%`;
  }

  const boss = zombies.find((z) => z.type === 'boss' && !z.dying);
  if (boss) {
    bossBarWrap.classList.remove('hidden');
    bossNameEl.textContent = `APEX WARDEN // PHASE ${boss.bossPhase}`;
    bossHpBar.style.width = `${Math.max(0, (boss.hp / boss.maxHp) * 100)}%`;
  } else {
    bossBarWrap.classList.add('hidden');
  }

  sfx.setMusicIntensity(aliveZombieCount(), Boolean(boss));
}

function updateWorldHUD(dt) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const activeBars = new Set();

  for (const z of zombies) {
    if (z.dying || z.type === 'boss') continue;
    if (!(z.type === 'brute' || z.maxShield > 0 || z.hp < z.maxHp)) continue;
    activeBars.add(z);

    projVec.set(z.mesh.position.x, z.type === 'brute' ? 3.1 : 2.2, z.mesh.position.z).project(presentationCamera);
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
    if (ft.life <= 0) {
      ft.el.style.display = 'none';
      floatingTextPool.push(ft.el);
      floatingTexts.splice(i, 1);
      continue;
    }
    const elapsed = ft.maxLife - ft.life;
    const progress = elapsed / ft.maxLife;
    projVec.set(ft.x, ft.baseY, ft.z).project(presentationCamera);
    const sx = (projVec.x * 0.5 + 0.5) * w;
    const sy = (-projVec.y * 0.5 + 0.5) * h - progress * 38;
    const scale = ft.isCrit ? (elapsed < 0.1 ? 1.35 - 0.35 * (elapsed / 0.1) : 1.0) : 1.0;
    ft.el.style.left = `${sx}px`;
    ft.el.style.top = `${sy}px`;
    ft.el.style.transform = `translate(-50%, -50%) scale(${scale})`;
    ft.el.style.opacity = String(Math.min(1, (ft.life / ft.maxLife) * 1.4));
  }

  const pad = 28;
  const offTargets = [];
  for (const z of zombies) {
    if (z.dying) continue;
    projVec.set(z.x, 1.0, z.z).project(presentationCamera);
    const sx = (projVec.x * 0.5 + 0.5) * w;
    const sy = (-projVec.y * 0.5 + 0.5) * h;
    if (sx < 0 || sx > w || sy < 0 || sy > h || projVec.z > 1) offTargets.push({ sx, sy, spawn: false });
  }
  for (const ps of pendingSpawns) {
    projVec.set(ps.x, 0.2, ps.z).project(presentationCamera);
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
  if (gameState !== 'PLAYING') return;
  timeSurvived += dt;

  // Save previous simulation transforms for render interpolation
  player.prevX = player.x;
  player.prevZ = player.z;
  player.prevRotY = player.rotY;
  for (const z of zombies) { z.prevX = z.x; z.prevZ = z.z; z.prevRotY = z.rotY; }
  for (const b of bullets) { b.prevX = b.x; b.prevZ = b.z; }
  for (const eb of enemyBullets) { eb.prevX = eb.x; eb.prevZ = eb.z; }

  if (waveBannerTimer > 0) {
    waveBannerTimer -= dt;
    if (waveBannerTimer <= 0) waveBanner.classList.add('hidden');
  }
  if (comboAnnounceTimer > 0) {
    comboAnnounceTimer -= dt;
    if (comboAnnounceTimer <= 0) comboAnnounceEl.classList.add('hidden');
  }
  if (bossPhaseWarnTimer > 0) {
    bossPhaseWarnTimer -= dt;
    if (bossPhaseWarnTimer <= 0) bossPhaseWarnEl.classList.add('hidden');
  }
  if (ammoFlashTimer > 0) {
    ammoFlashTimer -= dt;
    if (ammoFlashTimer <= 0) ammoText.classList.remove('perfect-flash');
  }
  if (flashTimer > 0) {
    flashTimer -= dt;
    if (flashTimer <= 0) playerMesh.userData.flashMesh.visible = false;
  }
  if (muzzleLightTimer > 0) {
    muzzleLightTimer -= dt;
    playerMesh.userData.muzzleLight.intensity = muzzleLightTimer > 0
      ? muzzleLightPeak * (muzzleLightTimer / muzzleLightDuration)
      : 0;
  }
  if (comboTimer > 0) {
    comboTimer -= dt;
    if (comboTimer <= 0) { comboCount = 0; comboAnnouncer.reset(); }
  }
  if (hurtFlashTimer > 0) hurtFlashTimer = Math.max(0, hurtFlashTimer - dt);
  if (crosshairFiringTimer > 0) {
    crosshairFiringTimer -= dt;
    crosshairEl.classList.toggle('firing', crosshairFiringTimer > 0);
  }
  if (hitmarkerTimer > 0) {
    hitmarkerTimer -= dt;
    if (hitmarkerTimer <= 0) {
      hitmarkerLevel = 0;
      hitmarkerEl.classList.remove('active', 'crit', 'shield', 'kill');
      crosshairEl.classList.remove('hit', 'crit', 'kill');
    }
  }

  player.swapTimer = Math.max(0, player.swapTimer - dt);
  player.fireCooldown -= dt;
  if (!isMouseDown || player.reloading) player.fireCooldown = Math.max(0, player.fireCooldown);
  player.dashInvulnTimer = Math.max(0, player.dashInvulnTimer - dt);
  playerMesh.userData.dashRing.visible = player.dashInvulnTimer > 0;
  playerMesh.userData.visorMat.emissive.setHex(player.dashInvulnTimer > 0 ? 0xffffff : 0x00dfff);

  if (player.dashCharges < player.maxDashCharges) {
    player.dashRechargeTimer += dt;
    if (player.dashRechargeTimer >= player.dashMaxCooldown) {
      player.dashRechargeTimer = 0;
      player.dashCharges++;
    }
  } else {
    player.dashRechargeTimer = 0;
  }

  if (player.reloading) {
    player.reloadTimer -= dt;
    if (player.reloadTimer <= 0) {
      player.reloading = false;
      player.fireCooldown = 0;
      player.activeReloadBoost = false;
      enhancedAmmoBadge.classList.add('hidden');
      const cw = WEAPONS[player.weaponIdx];
      cw.ammo = cw.maxAmmo;
      weaponSlots[player.weaponIdx]?.classList.remove('empty');
      reloadHint.classList.add('hidden');
      reloadBarWrap.classList.add('hidden');
      crosshairEl.classList.remove('reloading');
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

    player.dashAfterimageTimer -= dt;
    if (player.dashAfterimageTimer <= 0 && player.dashImages < 5) {
      player.dashAfterimageTimer += 0.025;
      player.dashImages++;
      effects.spawnDashAfterimage(player.x, player.z, player.rotY);
    }
    effects.spawnDashTrailSegment(prevPx, prevPz, player.x, player.z);

    if (player.dashShock) {
      for (const z of zombies) {
        if (z.dying || player.dashHitSet.has(z)) continue;
        const dist = Math.hypot(z.x - player.x, z.z - player.z);
        if (dist < 2.4 + z.radius) {
          player.dashHitSet.add(z);
          damageZombie(z, 38 * player.dmgMult, ((z.x - player.x) / (dist || 1)) * 10 / z.mass, ((z.z - player.z) / (dist || 1)) * 10 / z.mass, false, 'dash', null, 8, 6);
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

  playerMoving = isMoving;

  // Aiming strictly uses the STABLE LOGICAL CAMERA (zero shake contamination!)
  raycaster.setFromCamera(mouse, cameraCtrl.logical);
  if (raycaster.ray.intersectPlane(groundPlane, aimPoint)) {
    player.rotY = Math.atan2(aimPoint.x - player.x, aimPoint.z - player.z);
  }

  if (isMouseDown) {
    while (player.fireCooldown <= 0 && !player.reloading && player.swapTimer <= 0 && gameState === 'PLAYING') {
      attack();
      if (player.reloading) break;
    }
  }

  // Pending telegraphed spawns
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

  // Player Bullets (with full-path Sniper beam & Shotgun pellet aggregation!)
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    const segStartX = b.x, segStartZ = b.z;
    b.x += b.vx * dt; b.z += b.vz * dt; b.life -= dt;
    b.mesh.position.set(b.x, 1.12, b.z);

    const aliveTargets = zombies.filter((z) => !z.dying);
    const res = resolveSweptProjectile({
      x0: segStartX, z0: segStartZ, x1: b.x, z1: b.z,
      halfArena: HALF_ARENA, obstacles, targets: aliveTargets,
      targetRadiusPad: 0.25, pierce: b.pierce, alreadyHit: b.hitSet
    });

    const segEndX = res.blocked ? res.blockX : (!b.pierce && res.hits.length > 0 ? res.hits[0].x : b.x);
    const segEndZ = res.blocked ? res.blockZ : (!b.pierce && res.hits.length > 0 ? res.hits[0].z : b.z);
    if (b.weaponId === 'sniper') {
      b.pathSegments.push({ x0: segStartX, z0: segStartZ, x1: segEndX, z1: segEndZ });
      effects.spawnBulletTracer(segStartX, segStartZ, segEndX, segEndZ, 0x9cf7ff, 0.065, 0.075);
    } else if (b.weaponId === 'smg' && (res.hits.length > 0 || res.blocked)) {
      const travel = Math.hypot(segEndX - segStartX, segEndZ - segStartZ);
      const frac = Math.min(1, .85 / (travel || 1));
      effects.spawnBulletTracer(segEndX + (segStartX-segEndX)*frac, segEndZ + (segStartZ-segEndZ)*frac,
        segEndX, segEndZ, 0xffe484, .055, .035);
    }

    for (const hit of res.hits) {
      if (!b.hitSet.has(hit.target)) {
        b.hitSet.add(hit.target);
        if (!b.countedHit) {
          b.countedHit = true;
          shotsHit++;
        }
        let dmg = b.damage;
        if (b.falloff) dmg *= computeShotgunFalloff(Math.hypot(hit.x - b.startX, hit.z - b.startZ));
        const isCrit = Math.random() < (player.critChance + b.bonusCrit);
        if (isCrit) dmg *= 2;
        const speed = Math.hypot(b.vx, b.vz) || 1;
        const isShotgun = b.weaponId === 'shotgun';
        const isSniper = b.weaponId === 'sniper';

        const killed = damageZombie(
          hit.target, dmg,
          (b.vx / speed) * (2.6 / hit.target.mass),
          (b.vz / speed) * (2.6 / hit.target.mass),
          isCrit, b.weaponId, b.shotId,
          isSniper ? 20 : isShotgun ? 3 : 5,
          isSniper ? 12 : isShotgun ? 2 : 4,
          isShotgun // aggregate shotgun damage numbers!
        );

        if (isShotgun) {
          pelletAgg.record(hit.target, dmg, isCrit, hit.x, 2.0, hit.z, killed);
          hitStop.request(45, performance.now(), b.shotId);
        } else if (isSniper) {
          hitStop.request(65, performance.now(), b.shotId);
          effects.spawnShockwave(hit.x, hit.z, 1.5, 0x00dfff, 0.22, 0.2);
        }

        if (player.explosiveLevel > 0) {
          triggerExplosion(hit.x, hit.z, 2.2 + player.explosiveLevel * 0.5, 22 * player.explosiveLevel, false, hit.target);
        }
      }
    }

    let remove = b.life <= 0 || (!b.pierce && res.hits.length > 0);
    if (res.blocked) {
      if (res.hitObstacle) effects.spawnParticles(res.blockX, 1.1, res.blockZ, 0xffe484, 4, 0, 0, 7, true);
      if (!remove && b.bouncesLeft > 0 && res.blockNormal) {
        const { nx, nz } = res.blockNormal;
        const dot = b.vx * nx + b.vz * nz;
        b.vx -= 2 * dot * nx;
        b.vz -= 2 * dot * nz;
        b.x = res.blockX + nx * 0.08;
        b.z = res.blockZ + nz * 0.08;
        b.prevX = b.x;
        b.prevZ = b.z;
        b.mesh.position.set(b.x, 1.12, b.z);
        b.mesh.rotation.y = Math.atan2(b.vx, b.vz);
        b.bouncesLeft--;
        b.hitSet.clear();
      } else {
        remove = true;
      }
    }

    if (remove) {
      if (b.weaponId === 'sniper' && b.pathSegments.length > 0) {
        effects.spawnSniperBeam(b.pathSegments);
      }
      releasePooledMesh(pools.bullets, b.mesh);
      bullets.splice(i, 1);
    }
  }

  // Emit aggregated shotgun damage numbers (1 per target per shot!)
  for (const agg of pelletAgg.flush()) {
    spawnFloatingText(agg.x, agg.y, agg.z, `${Math.round(agg.damage)}${agg.isCrit ? '!' : ''}`, agg.isCrit ? 'crit' : '');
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
    if (res.hitObstacle) effects.spawnParticles(res.blockX, 1.0, res.blockZ, 0x8cff00, 4);
    if (res.hits.length > 0) { remove = true; damagePlayer(14); }
    if (remove) {
      releasePooledMesh(pools.enemyBullets, eb.mesh);
      enemyBullets.splice(i, 1);
    }
  }

  // Boss expanding shockwaves (1.0 -> 10.0u at 12 u/s, 20 dmg, once per shockwave)
  for (let i = bossShockwaves.length - 1; i >= 0; i--) {
    const sw = bossShockwaves[i];
    sw.radius += 12 * dt;
    sw.mesh.scale.set(sw.radius, 1, sw.radius);
    const pDist = Math.hypot(player.x - sw.x, player.z - sw.z);
    if (!sw.hitPlayer && Math.abs(pDist - sw.radius) < 0.75) {
      sw.hitPlayer = true;
      damagePlayer(20);
    }
    if (sw.radius >= 10) {
      releasePooledMesh(pools.rings, sw.mesh);
      bossShockwaves.splice(i, 1);
    }
  }

  // Zombies AI, phases & animations
  for (let i = zombies.length - 1; i >= 0; i--) {
    const z = zombies[i];
    if (z.dying) {
      const done = updateEnemyAnimation(z, dt, 1, false, false);
      if (z.type === 'boss') {
        const p = 1 - Math.max(0, z.deathTimer / z.deathDuration);
        if (p > 0.2 && p < 0.47 && Math.random() < 0.35) {
          effects.spawnParticles(z.x + (Math.random() - 0.5) * 1.4, 1.5, z.z + (Math.random() - 0.5) * 1.4, 0xffd166, 3, 0, 0, 9, true);
        }
        if (p >= 0.67 && !z.finalBlast) {
          z.finalBlast = true;
          effects.spawnShockwave(z.x, z.z, 7.5, 0xff286c, 0.5, 0.4);
        }
      }
      if (done) {
        releaseZombieMesh(z);
        zombies.splice(i, 1);
      }
      continue;
    }

    z.attackCooldown = Math.max(0, z.attackCooldown - dt);
    z.staggerResist = Math.max(0, z.staggerResist - dt * 0.45);
    z.slowTimer = Math.max(0, z.slowTimer - dt);
    const speedFactor = z.slowTimer > 0 ? 0.7 : 1.0;

    // Boss 3-phase transitions (never invulnerable during transitions!)
    if (z.type === 'boss') {
      const frac = z.hp / z.maxHp;
      if (z.bossPhase === 1 && frac < 0.7) {
        z.bossPhase = 2;
        feedback.emit(COMBAT_EVENTS.BOSS_PHASE_CHANGED, { phase: 2, position: { x: z.x, z: z.z } });
      } else if (z.bossPhase === 2 && frac < 0.35) {
        z.bossPhase = 3;
        z.speed *= 1.2;
        z.atkCd *= 0.85;
        if (z.bossCoreMat) z.bossCoreMat.emissiveIntensity = 4.0;
        feedback.emit(COMBAT_EVENTS.BOSS_PHASE_CHANGED, { phase: 3, position: { x: z.x, z: z.z } });
      }
      if (z.bossPhase >= 2) {
        if (z.shockwaveWindup > 0) {
          z.shockwaveWindup -= dt;
          if (z.slamRing) {
            z.slamRing.visible = true;
            z.slamRing.position.set(z.x, 0.08, z.z);
            const prog = 1 - Math.max(0, z.shockwaveWindup / 0.9);
            z.slamRing.scale.set(1 + prog * 2.5, 1 + prog * 2.5, 1);
          }
          if (z.shockwaveWindup <= 0) {
            if (z.slamRing) z.slamRing.visible = false;
            const ringMesh = acquirePooledMesh(pools.rings, SHARED_GEO.ring, getRingMat(0xff286c));
            ringMesh.rotation.x = -Math.PI / 2;
            ringMesh.position.set(z.x, 0.12, z.z);
            ringMesh.scale.set(1.0, 1.0, 1);
            bossShockwaves.push({ mesh: ringMesh, x: z.x, z: z.z, radius: 1.0, hitPlayer: false });
            z.shockwaveTimer = z.bossPhase === 3 ? 5.0 : 7.0;
          }
        } else {
          z.shockwaveTimer -= dt;
          if (z.shockwaveTimer <= 0) z.shockwaveWindup = 0.9;
        }
      }
    }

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
    let moved = false;

    if (z.type === 'spitter') {
      if (z.spitWindup > 0) {
        z.spitWindup -= dt;
        z.model.pulse(1.28 + Math.sin(z.spitWindup * 26) * .25);
        if (z.spitWindup <= 0) {
          z.model.pulse(1);
          z.model.playOnce('Attack', .28);
          const leadT = wave >= 3 ? Math.min(0.45, dist / 28) : 0;
          const baseAngle = Math.atan2(player.x + player.vx * leadT - z.x, player.z + player.vz * leadT - z.z);
          const shots = wave >= 5 ? [-0.14, 0, 0.14] : [0];
          for (const offset of shots) {
            const ang = baseAngle + offset;
            const mesh = acquirePooledMesh(pools.enemyBullets, SHARED_GEO.enemyBullet, SHARED_MAT.enemyBullet);
            mesh.position.set(z.x, 1.1, z.z);
            enemyBullets.push({ mesh, x: z.x, z: z.z, prevX: z.x, prevZ: z.z, vx: Math.sin(ang) * 14, vz: Math.cos(ang) * 14, life: 2.2 });
          }
          z.spitTimer = 2.1;
        }
      } else if (dist < 13.5 && hasLOS) {
        const moveX = dist < 6.5 ? -dx / dist : (-dz / dist) * z.strafeSign * 0.7;
        const moveZ = dist < 6.5 ? -dz / dist : (dx / dist) * z.strafeSign * 0.7;
        z.x += moveX * z.speed * speedFactor * dt;
        z.z += moveZ * z.speed * speedFactor * dt;
        moved = true;
        z.spitTimer -= dt;
        if (z.spitTimer <= 0) z.spitWindup = 0.35;
      } else {
        const steer = computeObstacleAvoidance(z.x, z.z, player.x, player.z, z.radius, obstacles);
        z.x += steer.x * z.speed * speedFactor * dt;
        z.z += steer.z * z.speed * speedFactor * dt;
        moved = true;
      }
    } else if (z.type === 'phantom') {
      if (z.blinkWindup > 0) {
        z.blinkWindup -= dt;
        if (z.blinkWindup <= 0 && z.blinkTarget) {
          effects.spawnParticles(z.x, 1.0, z.z, 0xc800ff, 8);
          z.x = z.blinkTarget.x; z.z = z.blinkTarget.z;
          z.prevX = z.x; z.prevZ = z.z;
          z.blinkTarget = null;
          const sp = computeSpatialAudio(z.x, z.z);
          sfx.playBlink(sp.pan, sp.dist);
          effects.spawnParticles(z.x, 1.0, z.z, 0xc800ff, 10);
          z.blinkTimer = 3.6 + Math.random() * 1.4;
        }
      } else {
        z.blinkTimer -= dt;
        if (z.blinkTimer <= 0 && dist > 4.5 && dist < 16) {
          const flankAng = player.rotY + Math.PI + (Math.random() - 0.5) * 1.1;
          z.blinkTarget = {
            x: Math.max(-HALF_ARENA + 1, Math.min(HALF_ARENA - 1, player.x + Math.sin(flankAng) * 3.8)),
            z: Math.max(-HALF_ARENA + 1, Math.min(HALF_ARENA - 1, player.z + Math.cos(flankAng) * 3.8))
          };
          z.blinkWindup = 0.4;
        } else {
          z.x += (dx / dist) * z.speed * speedFactor * dt;
          z.z += (dz / dist) * z.speed * speedFactor * dt;
          moved = true;
        }
      }
    } else if (z.type === 'exploder') {
      if (z.fuseTimer > 0) {
        z.fuseTimer -= dt;
        if (z.dangerRing) { z.dangerRing.visible = true; z.dangerRing.position.set(z.x, 0.05, z.z); }
        z.model.pulse(1.3 + Math.sin(z.fuseTimer * 40) * .33);
        if (z.fuseTimer <= 0) { z.hp = 0; damageZombie(z, 999); continue; }
      } else {
        const steer = computeObstacleAvoidance(z.x, z.z, player.x, player.z, z.radius, obstacles);
        z.x += steer.x * z.speed * speedFactor * dt;
        z.z += steer.z * z.speed * speedFactor * dt;
        moved = true;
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
      const moveScale = (z.slamWindup > 0 || z.shockwaveWindup > 0) ? 0.15 : 1.0;
      z.x += steer.x * z.speed * speedFactor * moveScale * dt;
      z.z += steer.z * z.speed * speedFactor * moveScale * dt;
      moved = moveScale > 0.2;
    }

    resolveEntityObstacles(z, z.radius, obstacles, HALF_ARENA, z.type === 'phantom');
    z.rotY = Math.atan2(dx, dz);
    updateEnemyAnimation(z, dt, speedFactor, moved, z.slamWindup > 0);

    const hitRange = z.radius + 0.65;
    if ((z.type === 'brute' || z.type === 'boss') && z.slamWindup > 0) {
      const slamRange = z.type === 'boss' ? 3.2 : 2.1;
      if (z.slamRing && z.shockwaveWindup <= 0) {
        z.slamRing.visible = true;
        z.slamRing.position.set(z.x, 0.08, z.z);
        z.slamRing.scale.set(slamRange, slamRange, 1);
      }
      z.slamWindup -= dt;
      if (z.slamWindup <= 0) {
        if (z.slamRing && z.shockwaveWindup <= 0) z.slamRing.visible = false;
        z.model.playOnce('Attack', .38);
        effects.spawnShockwave(z.x, z.z, slamRange, 0xff286c, 0.25, 0.3);
        if (Math.hypot(player.x - z.x, player.z - z.z) < slamRange) damagePlayer(z.dmg);
        z.attackCooldown = z.atkCd;
      }
    } else if (dist < hitRange && z.attackCooldown <= 0 && z.type !== 'exploder' && z.shockwaveWindup <= 0) {
      const sp = computeSpatialAudio(z.x, z.z);
      if (z.type === 'brute' || z.type === 'boss') {
        z.slamWindup = z.type === 'boss' ? 0.6 : 0.34;
        sfx.playEnemyAttack(sp.pan, sp.dist);
      } else {
        z.attackCooldown = z.atkCd;
        z.model.playOnce('Attack', .32);
        sfx.playEnemyAttack(sp.pan, sp.dist);
        damagePlayer(z.dmg);
      }
    }
  }

  separateEntities(zombies, 3.0);
  for (const z of zombies) {
    if (!z.dying) {
      resolveEntityObstacles(z, z.radius, obstacles, HALF_ARENA, z.type === 'phantom');
      if (z.shieldRing) { z.shieldRing.visible = z.shieldHp > 0; z.shieldRing.position.set(z.x, 0.1, z.z); }
      if (z.dangerRing) z.dangerRing.position.set(z.x, 0.05, z.z);
    }
  }

  // Pickups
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
      feedback.emit(COMBAT_EVENTS.PICKUP_COLLECTED, { position: { x: p.x, z: p.z } });
      releasePooledMesh(pools.pickups, p.mesh);
      pickups.splice(i, 1);
      continue;
    }
    if (p.life <= 0) { releasePooledMesh(pools.pickups, p.mesh); pickups.splice(i, 1); }
  }

  cameraCtrl.stepSimulation(player.x, player.z, dt);
  updateHUD();
}

function applyInterpolatedTransforms(alpha) {
  playerMesh.position.set(
    interpolateValue(player.prevX, player.x, alpha),
    0,
    interpolateValue(player.prevZ, player.z, alpha)
  );
  playerMesh.rotation.y = interpolateAngle(player.prevRotY, player.rotY, alpha);

  for (const z of zombies) {
    if (!z.dying) {
      z.mesh.position.set(interpolateValue(z.prevX, z.x, alpha), 0, interpolateValue(z.prevZ, z.z, alpha));
      z.mesh.rotation.y = interpolateAngle(z.prevRotY, z.rotY, alpha);
    }
  }
  for (const b of bullets) {
    b.mesh.position.set(interpolateValue(b.prevX, b.x, alpha), 1.12, interpolateValue(b.prevZ, b.z, alpha));
  }
  for (const eb of enemyBullets) {
    eb.mesh.position.set(interpolateValue(eb.prevX, eb.x, alpha), 1.0, interpolateValue(eb.prevZ, eb.z, alpha));
  }
}

let lastTime = performance.now();
let animationFrame;

function animate(now) {
  animationFrame = requestAnimationFrame(animate);
  const frameDt = Math.min((now - lastTime) / 1000, 0.1);
  lastTime = now;
  const frameMs = frameDt * 1000;

  let simMs = 0;
  if (gameState === 'PLAYING') {
    const t0 = performance.now();
    const timeScale = hitStop.advance(frameMs);
    if (timeScale > 0) {
      accumulator = advanceFixedTimestep(accumulator, frameDt * timeScale, stepSimulation, FIXED_DT);
    }
    lighting.update(frameDt);
    playerMesh.userData.actor.update(frameDt, playerMoving ? 'Run' : isMouseDown ? 'Aim' : 'Idle');
    recoilAnim.update(frameDt, playerMesh.userData.weaponMeshes, playerMesh.userData.weaponBasePos);
    effects.update(frameDt);
    simMs = performance.now() - t0;

    const alpha = Math.max(0, Math.min(1, accumulator / FIXED_DT));
    applyInterpolatedTransforms(alpha);
    cameraCtrl.updatePresentation(alpha, frameDt, window.innerHeight);
    updateWorldHUD(frameDt);

    const lowHpPulse = player.hp / player.maxHp <= 0.3 && !settings.reducedFlash
      ? (0.26 + Math.sin(now * 0.008) * 0.14)
      : 0;
    hurtVignette.style.opacity = String(Math.max(hurtFlashTimer * 2.1, lowHpPulse));
  } else {
    hurtVignette.style.opacity = '0';
    if (gameState === 'MENU') {
      const travel = reducedMotion.matches ? 0 : Math.sin(now * Math.PI / 4000) * .125;
      presentationCamera.position.set(4.4 + travel, 4.38, -12.0);
      presentationCamera.lookAt(-2.5, 1.17, -19.1);
      presentationCamera.updateMatrixWorld();
      menuOperative.userData.actor.update(frameDt, 'Idle');
    } else {
      cameraCtrl.updatePresentation(1, frameDt, window.innerHeight);
    }
  }
  scene.background = gameState === 'MENU' ? menuBackground : arenaBackground;
  menuSet.visible = gameState === 'MENU';
  playerMesh.visible = gameState !== 'MENU';

  const r0 = performance.now();
  postFX.render();
  const submitMs = performance.now() - r0;

  perfMetrics.frameMs = perfMetrics.frameMs * 0.9 + frameMs * 0.1;
  perfMetrics.simMs = perfMetrics.simMs * 0.9 + simMs * 0.1;
  perfMetrics.submitMs = perfMetrics.submitMs * 0.9 + submitMs * 0.1;

  if (showPerfOverlay && now - lastPerfUpdate > 200) {
    lastPerfUpdate = now;
    const est = effects.getStats();
    const fps = perfMetrics.frameMs > 0 ? (1000 / perfMetrics.frameMs).toFixed(1) : '0';
    const rInfo = postFX.getRenderInfo();
    perfOverlay.textContent =
      `FPS: ${fps} (${perfMetrics.frameMs.toFixed(2)} ms)\n` +
      `Sim CPU: ${perfMetrics.simMs.toFixed(2)} ms | Submit CPU: ${perfMetrics.submitMs.toFixed(2)} ms | GPU: N/A\n` +
      `Draw Calls: ${rInfo.calls} | Tris: ${rInfo.triangles}\n` +
      `Enemies: ${aliveZombieCount()} | Particles: ${est.particles}/${est.particleCapacity} | Decals: ${est.decals}/${est.decalCapacity}\n` +
      `Lights: ${est.lights}/${est.lightCapacity} | Audio Voices: ${sfx.getActiveVoiceCount()}/32 | Preset: ${settings.preset.toUpperCase()}`;
  }
}

applySettings();
renderBestRecordOnMenu();
loading.classList.add('hidden');
animationFrame = requestAnimationFrame(animate);

window.addEventListener('pagehide', (event) => {
  if (event.persisted) return;
  cancelAnimationFrame(animationFrame);
  sfx.stopMusic();
  const resources = new Set([environmentTarget, menuBackground]);
  function collect(node) {
    if (node.geometry) resources.add(node.geometry);
    if (node.skeleton?.boneTexture) resources.add(node.skeleton.boneTexture);
    if (node.userData.wetnessMap) resources.add(node.userData.wetnessMap);
    if (node.isInstancedMesh) resources.add(node);
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      if (!material) continue;
      resources.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) resources.add(value);
    }
  }
  scene.traverse(collect);
  for (const pool of zombiePools.values()) for (const actor of pool) actor.root.traverse(collect);
  for (const pool of Object.values(pools)) for (const mesh of pool) collect(mesh);
  effects.collectPooledResources(collect);
  disposeModels(collect);
  for (const resource of resources) resource?.dispose();
  lighting.moonLight.shadow.dispose();
  postFX.dispose();
  renderer.dispose();
});
