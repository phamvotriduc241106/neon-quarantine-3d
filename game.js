import * as THREE from 'three';
import { createProceduralEnvMap } from './textures.js';
import { createArena, addMenuSet, makeNightSky } from './environment.js';
import { COLORS } from './palette.js';
import { loadModels, createActor, disposeModels, model } from './models.js';
import { makeOperative } from './character-models.js';
import { perkIcon, weaponIcon, updateVolumeLabel } from './ui.js';
import { sfx } from './audio.js';
import {
  resolveSweptProjectile,
  resolveEntityObstacles,
  separateEntities,
  hasLineOfSight,
  computeObstacleAvoidance,
  rayToVerticalAxisDistance,
  nearestEntities
} from './physics.js';
import {
  FIXED_DT,
  advanceFixedTimestep,
  pickUpgradeChoices,
  computeShotgunFalloff,
  isActiveReloadSweetSpot,
  computeWavePlan,
  findSafeSpawnPoint,
  enemySpeedForWave,
  enemyDamageMultiplier,
  convergeAim,
  packSize
} from './simulation.js';
import { loadSettings, saveSettings, getPresetConfig, ResolutionGovernor } from './quality.js';
import { GroundMarkers, GROUND_LAYER } from './ground-fx.js';
import { Rain } from './weather.js';
import { Adrenaline, SlowMotion, SwordCombo, SWORD_CHAIN, MultiKill, multiKillLabel, KEY_BINDINGS } from './momentum.js';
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
const reloadRingEl = document.getElementById('reload-ring');
const hurtDirsEl = document.getElementById('hurt-directions');
const surgeMeterEl = document.getElementById('surge-meter');
const surgeBar = document.getElementById('surge-bar');
const comboBar = document.getElementById('combo-bar');
const perkStripEl = document.getElementById('perk-strip');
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
const adrenaline = new Adrenaline();
const slowMo = new SlowMotion();
const swordCombo = new SwordCombo();
const multiKill = new MultiKill();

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
const arenaFog = new THREE.FogExp2(COLORS.void, 0.013);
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
presentationCamera.layers.enable(GROUND_LAYER);
const cameraCtrl = new CameraController(logicalCamera, presentationCamera);
cameraCtrl.reset(0, 0);

// Lighting, post-processing, effects
const lighting = new LightingSystem(scene, arenaFog);
const postFX = new PostProcessingPipeline(renderer, scene, presentationCamera, window.innerWidth, window.innerHeight);
const effects = new EffectsManager(scene);

const { obstacles, wetFloor } = createArena(scene, ARENA_SIZE);
const markers = new GroundMarkers(scene);
const rain = new Rain(scene);
const governor = new ResolutionGovernor();
const menuSet = new THREE.Group();
addMenuSet(menuSet);
scene.add(menuSet);

// Weapons Config
const WEAPONS = [
  { id: 'sword', name: 'CYBER SWORD', type: 'melee', damage: 52, rate: 0.38, range: 2.9, arc: 1.1, moveMult: 1.04, ammo: Infinity, maxAmmo: Infinity, reload: 0, color: 0x00dfff },
  { id: 'smg', name: 'PULSE SMG', type: 'gun', damage: 16, rate: 0.085, speed: 48, spread: 0.08, knock: 2.4, pellets: 1, pierce: false, moveMult: 1.1, bonusCrit: 0, ammo: 36, maxAmmo: 36, reload: 1.0, color: 0xffe484 },
  { id: 'sniper', name: 'RAIL SNIPER', type: 'gun', damage: 145, rate: 0.72, speed: 130, spread: 0.003, knock: 10, pellets: 1, pierce: true, moveMult: 0.94, bonusCrit: 0.25, ammo: 6, maxAmmo: 6, reload: 1.45, color: 0x00dfff },
  { id: 'shotgun', name: 'RIOT SHOTGUN', type: 'gun', damage: 22, rate: 0.6, speed: 44, spread: 0.3, knock: 2.8, pellets: 6, pierce: false, moveMult: 0.98, bonusCrit: 0, falloff: true, ammo: 8, maxAmmo: 8, reload: 1.25, color: 0xff8c42 }
];

const playerMesh = makeOperative();
lighting.attachPlayerReadability(playerMesh);
scene.add(playerMesh);
const menuOperative = makeOperative();
menuOperative.position.set(1.55, 0, -17.9);
menuOperative.rotation.y = -.34;
const menuOpKey = new THREE.PointLight(0xd9ecff, 12, 8, 2);
menuOpKey.position.set(-0.9, 2.5, 1.8);
menuOperative.add(menuOpKey);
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
  if (e.weaponType === 'sniper') {
    cameraCtrl.addPunch(-1.6);
    if (!settings.reducedFlash) postFX.kickAberration(0.006);
  } else if (e.weaponType === 'shotgun') {
    cameraCtrl.addPunch(-1.1);
    if (!settings.reducedFlash) postFX.kickAberration(0.004);
  }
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
  sfx.playKill(comboCount);
  triggerHitmarker('kill');
  multiKill.record();
  const label = comboAnnouncer.check(comboCount);
  if (label) announce(label);
});

feedback.on(COMBAT_EVENTS.EXPLOSION, (e) => {
  const pos = e.position || { x: player.x, z: player.z };
  const sp = computeSpatialAudio(pos.x, pos.z);
  sfx.playExplosion(sp.pan, sp.dist);
  effects.spawnLayeredExplosion(pos.x, pos.z, e.radius || 3.8, player.x, player.z);
  const scale = Math.max(0.2, 1 - sp.dist / 24) * Math.min(1, (e.radius || 3.8) / 3.2);
  postFX.addWave(pos.x, pos.z, 0.028 * scale, 0.45, 0.5);
  if (!settings.reducedFlash) postFX.kickAberration(0.006 * scale);
  cameraCtrl.addPunch(-1.5 * scale);
  cameraCtrl.addImpulse('explosion', player.x - pos.x, player.z - pos.z, scale);
});

feedback.on(COMBAT_EVENTS.PLAYER_DAMAGED, (e) => {
  sfx.playPlayerHurt();
  if (!settings.reducedFlash) postFX.kickAberration(0.009);
  if (e.source) showHurtDirection(e.source.x, e.source.z);
  cameraCtrl.addImpulse('playerDamaged', 0, 1);
  hurtFlashTimer = settings.reducedFlash ? 0.16 : 0.32;
});

feedback.on(COMBAT_EVENTS.DASH_STARTED, (e) => {
  sfx.playDash();
  if (e.position) effects.spawnShockwave(e.position.x, e.position.z, 1.8, 0x00dfff, 0.22, 0.35);
  cameraCtrl.addPunch(-1.2);
});

feedback.on(COMBAT_EVENTS.ACTIVE_RELOAD_SUCCESS, () => {
  sfx.playActiveReload();
  ammoFlashTimer = 0.3;
  ammoText.classList.add('perfect-flash');
  spawnFloatingText(player.x, 2.2, player.z, 'PERFECT RELOAD', 'info');
  gainAdrenaline(6);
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
  if (e.position) {
    effects.spawnLayeredExplosion(e.position.x, e.position.z, 5.2, player.x, player.z);
    postFX.addWave(e.position.x, e.position.z, 0.05, 0.8, 0.9);
  }
  requestSlowMo(0.18, 1.1, 0.5);
});

feedback.on(COMBAT_EVENTS.WAVE_CLEARED, () => {
  sfx.playWaveClear();
});

lighting.onThunder = () => sfx.playThunder();

function announce(text, tone = '') {
  comboAnnounceEl.textContent = text;
  comboAnnounceEl.className = `combo-announce ${tone}`;
  // Restart the pop animation even when callouts come back to back.
  void comboAnnounceEl.offsetWidth;
  comboAnnounceEl.classList.add('pop');
  comboAnnounceTimer = 0.95;
}

function requestSlowMo(scale, seconds, ease) {
  if (settings.hitStop) slowMo.request(scale, seconds, ease);
}

function gainAdrenaline(amount) {
  if (player.dead || !adrenaline.add(amount)) return;
  sfx.playMeterFull();
  spawnFloatingText(player.x, 2.6, player.z, 'ADRENALINE READY  [E]', 'info');
}

let hurtDirIndex = 0;
function showHurtDirection(x, z) {
  const el = hurtDirsEl.children[hurtDirIndex++ % hurtDirsEl.children.length];
  el.style.setProperty('--angle', `${Math.atan2(x - player.x, player.z - z)}rad`);
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
}

// State
const keys = {};
const mouse = new THREE.Vector2();
const raycaster = new THREE.Raycaster();
const aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.12);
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
let waveClearTimer = 0;
let buffUnlockAt = 0;
let heartbeatTimer = 0;
let lastArcShot = null;
let lastWheelAt = 0;
let showPerfOverlay = false;
let lastPerfUpdate = 0;
let perfMetrics = { frameMs: 16.6, simMs: 0, submitMs: 0 };

const tutorialDone = { move: false, aim: false, shoot: false, reload: false, dash: false, switch: false, slash: false };
let aimOrigin = null;

// Pools for bullets, enemy bullets, pickups, rings
const SHARED_GEO = {
  bulletNormal: new THREE.BoxGeometry(0.055, 0.055, 0.85),
  bulletPierce: new THREE.BoxGeometry(0.075, 0.075, 1.55),
  enemyBullet: new THREE.SphereGeometry(0.2, 6, 6),
  pickup: new THREE.OctahedronGeometry(0.36)
};

const DRONE_GEO = {
  body: new THREE.OctahedronGeometry(0.2, 1), ring: new THREE.TorusGeometry(0.3, 0.025, 6, 24), eye: new THREE.SphereGeometry(0.06, 8, 8)
};
const DRONE_MAT = {
  body: new THREE.MeshStandardMaterial({ color: 0x5a6b7c, metalness: 0.5, roughness: 0.4, emissive: 0x0c2a36 }),
  glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(0x35e6ff).multiplyScalar(2.6) })
};
// Bullets glow: colours above 1.0 feed the bloom pass.
const bulletMatCache = new Map();
function getBulletMat(color) {
  let mat = bulletMatCache.get(color);
  if (!mat) {
    mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.6) });
    bulletMatCache.set(color, mat);
  }
  return mat;
}

const SHARED_MAT = {
  pickupHealth: new THREE.MeshStandardMaterial({ color: 0x39ff14, emissive: 0x39ff14, emissiveIntensity: 2.2 }),
  pickupAmmo: new THREE.MeshStandardMaterial({ color: 0xffb52e, emissive: 0xffb52e, emissiveIntensity: 2.0 }),
  enemyBullet: getBulletMat(0x8cff00)
};

const pools = { bullets: [], enemyBullets: [], pickups: [] };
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

function resizeRenderer() {
  const w = window.innerWidth, h = window.innerHeight;
  const ratio = Math.min(window.devicePixelRatio || 1, getPresetConfig(settings).pixelRatioCap) * governor.scale;
  cameraCtrl.resize(w, h);
  renderer.setPixelRatio(ratio);
  renderer.setSize(w, h);
  postFX.resize(w, h, ratio);
}

// Settings UI & application
function applySettings() {
  const cfg = getPresetConfig(settings);
  governor.reset();
  lighting.applyQualityPreset(cfg, settings.reducedFlash);
  postFX.applyQualityPreset(cfg, settings.reducedFlash);
  wetFloor.setQuality(cfg.mirrorScale);
  rain.setDensity(cfg.rain);
  resizeRenderer();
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
function applyVolume() {
  sfx.setMusicVolume(settings.musicVolume);
  sfx.setSfxVolume(settings.sfxVolume);
  updateVolumeLabel(musicSlider);
  updateVolumeLabel(volumeSlider);
  saveSettings(settings);
}
musicSlider.addEventListener('input', () => { settings.musicVolume = Number(musicSlider.value); applyVolume(); });
volumeSlider.addEventListener('input', () => {
  settings.sfxVolume = Number(volumeSlider.value);
  if (sfx.muted && settings.sfxVolume > 0) { sfx.setMuted(false); applySettings(); }
  applyVolume();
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
  x: 0, z: 0, prevX: 0, prevZ: 0, vx: 0, vz: 0, kickX: 0, kickZ: 0, rotY: 0, prevRotY: 0,
  hp: 100, maxHp: 100, speed: 8.5,
  weaponIdx: 1, swapTimer: 0,
  reloading: false, reloadTimer: 0, reloadDuration: 1, activeReloadLocked: false, activeReloadBoost: false,
  fireCooldown: 0,
  dashCharges: 1, maxDashCharges: 1, dashRechargeTimer: 0, dashMaxCooldown: 2.2,
  dashTimer: 0, dashAfterimageTimer: 0, dashImages: 0, dashDirX: 0, dashDirZ: 0, dashInvulnTimer: 0, dashHitSet: new Set(),
  graceTimer: 0, dodged: false, dead: false, deathTimer: 0,
  quickSlashTimer: 0, quickSlashShow: 0, parryTimer: 0, parryArc: 0, parryRange: 0,
  arcChains: 0, extraShots: 0, droneCount: 0,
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

const motes = [], pendingBlasts = [], barrels = [], drones = [];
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
  pendingSpawns.length = 0;
  bossShockwaves.length = 0;
  while (zombies.length) releaseZombieMesh(zombies.pop());
  motes.length = 0;
  pendingBlasts.length = 0;
  clearBarrels();
  while (drones.length) scene.remove(drones.pop().mesh);
  markers.clear();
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
  const entry = { el, x, y, z, life: maxLife, maxLife, isCrit: kind === 'crit', baseY: y, total: 0 };
  floatingTexts.push(entry);
  return entry;
}

/** Rapid hits on one body add up into a single climbing number instead of a pile. */
function showDamage(target, amount, isCrit) {
  if (!settings.damageNumbers) return;
  const running = target.damageText;
  if (running && running.life > running.maxLife * 0.35 && floatingTexts.includes(running)) {
    running.total += amount;
    running.isCrit = running.isCrit || isCrit;
    running.life = running.maxLife;
    running.x = target.x;
    running.z = target.z;
    running.el.className = `dmg-num${running.isCrit ? ' crit' : ''}`;
    running.el.textContent = `${Math.round(running.total)}${running.isCrit ? '!' : ''}`;
    return;
  }
  target.damageText = spawnFloatingText(target.x + (Math.random() - 0.5) * 0.4, 2.0, target.z,
    `${Math.round(amount)}${isCrit ? '!' : ''}`, isCrit ? 'crit' : '');
  if (target.damageText) target.damageText.total = amount;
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

function moveAxis() {
  return {
    x: (keys.right ? 1 : 0) - (keys.left ? 1 : 0),
    z: (keys.down ? 1 : 0) - (keys.up ? 1 : 0)
  };
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'F3') {
    e.preventDefault();
    showPerfOverlay = !showPerfOverlay;
    perfOverlay.classList.toggle('hidden', !showPerfOverlay);
    return;
  }
  // Leave browser shortcuts such as Cmd+R alone.
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const action = KEY_BINDINGS[e.code];
  if (!settingsModal.classList.contains('hidden')) {
    if (e.code === 'Escape') { e.preventDefault(); closeSettings(); }
    return;
  }
  if (action === 'pause' && !e.repeat) {
    if ((gameState === 'PLAYING' && !player.dead) || gameState === 'BUFF') { pauseGame(); return; }
    if (gameState === 'PAUSED') { resumeGame(); return; }
  }
  if (action === 'mute' && !e.repeat) { sfx.toggleMute(); applySettings(); return; }
  if (gameState === 'BUFF') {
    // Dash is Space, and Space also presses a focused button. Swallow it here so a
    // dash at the end of a wave cannot spend the upgrade.
    if (action === 'dash') e.preventDefault();
    if (action?.startsWith('slot') && !e.repeat) chooseBuffByIndex(Number(action.slice(4)) - 1);
    return;
  }
  if (!action) return;
  keys[action] = true;
  if (gameState !== 'PLAYING') return;
  if (action === 'dash' || action === 'up' || action === 'down') e.preventDefault();
  if (player.dead || e.repeat) return;
  if (action === 'up' || action === 'down' || action === 'left' || action === 'right') markTutorialDone('move');
  else if (action.startsWith('slot')) selectWeapon(Number(action.slice(4)) - 1, true);
  else if (action === 'dash') tryDash();
  else if (action === 'surge') tryAdrenaline();
  else if (action === 'slash') tryQuickSlash();
  else if (action === 'reload') {
    if (player.reloading) tryActiveReload();
    else {
      const w = WEAPONS[player.weaponIdx];
      if (w.type === 'gun' && w.ammo < w.maxAmmo) startReload();
    }
  }
});
window.addEventListener('keyup', (e) => {
  // macOS never sends keyup for keys released while Cmd is held.
  if (e.key === 'Meta') { clearHeldInputs(); return; }
  const action = KEY_BINDINGS[e.code];
  if (gameState === 'BUFF' && action === 'dash') e.preventDefault();
  if (action) keys[action] = false;
});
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
renderer.domElement.addEventListener('mousedown', (e) => {
  if (e.button === 0) isMouseDown = true;
  if (e.button === 2 && gameState === 'PLAYING' && !player.dead) tryQuickSlash();
});
container.addEventListener('contextmenu', (e) => e.preventDefault());
renderer.domElement.addEventListener('wheel', (e) => {
  if (gameState !== 'PLAYING' || player.dead || Math.abs(e.deltaY) < 4) return;
  const now = performance.now();
  if (now - lastWheelAt < 160) return; // one step per flick, even on trackpads
  lastWheelAt = now;
  selectWeapon((player.weaponIdx + (e.deltaY > 0 ? 1 : WEAPONS.length - 1)) % WEAPONS.length, true);
}, { passive: true });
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
  resizeRenderer();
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
  adrenaline.reset();
  slowMo.reset();
  swordCombo.reset();
  multiKill.reset();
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
  waveClearTimer = 0;
  heartbeatTimer = 0;
  lastArcShot = null;
  Object.assign(player, {
    graceTimer: 0, dodged: false, dead: false, deathTimer: 0, quickSlashTimer: 0, quickSlashShow: 0,
    parryTimer: 0, kickX: 0, kickZ: 0, runX: 0, runZ: 0, arcChains: 0, extraShots: 0, droneCount: 0
  });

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
  perkStacks = {};
  renderPerkStrip();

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
  sfx.resumeMusic();
  if (gameState === 'PLAYING') {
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
  waveClearTimer = 0;
  placeBarrels();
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
  { id: 'arc', rarity: 'rare', maxStacks: 3, title: 'ARC ROUNDS', desc: 'Hits chain lightning to +1 nearby enemy.', apply: () => { player.arcChains += 1; } },
  { id: 'split', rarity: 'epic', maxStacks: 2, title: 'SPLIT CHAMBER', desc: 'Every trigger pull fires +1 extra round.', apply: () => { player.extraShots += 1; } },
  { id: 'drone', rarity: 'epic', maxStacks: 2, title: 'SENTRY DRONE', desc: 'An orbiting drone guns down whatever gets close.', apply: () => { player.droneCount += 1; syncDrones(); } },
  { id: 'surge', rarity: 'epic', maxStacks: 2, title: 'ADRENAL PUMP', desc: 'Adrenaline lasts +3 s and fills 30% faster.', apply: () => { adrenaline.duration += 3; adrenaline.gain *= 1.3; } },
  { id: 'explosive', rarity: 'epic', maxStacks: 2, title: 'EXPLOSIVE ROUNDS', desc: 'Shots detonate in a small blast hurting nearby foes.', apply: () => { player.explosiveLevel += 1; } },
  { id: 'second_wind', rarity: 'epic', maxStacks: 1, title: 'SECOND WIND', desc: 'Once per run, survive lethal damage at 40% HP.', apply: () => { player.secondWindReady = true; } }
];

function renderPerkStrip() {
  perkStripEl.innerHTML = Object.entries(perkStacks)
    .map(([id, n]) => `<span class="perk-chip">${perkIcon(id)}${n > 1 ? `<b>${n}</b>` : ''}</span>`).join('');
}

/** Player-driven choice. Ignored for a beat so held keys and clicks cannot pick a card. */
function chooseBuffByIndex(index) {
  if (gameState !== 'BUFF' || performance.now() < buffUnlockAt) return;
  applyBuffChoice(activeBuffChoices[index]);
}

function applyBuffChoice(b) {
  if (!b) return;
  b.apply();
  perkStacks[b.id] = (perkStacks[b.id] || 0) + 1;
  renderPerkStrip();
  sfx.playActiveReload();
  activeBuffChoices = [];
  buffModal.classList.add('hidden');
  gameState = 'PLAYING';
  setReticleVisible(true);
  sfx.setMusicMuffled(false);
  startWave(wave + 1);
  updateHUD();
  lastTime = performance.now();
}

/** Last body down: slow the moment, let it land, sweep up the loot, then offer upgrades. */
function beginWaveClear() {
  if (waveClearTriggered || gameState !== 'PLAYING' || player.dead) return;
  waveClearTriggered = true;
  waveClearTimer = wavePlan.isBossWave ? 2.4 : 1.35;
  requestSlowMo(0.22, wavePlan.isBossWave ? 1.2 : 0.65, 0.35);
  cameraCtrl.addPunch(2.4);
  player.graceTimer = 10;
  while (enemyBullets.length) releasePooledMesh(pools.enemyBullets, enemyBullets.pop().mesh);
  while (bossShockwaves.length) markers.release(bossShockwaves.pop().mesh);
  const waveBonus = Math.round(wave * 150 * wavePlan.scoreMult);
  score += waveBonus;
  waveBanner.textContent = `WAVE ${String(wave).padStart(2, '0')} CLEARED  +${waveBonus}`;
  waveBanner.classList.remove('hidden');
  waveBannerTimer = 2;
  spawnPickup(player.x + (Math.random() - 0.5) * 3, player.z + (Math.random() - 0.5) * 3, true, player.hp < player.maxHp);
  feedback.emit(COMBAT_EVENTS.WAVE_CLEARED, { position: { x: player.x, z: player.z } });
}

function showBuffSelection() {
  if (gameState !== 'PLAYING') return;
  player.graceTimer = 0;
  sfx.setMusicMuffled(true);
  setReticleVisible(false);
  buffUnlockAt = performance.now() + 450;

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
    card.onclick = () => chooseBuffByIndex(idx);
    buffCardsEl.appendChild(card);
  });
  document.getElementById('buff-heading').textContent = `WAVE ${String(wave).padStart(2,'0')} CLEARED`;
  document.getElementById('upgrade-wave').textContent = String(wave).padStart(2,'0');
  document.getElementById('upgrade-kills').textContent = String(kills).padStart(4,'0');
  document.getElementById('upgrade-score').textContent = String(score).padStart(6,'0');
  buffModal.classList.remove('hidden');
  setTimeout(() => {
    if (gameState === 'BUFF') buffCardsEl.querySelector('button')?.focus({ preventScroll: true });
  }, 460);
  updateHUD();
}

function tryDash() {
  if (player.dead || player.dashCharges <= 0 || player.dashTimer > 0) return;
  markTutorialDone('dash');
  player.dashCharges--;
  player.dodged = false;
  let { x: dx, z: dz } = moveAxis();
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

function damagePlayer(amount, source = null) {
  if (gameState !== 'PLAYING' || player.dead) return false;
  if (player.dashInvulnTimer > 0) {
    perfectDodge();
    return false;
  }
  if (player.graceTimer > 0) return false;
  player.hp -= amount * enemyDamageMultiplier(wave);
  // A short grace period after each hit: a surrounded player gets a beat to react
  // instead of losing the whole bar in a single tick.
  player.graceTimer = 0.2;
  feedback.emit(COMBAT_EVENTS.PLAYER_DAMAGED, { position: { x: player.x, z: player.z }, damage: amount, source });
  effects.spawnParticles(player.x, 1.0, player.z, 0xff286c, 12, 0, 0, 8, false);

  if (player.hp <= 0) {
    if (player.secondWindReady) {
      player.secondWindReady = false;
      player.hp = Math.round(player.maxHp * 0.4);
      player.graceTimer = 1.5;
      announce('SECOND WIND');
      requestSlowMo(0.25, 0.7, 0.4);
      triggerExplosion(player.x, player.z, 5.5, 90, false);
      return true;
    }
    player.hp = 0;
    beginDeath();
  }
  return true;
}

function perfectDodge() {
  if (player.dodged) return;
  player.dodged = true;
  sfx.playPerfectDodge();
  requestSlowMo(0.3, 0.4, 0.22);
  spawnFloatingText(player.x, 2.4, player.z, 'PHASE DODGE', 'info');
  effects.spawnShockwave(player.x, player.z, 2.6, 0x8ef7ff, 0.3, 0.4);
  gainAdrenaline(14);
}

function beginDeath() {
  player.dead = true;
  player.deathTimer = 1.0; // simulation seconds, stretched by the slow motion
  clearHeldInputs();
  player.reloading = false;
  setReticleVisible(false);
  sfx.stopMusic();
  slowMo.request(0.3, 2.2, 0.6);
  cameraCtrl.addPunch(4);
  playerMesh.userData.actor.playOnce('Death', 1.4);
  effects.spawnBurst(player.x, player.z, 0x2fe4ff, 0, 0, 0.6, 0.7);
}

function tryAdrenaline() {
  if (!adrenaline.activate()) return;
  sfx.playSurge();
  announce('ADRENALINE', 'surge');
  effects.spawnShockwave(player.x, player.z, 7, 0x35e6ff, 0.45, 0.4);
  effects.spawnShockwave(player.x, player.z, 4.6, 0xffffff, 0.3, 0.3);
  postFX.addWave(player.x, player.z, 0.045, 0.6, 0.8);
  cameraCtrl.addImpulse('explosion', 0, 1);
  cameraCtrl.addPunch(-3);
  requestSlowMo(0.3, 0.3, 0.2);
  player.graceTimer = Math.max(player.graceTimer, 0.6);
  player.reloading = false;
  hideReloadUi();
  for (const w of WEAPONS) if (w.type === 'gun') w.ammo = w.maxAmmo;
  weaponSlots.forEach((el) => el.classList.remove('empty'));
  for (const z of [...zombies]) {
    if (z.dying) continue;
    const dx = z.x - player.x, dz = z.z - player.z;
    const d = Math.hypot(dx, dz) || 1;
    if (d < 7) damageZombie(z, 45 * player.dmgMult, dx / d * 17 / z.mass, dz / d * 17 / z.mass, false, 'surge', null, 6, 5);
  }
  updateHUD();
}

function hideReloadUi() {
  reloadBarWrap.classList.add('hidden');
  reloadHint.classList.add('hidden');
  crosshairEl.classList.remove('reloading');
}

let shotSeq = 1;

/** One sword cut. Damages everything in the arc and arms the parry window. */
function swordStrike(cut, power = 1) {
  const w = WEAPONS[0];
  const shotId = `shot_${shotSeq++}`;
  const aimAngle = player.rotY;
  const range = w.range * player.swordRangeMult * cut.range;
  const arc = Math.min(Math.PI, w.arc * player.swordArcMult * cut.arc);
  const surge = adrenaline.active ? 1.25 : 1;
  const dmg = w.damage * player.dmgMult * player.swordDmgMult * cut.damage * power * surge;

  feedback.emit(COMBAT_EVENTS.MELEE_SWING, {
    position: { x: player.x, z: player.z },
    direction: { x: Math.sin(aimAngle), z: Math.cos(aimAngle) },
    weaponType: 'sword'
  });
  effects.spawnSwordSlash(player.x, player.z, aimAngle, range, arc, cut.side);
  if (cut.finisher) effects.spawnShockwave(player.x, player.z, range + 0.5, 0x35e6ff, 0.28, 0.6);
  player.parryTimer = 0.15;
  player.parryArc = arc + 0.25;
  player.parryRange = range + 0.9;

  let hitAny = false;
  for (let j = zombies.length - 1; j >= 0; j--) {
    const z = zombies[j];
    if (z.dying) continue;
    const dx = z.x - player.x, dz = z.z - player.z;
    const dist = Math.hypot(dx, dz);
    if (dist > range + z.radius) continue;
    let diff = Math.abs(Math.atan2(dx, dz) - aimAngle);
    if (diff > Math.PI) diff = Math.PI * 2 - diff;
    if (diff > arc || !hasLineOfSight(player.x, player.z, z.x, z.z, obstacles)) continue;
    hitAny = true;
    const isCrit = Math.random() < player.critChance;
    const nx = dx / (dist || 1), nz = dz / (dist || 1);
    const push = (12.5 * cut.knock / z.mass) / (1 + z.staggerResist * 0.8);
    z.staggerResist = Math.min(3.5, z.staggerResist + 0.65);
    damageZombie(z, isCrit ? dmg * 2 : dmg, nx * push, nz * push, isCrit, 'sword', shotId, 16, 8, false, cut.finisher);
  }
  if (hitAny) {
    hitStop.request(cut.finisher ? 75 : 42, performance.now(), shotId);
    cameraCtrl.addImpulse('sword', Math.sin(aimAngle), Math.cos(aimAngle), cut.finisher ? 2.2 : 1);
    if (cut.finisher) cameraCtrl.addPunch(1.6);
  }
}

/** Off-hand cut that works with any gun out, even mid-reload. */
function tryQuickSlash() {
  if (player.quickSlashTimer > 0 || player.dashTimer > 0) return;
  if (WEAPONS[player.weaponIdx].type === 'melee') return;
  markTutorialDone('slash');
  player.quickSlashTimer = 1.1;
  player.quickSlashShow = 0.24;
  player.fireCooldown = Math.max(player.fireCooldown, 0.2);
  playerMesh.userData.equip('sword');
  swordStrike(SWORD_CHAIN[1], 0.85);
}

/** Send acid back where it came from. */
function parryProjectiles(dt) {
  if (player.parryTimer <= 0) return;
  player.parryTimer -= dt;
  for (let i = enemyBullets.length - 1; i >= 0; i--) {
    const eb = enemyBullets[i];
    const dx = eb.x - player.x, dz = eb.z - player.z;
    if (Math.hypot(dx, dz) > player.parryRange) continue;
    let diff = Math.abs(Math.atan2(dx, dz) - player.rotY);
    if (diff > Math.PI) diff = Math.PI * 2 - diff;
    if (diff > player.parryArc) continue;
    const [target] = nearestEntities(zombies, eb.x, eb.z, 18, 1, (z) => !z.dying && z.type === 'spitter');
    const angle = target ? Math.atan2(target.x - eb.x, target.z - eb.z) : player.rotY;
    fireProjectile({ x: eb.x, z: eb.z, angle, speed: 34, damage: 70 * player.dmgMult, weaponId: 'parry', color: 0xc8ff3d, knock: 7, pierce: true });
    effects.spawnGlow(eb.x, 1.1, eb.z, 0xc8ff3d, 2, 0.18);
    effects.spawnParticles(eb.x, 1.1, eb.z, 0xe8ffb0, 9, Math.sin(angle), Math.cos(angle), 9, true);
    releasePooledMesh(pools.enemyBullets, eb.mesh);
    enemyBullets.splice(i, 1);
    sfx.playParry();
    spawnFloatingText(player.x, 2.4, player.z, 'DEFLECT', 'info');
    requestSlowMo(0.35, 0.16, 0.1);
    gainAdrenaline(9);
  }
}

function fireProjectile({ x, z, angle, speed, damage, weaponId, color, knock = 2, pierce = false, bounces = 0, bonusCrit = 0, falloff = false, shotId = null, counted = true }) {
  const mesh = acquirePooledMesh(pools.bullets, pierce ? SHARED_GEO.bulletPierce : SHARED_GEO.bulletNormal, getBulletMat(color));
  mesh.position.set(x, 1.12, z);
  mesh.rotation.y = angle;
  if (counted) shotsFired++;
  bullets.push({
    mesh, x, z, prevX: x, prevZ: z, startX: x, startZ: z,
    pathSegments: [],
    vx: Math.sin(angle) * speed, vz: Math.cos(angle) * speed,
    damage, pierce, knock, color,
    bouncesLeft: bounces, bonusCrit, falloff, weaponId,
    shotId: shotId ?? `shot_${shotSeq++}`,
    countedHit: !counted,
    hitSet: new Set(),
    life: 1.35
  });
}

function attack() {
  if (player.reloading || player.fireCooldown > 0 || player.swapTimer > 0 || player.dead) return;
  const w = WEAPONS[player.weaponIdx];
  const surge = adrenaline.active;
  const cadence = player.rateMult / (surge ? 1.35 : 1);
  markTutorialDone('shoot');

  if (w.type === 'melee') {
    const cut = swordCombo.next();
    player.fireCooldown += w.rate * cut.rate * cadence;
    swordStrike(cut);
    return;
  }

  if (w.ammo <= 0) { startReload(); return; }
  if (!surge) w.ammo--;
  if (w.ammo === 0) weaponSlots[player.weaponIdx]?.classList.add('empty');
  player.fireCooldown += w.rate * cadence;

  const facing = player.rotY;
  const muzzle = playerMesh.userData.logicalMuzzles[w.id];
  const muzzleX = player.x + Math.sin(facing) * muzzle.z + Math.cos(facing) * muzzle.x;
  const muzzleZ = player.z + Math.cos(facing) * muzzle.z - Math.sin(facing) * muzzle.x;
  const clearMuzzle = Math.abs(muzzleX) < HALF_ARENA && Math.abs(muzzleZ) < HALF_ARENA &&
    hasLineOfSight(player.x, player.z, muzzleX, muzzleZ, obstacles);
  const bx = clearMuzzle ? muzzleX : player.x;
  const bz = clearMuzzle ? muzzleZ : player.z;
  const baseAngle = convergeAim(bx, bz, aimPoint.x, aimPoint.z, facing);
  feedback.emit(COMBAT_EVENTS.WEAPON_FIRED, {
    position: { x: player.x, z: player.z },
    direction: { x: Math.sin(baseAngle), z: Math.cos(baseAngle) },
    weaponType: w.id
  });

  const shotId = `shot_${shotSeq++}`;
  const boostMult = (player.activeReloadBoost ? 1.15 : 1) * (surge ? 1.25 : 1);
  const color = surge ? 0x6ff2ff : player.activeReloadBoost ? 0xffa31a : w.color;
  // Split Chamber: full extra rounds for single-shot guns, two extra pellets for the shotgun.
  const rounds = w.pellets + player.extraShots * (w.pellets > 1 ? 2 : 1);
  for (let p = 0; p < rounds; p++) {
    const fan = w.pellets === 1 && rounds > 1 ? (p - (rounds - 1) / 2) * 0.075 : 0;
    fireProjectile({
      x: bx, z: bz, angle: baseAngle + fan + (Math.random() - 0.5) * w.spread,
      speed: w.speed, damage: w.damage * player.dmgMult * boostMult, weaponId: w.id, color, knock: w.knock,
      pierce: w.pierce || player.pierceAll, bounces: player.ricochetCount, bonusCrit: w.bonusCrit || 0,
      falloff: Boolean(w.falloff), shotId
    });
  }

  playerMesh.userData.triggerMuzzleFlash(w.id, settings.reducedFlash);
  effects.spawnMuzzleBlast(bx, clearMuzzle ? muzzle.y : 1.15, bz, baseAngle, w.id);
  if (w.id === 'shotgun') effects.spawnShotgunCone(bx, bz, baseAngle, w.spread);
  effects.spawnShellCasing(player.x, 1.15, player.z, facing, w.id);
  // Heavy guns shove the shooter back a little.
  const kick = { shotgun: 2.6, sniper: 2.2 }[w.id] || 0;
  player.kickX -= Math.sin(baseAngle) * kick;
  player.kickZ -= Math.cos(baseAngle) * kick;

  if (w.ammo === 0) {
    player.activeReloadBoost = false;
    enhancedAmmoBadge.classList.add('hidden');
    startReload();
  }
  updateHUD();
}

const BARREL_SPOTS = [[-4.8, -7.6], [4.8, 7.6], [-12.2, 5.2], [12.2, -5.2], [5.4, -15.6], [-5.4, 15.6]];
const barrelTemplate = model('barrel');
barrelTemplate.traverse((node) => {
  if (!node.isMesh) return;
  node.material = node.material.clone();
  node.material.emissive.setHex(0xff5a14);
  node.material.emissiveIntensity = 0.32;
});

function placeBarrels() {
  for (const [x, z] of BARREL_SPOTS) {
    if (barrels.some((b) => b.x === x && b.z === z)) continue;
    if (Math.hypot(player.x - x, player.z - z) < 1.6) continue;
    const mesh = barrelTemplate.clone(true);
    mesh.position.set(x, 0, z);
    mesh.scale.setScalar(1.15);
    scene.add(mesh);
    const barrel = { x, z, radius: 0.5, barrel: true, hp: 30, mesh, ring: markers.acquire('aura', 0xff6a1a, x, z, 0.95) };
    barrels.push(barrel);
    obstacles.push(barrel);
  }
}

function removeBarrel(barrel) {
  barrels.splice(barrels.indexOf(barrel), 1);
  obstacles.splice(obstacles.indexOf(barrel), 1);
  scene.remove(barrel.mesh);
  markers.release(barrel.ring);
}

function clearBarrels() {
  while (barrels.length) removeBarrel(barrels[0]);
}

function hurtBarrel(barrel, damage, delay = 0) {
  if (!barrels.includes(barrel)) return;
  barrel.hp -= damage;
  if (barrel.hp > 0) return;
  removeBarrel(barrel);
  queueBlast(barrel.x, barrel.z, 4.4, 110, 22, delay);
}

/** A blast that goes off after a short, visible fuse. */
function queueBlast(x, z, radius, damage, playerDamage, delay) {
  if (delay <= 0) { triggerExplosion(x, z, radius, damage, playerDamage > 0, null, playerDamage); return; }
  pendingBlasts.push({ x, z, radius, damage, playerDamage, timer: delay, total: delay, ring: markers.acquire('telegraph', 0xff5a14, x, z, radius) });
}

function stepBlasts(dt) {
  for (let i = pendingBlasts.length - 1; i >= 0; i--) {
    const b = pendingBlasts[i];
    b.timer -= dt;
    b.ring.material.uniforms.uProgress.value = 1 - Math.max(0, b.timer / b.total);
    if (b.timer > 0) continue;
    pendingBlasts.splice(i, 1);
    markers.release(b.ring);
    triggerExplosion(b.x, b.z, b.radius, b.damage, b.playerDamage > 0, null, b.playerDamage);
  }
}

/** Adrenaline motes burst out of a kill, hang for a beat, then home in. */
function spawnMotes(x, z, count, color) {
  for (let i = 0; i < count && motes.length < 90; i++) {
    const a = Math.random() * Math.PI * 2, v = 2.5 + Math.random() * 3.5;
    motes.push({ x, y: 1, z, vx: Math.cos(a) * v, vy: 3 + Math.random() * 2, vz: Math.sin(a) * v, age: -Math.random() * 0.12, color });
  }
}

function stepMotes(dt) {
  for (let i = motes.length - 1; i >= 0; i--) {
    const m = motes[i];
    m.age += dt;
    const dx = player.x - m.x, dy = 1.1 - m.y, dz = player.z - m.z;
    const d = Math.hypot(dx, dy, dz) || 1;
    if (m.age > 0.28) {
      const pull = Math.min(34, 6 + (m.age - 0.28) * 60);
      m.vx = dx / d * pull; m.vy = dy / d * pull; m.vz = dz / d * pull;
    } else {
      m.vx *= 1 - 3 * dt; m.vz *= 1 - 3 * dt; m.vy -= 9 * dt;
    }
    m.x += m.vx * dt; m.y = Math.max(0.2, m.y + m.vy * dt); m.z += m.vz * dt;
    effects.particles.emit(3, m.x, m.y, m.z, 0, 0, 0, m.color, 0.34, 0.13, 1, 0, -0.5);
    if (m.age > 0.28 && d < 0.8) {
      motes.splice(i, 1);
      gainAdrenaline(6);
      sfx.playMote();
    }
  }
}

function syncDrones() {
  while (drones.length < player.droneCount) {
    const mesh = new THREE.Group();
    const body = new THREE.Mesh(DRONE_GEO.body, DRONE_MAT.body);
    const ring = new THREE.Mesh(DRONE_GEO.ring, DRONE_MAT.glow);
    const eye = new THREE.Mesh(DRONE_GEO.eye, DRONE_MAT.glow);
    body.castShadow = true;
    ring.rotation.x = Math.PI / 2;
    eye.position.z = 0.17;
    mesh.add(body, ring, eye);
    scene.add(mesh);
    drones.push({ mesh, x: player.x, z: player.z, angle: drones.length * Math.PI, cooldown: 0.3, facing: 0 });
  }
}

function stepDrones(dt) {
  drones.forEach((d, i) => {
    d.angle += dt * 1.5;
    const orbit = d.angle + (i * Math.PI * 2) / drones.length;
    const k = 1 - Math.exp(-7 * dt);
    d.x += (player.x + Math.cos(orbit) * 1.7 - d.x) * k;
    d.z += (player.z + Math.sin(orbit) * 1.7 - d.z) * k;
    d.cooldown -= dt;
    const [target] = nearestEntities(zombies, d.x, d.z, 11, 1,
      (z) => !z.dying && !(z.riseTimer > 0) && hasLineOfSight(d.x, d.z, z.x, z.z, obstacles));
    if (target) {
      d.facing = Math.atan2(target.x - d.x, target.z - d.z);
      if (d.cooldown <= 0) {
        d.cooldown = 0.42;
        fireProjectile({ x: d.x, z: d.z, angle: d.facing, speed: 42, damage: 15 * player.dmgMult, weaponId: 'drone', color: 0x6ff2ff, knock: 1.4, counted: false });
        effects.spawnGlow(d.x, 1.9, d.z, 0x6ff2ff, 0.8, 0.07);
        sfx.playDrone();
      }
    }
    d.mesh.position.set(d.x, 1.95 + Math.sin(d.angle * 2.2) * 0.12, d.z);
    d.mesh.rotation.y = d.facing;
  });
}

/** Arc Rounds: lightning jumps from the struck body to its neighbours. */
function chainLightning(from, damage, shotId) {
  if (player.arcChains <= 0 || shotId === lastArcShot) return;
  lastArcShot = shotId;
  let origin = from;
  const struck = new Set([from]);
  for (let i = 0; i < player.arcChains; i++) {
    const [next] = nearestEntities(zombies, origin.x, origin.z, 5, 1, (z) => !z.dying && !struck.has(z));
    if (!next) return;
    struck.add(next);
    effects.spawnLightning(origin.x, origin.z, next.x, next.z);
    damageZombie(next, damage * 0.45, 0, 0, false, 'arc', null, 2, 3);
    origin = next;
  }
}

function triggerExplosion(x, z, radius, damage, hitsPlayer = true, sourceZombie = null, playerDamage = 28) {
  feedback.emit(COMBAT_EVENTS.EXPLOSION, { position: { x, z }, radius, damage });
  if (hitsPlayer && Math.hypot(player.x - x, player.z - z) < radius) damagePlayer(playerDamage, { x, z });
  // Barrels caught in the blast cook off a moment later, so chains ripple outwards.
  for (const barrel of [...barrels]) {
    const d = Math.hypot(barrel.x - x, barrel.z - z);
    if (d < radius + 0.4) hurtBarrel(barrel, damage, 0.1 + d * 0.035);
  }

  for (let i = zombies.length - 1; i >= 0; i--) {
    const z2 = zombies[i];
    if (z2 === sourceZombie || z2.dying) continue;
    const dist = Math.hypot(z2.x - x, z2.z - z);
    if (dist < radius + z2.radius) {
      const falloff = Math.max(0.4, 1 - dist / (radius + z2.radius));
      const nx = (z2.x - x) / (dist || 1), nz = (z2.z - z) / (dist || 1);
      damageZombie(z2, damage * falloff, nx * (13 / z2.mass), nz * (13 / z2.mass), false, 'explosion', null, 6, 4);
    }
  }
}

function damageZombie(z, dmg, knockVx = 0, knockVz = 0, isCrit = false, weaponId = 'smg', shotId = null, particleCount = 5, sparkCount = 4, suppressText = false, overkill = false) {
  if (!z || z.dying) return false;
  if (z.stunTimer > 0) dmg *= 1.5;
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

  // Count only damage that landed, so overkill does not inflate the run stats.
  damageDealt += (dmg - remaining) + Math.min(Math.max(0, z.hp), remaining);
  z.hp -= remaining;
  if (z.type !== 'boss') z.flinchTimer = 0.1;
  z.knockVx += knockVx;
  z.knockVz += knockVz;

  const kLen = Math.hypot(knockVx, knockVz) || 1;
  z.flashStrength = settings.reducedFlash ? .44 : 1.85;
  triggerEnemyHitReaction(z, knockVx / kLen, knockVz / kLen, flashColor, hitShield ? .08 : isCrit ? .10 : .05);

  if (isCrit) feedback.emit(COMBAT_EVENTS.CRITICAL_HIT, { position: { x: z.x, z: z.z }, damage: dmg, weaponType: weaponId, enemyType: z.type, isCrit: true });
  else if (!brokeShield) feedback.emit(COMBAT_EVENTS.ENEMY_HIT, { position: { x: z.x, z: z.z }, damage: dmg, weaponType: weaponId, enemyType: z.type, isCrit: false });

  if (!suppressText) {
    showDamage(z, dmg, isCrit);
  }

  effects.spawnParticles(z.x, 1.1, z.z, hitShield ? 0x35dfff : z.eyeColor, particleCount, knockVx / kLen, knockVz / kLen, 8.5, false);
  if (sparkCount > 0) {
    effects.spawnParticles(z.x, 1.15, z.z, isCrit ? 0xffd166 : 0xffd27d, sparkCount, knockVx / kLen, knockVz / kLen, 10.5, true);
  }
  if (!hitShield && Math.random() < 0.35) {
    effects.spawnDecal(z.x + knockVx / kLen * 0.6 + (Math.random() - 0.5) * 0.5, z.z + knockVz / kLen * 0.6 + (Math.random() - 0.5) * 0.5, 0.2 + Math.random() * 0.22, z.eyeColor);
  }

  if (z.hp <= 0) {
    const close = Math.hypot(z.x - player.x, z.z - player.z) < 5;
    const burst = overkill || weaponId === 'explosion' || z.hp < -0.6 * z.maxHp || (weaponId === 'shotgun' && close);
    killZombie(z, { dirX: knockVx / kLen, dirZ: knockVz / kLen, push: Math.min(16, Math.hypot(z.knockVx, z.knockVz)), burst, credit: true });
    return true;
  }
  return false;
}

const MOTES_BY_TYPE = { shambler: 1, runner: 1, spitter: 2, exploder: 2, phantom: 2, brute: 3, boss: 18 };

function releaseMarkersOf(z) {
  for (const key of ['dangerRing', 'shieldRing', 'slamRing', 'laneMarker']) {
    if (z[key]) { markers.release(z[key]); z[key] = null; }
  }
}

/**
 * Remove an infected from the fight. `credit` is false when it took itself out,
 * which must not pay score, combo, healing or drops.
 */
function killZombie(z, { dirX = 0, dirZ = 1, push = 0, burst = false, credit = true } = {}) {
  z.dying = true;
  z.deathDuration = DEATH_DURATIONS[z.type] || 0.45;
  z.deathTimer = z.deathDuration;
  z.corpseTimer = z.type === 'boss' ? 0.4 : 1.7;
  z.model.playOnce('Death', z.deathDuration);
  z.deathVx = dirX * (2 + push * 0.55);
  z.deathVz = dirZ * (2 + push * 0.55);
  z.deathVy = z.type === 'boss' ? 0 : 1.6 + push * 0.22;
  z.deathY = 0;
  releaseMarkersOf(z);

  if (credit) {
    comboCount = Math.min(99, comboCount + 1);
    comboTimer = 3.5;
    const comboMult = Math.min(4, 1 + Math.floor(comboCount / 4) * 0.5);
    score += Math.round(z.score * comboMult * wavePlan.scoreMult * (adrenaline.active ? 2 : 1));
    kills++;
    feedback.emit(COMBAT_EVENTS.ENEMY_KILLED, { position: { x: z.x, z: z.z }, enemyType: z.type });
    if (player.lifesteal > 0 && player.hp > 0) player.hp = Math.min(player.maxHp, player.hp + player.lifesteal);
    spawnMotes(z.x, z.z, MOTES_BY_TYPE[z.type] || 1, z.eyeColor);
  }

  if (z.type === 'boss') {
    if (!z.rewardsAwarded) {
      z.rewardsAwarded = true;
      feedback.emit(COMBAT_EVENTS.BOSS_DEFEATED, { position: { x: z.x, z: z.z }, enemyType: 'boss' });
      spawnPickup(z.x - 0.8, z.z, true, true);
      spawnPickup(z.x + 0.8, z.z, true, false);
      announce('WARDEN DOWN');
    }
    return;
  }
  if (z.type === 'exploder') {
    // The body swells for a moment before it goes off: enough warning to dash clear.
    queueBlast(z.x, z.z, 3.8, 70, credit ? 20 : 28, credit ? 0.34 : 0);
    if (!credit) z.burst = true;
  } else {
    if (credit) spawnPickup(z.x, z.z, false);
    if (burst && z.type !== 'brute') z.burst = true;
    else {
      effects.spawnParticles(z.x, 0.9, z.z, z.eyeColor, 12, dirX, dirZ, 7);
      effects.spawnDecal(z.x + dirX * 0.7, z.z + dirZ * 0.7, 0.42 * (z.type === 'brute' ? 1.6 : 1), z.eyeColor);
    }
  }
  if (z.burst) {
    const size = z.type === 'exploder' ? 1.2 : 1;
    effects.spawnBurst(z.x, z.z, z.eyeColor, dirX, dirZ, 0.7 + push * 0.05, size);
    const sp = computeSpatialAudio(z.x, z.z);
    sfx.playBurst(sp.pan, sp.dist);
    z.mesh.visible = false;
    z.deathTimer = 0;
    z.corpseTimer = 0;
  }
}

const ZOMBIE_CONFIG = {
  shambler: { hp: 50, speed: 4.1, speedWave: 0.16, scale: 1.0, mass: 1.0, skin: 0x4c6b53, cloth: 0x26313a, eye: 0x39ff14, score: 100, dmg: 16, atkCd: 0.85 },
  runner:   { hp: 32, speed: 6.8, speedWave: 0.17, scale: 0.88, mass: 0.7, skin: 0x6e434a, cloth: 0x361e24, eye: 0xff286c, score: 150, dmg: 14, atkCd: 0.75 },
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
  releaseMarkersOf(z);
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

function queueSpawn(forcedType = null, near = null) {
  const type = forcedType || pickEnemyType();
  let pos = findSafeSpawnPoint(player.x, player.z, HALF_ARENA, obstacles, 11);
  if (near) {
    pos = { x: near.x + (Math.random() - 0.5) * 4.5, z: near.z + (Math.random() - 0.5) * 4.5 };
    resolveEntityObstacles(pos, 1, obstacles, HALF_ARENA - 0.5);
  }
  const color = type === 'boss' ? 0xff286c : type === 'exploder' ? 0xff5500 : type === 'phantom' ? 0xc800ff : 0xffb52e;
  const ringMesh = markers.acquire('spawn', color, pos.x, pos.z, 1);
  pendingSpawns.push({ type, x: pos.x, z: pos.z, timer: type === 'boss' ? 1.15 : 0.85, maxTimer: type === 'boss' ? 1.15 : 0.85, ringMesh, color });
  return pos;
}

function scaleOf(spawn) {
  return spawn.type === 'boss' ? 2.6 : 1.25;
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
    dangerRing = markers.acquire('telegraph', 0xff5500, x, z, 3.8);
    dangerRing.visible = false;
  }

  let shieldRing = null;
  if (shielded) {
    shieldRing = markers.acquire('aura', 0x35dfff, x, z, 1.15 * s);
  }

  let slamRing = null;
  if (type === 'brute' || type === 'boss') {
    slamRing = markers.acquire('telegraph', 0xff286c, x, z, type === 'boss' ? 3.2 : 2.1);
    slamRing.visible = false;
  }

  if (rig.bossCoreMat) rig.bossCoreMat.emissiveIntensity = 2.6;
  rig.root.position.set(x, 0, z);

  const zObj = {
    mesh: rig.root, model: rig,
    bossCoreMat: rig.bossCoreMat, flashMats: rig.flashMats,
    type, x, z, prevX: x, prevZ: z, rotY: 0, prevRotY: 0,
    hp: maxHp, maxHp, shieldHp: maxShield, maxShield,
    speed: enemySpeedForWave(cfg.speed, cfg.speedWave, wave, wavePlan.modifier.speedMult),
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
    dangerRing, shieldRing, slamRing, laneMarker: null,
    riseTimer: type === 'boss' ? 0.8 : 0.42, flinchTimer: 0, stunTimer: 0, burst: false,
    chargeCooldown: 5, chargeWindup: 0, chargeTime: 0, chargeX: 0, chargeZ: 1, chargeHit: false,
    corpseTimer: 0, deathVx: 0, deathVy: 0, deathVz: 0, deathY: 0,
    dying: false, deathTimer: 0
  };
  resetZombieVisualState(zObj);
  zObj.riseTotal = zObj.riseTimer;
  zombies.push(zObj);
  effects.spawnParticles(x, 0.2, z, cfg.eye, 10, 0, 0, 5);
  effects.spawnSmoke(x, 0.1, z, type === 'boss' ? 10 : 3, type === 'boss' ? 2 : 1);
  if (type === 'boss') { cameraCtrl.addImpulse('bossDefeated', 0, 1); sfx.playCrash(); }
}

function spawnPickup(x, z, forced = false, forceHealth = null) {
  if (!forced && Math.random() > 0.24 * wavePlan.modifier.dropMult) return;
  const needHealth = player.hp < player.maxHp * 0.9;
  const isHealth = forceHealth !== null ? forceHealth : (needHealth && Math.random() < 0.62);
  const mat = isHealth ? SHARED_MAT.pickupHealth : SHARED_MAT.pickupAmmo;
  const mesh = acquirePooledMesh(pools.pickups, SHARED_GEO.pickup, mat);
  mesh.position.set(x, 0.7, z);
  const ring = markers.acquire('aura', isHealth ? 0x39ff14 : 0xffb52e, x, z, 0.75);
  pickups.push({ mesh, ring, x, z, isHealth, life: 13 });
}

function aliveZombieCount() {
  let count = 0;
  for (const z of zombies) if (!z.dying) count++;
  return count;
}

const hudCache = {
  hpWidth: '', hpText: '', dashWidth: '', dashPips: -1, dashMax: -1,
  waveRem: '', scoreText: '', combo: '', killsText: '', weaponName: '', ammoHtml: '', surgeWidth: '', surgeState: '', comboWidth: ''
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

  const nextAmmoHtml = w.type === 'melee' ? '' : adrenaline.active ? '∞' : `${w.ammo} <span class="muted">/ ${w.maxAmmo}</span>`;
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

  const surgeWidth = `${(adrenaline.level * 100).toFixed(1)}%`;
  if (hudCache.surgeWidth !== surgeWidth) { hudCache.surgeWidth = surgeWidth; surgeBar.style.width = surgeWidth; }
  const surgeState = adrenaline.active ? 'active' : adrenaline.ready ? 'ready' : '';
  if (hudCache.surgeState !== surgeState) {
    hudCache.surgeState = surgeState;
    surgeMeterEl.classList.toggle('ready', surgeState === 'ready');
    surgeMeterEl.classList.toggle('active', surgeState === 'active');
  }
  const comboWidth = comboCount > 1 ? `${((comboTimer / 3.5) * 100).toFixed(0)}%` : '0%';
  if (hudCache.comboWidth !== comboWidth) { hudCache.comboWidth = comboWidth; comboBar.style.width = comboWidth; }
  if (player.reloading) {
    reloadRingEl.style.setProperty('--p', String(1 - player.reloadTimer / player.reloadDuration));
    reloadRingEl.classList.toggle('locked', player.activeReloadLocked);
  }

  sfx.setMusicIntensity(adrenaline.active ? 99 : aliveZombieCount(), Boolean(boss));
}

function updateWorldHUD(dt) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const activeBars = new Set();

  for (const z of zombies) {
    if (z.dying || z.type === 'boss') continue;
    if (!(z.type === 'brute' || z.maxShield > 0 || z.hp < z.maxHp)) continue;
    activeBars.add(z);

    if (z.riseTimer > 0) continue;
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
      el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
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
    ft.el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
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

/**
 * What you point at is what you hit. If the cursor is over a body (feet to head),
 * aim at that body; otherwise aim at muzzle height, where the tracers travel.
 */
function updateAimPoint(ray) {
  let best = null;
  let bestDepth = Infinity;
  for (const z of zombies) {
    if (z.dying) continue;
    const height = 1.75 * (z.mesh.scale.y || 1) * (ZOMBIE_CONFIG[z.type].scale || 1);
    if (rayToVerticalAxisDistance(ray.origin, ray.direction, z.x, z.z, height) > z.radius * 0.95) continue;
    const depth = Math.hypot(z.x - ray.origin.x, ray.origin.y, z.z - ray.origin.z);
    if (depth < bestDepth) { bestDepth = depth; best = z; }
  }
  if (best) {
    aimPoint.set(best.x, 1.12, best.z);
    return true;
  }
  return Boolean(ray.intersectPlane(aimPlane, aimPoint));
}

function stepSimulation(dt) {
  if (gameState !== 'PLAYING') return;
  if (!player.dead) timeSurvived += dt;
  // Adrenaline: you stay at full speed while the infected wade through treacle.
  const enemyDt = dt * (adrenaline.active ? 0.7 : 1);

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
    if (comboAnnounceTimer <= 0) comboAnnounceEl.className = 'combo-announce hidden';
  }
  const multi = multiKillLabel(multiKill.step(dt));
  if (multi) announce(multi);
  if (adrenaline.step(dt)) sfx.playSurgeEnd();
  swordCombo.step(dt);
  if (bossPhaseWarnTimer > 0) {
    bossPhaseWarnTimer -= dt;
    if (bossPhaseWarnTimer <= 0) bossPhaseWarnEl.classList.add('hidden');
  }
  if (ammoFlashTimer > 0) {
    ammoFlashTimer -= dt;
    if (ammoFlashTimer <= 0) ammoText.classList.remove('perfect-flash');
  }
  playerMesh.userData.updateMuzzleFlash(dt);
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
  player.graceTimer = Math.max(0, player.graceTimer - dt);
  player.quickSlashTimer = Math.max(0, player.quickSlashTimer - dt);
  if (player.quickSlashShow > 0) {
    player.quickSlashShow -= dt;
    if (player.quickSlashShow <= 0) playerMesh.userData.equip(WEAPONS[player.weaponIdx].id);
  }
  if (player.dead) {
    player.deathTimer -= dt;
    if (player.deathTimer <= 0) { gameOver(); return; }
  }
  if (!player.dead && player.hp <= player.maxHp * 0.3) {
    heartbeatTimer -= dt;
    if (heartbeatTimer <= 0) { heartbeatTimer = 0.95; sfx.playHeartbeat(); }
  }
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
    const { x: mx, z: mz } = player.dead ? { x: 0, z: 0 } : moveAxis();
    const len = Math.hypot(mx, mz) || 1;
    const spd = player.speed * (activeWeapon.moveMult || 1) * (adrenaline.active ? 1.12 : 1);
    isMoving = mx !== 0 || mz !== 0;
    // Quick ramp up, quicker stop: weight without sluggishness.
    const grip = 1 - Math.exp(-(isMoving ? 22 : 30) * dt);
    player.runX = (player.runX || 0) + ((mx / len) * spd - (player.runX || 0)) * grip;
    player.runZ = (player.runZ || 0) + ((mz / len) * spd - (player.runZ || 0)) * grip;
    player.x += (player.runX + player.kickX) * dt;
    player.z += (player.runZ + player.kickZ) * dt;
  }
  const kickDecay = Math.exp(-13 * dt);
  player.kickX *= kickDecay;
  player.kickZ *= kickDecay;
  resolveEntityObstacles(player, 0.6, obstacles, HALF_ARENA, false);
  player.vx = (player.x - prevPx) / dt;
  player.vz = (player.z - prevPz) / dt;

  playerMoving = isMoving;

  // Aiming strictly uses the STABLE LOGICAL CAMERA (zero shake contamination!)
  raycaster.setFromCamera(mouse, cameraCtrl.logical);
  if (!player.dead && updateAimPoint(raycaster.ray)) {
    player.rotY = Math.atan2(aimPoint.x - player.x, aimPoint.z - player.z);
  }
  parryProjectiles(dt);
  stepBlasts(dt);
  stepMotes(dt);
  stepDrones(dt);
  if (gameState !== 'PLAYING') return;

  if (isMouseDown && !player.dead) {
    while (player.fireCooldown <= 0 && !player.reloading && player.swapTimer <= 0 && gameState === 'PLAYING') {
      attack();
      if (player.reloading) break;
    }
  }

  // Pending telegraphed spawns
  for (let i = pendingSpawns.length - 1; i >= 0; i--) {
    const ps = pendingSpawns[i];
    ps.timer -= enemyDt;
    const progress = 1 - Math.max(0, ps.timer / ps.maxTimer);
    ps.ringMesh.material.uniforms.uProgress.value = progress;
    if (Math.random() < 0.35) effects.particles.emit(3, ps.x + (Math.random() - .5) * scaleOf(ps), 0.1, ps.z + (Math.random() - .5) * scaleOf(ps), 0, 2.5 + Math.random() * 2, 0, ps.color, 0.2, 0.5, 0.5, 0);
    const scale = scaleOf(ps) * (0.4 + progress * 0.8);
    ps.ringMesh.scale.set(scale, scale, 1);
    if (ps.timer <= 0) {
      materializeZombie(ps.type, ps.x, ps.z);
      markers.release(ps.ringMesh);
      pendingSpawns.splice(i, 1);
    }
  }

  const alive = aliveZombieCount();
  if (zombiesToSpawn > 0) {
    spawnTimer -= enemyDt;
    const room = wavePlan.maxAlive - alive - pendingSpawns.length;
    if (spawnTimer <= 0 && room > 0) {
      // Infected break through in packs, so there is always a crowd worth shooting at.
      const pack = packSize(wave, Math.min(zombiesToSpawn, room));
      const origin = queueSpawn();
      for (let i = 1; i < pack; i++) queueSpawn(null, origin);
      zombiesToSpawn -= pack;
      spawnTimer = wavePlan.spawnInterval * (1 + (pack - 1) * 0.7);
    }
  } else if (alive === 0 && pendingSpawns.length === 0 && pendingBlasts.length === 0 && !player.dead) {
    if (!waveClearTriggered) beginWaveClear();
  }
  if (waveClearTriggered && !player.dead) {
    waveClearTimer -= dt;
    if (waveClearTimer <= 0) { showBuffSelection(); return; }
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
        segEndX, segEndZ, b.color, .055, .035);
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
          (b.vx / speed) * (b.knock / hit.target.mass),
          (b.vz / speed) * (b.knock / hit.target.mass),
          isCrit, b.weaponId, b.shotId,
          isSniper ? 20 : isShotgun ? 3 : 5,
          isSniper ? 12 : isShotgun ? 2 : 4,
          isShotgun, // aggregate shotgun damage numbers!
          isSniper || b.weaponId === 'parry'
        );
        chainLightning(hit.target, dmg, b.shotId);

        if (isShotgun) {
          pelletAgg.record(hit.target, dmg, isCrit, hit.x, 2.0, hit.z, killed);
          hitStop.request(45, performance.now(), b.shotId);
        } else if (isSniper) {
          hitStop.request(65, performance.now(), b.shotId);
          effects.spawnShockwave(hit.x, hit.z, 1.5, 0x00dfff, 0.22, 0.2);
        }

        if (player.explosiveLevel > 0 && b.weaponId !== 'drone') {
          triggerExplosion(hit.x, hit.z, 2.2 + player.explosiveLevel * 0.5, 22 * player.explosiveLevel, false, hit.target);
        }
      }
    }

    let remove = b.life <= 0 || (!b.pierce && res.hits.length > 0);
    if (res.blocked) {
      const n = res.blockNormal || { nx: 0, nz: 0 };
      effects.spawnParticles(res.blockX, 1.1, res.blockZ, b.color, b.weaponId === 'sniper' ? 14 : 5, n.nx, n.nz, 8, true);
      effects.spawnGlow(res.blockX, 1.1, res.blockZ, b.color, 0.9, 0.08);
      const barrel = res.blockObstacle?.barrel ? res.blockObstacle : null;
      if (barrel) {
        if (!b.countedHit) { b.countedHit = true; shotsHit++; }
        hurtBarrel(barrel, b.damage);
      } else if (player.explosiveLevel > 0 && b.weaponId !== 'drone' && b.bouncesLeft <= 0) {
        triggerExplosion(res.blockX, res.blockZ, 2.2 + player.explosiveLevel * 0.5, 22 * player.explosiveLevel, false);
      }
      if (!remove && !barrel && b.bouncesLeft > 0 && res.blockNormal) {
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
    showDamage(agg.target, agg.damage, agg.isCrit);
  }

  // Spitter Acid Projectiles
  for (let i = enemyBullets.length - 1; i >= 0; i--) {
    const eb = enemyBullets[i];
    const prevX = eb.x, prevZ = eb.z;
    eb.x += eb.vx * enemyDt; eb.z += eb.vz * enemyDt; eb.life -= enemyDt;
    if (Math.random() < 0.5) effects.particles.emit(2, eb.x, 1, eb.z, 0, 0, 0, 0x8cff00, 0.12, 0.3, 1, 6);
    eb.mesh.position.set(eb.x, 1.0, eb.z);

    const res = resolveSweptProjectile({
      x0: prevX, z0: prevZ, x1: eb.x, z1: eb.z,
      halfArena: HALF_ARENA, obstacles,
      targets: [{ x: player.x, z: player.z, radius: 0.72 }], pierce: false
    });

    let remove = eb.life <= 0 || res.blocked;
    if (res.hitObstacle) effects.spawnParticles(res.blockX, 1.0, res.blockZ, 0x8cff00, 4);
    if (res.hits.length > 0) {
      // A dash passes straight through and counts as a perfect dodge.
      const dodging = player.dashInvulnTimer > 0;
      damagePlayer(14, { x: prevX - eb.vx, z: prevZ - eb.vz });
      remove = !dodging;
    }
    if (remove) {
      releasePooledMesh(pools.enemyBullets, eb.mesh);
      enemyBullets.splice(i, 1);
    }
  }

  // Boss expanding shockwaves (1.0 -> 10.0u at 12 u/s, 20 dmg, once per shockwave)
  for (let i = bossShockwaves.length - 1; i >= 0; i--) {
    const sw = bossShockwaves[i];
    sw.radius += 12 * enemyDt;
    sw.mesh.scale.set(sw.radius, sw.radius, 1);
    const pDist = Math.hypot(player.x - sw.x, player.z - sw.z);
    if (!sw.hitPlayer && Math.abs(pDist - sw.radius) < 0.75) {
      sw.hitPlayer = true;
      damagePlayer(20, sw);
    }
    if (sw.radius >= 10) {
      markers.release(sw.mesh);
      bossShockwaves.splice(i, 1);
    }
  }

  stepZombies(enemyDt);
  if (gameState !== 'PLAYING') return;

  separateEntities(zombies, 3.0);
  for (const z of zombies) {
    if (!z.dying) {
      resolveEntityObstacles(z, z.radius, obstacles, HALF_ARENA);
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
    // Everything left on the floor flies in once the wave is won.
    const reach = waveClearTriggered ? 60 : 4;
    if (dist < reach && !player.dead) {
      const pull = waveClearTriggered ? 26 : (1 - dist / 4) * 14;
      p.x += (dx / dist) * pull * dt;
      p.z += (dz / dist) * pull * dt;
      p.mesh.position.set(p.x, 0.7, p.z);
    }
    p.mesh.position.y = 0.75 + Math.sin(p.life * 4) * 0.12;
    p.mesh.visible = p.life > 3 || Math.sin(p.life * 18) > -0.3;
    p.ring.position.set(p.x, 0.05, p.z);
    if (dist < 1.25 && !player.dead) {
      if (p.isHealth && player.hp >= player.maxHp) {
        score += 75;
        spawnFloatingText(player.x, 2.0, player.z, '+75 BONUS', 'info');
      } else if (p.isHealth) {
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
      effects.spawnParticles(p.x, 1, p.z, p.isHealth ? 0x39ff14 : 0xffb52e, 12, 0, 0, 6, true);
      markers.release(p.ring);
      releasePooledMesh(pools.pickups, p.mesh);
      pickups.splice(i, 1);
      continue;
    }
    if (p.life <= 0) { markers.release(p.ring); releasePooledMesh(pools.pickups, p.mesh); pickups.splice(i, 1); }
  }

  cameraCtrl.stepSimulation(player.x, player.z, dt, mouse.x, mouse.y);
  updateHUD();
}

function stepZombies(dt) {
  // Zombies AI, phases & animations
  for (let i = zombies.length - 1; i >= 0; i--) {
    const z = zombies[i];
    if (z.dying) {
      const done = stepCorpse(z, dt);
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

    if (z.riseTimer > 0) {
      z.riseTimer -= dt;
      z.rotY = Math.atan2(player.x - z.x, player.z - z.z);
      updateEnemyAnimation(z, dt, 1, false, false);
      continue;
    }
    z.flinchTimer = Math.max(0, z.flinchTimer - dt);
    z.attackCooldown = Math.max(0, z.attackCooldown - dt);
    z.staggerResist = Math.max(0, z.staggerResist - dt * 0.45);
    z.slowTimer = Math.max(0, z.slowTimer - dt);
    const speedFactor = (z.slowTimer > 0 ? 0.7 : 1.0) * (z.flinchTimer > 0 ? 0.62 : 1);

    // Boss 3-phase transitions (never invulnerable during transitions!)
    if (z.type === 'boss') {
      const frac = z.hp / z.maxHp;
      if (z.bossPhase === 1 && frac < 0.7) {
        z.bossPhase = 2;
        z.chargeCooldown = 1.2;
        for (let n = 0; n < 3; n++) queueSpawn('runner');
        feedback.emit(COMBAT_EVENTS.BOSS_PHASE_CHANGED, { phase: 2, position: { x: z.x, z: z.z } });
      } else if (z.bossPhase === 2 && frac < 0.35) {
        z.bossPhase = 3;
        z.speed *= 1.2;
        z.atkCd *= 0.85;
        for (let n = 0; n < 4; n++) queueSpawn(n % 2 ? 'exploder' : 'runner');
        if (z.bossCoreMat) z.bossCoreMat.emissiveIntensity = 4.0;
        feedback.emit(COMBAT_EVENTS.BOSS_PHASE_CHANGED, { phase: 3, position: { x: z.x, z: z.z } });
      }
      const busy = z.stunTimer > 0 || z.chargeWindup > 0 || z.chargeTime > 0;
      if (z.bossPhase >= 2 && !busy) {
        if (z.shockwaveWindup > 0) {
          z.shockwaveWindup -= dt;
          if (z.slamRing) {
            z.slamRing.visible = true;
            z.slamRing.position.set(z.x, 0.08, z.z);
            const prog = 1 - Math.max(0, z.shockwaveWindup / 0.9);
            z.slamRing.scale.set(3.5, 3.5, 1);
            z.slamRing.material.uniforms.uProgress.value = prog;
          }
          if (z.shockwaveWindup <= 0) {
            if (z.slamRing) z.slamRing.visible = false;
            const ringMesh = markers.acquire('wave', 0xff286c, z.x, z.z, 1);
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

    if (z.type === 'boss' && stepBossCharge(z, dt, dist)) {
      z.rotY = z.chargeWindup > 0 || z.chargeTime > 0 ? Math.atan2(z.chargeX, z.chargeZ) : z.rotY;
      updateEnemyAnimation(z, dt, 1.6, z.chargeTime > 0, false);
      continue;
    }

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
          resolveEntityObstacles(z, z.radius, obstacles, HALF_ARENA); // never blink into cover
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
          const steer = computeObstacleAvoidance(z.x, z.z, player.x, player.z, z.radius, obstacles);
          z.x += steer.x * z.speed * speedFactor * dt;
          z.z += steer.z * z.speed * speedFactor * dt;
          moved = true;
        }
      }
    } else if (z.type === 'exploder') {
      if (z.fuseTimer > 0) {
        z.fuseTimer -= dt;
        if (z.dangerRing) { z.dangerRing.visible = true; z.dangerRing.position.set(z.x, 0.05, z.z); }
        z.model.pulse(1.3 + Math.sin(z.fuseTimer * 40) * .33);
        if (z.dangerRing) z.dangerRing.material.uniforms.uProgress.value = 1 - Math.max(0, z.fuseTimer / 0.55);
        if (z.fuseTimer <= 0) { killZombie(z, { credit: false }); continue; }
      } else {
        const steer = computeObstacleAvoidance(z.x, z.z, player.x, player.z, z.radius, obstacles);
        z.x += steer.x * z.speed * speedFactor * dt;
        z.z += steer.z * z.speed * speedFactor * dt;
        moved = true;
        if (dist < 2.8) z.fuseTimer = 0.55;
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

    resolveEntityObstacles(z, z.radius, obstacles, HALF_ARENA);
    z.rotY = Math.atan2(dx, dz);
    updateEnemyAnimation(z, dt, speedFactor, moved, z.slamWindup > 0);

    const hitRange = z.radius + 0.65;
    if ((z.type === 'brute' || z.type === 'boss') && z.slamWindup > 0) {
      const slamRange = z.type === 'boss' ? 3.2 : 2.1;
      if (z.slamRing && z.shockwaveWindup <= 0) {
        z.slamRing.visible = true;
        z.slamRing.position.set(z.x, 0.08, z.z);
        z.slamRing.scale.set(slamRange, slamRange, 1);
        z.slamRing.material.uniforms.uProgress.value = 1 - Math.max(0, z.slamWindup / (z.type === 'boss' ? 0.6 : 0.34));
      }
      z.slamWindup -= dt;
      if (z.slamWindup <= 0) {
        if (z.slamRing && z.shockwaveWindup <= 0) z.slamRing.visible = false;
        z.model.playOnce('Attack', .38);
        effects.spawnShockwave(z.x, z.z, slamRange, 0xff286c, 0.25, 0.3);
        if (Math.hypot(player.x - z.x, player.z - z.z) < slamRange) damagePlayer(z.dmg, z);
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
        damagePlayer(z.dmg, z);
      }
    }
  }
}

/** The Warden's charge: a marked lane, a sprint, and a stun if it hits something solid. */
function stepBossCharge(z, dt, dist) {
  if (z.stunTimer > 0) {
    z.stunTimer -= dt;
    if (Math.random() < 0.3) effects.spawnParticles(z.x, 3.2, z.z, 0xffd166, 2, 0, 0, 5, true);
    return true;
  }
  if (z.chargeWindup > 0) {
    z.chargeWindup -= dt;
    if (z.laneMarker) z.laneMarker.material.uniforms.uProgress.value = 1 - Math.max(0, z.chargeWindup / 0.85);
    if (z.chargeWindup <= 0) {
      z.chargeTime = 0.8;
      z.chargeHit = false;
      markers.release(z.laneMarker);
      z.laneMarker = null;
      sfx.playCrash();
    }
    return true;
  }
  if (z.chargeTime > 0) {
    z.chargeTime -= dt;
    const wantX = z.x + z.chargeX * 17 * dt, wantZ = z.z + z.chargeZ * 17 * dt;
    z.x = wantX;
    z.z = wantZ;
    resolveEntityObstacles(z, z.radius, obstacles, HALF_ARENA);
    effects.spawnSmoke(z.x, 0.2, z.z, 1, 1.4);
    if (!z.chargeHit && Math.hypot(player.x - z.x, player.z - z.z) < z.radius + 0.9) {
      z.chargeHit = true;
      if (damagePlayer(34, z)) {
        player.kickX += z.chargeX * 22;
        player.kickZ += z.chargeZ * 22;
      }
    }
    for (const barrel of [...barrels]) {
      if (Math.hypot(barrel.x - z.x, barrel.z - z.z) < z.radius + 0.8) hurtBarrel(barrel, 999);
    }
    if (Math.hypot(z.x - wantX, z.z - wantZ) > 0.12) {
      z.chargeTime = 0;
      z.stunTimer = 2.2;
      z.model.playOnce('Stagger', 0.8);
      sfx.playCrash();
      cameraCtrl.addImpulse('explosion', z.chargeX, z.chargeZ, 1.2);
      effects.spawnShockwave(z.x, z.z, 4, 0xffb52e, 0.35, 0.5);
      effects.spawnSmoke(z.x, 0.3, z.z, 12, 1.8);
      spawnFloatingText(z.x, 4.2, z.z, 'STAGGERED  +50% DAMAGE', 'crit');
    }
    if (z.chargeTime <= 0) z.chargeCooldown = z.bossPhase === 3 ? 4.5 : 6.5;
    return true;
  }
  z.chargeCooldown -= dt;
  if (z.chargeCooldown <= 0 && dist > 5 && dist < 17 && z.shockwaveWindup <= 0 && z.slamWindup <= 0) {
    z.chargeWindup = 0.85;
    z.chargeX = (player.x - z.x) / dist;
    z.chargeZ = (player.z - z.z) / dist;
    const reach = 13.6;
    z.laneMarker = markers.acquire('lane', 0xff3953, z.x + z.chargeX * reach / 2, z.z + z.chargeZ * reach / 2, 1);
    z.laneMarker.scale.set(1.5, reach / 2, 1);
    z.laneMarker.rotation.z = Math.atan2(z.chargeX, z.chargeZ) + Math.PI;
    sfx.playEnemyAttack(0, 0);
    return true;
  }
  return false;
}

/** Bodies are thrown by the killing blow, settle, then burn away. */
function stepCorpse(z, dt) {
  const drag = Math.exp(-(z.deathY > 0 ? 1.2 : 6) * dt);
  z.x += z.deathVx * dt;
  z.z += z.deathVz * dt;
  z.deathVx *= drag;
  z.deathVz *= drag;
  z.deathVy -= 17 * dt;
  z.deathY = Math.max(0, z.deathY + z.deathVy * dt);
  if (z.deathY === 0 && z.deathVy < 0) z.deathVy = 0;
  resolveEntityObstacles(z, 0.35, obstacles, HALF_ARENA);
  const posed = updateEnemyAnimation(z, dt, 1, false, false);
  z.mesh.position.x = z.x;
  z.mesh.position.z = z.z;
  z.mesh.position.y += z.deathY;
  if (!posed) return false;
  if (z.burst) return true;
  z.corpseTimer -= dt;
  const burn = 0.7;
  if (z.corpseTimer < burn) {
    z.model.shading.uDissolve.value = Math.min(1, 1 - z.corpseTimer / burn);
    if (Math.random() < 0.4) {
      effects.particles.emit(3, z.x + (Math.random() - .5) * 1.2, 0.2, z.z + (Math.random() - .5) * 1.2, 0, 1.4 + Math.random(), 0, z.eyeColor, 0.13, 0.6, 0.5, 0);
    }
  }
  return z.corpseTimer <= 0;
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
      const rise = z.riseTimer > 0 ? z.riseTimer / z.riseTotal : 0;
      z.mesh.position.set(interpolateValue(z.prevX, z.x, alpha), -1.9 * rise * rise * ZOMBIE_CONFIG[z.type].scale, interpolateValue(z.prevZ, z.z, alpha));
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

const mood = { hurt: 0, drain: 0, surge: 0 };
let lastTime = performance.now();
let animationFrame;

function animate(now) {
  animationFrame = requestAnimationFrame(animate);
  const frameDt = Math.min((now - lastTime) / 1000, 0.1);
  lastTime = now;
  const frameMs = frameDt * 1000;

  let simMs = 0;
  let timeScale = 1;
  if (gameState === 'PLAYING') {
    const t0 = performance.now();
    timeScale = hitStop.advance(frameMs) * slowMo.advance(frameDt);
    if (timeScale > 0) {
      accumulator = advanceFixedTimestep(accumulator, frameDt * timeScale, stepSimulation, FIXED_DT);
    }
    lighting.update(frameDt);
    let moveAnim = isMouseDown ? 'Aim' : 'Idle';
    let animSpeed = 1;
    if (playerMoving) {
      const spd = Math.hypot(player.vx, player.vz);
      const speedRatio = Math.max(0.55, Math.min(1.25, spd / 9.2));
      if (spd > 0.25) {
        const fwdDot = (player.vx * Math.sin(player.rotY) + player.vz * Math.cos(player.rotY)) / spd;
        if (Math.abs(fwdDot) < 0.35 || spd < 5.6) {
          // Lateral strafe or cautious pace uses crisp heel-toe combat Walk
          moveAnim = 'Walk';
          animSpeed = (fwdDot < -0.1 ? -0.9 : 1.0) * speedRatio * 1.1;
        } else {
          // Forward sprint runs forward; backpedal reverses stride naturally (no moonwalking!)
          moveAnim = 'Run';
          animSpeed = (fwdDot < 0 ? -0.88 : 1.0) * speedRatio;
        }
      } else {
        moveAnim = 'Walk';
        animSpeed = 0.85;
      }
    }
    playerMesh.userData.actor.update(frameDt * timeScale, player.dead ? 'Death' : moveAnim, 0, animSpeed);
    recoilAnim.update(frameDt, playerMesh.userData.weaponMeshes, playerMesh.userData.weaponBasePos);
    // Effects follow slow motion, but never freeze completely during hit-stop.
    effects.update(frameDt * Math.max(0.25, timeScale));
    simMs = performance.now() - t0;

    const alpha = Math.max(0, Math.min(1, accumulator / FIXED_DT));
    applyInterpolatedTransforms(alpha);
    cameraCtrl.updatePresentation(alpha, frameDt, window.innerHeight);
    updateWorldHUD(frameDt);

    const lowHpPulse = player.hp / player.maxHp <= 0.3 && !settings.reducedFlash
      ? (0.26 + Math.sin(now * 0.008) * 0.14)
      : 0;
    const hurt = Math.max(hurtFlashTimer * 2.1, lowHpPulse);
    hurtVignette.style.opacity = String(hurt * (postFX.enabled ? 0.45 : 1));
    mood.hurt = hurt;
  } else {
    hurtVignette.style.opacity = '0';
    mood.hurt = 0;
    if (gameState === 'BUFF' || gameState === 'GAMEOVER') effects.update(frameDt * 0.5);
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

  const visualDt = gameState === 'PAUSED' ? 0 : frameDt;
  const focus = gameState === 'MENU' ? { x: 0, z: -19 } : playerMesh.position;
  lighting.animate(visualDt);
  markers.update(visualDt);
  wetFloor.update(visualDt);
  rain.update(visualDt, focus.x, focus.z);
  const settle = 1 - Math.exp(-6 * visualDt);
  const inRun = gameState === 'PLAYING' || gameState === 'BUFF' || gameState === 'PAUSED';
  const drainTarget = player.dead || gameState === 'GAMEOVER' ? 0.95 : inRun && player.hp <= player.maxHp * 0.3 ? 0.45 : 0;
  mood.drain += (drainTarget - mood.drain) * settle;
  mood.surge += ((inRun && adrenaline.active ? 1 : 0) - mood.surge) * settle;
  postFX.update(visualDt, mood);
  for (const p of [SHARED_MAT.pickupHealth, SHARED_MAT.pickupAmmo]) p.emissiveIntensity = 2 + Math.sin(now * 0.006) * 0.7;

  const r0 = performance.now();
  wetFloor.render(renderer, scene, presentationCamera);
  postFX.render();
  const submitMs = performance.now() - r0;

  if (gameState === 'PLAYING' && governor.sample(frameMs)) resizeRenderer();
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
      `Lights: ${est.lights}/${est.lightCapacity} | Audio Voices: ${sfx.getActiveVoiceCount()}/32 | Preset: ${settings.preset.toUpperCase()} @ ${Math.round(governor.scale * 100)}%`;
  }
}

/**
 * Draw one hidden frame containing every enemy and effect while the loading screen
 * is up. The browser compiles shaders on first use, and this is a far better
 * moment for that than the first explosion of a run.
 */
function warmUp() {
  menuSet.visible = false;
  scene.background = arenaBackground;
  const actors = Object.keys(ZOMBIE_CONFIG).map((type, i) => {
    const actor = acquireZombieRig(type);
    actor.root.position.set(i * 2 - 6, 0, -4);
    return [type, actor];
  });
  effects.spawnLayeredExplosion(0, -3, 3, 0, 0);
  effects.spawnSwordSlash(0, 0, 0, 3, 1);
  effects.spawnSniperBeam([{ x0: 0, z0: 0, x1: 0, z1: -8 }]);
  effects.spawnMuzzleBlast(0, 1, 0, 0, 'shotgun');
  effects.spawnShotgunCone(0, 0, 0, 0.3);
  effects.spawnBurst(2, -2, 0xff286c);
  effects.spawnShellCasing(0, 1, 0, 0);
  effects.spawnLightning(0, 0, 3, -3);
  effects.spawnDashAfterimage(1, 0, 0);
  const marker = markers.acquire('telegraph', 0xff5500, 0, 0, 2);
  const props = [
    acquirePooledMesh(pools.bullets, SHARED_GEO.bulletNormal, getBulletMat(0xffe484)),
    acquirePooledMesh(pools.pickups, SHARED_GEO.pickup, SHARED_MAT.pickupHealth)
  ];
  const barrel = barrelTemplate.clone(true);
  scene.add(barrel);
  effects.update(0.03);
  cameraCtrl.updatePresentation(1, 0, window.innerHeight);
  postFX.render(); // shadow maps first, then the mirror pass reads them
  wetFloor.render(renderer, scene, presentationCamera);
  for (const [type, actor] of actors) {
    scene.remove(actor.root);
    actor.root.visible = false;
    zombiePools.get(type).push(actor);
  }
  scene.remove(barrel);
  releasePooledMesh(pools.bullets, props[0]);
  releasePooledMesh(pools.pickups, props[1]);
  markers.release(marker);
  effects.clear();
}

applySettings();
warmUp();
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
  lighting.torch.shadow.dispose();
  wetFloor.dispose();
  postFX.dispose();
  renderer.dispose();
});
