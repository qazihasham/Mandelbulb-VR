# Mandelbulb VR

**Fly a jetpack into a living, glowing fractal — in VR or in your browser.**

A WebXR fractal explorer for Meta Quest 3, PC VR (Quest Link / Air Link) and desktop. The first world is a kilometre-wide animated Mandelbulb that glows like a nebula in deep space. You can fly right up to it and dive into its crevices at up to 250× zoom.

![Flying through a canyon in the Mandelbulb's surface](docs/images/hero.jpg)

<p align="center">
  <img src="docs/images/bulb.jpg" width="49%" alt="The Mandelbulb from a distance, molten gold palette">
  <img src="docs/images/prism.jpg" width="49%" alt="The bulb in a prism palette">
</p>
<p align="center">
  <img src="docs/images/teal.jpg" width="49%" alt="Close-up of seed-pod structures in a teal palette">
  <img src="docs/images/lilac.jpg" width="49%" alt="Deep inside a crevice in a lilac palette">
</p>
<p align="center">
  <img src="docs/images/blue.jpg" width="49%" alt="An ice-blue bulb lobe against the stars">
  <img src="docs/images/lilac-close.jpg" width="49%" alt="A sculpted pod up close">
</p>

*All frames are captured from the headset view during a PC VR session.*

## Features

- **A world that moves.** The bulb keeps flowing inward, morphing its power (for example 4 → 11 → 4), drifting through Julia sets, rotating and cycling its colours. Each animation has its own toggle and speed, and the motion slows down automatically as you get close to the surface.
- **Inertial jetpack flight.** You have full 6-DoF movement. Your speed scales with the distance to the surface, so you're fast in open space and precise up close. Brake thrusters and a collision cushion keep you from clipping into walls.
- **Deep dives.** A float64 reference orbit on the CPU and perturbation in the shader keep the surface sharp down to the limit of float32 precision.
- **Nebula look.** The core is dark and the glow pools in the folds, with fog for depth, ambient occlusion and a starfield HDR backdrop. Nine palettes are included, plus a custom 3-colour mode and a choice of what drives the colour: orbit trap, distance or iteration count.
- **Built for VR frame rates.** One raymarch pass per eye, drawn straight into the XR framebuffer so fixed foveated rendering still applies. A 1/8-resolution cone-march pre-pass speeds up the rays, and adaptive quality is steered by a GPU timer.
- **In-VR menu.** Press the **Y** button to open a floating panel for levels, colour, animation, audio, quality and comfort settings. Your settings are saved in the browser.
- **Sound.** A procedural ambient drone and a quiet thruster hiss play under your own music.

<p align="center">
  <img src="docs/images/vr-menu.jpg" width="420" alt="The in-VR settings panel">
</p>

## Controls

| | Quest controllers / gamepad | Desktop |
|---|---|---|
| Move | Left stick, relative to where you look | W A S D |
| Up / down | Right stick, up and down | Space / Ctrl |
| Turn | Right stick, left and right (smooth or snap turning) | Mouse (pointer lock) |
| Brake | Grip | Shift |
| Menu | Y | Settings panel, always on screen (gamepad Y hides it) |
| Reset to spawn | Menu panel | R |

## Running it

Requires Node 22+.

```bash
npm install
npm run dev
```

- **Desktop:** open the HTTPS URL Vite prints and choose **Fly on desktop**.
- **Quest 3, standalone:** open the PC's LAN URL in Quest Browser, accept the self-signed certificate warning and choose **Enter VR**.
- **PC VR over Quest Link or Air Link** (the high-quality path):
  1. Start the server with `npm run dev -- --port 5199`.
  2. Run `pc-vr.cmd`. It opens Chrome or Edge with its own profile and the sandbox turned off, because with the sandbox on, Link can take a minute or more to start a VR session or never start it.
  3. Choose **Enter VR**. The session can take up to a minute to start.
  4. `vr-mirror.cmd` mirrors the headset view to a desktop window.

### Your own music and backdrops

- **Music:** put audio files in `public/music/` and pick them in the menu. That folder is git-ignored and is left out of the public build.
- **Backdrops:** put equirectangular HDR, EXR, JPG or PNG images in `public/backdrops/`.

### Build

```bash
npm run build         # type-check and production build into dist/
npm run build:public  # same, without any music, for public hosting
```

To deploy to GitHub Pages, run the **Deploy to GitHub Pages** workflow manually from the Actions tab.

## How it works

The scene is one fullscreen quad per eye, raymarching the White–Nylander power-n Mandelbulb distance estimator:

```
v ↦ vⁿ + c        DE = 0.5 · log(r) · r / dr
```

Precision is the hard part, because float32 runs out quickly at 250× zoom:

- **Perturbation.** As in deep-zoom Mandelbrot renderers, the CPU computes the player's orbit in float64. The shader then iterates each sample's *offset* from that orbit for the first iterations, so tiny offsets keep their full precision.
- **Trig-free powers.** The whole part of the power is applied as a complex power by binary exponentiation. Only the fractional part goes through GPU trigonometry, which stays accurate when its angle is small.
- **Cone-march pre-pass.** This idea comes from Saam et al., *Fractal Multiverses in VR* (SIGGRAPH 2018 Talks). An 8×8-pixel tile is marched as a single cone for as long as the cone is provably clear, and each pixel's ray starts from there.

## Tech

[Three.js](https://threejs.org/) r187 · TypeScript · Vite · WebXR · GLSL · [lil-gui](https://lil-gui.georgealways.com/)

## Credits

- Mandelbulb formula: Daniel White and Paul Nylander.
- Night sky backdrop: *NightSkyHDRI014* from [ambientCG](https://ambientcg.com/), CC0.
