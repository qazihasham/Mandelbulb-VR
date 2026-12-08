import { Vector3, type WebGLRenderer } from 'three';
import type { FlightInput } from './flight';

const DEAD = 0.12;
const dz = (v: number) => (Math.abs(v) < DEAD ? 0 : (v - Math.sign(v) * DEAD) / (1 - DEAD));

export class InputManager {
  readonly state: FlightInput = { thrust: new Vector3(), brake: 0, boost: 0, turn: 0 };
  lookDX = 0;
  lookDY = 0;
  onMenu: () => void = () => {};
  onReset: () => void = () => {};
  uiCapture = false;

  private keys = new Set<string>();
  private prevButtons = new Map<string, boolean>();
  private hapticTimer = 0;

  constructor(private renderer: WebGLRenderer) {
    window.addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (e.code === 'KeyR' && !e.repeat) this.onReset();
      if (['Space', 'Tab'].includes(e.code) && document.pointerLockElement) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    window.addEventListener('mousemove', (e) => {
      if (!document.pointerLockElement) return;
      this.lookDX += e.movementX;
      this.lookDY += e.movementY;
    });
  }

  poll(dt: number, hapticsOn: boolean, thrustAmount: number): FlightInput {
    const s = this.state;
    s.thrust.set(0, 0, 0);
    s.brake = 0;
    s.boost = 0;
    s.turn = 0;

    if (this.renderer.xr.isPresenting) this.pollXR();
    else {
      this.pollKeyboard();
      this.pollGamepads();
    }

    s.thrust.clampLength(0, 1);
    if (this.renderer.xr.isPresenting && hapticsOn) this.haptics(dt, thrustAmount);
    return s;
  }

  private pollKeyboard(): void {
    if (!document.pointerLockElement) return;
    const k = (c: string) => (this.keys.has(c) ? 1 : 0);
    const s = this.state;
    s.thrust.x += k('KeyD') - k('KeyA');
    s.thrust.z += k('KeyW') - k('KeyS');
    s.thrust.y += k('Space') - (k('ControlLeft') || k('KeyC'));
    s.brake = Math.max(s.brake, k('ShiftLeft') || k('ShiftRight'));
    s.boost = Math.max(s.boost, k('KeyE'));
  }

  private pollGamepads(): void {
    for (const gp of navigator.getGamepads()) {
      if (!gp || gp.mapping !== 'standard') continue;
      const s = this.state;
      s.thrust.x += dz(gp.axes[0]);
      s.thrust.z += -dz(gp.axes[1]);
      s.thrust.y += -dz(gp.axes[3]);
      s.turn += dz(gp.axes[2]);
      s.brake = Math.max(s.brake, gp.buttons[4]?.value ?? 0, gp.buttons[5]?.value ?? 0);
      s.boost = Math.max(s.boost, gp.buttons[7]?.value ?? 0);
      if (this.edge(`gp${gp.index}-menu`, !!gp.buttons[3]?.pressed)) this.onMenu();
      if (this.edge(`gp${gp.index}-reset`, !!gp.buttons[8]?.pressed)) this.onReset();
    }
  }

  private pollXR(): void {
    const session = this.renderer.xr.getSession();
    if (!session) return;
    const s = this.state;
    for (const src of session.inputSources) {
      const gp = src.gamepad;
      if (!gp) continue;
      const x = dz(gp.axes[2] ?? 0);
      const y = dz(gp.axes[3] ?? 0);
      const grip = gp.buttons[1]?.value ?? 0;
      if (src.handedness === 'left') {
        s.thrust.x += x;
        s.thrust.z += -y;
        if (this.edge('xr-left-y', !!gp.buttons[5]?.pressed)) this.onMenu();
      } else if (src.handedness === 'right') {
        s.thrust.y += -y;
        s.turn += x;
        if (!this.uiCapture) s.boost = Math.max(s.boost, gp.buttons[0]?.value ?? 0);
      }
      s.brake = Math.max(s.brake, grip);
    }
  }

  private haptics(dt: number, amount: number): void {
    this.hapticTimer -= dt;
    if (this.hapticTimer > 0 || amount < 0.05) return;
    this.hapticTimer = 0.06;
    const session = this.renderer.xr.getSession();
    if (!session) return;
    for (const src of session.inputSources) {
      const act = src.gamepad?.hapticActuators?.[0] as { pulse?: (v: number, ms: number) => Promise<boolean> } | undefined;
      act?.pulse?.(0.06 + 0.18 * amount, 70)?.catch(() => {});
    }
  }

  private edge(id: string, pressed: boolean): boolean {
    const was = this.prevButtons.get(id) ?? false;
    this.prevButtons.set(id, pressed);
    return pressed && !was;
  }
}
