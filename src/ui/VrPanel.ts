import {
  BufferGeometry,
  CanvasTexture,
  Float32BufferAttribute,
  Line,
  LineBasicMaterial,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Raycaster,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  type Group,
  type Object3D,
  type PerspectiveCamera,
  type WebGLRenderer,
} from 'three';

interface SliderSpec {
  min: number;
  max: number;
  step?: number;
  get: () => number;
  set: (v: number) => void;
  fmt?: (v: number) => string;
}

export type Widget =
  | ({ kind: 'slider'; label: string } & SliderSpec)
  | { kind: 'toggle'; label: string; get: () => boolean; set: (v: boolean) => void }
  | { kind: 'choice'; label: string; options: () => string[]; get: () => string; set: (v: string) => void; fmt?: (v: string) => string }
  | ({ kind: 'toggleSlider'; label: string; on: () => boolean; setOn: (v: boolean) => void } & SliderSpec)
  | { kind: 'note'; label: string };

export interface Tab {
  name: string;
  items: Widget[];
}

export interface PanelButton {
  label: string;
  action: () => void;
}

const W = 1024;
const H = 1152;
const PANEL_W = 0.6;
const PANEL_H = (PANEL_W * H) / W;
const ROW_Y0 = 170;
const ROW_H = 84;
const LABEL_X = 40;
const CTRL_X = 400;
const CTRL_R = W - 40;
const FOOT_Y = H - 112;

const C = {
  bg: 'rgba(12, 8, 28, 0.86)',
  border: 'rgba(155, 123, 255, 0.55)',
  text: '#ebe6ff',
  dim: '#9a90c4',
  accent: '#9b7bff',
  accent2: '#5fd3ff',
  track: 'rgba(255,255,255,0.13)',
  hover: 'rgba(155, 123, 255, 0.2)',
};

interface Region {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  press?: (px: number) => void;
  drag?: (px: number) => void;
}

interface Pointer {
  ctrl: Group;
  ray: Line;
  dot: Mesh;
  connected: boolean;
  down: boolean;
  pressed: boolean;
  drag: Region | null;
  hover: string;
  source: XRInputSource | null;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const fmtNum = (v: number, step = 0.01) => (step >= 1 ? v.toFixed(0) : step >= 0.1 ? v.toFixed(1) : v.toFixed(2));

export class VrPanel {
  readonly root: Mesh;
  onChange: () => void = () => {};

  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d')!;
  private tex: CanvasTexture;
  private regions: Region[] = [];
  private tab = 0;
  private dirty = true;
  private pointers: Pointer[] = [];
  private raycaster = new Raycaster();
  private tmpA = new Vector3();
  private tmpB = new Vector3();

  constructor(
    renderer: WebGLRenderer,
    private rig: Object3D,
    private tabs: Tab[],
    private buttons: PanelButton[],
  ) {
    this.canvas.width = W;
    this.canvas.height = H;
    this.tex = new CanvasTexture(this.canvas);
    this.tex.colorSpace = SRGBColorSpace;
    this.tex.anisotropy = 4;
    this.root = new Mesh(
      new PlaneGeometry(PANEL_W, PANEL_H),
      new MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false }),
    );
    this.root.renderOrder = 20;
    this.root.visible = false;
    rig.add(this.root);

    const rayGeo = new BufferGeometry();
    rayGeo.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 0, 0, -1], 3));
    for (let i = 0; i < 2; i++) {
      const ctrl = renderer.xr.getController(i);
      rig.add(ctrl);
      const ray = new Line(
        rayGeo,
        new LineBasicMaterial({ color: 0xb9a6ff, transparent: true, opacity: 0.7, depthTest: false }),
      );
      ray.renderOrder = 21;
      ray.visible = false;
      ctrl.add(ray);
      const dot = new Mesh(
        new SphereGeometry(0.006, 12, 8),
        new MeshBasicMaterial({ color: 0xffffff, depthTest: false }),
      );
      dot.renderOrder = 22;
      dot.visible = false;
      rig.add(dot);
      const p: Pointer = { ctrl, ray, dot, connected: false, down: false, pressed: false, drag: null, hover: '', source: null };
      ctrl.addEventListener('connected', (e) => {
        p.connected = true;
        p.source = e.data as XRInputSource;
      });
      ctrl.addEventListener('disconnected', () => {
        p.connected = false;
        p.source = null;
      });
      ctrl.addEventListener('selectstart', () => {
        p.down = true;
        p.pressed = true;
      });
      ctrl.addEventListener('selectend', () => {
        p.down = false;
        p.drag = null;
      });
      this.pointers.push(p);
    }
  }

  get visible(): boolean {
    return this.root.visible;
  }

  markDirty(): void {
    this.dirty = true;
  }

  toggle(camera: PerspectiveCamera): void {
    if (this.root.visible) this.close();
    else this.open(camera);
  }

  close(): void {
    this.root.visible = false;
    for (const p of this.pointers) {
      p.ray.visible = p.dot.visible = false;
      p.drag = null;
    }
  }

  open(camera: PerspectiveCamera): void {
    const head = camera.getWorldPosition(this.tmpA);
    const fwd = camera.getWorldDirection(this.tmpB);
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1);
    fwd.normalize();
    const pos = fwd.multiplyScalar(0.7).add(head);
    pos.y -= 0.1;
    this.rig.updateMatrixWorld(true);
    this.root.position.copy(this.rig.worldToLocal(pos.clone()));
    this.root.lookAt(head);
    this.root.visible = true;
    this.dirty = true;
    for (const p of this.pointers) p.pressed = false;
  }

  update(): void {
    if (!this.root.visible) {
      for (const p of this.pointers) p.pressed = false;
      return;
    }
    this.rig.updateMatrixWorld(true);
    let changed = false;
    for (const p of this.pointers) {
      p.ray.visible = p.connected;
      p.dot.visible = false;
      if (!p.connected) continue;
      const origin = this.tmpA.setFromMatrixPosition(p.ctrl.matrixWorld);
      const dir = this.tmpB.set(0, 0, -1).transformDirection(p.ctrl.matrixWorld);
      this.raycaster.set(origin, dir);
      const hit = this.raycaster.intersectObject(this.root, false)[0];
      let hover = '';
      if (hit?.uv) {
        p.ray.scale.z = hit.distance;
        p.dot.visible = true;
        p.dot.position.copy(this.rig.worldToLocal(hit.point.clone()));
        const px = hit.uv.x * W;
        const py = (1 - hit.uv.y) * H;
        const r = this.regionAt(px, py);
        hover = r?.id ?? '';
        if (p.pressed && r) {
          r.press?.(px);
          if (r.drag) p.drag = r;
          this.pulse(p);
          changed = true;
        } else if (p.down && p.drag) {
          p.drag.drag!(px);
          changed = true;
        }
      } else {
        p.ray.scale.z = 2;
      }
      p.pressed = false;
      if (hover !== p.hover) {
        p.hover = hover;
        this.dirty = true;
      }
    }
    if (changed) {
      this.dirty = true;
      this.onChange();
    }
    if (this.dirty) this.draw();
  }

  get capturing(): boolean {
    return this.root.visible && this.pointers.some((p) => p.dot.visible || p.drag);
  }

  private pulse(p: Pointer): void {
    const act = p.source?.gamepad?.hapticActuators?.[0] as { pulse?: (v: number, ms: number) => Promise<boolean> } | undefined;
    act?.pulse?.(0.3, 25)?.catch(() => {});
  }

  private regionAt(x: number, y: number): Region | undefined {
    return this.regions.find((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
  }

  private draw(): void {
    this.dirty = false;
    const c = this.ctx;
    const hovered = new Set(this.pointers.map((p) => p.hover));
    this.regions = [];
    c.clearRect(0, 0, W, H);

    c.fillStyle = C.bg;
    c.beginPath();
    c.roundRect(4, 4, W - 8, H - 8, 36);
    c.fill();
    c.strokeStyle = C.border;
    c.lineWidth = 4;
    c.stroke();

    c.textBaseline = 'middle';
    c.fillStyle = C.text;
    c.font = '600 40px system-ui, sans-serif';
    c.textAlign = 'left';
    c.fillText('Fractal Worlds', LABEL_X, 54);
    c.fillStyle = C.dim;
    c.font = '26px system-ui, sans-serif';
    c.textAlign = 'right';
    c.fillText('trigger: select · Y: close', W - LABEL_X, 54);

    const tw = (W - 2 * LABEL_X) / this.tabs.length;
    this.tabs.forEach((t, i) => {
      const x = LABEL_X + i * tw;
      const id = `tab${i}`;
      const active = i === this.tab;
      c.fillStyle = active ? C.accent : hovered.has(id) ? C.hover : 'rgba(255,255,255,0.05)';
      c.beginPath();
      c.roundRect(x + 4, 92, tw - 8, 56, 14);
      c.fill();
      c.fillStyle = active ? '#140b2e' : C.text;
      c.font = `${active ? 600 : 500} 27px system-ui, sans-serif`;
      c.textAlign = 'center';
      c.fillText(t.name, x + tw / 2, 121);
      this.regions.push({ id, x, y: 92, w: tw, h: 56, press: () => (this.tab = i) });
    });

    this.tabs[this.tab].items.forEach((w, i) => this.drawRow(w, ROW_Y0 + i * ROW_H, `r${this.tab}-${i}`, hovered));

    const bw = (W - 2 * LABEL_X) / this.buttons.length;
    this.buttons.forEach((b, i) => {
      const x = LABEL_X + i * bw;
      const id = `btn${i}`;
      c.fillStyle = hovered.has(id) ? 'rgba(95, 211, 255, 0.35)' : 'rgba(95, 211, 255, 0.14)';
      c.beginPath();
      c.roundRect(x + 6, FOOT_Y, bw - 12, 72, 18);
      c.fill();
      c.fillStyle = C.text;
      c.font = '500 28px system-ui, sans-serif';
      c.textAlign = 'center';
      c.fillText(b.label, x + bw / 2, FOOT_Y + 36);
      this.regions.push({ id, x, y: FOOT_Y, w: bw, h: 72, press: b.action });
    });

    this.tex.needsUpdate = true;
  }

  private drawRow(w: Widget, y: number, id: string, hovered: Set<string>): void {
    const c = this.ctx;
    const mid = y + ROW_H / 2;
    if (hovered.has(id) || hovered.has(id + 'a') || hovered.has(id + 'b')) {
      c.fillStyle = 'rgba(255,255,255,0.04)';
      c.fillRect(LABEL_X - 16, y + 4, W - 2 * LABEL_X + 32, ROW_H - 8);
    }
    c.textAlign = 'left';
    c.fillStyle = w.kind === 'note' ? C.dim : C.text;
    c.font = w.kind === 'note' ? 'italic 25px system-ui, sans-serif' : '30px system-ui, sans-serif';
    c.fillText(w.label, LABEL_X, mid);

    switch (w.kind) {
      case 'slider':
        this.drawSlider(w, CTRL_X, mid, id, y);
        break;
      case 'toggleSlider': {
        this.drawCheck(w.on(), CTRL_X, mid);
        this.regions.push({ id: id + 'a', x: CTRL_X - 10, y, w: 70, h: ROW_H, press: () => w.setOn(!w.on()) });
        this.drawSlider(w, CTRL_X + 80, mid, id, y, !w.on());
        break;
      }
      case 'toggle': {
        const on = w.get();
        const x = CTRL_R - 104;
        c.fillStyle = on ? C.accent : C.track;
        c.beginPath();
        c.roundRect(x, mid - 22, 104, 44, 22);
        c.fill();
        c.fillStyle = '#fff';
        c.beginPath();
        c.arc(on ? x + 82 : x + 22, mid, 17, 0, Math.PI * 2);
        c.fill();
        this.regions.push({ id, x: CTRL_X, y, w: CTRL_R - CTRL_X, h: ROW_H, press: () => w.set(!w.get()) });
        break;
      }
      case 'choice': {
        const opts = w.options();
        const cur = w.get();
        const step = (d: number) => {
          if (!opts.length) return;
          const i = opts.indexOf(cur);
          w.set(opts[(i + d + opts.length) % opts.length]);
        };
        const aw = 64;
        for (const [x, glyph, sub] of [[CTRL_X, '‹', 'a'], [CTRL_R - aw, '›', 'b']] as const) {
          c.fillStyle = hovered.has(id + sub) ? C.accent : C.track;
          c.beginPath();
          c.roundRect(x, mid - 28, aw, 56, 14);
          c.fill();
          c.fillStyle = C.text;
          c.font = '600 40px system-ui, sans-serif';
          c.textAlign = 'center';
          c.fillText(glyph, x + aw / 2, mid - 2);
        }
        this.regions.push({ id: id + 'a', x: CTRL_X, y, w: aw + 20, h: ROW_H, press: () => step(-1) });
        this.regions.push({ id: id + 'b', x: CTRL_R - aw - 20, y, w: aw + 20, h: ROW_H, press: () => step(1) });
        c.fillStyle = C.accent2;
        c.font = '500 28px system-ui, sans-serif';
        c.textAlign = 'center';
        const text = w.fmt ? w.fmt(cur) : cur;
        c.fillText(this.ellipsize(text || '(none)', CTRL_R - CTRL_X - 2 * aw - 24), (CTRL_X + CTRL_R) / 2, mid);
        break;
      }
      case 'note':
        break;
    }
  }

  private drawCheck(on: boolean, x: number, mid: number): void {
    const c = this.ctx;
    c.fillStyle = on ? C.accent : C.track;
    c.beginPath();
    c.roundRect(x, mid - 24, 48, 48, 10);
    c.fill();
    if (on) {
      c.strokeStyle = '#140b2e';
      c.lineWidth = 6;
      c.beginPath();
      c.moveTo(x + 11, mid + 1);
      c.lineTo(x + 21, mid + 11);
      c.lineTo(x + 38, mid - 11);
      c.stroke();
    }
  }

  private drawSlider(s: SliderSpec, x0: number, mid: number, id: string, rowY: number, dim = false): void {
    const c = this.ctx;
    const valW = 120;
    const x1 = CTRL_R - valW - 16;
    const v = s.get();
    const f = clamp((v - s.min) / (s.max - s.min), 0, 1);
    c.globalAlpha = dim ? 0.4 : 1;
    c.fillStyle = C.track;
    c.beginPath();
    c.roundRect(x0, mid - 6, x1 - x0, 12, 6);
    c.fill();
    c.fillStyle = C.accent;
    c.beginPath();
    c.roundRect(x0, mid - 6, (x1 - x0) * f, 12, 6);
    c.fill();
    c.fillStyle = '#fff';
    c.beginPath();
    c.arc(x0 + (x1 - x0) * f, mid, 17, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = C.accent2;
    c.font = '500 28px ui-monospace, monospace';
    c.textAlign = 'right';
    c.fillText(s.fmt ? s.fmt(v) : fmtNum(v, s.step), CTRL_R, mid);
    c.globalAlpha = 1;
    const setFrom = (px: number) => {
      let nv = s.min + clamp((px - x0) / (x1 - x0), 0, 1) * (s.max - s.min);
      if (s.step) nv = Math.round(nv / s.step) * s.step;
      s.set(clamp(nv, s.min, s.max));
    };
    this.regions.push({ id, x: x0 - 20, y: rowY, w: x1 - x0 + 40, h: ROW_H, press: setFrom, drag: setFrom });
  }

  private ellipsize(t: string, maxW: number): string {
    const c = this.ctx;
    if (c.measureText(t).width <= maxW) return t;
    while (t.length > 1 && c.measureText(t + '…').width > maxW) t = t.slice(0, -1);
    return t + '…';
  }
}
