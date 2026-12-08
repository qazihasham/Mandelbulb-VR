import GUI from 'lil-gui';
import { backdrops, music } from 'virtual:assets';
import { PALETTES } from './palettes';
import { PRESET_NAMES } from './quality';
import { DEFAULTS, assignDeep, type Settings } from './settings';

export interface GuiActions {
  changed: () => void;
  resetPosition: () => void;
  flyToSurface: () => void;
  loadMusicFile: (f: File) => void;
}

const trackName = (p: string) => p.replace(/^music\//, '').replace(/\.[^.]+$/, '');

export function buildGui(s: Settings, a: GuiActions): GUI {
  const gui = new GUI({ title: 'Fractal Worlds' });
  const on = () => a.changed();

  const nav = gui.addFolder('Navigation');
  nav.add({ reset: a.resetPosition }, 'reset').name('Reset to spawn  (R)');
  nav.add({ fly: a.flyToSurface }, 'fly').name('Auto-fly to nearest surface');

  const col = gui.addFolder('Colour');
  col.add(s.color, 'palette', Object.keys(PALETTES)).onChange(on);
  col.add(s.color, 'custom').name('custom 3-colour').onChange(on);
  col.addColor(s.color, 'base').onChange(on);
  col.addColor(s.color, 'crevice').onChange(on);
  col.addColor(s.color, 'highlight').onChange(on);
  col.add(s.color, 'colorBy', ['orbit trap', 'distance from centre', 'iteration count']).name('colour by').onChange(on);
  col.add(s.color, 'offset', 0, 1, 0.01).name('palette offset').onChange(on);
  col.addColor(s.color, 'glowColor').name('glow colour').onChange(on);
  col.add(s.color, 'glowIntensity', 0, 3, 0.01).name('glow').onChange(on);
  col.add(s.color, 'nebulosity', 0, 1, 0.01).onChange(on);
  col.add(s.color, 'exposure', 0.3, 3, 0.01).onChange(on);
  col.add(s.color, 'bloom', 0, 2, 0.01).name('bloom (desktop)').onChange(on);

  const anim = gui.addFolder('Animation');
  anim.add(s.anim, 'fadeNearSurface').name('slow near surface').onChange(on);
  const animRow = (key: 'flow' | 'morph' | 'juliaDrift' | 'rotate' | 'colorCycle', label: string, max: number) => {
    anim.add(s.anim[key], 'on').name(label).onChange(on);
    anim.add(s.anim[key], 'speed', 0, max, 0.001).name(`  speed`).onChange(on);
  };
  animRow('flow', 'inward flow', 1);
  animRow('morph', 'power morph', 0.3);
  anim.add(s.anim.morph, 'min', 2, 16, 0.1).name('  power min').onChange(on);
  anim.add(s.anim.morph, 'max', 2, 16, 0.1).name('  power max').onChange(on);
  animRow('juliaDrift', 'julia drift', 0.5);
  animRow('rotate', 'rotation', 0.3);
  animRow('colorCycle', 'colour cycle', 0.5);

  const frac = gui.addFolder('Fractal');
  frac.add(s.fractal, 'power', 2, 16, 0.1).onChange(on);
  frac.add(s.fractal, 'julia').name('julia mode').onChange(on);
  frac.add(s.fractal.juliaC, 'x', -1.5, 1.5, 0.001).name('julia c.x').onChange(on);
  frac.add(s.fractal.juliaC, 'y', -1.5, 1.5, 0.001).name('julia c.y').onChange(on);
  frac.add(s.fractal.juliaC, 'z', -1.5, 1.5, 0.001).name('julia c.z').onChange(on);
  frac.close();

  const bg = gui.addFolder('Backdrop');
  bg.add(s.backdrop, 'source', ['procedural', ...backdrops]).onChange(on);
  bg.add(s.backdrop, 'intensity', 0, 3, 0.01).onChange(on);
  bg.add(s.backdrop, 'stars', 0, 3, 0.01).onChange(on);
  bg.close();

  const au = gui.addFolder('Audio');
  au.add(s.audio, 'muted').onChange(on);
  const tracks: Record<string, string> = { '(none)': '' };
  for (const m of music) tracks[trackName(m)] = m;
  au.add(s.audio, 'track', tracks).onChange(on);
  au.add(s.audio, 'music', 0, 1, 0.01).onChange(on);
  au.add(s.audio, 'drone', 0, 1, 0.01).onChange(on);
  au.add(s.audio, 'thrusters', 0, 1, 0.01).onChange(on);
  const picker = document.createElement('input');
  picker.type = 'file';
  picker.accept = 'audio/*';
  picker.onchange = () => picker.files?.[0] && a.loadMusicFile(picker.files[0]);
  au.add({ load: () => picker.click() }, 'load').name('Load your own file…');
  au.close();

  const q = gui.addFolder('Quality');
  q.add(s.quality, 'preset', PRESET_NAMES).onChange(on);
  q.add(s.quality, 'adaptive').onChange(on);
  q.add(s.quality, 'frameRate', [72, 90, 120]).name('VR frame rate').onChange(on);
  q.close();

  const cf = gui.addFolder('Comfort');
  cf.add(s.comfort, 'turnMode', ['smooth', 'snap']).name('turn').onChange(on);
  cf.add(s.comfort, 'turnSpeed', 20, 180, 1).name('turn speed °/s').onChange(on);
  cf.add(s.comfort, 'snapAngle', 15, 90, 1).name('snap angle °').onChange(on);
  cf.add(s.comfort, 'vignette', 0, 1, 0.01).onChange(on);
  cf.add(s.comfort, 'haptics').onChange(on);
  cf.add(s.comfort, 'fov', 40, 100, 1).name('desktop field of view °').onChange(on);
  cf.close();

  gui
    .add(
      {
        reset: () => {
          assignDeep(s as unknown as Record<string, unknown>, structuredClone(DEFAULTS) as unknown as Record<string, unknown>);
          gui.controllersRecursive().forEach((c) => c.updateDisplay());
          on();
        },
      },
      'reset',
    )
    .name('Reset settings to defaults');

  return gui;
}
