export type ColorBy = 'orbit trap' | 'distance from centre' | 'iteration count';
export type TurnMode = 'smooth' | 'snap';
export type QualityPreset = 'Low' | 'Medium' | 'High' | 'Ultra' | 'PC VR';

export const STANDALONE_HEADSET = /OculusBrowser|Quest|Pico|Wolvic/i.test(navigator.userAgent);

export interface AnimSetting {
  on: boolean;
  speed: number;
}

export interface Settings {
  level: string;
  fractal: {
    power: number;
    julia: boolean;
    juliaC: { x: number; y: number; z: number };
  };
  color: {
    palette: string;
    custom: boolean;
    base: string;
    crevice: string;
    highlight: string;
    glowColor: string;
    glowIntensity: number;
    nebulosity: number;
    colorBy: ColorBy;
    offset: number;
    exposure: number;
    bloom: number;
  };
  anim: {
    fadeNearSurface: boolean;
    flow: AnimSetting;
    morph: AnimSetting & { min: number; max: number };
    juliaDrift: AnimSetting;
    rotate: AnimSetting;
    colorCycle: AnimSetting;
  };
  backdrop: {
    source: string;
    intensity: number;
    stars: number;
  };
  audio: {
    muted: boolean;
    music: number;
    drone: number;
    thrusters: number;
    track: string;
  };
  quality: {
    preset: QualityPreset;
    adaptive: boolean;
    frameRate: 72 | 90 | 120;
  };
  comfort: {
    turnMode: TurnMode;
    turnSpeed: number;
    snapAngle: number;
    vignette: number;
    haptics: boolean;
    fov: number;
  };
}

export const DEFAULTS: Settings = {
  level: 'mandelbulb',
  fractal: { power: 8, julia: false, juliaC: { x: 0.35, y: -0.45, z: 0.25 } },
  color: {
    palette: 'Nebula',
    custom: false,
    base: '#2a1650',
    crevice: '#0b5c7a',
    highlight: '#ffb3f0',
    glowColor: '#8a6cff',
    glowIntensity: 1.0,
    nebulosity: 0.35,
    colorBy: 'orbit trap',
    offset: 0,
    exposure: 1.0,
    bloom: 0.35,
  },
  anim: {
    fadeNearSurface: true,
    flow: { on: true, speed: 0.35 },
    morph: { on: false, speed: 0.05, min: 4, max: 10 },
    juliaDrift: { on: false, speed: 0.1 },
    rotate: { on: false, speed: 0.02 },
    colorCycle: { on: false, speed: 0.05 },
  },
  backdrop: { source: 'backdrops/NightSkyHDRI014_4K.exr', intensity: 0.45, stars: 0.35 },
  audio: { muted: false, music: 0.6, drone: 0.25, thrusters: 0.5, track: '' },
  quality: { preset: STANDALONE_HEADSET ? 'High' : 'PC VR', adaptive: true, frameRate: STANDALONE_HEADSET ? 90 : 72 },
  comfort: { turnMode: 'smooth', turnSpeed: 90, snapAngle: 30, vignette: 0.6, haptics: true, fov: 60 },
};

const KEY = 'mandelbulb-vr:settings:v2';

type Plain = Record<string, unknown>;
const isObj = (v: unknown): v is Plain => typeof v === 'object' && v !== null && !Array.isArray(v);

function merge<T>(base: T, src: unknown): T {
  if (!isObj(base) || !isObj(src)) return structuredClone(base);
  const out: Plain = structuredClone(base) as Plain;
  for (const k of Object.keys(out)) {
    const b = out[k];
    const s = src[k];
    if (isObj(b)) out[k] = merge(b, s);
    else if (s !== undefined && typeof s === typeof b) out[k] = s;
  }
  return out as T;
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return merge(DEFAULTS, JSON.parse(raw));
  } catch {
  }
  return structuredClone(DEFAULTS);
}

let saveTimer = 0;
export function saveSettings(s: Settings): void {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch {
    }
  }, 250);
}

export function assignDeep(dst: Plain, src: Plain): void {
  for (const k of Object.keys(src)) {
    if (isObj(src[k]) && isObj(dst[k])) assignDeep(dst[k] as Plain, src[k] as Plain);
    else dst[k] = src[k];
  }
}
