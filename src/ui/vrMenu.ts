import { backdrops, music } from 'virtual:assets';
import { PALETTES } from '../palettes';
import { PRESET_NAMES } from '../quality';
import type { ColorBy, QualityPreset, Settings, TurnMode } from '../settings';
import type { PanelButton, Tab, Widget } from './VrPanel';

export interface MenuActions {
  levels: () => { id: string; name: string }[];
  selectLevel: (id: string) => void;
  resetPosition: () => void;
  flyToSurface: () => void;
  close: () => void;
  exitVR: () => void;
}

const GLOW_COLOURS: Record<string, string> = {
  Violet: '#8a6cff',
  Indigo: '#4b5cff',
  Cyan: '#3fd6ff',
  Teal: '#2fe0b0',
  Magenta: '#ff4fd8',
  Rose: '#ff7a9a',
  Gold: '#ffb347',
  White: '#ffffff',
};

const fileName = (p: string) => p.replace(/^[^/]+\//, '').replace(/\.[^.]+$/, '');
const pct = (v: number) => `${Math.round(v * 100)}%`;

export function buildVrMenu(s: Settings, a: MenuActions): { tabs: Tab[]; buttons: PanelButton[] } {
  type AnimKey = 'flow' | 'morph' | 'juliaDrift' | 'rotate' | 'colorCycle';
  const anim = (key: AnimKey, label: string, max: number): Widget => ({
    kind: 'toggleSlider',
    label,
    on: () => s.anim[key].on,
    setOn: (v) => (s.anim[key].on = v),
    min: 0,
    max,
    step: 0.001,
    get: () => s.anim[key].speed,
    set: (v) => (s.anim[key].speed = v),
    fmt: (v) => (v / max).toFixed(2),
  });

  const tabs: Tab[] = [
    {
      name: 'Levels',
      items: [
        {
          kind: 'choice',
          label: 'World',
          options: () => a.levels().map((l) => l.id),
          get: () => s.level,
          set: (v) => a.selectLevel(v),
          fmt: (id) => a.levels().find((l) => l.id === id)?.name ?? id,
        },
        { kind: 'slider', label: 'Power', min: 2, max: 16, step: 0.1, get: () => s.fractal.power, set: (v) => (s.fractal.power = v) },
        { kind: 'toggle', label: 'Julia mode', get: () => s.fractal.julia, set: (v) => (s.fractal.julia = v) },
        {
          kind: 'choice',
          label: 'Backdrop',
          options: () => ['procedural', ...backdrops],
          get: () => s.backdrop.source,
          set: (v) => (s.backdrop.source = v),
          fmt: (v) => (v === 'procedural' ? 'Procedural nebula' : fileName(v)),
        },
        { kind: 'slider', label: 'Backdrop brightness', min: 0, max: 3, step: 0.01, get: () => s.backdrop.intensity, set: (v) => (s.backdrop.intensity = v) },
        { kind: 'slider', label: 'Stars', min: 0, max: 3, step: 0.01, get: () => s.backdrop.stars, set: (v) => (s.backdrop.stars = v) },
        { kind: 'note', label: 'Power morph overrides Power while it is on (Animation tab).' },
      ],
    },
    {
      name: 'Colour',
      items: [
        {
          kind: 'choice',
          label: 'Palette',
          options: () => [...Object.keys(PALETTES), 'Custom'],
          get: () => (s.color.custom ? 'Custom' : s.color.palette),
          set: (v) => {
            s.color.custom = v === 'Custom';
            if (v !== 'Custom') s.color.palette = v;
          },
        },
        {
          kind: 'choice',
          label: 'Colour by',
          options: () => ['orbit trap', 'distance from centre', 'iteration count'],
          get: () => s.color.colorBy,
          set: (v) => (s.color.colorBy = v as ColorBy),
        },
        { kind: 'slider', label: 'Palette offset', min: 0, max: 1, step: 0.01, get: () => s.color.offset, set: (v) => (s.color.offset = v) },
        {
          kind: 'choice',
          label: 'Glow colour',
          options: () => Object.keys(GLOW_COLOURS),
          get: () => Object.keys(GLOW_COLOURS).find((k) => GLOW_COLOURS[k] === s.color.glowColor) ?? 'Violet',
          set: (v) => (s.color.glowColor = GLOW_COLOURS[v]),
          fmt: (v) => (GLOW_COLOURS[v] === s.color.glowColor ? v : `${v} (custom set on desktop)`),
        },
        { kind: 'slider', label: 'Glow', min: 0, max: 3, step: 0.01, get: () => s.color.glowIntensity, set: (v) => (s.color.glowIntensity = v) },
        { kind: 'slider', label: 'Nebulosity', min: 0, max: 1, step: 0.01, get: () => s.color.nebulosity, set: (v) => (s.color.nebulosity = v) },
        { kind: 'slider', label: 'Exposure', min: 0.3, max: 3, step: 0.01, get: () => s.color.exposure, set: (v) => (s.color.exposure = v) },
        { kind: 'note', label: 'Custom 3-colour values are edited in the desktop panel.' },
      ],
    },
    {
      name: 'Animation',
      items: [
        { kind: 'toggle', label: 'Slow near surface', get: () => s.anim.fadeNearSurface, set: (v) => (s.anim.fadeNearSurface = v) },
        anim('flow', 'Inward flow', 1),
        anim('morph', 'Power morph', 0.3),
        { kind: 'slider', label: '  morph min', min: 2, max: 16, step: 0.1, get: () => s.anim.morph.min, set: (v) => (s.anim.morph.min = v) },
        { kind: 'slider', label: '  morph max', min: 2, max: 16, step: 0.1, get: () => s.anim.morph.max, set: (v) => (s.anim.morph.max = v) },
        anim('juliaDrift', 'Julia drift', 0.5),
        anim('rotate', 'Rotation', 0.3),
        anim('colorCycle', 'Colour cycle', 0.5),
      ],
    },
    {
      name: 'Audio',
      items: [
        { kind: 'toggle', label: 'Mute', get: () => s.audio.muted, set: (v) => (s.audio.muted = v) },
        {
          kind: 'choice',
          label: 'Track',
          options: () => ['', ...music],
          get: () => s.audio.track,
          set: (v) => (s.audio.track = v),
          fmt: (v) => (v ? fileName(v) : '(none)'),
        },
        { kind: 'slider', label: 'Music', min: 0, max: 1, step: 0.01, get: () => s.audio.music, set: (v) => (s.audio.music = v), fmt: pct },
        { kind: 'slider', label: 'Drone', min: 0, max: 1, step: 0.01, get: () => s.audio.drone, set: (v) => (s.audio.drone = v), fmt: pct },
        { kind: 'slider', label: 'Thrusters', min: 0, max: 1, step: 0.01, get: () => s.audio.thrusters, set: (v) => (s.audio.thrusters = v), fmt: pct },
      ],
    },
    {
      name: 'Quality',
      items: [
        {
          kind: 'choice',
          label: 'Preset',
          options: () => PRESET_NAMES,
          get: () => s.quality.preset,
          set: (v) => (s.quality.preset = v as QualityPreset),
        },
        { kind: 'toggle', label: 'Adaptive', get: () => s.quality.adaptive, set: (v) => (s.quality.adaptive = v) },
        {
          kind: 'choice',
          label: 'Frame rate',
          options: () => ['72', '90', '120'],
          get: () => String(s.quality.frameRate),
          set: (v) => (s.quality.frameRate = Number(v) as 72 | 90 | 120),
          fmt: (v) => `${v} Hz`,
        },
        { kind: 'note', label: "A preset's resolution applies from the next VR session." },
      ],
    },
    {
      name: 'Comfort',
      items: [
        {
          kind: 'choice',
          label: 'Turning',
          options: () => ['smooth', 'snap'],
          get: () => s.comfort.turnMode,
          set: (v) => (s.comfort.turnMode = v as TurnMode),
        },
        { kind: 'slider', label: 'Turn speed', min: 20, max: 180, step: 1, get: () => s.comfort.turnSpeed, set: (v) => (s.comfort.turnSpeed = v), fmt: (v) => `${v.toFixed(0)}°/s` },
        { kind: 'slider', label: 'Snap angle', min: 15, max: 90, step: 1, get: () => s.comfort.snapAngle, set: (v) => (s.comfort.snapAngle = v), fmt: (v) => `${v.toFixed(0)}°` },
        { kind: 'slider', label: 'Vignette', min: 0, max: 1, step: 0.01, get: () => s.comfort.vignette, set: (v) => (s.comfort.vignette = v), fmt: pct },
        { kind: 'toggle', label: 'Haptics', get: () => s.comfort.haptics, set: (v) => (s.comfort.haptics = v) },
      ],
    },
  ];

  const buttons: PanelButton[] = [
    { label: 'Reset to spawn', action: a.resetPosition },
    { label: 'Fly to surface', action: a.flyToSurface },
    { label: 'Close', action: a.close },
    { label: 'Exit VR', action: a.exitVR },
  ];

  return { tabs, buttons };
}
