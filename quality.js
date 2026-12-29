export const QUALITY_PRESETS = {
  low: {
    id: 'low',
    label: 'LOW',
    pixelRatioCap: 1.0,
    shadowResolution: 1024,
    bloom: false,
    bloomScale: 0.5,
    ambientOcclusion: false,
    particleCapacity: 512,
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
    particleCapacity: 1024,
    explosionLights: 2,
    groundDecals: 48,
    envPointLights: 4,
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
    particleCapacity: 2048,
    explosionLights: 4,
    groundDecals: 96,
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
