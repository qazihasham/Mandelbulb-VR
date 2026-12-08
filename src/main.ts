import { Quaternion, Vector3 } from 'three';
import { XRControllerModelFactory } from 'three/examples/jsm/webxr/XRControllerModelFactory.js';
import { music } from 'virtual:assets';
import { AudioEngine } from './audio';
import { Flight, MIN_LOCAL_PER_METRE } from './flight';
import { buildGui } from './gui';
import { Hud } from './hud';
import { InputManager } from './input';
import type { Level } from './levels/level';
import { MandelbulbLevel } from './levels/mandelbulb';
import { PRESETS, QualityManager } from './quality';
import { FractalRenderer } from './render/FractalRenderer';
import { STANDALONE_HEADSET, loadSettings, saveSettings } from './settings';
import { buildVrMenu } from './ui/vrMenu';
import { VrPanel } from './ui/VrPanel';
import './style.css';

const settings = loadSettings();
if (!settings.audio.track && music.length) {
  settings.audio.track = music.find((m) => /canon/i.test(m)) ?? music[0];
}

const mandelbulb = new MandelbulbLevel();
const LEVELS: Record<string, Level> = { mandelbulb };
let level: Level = LEVELS[settings.level] ?? mandelbulb;

const view = new FractalRenderer(document.getElementById('app')!, { classicXrLayer: !STANDALONE_HEADSET });
view.setLevel(level);
view.applySettings(settings);

const flight = new Flight(level);
const input = new InputManager(view.renderer);
const quality = new QualityManager();
const audio = new AudioEngine();
const hud = new Hud();

let autopilot = false;
let pitch = 0;
let flying = false;
let colorClock = 0;
let animLimit = 1;
let vignette = 0;
let foveation = 1;

const onSettingsChanged = () => {
  saveSettings(settings);
  view.applySettings(settings);
  audio.apply(settings);
  panel.markDirty();
  applyFrameRate();
};

const gui = buildGui(settings, {
  changed: onSettingsChanged,
  resetPosition: () => resetPosition(),
  flyToSurface: () => (autopilot = true),
  loadMusicFile: (f) => {
    audio.start(settings);
    audio.playFile(f);
  },
});
gui.hide();

function resetPosition(): void {
  flight.reset();
  pitch = 0;
  autopilot = false;
}

const vrMenu = buildVrMenu(settings, {
  levels: () => Object.values(LEVELS).map((l) => ({ id: l.id, name: l.name })),
  selectLevel: (id) => {
    const l = LEVELS[id];
    if (!l) return;
    settings.level = id;
    selectLevel(l);
  },
  resetPosition: () => resetPosition(),
  flyToSurface: () => (autopilot = true),
  close: () => panel.close(),
  exitVR: () => exitVR(),
});
const panel: VrPanel = new VrPanel(view.renderer, view.rig, vrMenu.tabs, vrMenu.buttons);
panel.onChange = () => {
  gui.controllersRecursive().forEach((c) => c.updateDisplay());
  onSettingsChanged();
};

let guiVisible = true;
input.onReset = resetPosition;
input.onMenu = () => {
  if (view.renderer.xr.isPresenting) panel.toggle(view.camera);
  else if (flying) {
    guiVisible = !guiVisible;
    if (guiVisible) gui.show();
    else gui.hide();
  }
};

function applyFrameRate(): void {
  const s = view.renderer.xr.getSession() as
    | (XRSession & { supportedFrameRates?: Float32Array; updateTargetFrameRate?: (r: number) => Promise<void>; frameRate?: number })
    | null;
  if (!s?.updateTargetFrameRate) return;
  const rates = s.supportedFrameRates ? Array.from(s.supportedFrameRates) : [];
  const want = rates.includes(settings.quality.frameRate) ? settings.quality.frameRate : rates.find((r) => r >= 72);
  if (want && s.frameRate !== want) s.updateTargetFrameRate(want).catch(() => {});
}

const startEl = document.getElementById('start')!;
const levelsEl = document.getElementById('levels')!;
for (const l of Object.values(LEVELS)) {
  const card = document.createElement('button');
  card.className = 'level-card' + (l === level ? ' selected' : '');
  card.innerHTML = `<h3>${l.name}</h3><p>${l.description}</p>`;
  card.dataset.level = l.id;
  card.onclick = () => {
    settings.level = l.id;
    selectLevel(l);
  };
  levelsEl.appendChild(card);
}

function selectLevel(l: Level): void {
  if (l === level) return;
  level = l;
  view.setLevel(l);
  view.applySettings(settings);
  flight.setLevel(l);
  saveSettings(settings);
  levelsEl.querySelectorAll<HTMLElement>('.level-card').forEach((c) => c.classList.toggle('selected', c.dataset.level === l.id));
}

function enterFlight(desktop: boolean): void {
  flying = true;
  startEl.classList.add('hidden');
  audio.start(settings);
  hud.show(desktop);
  document.getElementById('crosshair')!.classList.toggle('hidden', !desktop);
  guiVisible = desktop;
  if (desktop) gui.show();
  else gui.hide();
}

document.getElementById('fly-desktop')!.onclick = () => {
  enterFlight(true);
  view.renderer.domElement.requestPointerLock();
};
view.renderer.domElement.addEventListener('click', () => {
  if (flying && !view.renderer.xr.isPresenting) view.renderer.domElement.requestPointerLock();
});

const vrBtn = document.getElementById('enter-vr') as HTMLButtonElement;
if (navigator.xr) {
  navigator.xr.isSessionSupported('immersive-vr').then((ok) => {
    vrBtn.disabled = !ok;
    vrBtn.textContent = ok ? 'Enter VR' : 'VR not available';
  });
} else {
  vrBtn.textContent = window.isSecureContext ? 'VR not available' : 'VR needs HTTPS';
}

const errEl = document.createElement('pre');
errEl.style.cssText =
  'position:fixed;left:8px;right:8px;bottom:8px;z-index:99;margin:0;padding:10px;background:#300;color:#fbb;font:13px monospace;white-space:pre-wrap;display:none';
document.body.appendChild(errEl);
function showError(e: unknown): void {
  const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  console.error(e);
  const lines = errEl.textContent ? errEl.textContent.split(String.fromCharCode(10)) : [];
  if (lines.includes(msg)) return;
  errEl.textContent = [...lines, msg].join(String.fromCharCode(10));
  errEl.style.display = 'block';
}
window.addEventListener('error', (e) => showError(e.error ?? e.message));
window.addEventListener('unhandledrejection', (e) => showError(e.reason));

let vrPending = false;
vrBtn.onclick = () => {
  if (vrPending) return;
  vrPending = true;
  vrBtn.textContent = 'Waiting for headset… (answer any prompt on this screen, then put it on)';
  enterVR()
    .catch((e) => showError(e))
    .finally(() => {
      vrPending = false;
      vrBtn.textContent = 'Enter VR';
    });
};

const exitBtn = document.getElementById('exit-vr') as HTMLButtonElement;
function exitVR(): void {
  view.renderer.xr.getSession()?.end().catch(() => {});
}
exitBtn.onclick = exitVR;
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && view.renderer.xr.isPresenting) exitVR();
});

async function enterVR(): Promise<void> {
  const preset = PRESETS[settings.quality.preset];
  view.renderer.xr.setFramebufferScaleFactor(preset.xrScale);
  view.renderer.xr.setFoveation(preset.foveation);
  foveation = preset.foveation;
  const session = await navigator.xr!.requestSession('immersive-vr', {
    optionalFeatures: ['local-floor', 'high-fixed-foveation-level'],
  });
  await view.renderer.xr.setSession(session);
  enterFlight(false);
  quality.reset();
  pitch = 0;
  view.camera.rotation.set(0, 0, 0);
  applyFrameRate();
  exitBtn.classList.remove('hidden');
  session.addEventListener('end', () => {
    exitBtn.classList.add('hidden');
    flying = false;
    panel.close();
    startEl.classList.remove('hidden');
    gui.hide();
    hud.show(false);
  });
}

const modelFactory = new XRControllerModelFactory();
for (let i = 0; i < 2; i++) {
  const grip = view.renderer.xr.getControllerGrip(i);
  grip.add(modelFactory.createControllerModel(grip));
  view.rig.add(grip);
  grip.addEventListener('connected', (e) => {
    if (e.data.handedness === 'left') hud.attachTo(grip);
  });
}

const headQuat = new Quaternion();
const tmp = new Vector3();
let last = performance.now();

view.renderer.setAnimationLoop((now) => {
  const dtMs = Math.min(100, now - last || 16.7);
  last = now;
  const dt = dtMs / 1000;
  const xr = view.renderer.xr.isPresenting;

  const preset = PRESETS[settings.quality.preset];
  const targetHz = xr ? settings.quality.frameRate : 60;
  quality.tick(dtMs, 1000 / targetHz, settings.quality.adaptive, view.gpuMs);
  const q = quality.current(preset, xr);
  if (!xr) view.setDesktopScale(q.desktopScale);
  else view.setXrResScale(q.xrRes);
  if (xr && Math.abs(q.foveation - foveation) > 0.04) {
    foveation = q.foveation;
    view.renderer.xr.setFoveation(foveation);
  }

  if (xr || panel.visible) panel.update();
  input.uiCapture = panel.capturing;

  if (!xr) {
    flight.yaw -= input.lookDX * 0.0022;
    pitch = Math.max(-1.5, Math.min(1.5, pitch - input.lookDY * 0.0022));
    view.camera.rotation.set(pitch, 0, 0, 'YXZ');
  }
  input.lookDX = input.lookDY = 0;

  const inp = flying ? input.poll(dt, settings.comfort.haptics, flight.thrustAmount) : input.state;
  if (autopilot && (inp.thrust.lengthSq() > 0.01 || inp.brake > 0.1)) autopilot = false;
  if (autopilot) {
    const n = flight.normal(flight.pos, Math.max(flight.dSmooth * 0.01, 1e-7));
    flight.vel.copy(tmp.copy(n).multiplyScalar(-flight.maxSpeed(0) * 0.9));
    if (flight.dSmooth < flight.localPerMetre * 4) {
      autopilot = false;
      flight.vel.set(0, 0, 0);
    }
  }
  view.rig.rotation.set(0, flight.yaw, 0);
  view.camera.getWorldQuaternion(headQuat);
  view.camera.getWorldPosition(flight.eye);
  flight.minLocalPerMetre = xr ? MIN_LOCAL_PER_METRE.xr : MIN_LOCAL_PER_METRE.desktop;
  if (flying) flight.update(dt, inp, headQuat, settings);

  const ld = Math.log(Math.max(flight.dSmooth, 1e-9));
  const fade = 0.06 + 0.94 * Math.min(1, Math.max(0, (ld - Math.log(0.0005)) / (Math.log(0.3) - Math.log(0.0005))));
  const distFade = settings.anim.fadeNearSurface ? fade : 1;
  if (level instanceof MandelbulbLevel) level.iterations = q.iterations;
  const animK = distFade * animLimit;
  flight.probe(tmp);
  const dBefore = flight.distance(tmp);
  level.update(settings, dt, animK);
  const dAfter = flight.distance(tmp);
  const wallRate = Math.max(0, dBefore - dAfter) / dt / Math.max(animK, 1e-6);
  const allowed = Math.max(dBefore * 0.15, flight.localPerMetre * 0.2);
  const want = wallRate > 0 ? Math.min(1, allowed / wallRate) : 1;
  animLimit += (want - animLimit) * (1 - Math.exp((want < animLimit ? -20 : -1.5) * dt));
  if (settings.anim.colorCycle.on) colorClock += settings.anim.colorCycle.speed * distFade * dt;

  const vTarget = xr ? settings.comfort.vignette * Math.min(1, flight.thrustAmount * (1 + inp.boost)) * 0.6 : 0;
  vignette += (vTarget - vignette) * (1 - Math.exp(-6 * dt));
  audio.thrust(flight.thrustAmount, inp.boost, settings.audio.thrusters);

  level.setReference(flight.pos.x, flight.pos.y, flight.pos.z);
  view.update(
    {
      player: flight.pos,
      localPerMetre: flight.localPerMetre,
      playerDE: flight.dSmooth,
      steps: q.steps,
      iterations: q.iterations,
      detail: q.detail,
      shadows: q.shadows,
      aoSamples: q.aoSamples,
      vignette,
      warn: flight.warn,
      nearFade: smoothstep(0, 0.2, flight.distance(flight.probe(tmp)) / flight.localPerMetre),
      colorShift: colorClock,
      time: now / 1000,
    },
    level,
    settings.color.offset,
  );
  view.render();

  hud.update(
    dt,
    {
      speed: flight.perceivedSpeed(),
      distance: Math.max(0, flight.distance(flight.probe(tmp))) / flight.localPerMetre,
      zoom: flight.zoom(),
      fps: 1000 / Math.max(1, quality.frameMs),
      quality: quality.q,
      gpuMs: view.gpuMs,
    },
    xr,
  );
});

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

if (import.meta.env.DEV) Object.assign(window, { __app: { flight, settings, onSettingsChanged, panel, view, quality, enterFlight, get level() { return level; } } });
