export const QUALITY_PRESETS = {
  low: {
    id: 'low',
    label: 'LOW',
    pixelRatioCap: 1.0,
    shadowResolution: 1024,
    bloom: false,
    bloomScale: 0.5,
    ambientOcclusion: false,
    msaaSamples: 0,
    mirrorScale: 0,
    torchShadow: false,
    rain: 0.3,
    particleCapacity: 1024,
    explosionLights: 1,
    groundDecals: 24,
    envPointLights: 4,
    colorGrading: false
  },
  medium: {
    id: 'medium',
    label: 'MEDIUM',
    pixelRatioCap: 1.5,
    shadowResolution: 2048,
    bloom: true,
    bloomScale: 0.5,
    ambientOcclusion: false,
    msaaSamples: 4,
    mirrorScale: 0.35,
    torchShadow: true,
    rain: 0.7,
    particleCapacity: 3072,
    explosionLights: 2,
    groundDecals: 90,
    envPointLights: 8,
    colorGrading: true
  },
  high: {
    id: 'high',
    label: 'HIGH',
    pixelRatioCap: 2.0,
    shadowResolution: 2048,
    bloom: true,
    bloomScale: 0.5,
    ambientOcclusion: true,
    msaaSamples: 4,
    mirrorScale: 0.5,
    torchShadow: true,
    rain: 1,
    particleCapacity: 6144,
    explosionLights: 4,
    groundDecals: 200,
    envPointLights: 8,
    colorGrading: true
  }
};

export const SETTINGS_STORAGE_KEY = 'neon_quarantine_settings_v4';

export function getDefaultSettings() {
  return {
    preset: 'medium',
    cameraShake: true,
    hitStop: true,
    damageNumbers: true,
    bloom: true,
    reducedFlash: false,
    musicVolume: 0.4,
    sfxVolume: 0.8
  };
}

export function loadSettings(storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  const defaults = getDefaultSettings();
  if (!storage) return defaults;
  try {
    const raw = storage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const preset = Object.hasOwn(QUALITY_PRESETS, parsed.preset) ? parsed.preset : defaults.preset;
    return {
      preset,
      cameraShake: parsed.cameraShake !== undefined ? Boolean(parsed.cameraShake) : defaults.cameraShake,
      hitStop: parsed.hitStop !== undefined ? Boolean(parsed.hitStop) : defaults.hitStop,
      damageNumbers: parsed.damageNumbers !== undefined ? Boolean(parsed.damageNumbers) : defaults.damageNumbers,
      bloom: parsed.bloom !== undefined ? Boolean(parsed.bloom) : defaults.bloom,
      reducedFlash: Boolean(parsed.reducedFlash),
      musicVolume: typeof parsed.musicVolume === 'number' ? Math.max(0, Math.min(1, parsed.musicVolume)) : defaults.musicVolume,
      sfxVolume: typeof parsed.sfxVolume === 'number' ? Math.max(0, Math.min(1, parsed.sfxVolume)) : defaults.sfxVolume
    };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings, storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  if (!storage) return false;
  try {
    storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

export function getPresetConfig(settings) {
  const base = Object.hasOwn(QUALITY_PRESETS, settings?.preset) ? QUALITY_PRESETS[settings.preset] : QUALITY_PRESETS.medium;
  return {
    ...base,
    bloom: Boolean(base.bloom && (settings?.bloom ?? true))
  };
}

/**
 * Keeps the frame rate up by lowering render resolution when the GPU falls
 * behind. A step that does not actually help is undone, because then the
 * bottleneck is elsewhere (or the display itself runs slower than 60 Hz).
 */
export class ResolutionGovernor {
  constructor({ slowMs = 20.5, windowFrames = 90, minScale = 0.6, step = 0.85 } = {}) {
    Object.assign(this, { slowMs, windowFrames, minScale, step });
    this.reset();
  }

  reset() {
    this.scale = 1;
    this.sum = 0;
    this.frames = 0;
    this.baseline = null;
    this.settled = false;
  }

  /** Feed one frame time in ms. Returns true when `scale` changed. */
  sample(frameMs) {
    if (this.settled || frameMs > 90) return false; // ignore tab switches and loading stalls
    this.sum += frameMs;
    if (++this.frames < this.windowFrames) return false;
    const average = this.sum / this.frames;
    this.sum = 0;
    this.frames = 0;
    if (this.baseline !== null && average > this.baseline * 0.94) {
      this.scale = Math.min(1, this.scale / this.step);
      this.settled = true;
      return true;
    }
    this.baseline = null;
    if (average <= this.slowMs) return false;
    if (this.scale * this.step < this.minScale) {
      this.settled = true;
      return false;
    }
    this.baseline = average;
    this.scale *= this.step;
    return true;
  }
}
