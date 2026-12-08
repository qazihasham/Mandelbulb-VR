import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, type Group } from 'three';

export interface HudData {
  speed: number;
  distance: number;
  zoom: number;
  fps: number;
  quality: number;
  gpuMs: number;
}

const fmt = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(2)} km` : `${v.toFixed(v < 10 ? 2 : 1)} m`);
const lines = (d: HudData) => [
  `speed  ${fmt(d.speed)}/s`,
  `surface ${fmt(d.distance)}`,
  `zoom   ${d.zoom < 10 ? d.zoom.toFixed(2) : d.zoom.toFixed(0)}×`,
  d.gpuMs > 0
    ? `fps ${d.fps.toFixed(0)} q${(d.quality * 100).toFixed(0)}% ${d.gpuMs.toFixed(1)}ms`
    : `fps    ${d.fps.toFixed(0)}  q ${(d.quality * 100).toFixed(0)}%`,
];

export class Hud {
  private el = document.getElementById('hud')!;
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d')!;
  private tex: CanvasTexture;
  readonly panel: Mesh;
  private timer = 0;

  constructor() {
    this.canvas.width = 512;
    this.canvas.height = 256;
    this.tex = new CanvasTexture(this.canvas);
    this.tex.colorSpace = SRGBColorSpace;
    this.panel = new Mesh(
      new PlaneGeometry(0.12, 0.06),
      new MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false }),
    );
    this.panel.position.set(0, 0.06, 0.02);
    this.panel.rotation.set(-0.9, 0, 0);
    this.panel.renderOrder = 10;
  }

  attachTo(grip: Group): void {
    grip.add(this.panel);
  }

  show(desktop: boolean): void {
    this.el.classList.toggle('hidden', !desktop);
  }

  update(dt: number, d: HudData, xr: boolean): void {
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 0.2;
    const text = lines(d);
    if (!xr) {
      this.el.textContent = text.join('\n');
      return;
    }
    const c = this.ctx;
    c.clearRect(0, 0, 512, 256);
    c.fillStyle = 'rgba(10, 6, 24, 0.6)';
    c.beginPath();
    c.roundRect(4, 4, 504, 248, 28);
    c.fill();
    c.strokeStyle = 'rgba(155, 123, 255, 0.5)';
    c.lineWidth = 3;
    c.stroke();
    c.fillStyle = '#e9e4ff';
    c.font = '38px ui-monospace, monospace';
    text.forEach((t, i) => c.fillText(t, 30, 66 + i * 54));
    this.tex.needsUpdate = true;
  }
}
