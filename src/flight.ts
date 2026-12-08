import { Quaternion, Vector3 } from 'three';
import type { Level } from './levels/level';
import type { Settings } from './settings';

export interface FlightInput {
  thrust: Vector3;
  brake: number;
  boost: number;
  turn: number;
}

const LIFE_SIZE = 0.001;
const SHRINK_START = 0.06;
const SHRINK_EXP = 0.7;
export const MIN_LOCAL_PER_METRE = { desktop: 4e-6, xr: 1e-5 };
const CUSHION_M = 0.6;
const ESCAPE_DIRS: Vector3[] = [];
for (let x = -1; x <= 1; x++)
  for (let y = -1; y <= 1; y++)
    for (let z = -1; z <= 1; z++) if (x || y || z) ESCAPE_DIRS.push(new Vector3(x, y, z).normalize());

export class Flight {
  readonly pos = new Vector3();
  readonly vel = new Vector3();
  yaw = 0;
  dSmooth = 1;
  localPerMetre = LIFE_SIZE;
  minLocalPerMetre = MIN_LOCAL_PER_METRE.desktop;
  thrustAmount = 0;
  warn = 0;
  readonly eye = new Vector3();
  private safePos = new Vector3();
  private insideTime = 0;
  private snapArmed = true;
  private n = new Vector3();
  private tmp = new Vector3();
  private eyeP = new Vector3();

  constructor(private level: Level) {
    this.reset();
  }

  setLevel(level: Level): void {
    this.level = level;
    this.reset();
  }

  reset(): void {
    this.pos.fromArray(this.level.spawn);
    this.vel.set(0, 0, 0);
    this.yaw = 0;
    this.dSmooth = this.distance(this.pos);
    this.localPerMetre = this.targetScale(this.dSmooth);
    this.safePos.copy(this.pos);
    this.insideTime = 0;
  }

  probe(out: Vector3): Vector3 {
    return out.copy(this.pos).addScaledVector(this.eye, this.localPerMetre);
  }

  distance(p: Vector3): number {
    const len = p.length();
    const b = this.level.bound();
    if (len > b) {
      const k = b / len;
      return len - b + Math.max(0, this.level.de(p.x * k, p.y * k, p.z * k));
    }
    return this.level.de(p.x, p.y, p.z);
  }

  normal(p: Vector3, h: number): Vector3 {
    const d = (dx: number, dy: number, dz: number) => this.distance(this.tmp.set(p.x + dx, p.y + dy, p.z + dz));
    return this.n.set(d(h, 0, 0) - d(-h, 0, 0), d(0, h, 0) - d(0, -h, 0), d(0, 0, h) - d(0, 0, -h)).normalize();
  }

  maxSpeed(boost: number): number {
    return Math.min(Math.max(this.dSmooth, this.localPerMetre * 0.5), 0.5) * 0.9 * (1 + 1.5 * boost);
  }

  update(dt: number, input: FlightInput, headQuat: Quaternion, s: Settings): void {
    if (s.comfort.turnMode === 'smooth') {
      this.yaw -= input.turn * ((s.comfort.turnSpeed * Math.PI) / 180) * dt;
    } else {
      if (Math.abs(input.turn) > 0.7 && this.snapArmed) {
        this.yaw -= Math.sign(input.turn) * ((s.comfort.snapAngle * Math.PI) / 180);
        this.snapArmed = false;
      } else if (Math.abs(input.turn) < 0.3) {
        this.snapArmed = true;
      }
    }

    const eyeP = this.probe(this.eyeP);
    const d = this.distance(eyeP);
    const target = Math.max(d, 1e-9);
    this.dSmooth = Math.exp(Math.log(this.dSmooth) + (Math.log(target) - Math.log(this.dSmooth)) * (1 - Math.exp(-4 * dt)));
    this.dSmooth = Math.min(this.dSmooth, d > 0 ? d * 1.5 : this.dSmooth);
    const tScale = this.targetScale(this.dSmooth);
    this.localPerMetre = Math.exp(
      Math.log(this.localPerMetre) + (Math.log(tScale) - Math.log(this.localPerMetre)) * (1 - Math.exp(-3 * dt)),
    );

    const vmax = this.maxSpeed(input.boost);
    const accel = vmax * 1.4;
    const dir = this.tmp.set(input.thrust.x, 0, -input.thrust.z).applyQuaternion(headQuat);
    dir.y += input.thrust.y;
    const mag = Math.min(1, dir.length());
    this.thrustAmount = mag;
    if (mag > 1e-4) {
      dir.normalize();
      const vn = this.vel.dot(dir);
      let dv = accel * mag * dt;
      if (vn < 0) {
        const cancel = Math.min(-vn, Math.max(dv * 4, -vn * (1 - Math.exp(-14 * mag * dt))));
        this.vel.addScaledVector(dir, cancel);
        dv -= cancel / 4;
      }
      if (dv > 0) this.vel.addScaledVector(dir, dv);
    } else {
      this.vel.multiplyScalar(Math.exp(-2.2 * dt));
      if (this.vel.length() < vmax * 0.01) this.vel.set(0, 0, 0);
    }

    if (input.brake > 0) this.vel.multiplyScalar(Math.exp(-5 * input.brake * dt));
    const speed = this.vel.length();
    if (speed > vmax) this.vel.multiplyScalar(Math.exp(Math.log(vmax / speed) * (1 - Math.exp(-4 * dt))));

    const cushion = CUSHION_M * this.localPerMetre;
    this.warn = 0;
    if (d < cushion * 3) {
      const nrm = this.normal(eyeP, Math.max(cushion * 0.25, 1e-7));
      const vn = this.vel.dot(nrm);
      const k = Math.min(1, Math.max(0, (cushion * 3 - d) / (cushion * 2)));
      if (vn < 0) this.vel.addScaledVector(nrm, -vn * k);
      if (d < cushion) {
        this.vel.addScaledVector(nrm, (cushion - d) * 6);
        this.warn = 1 - Math.max(0, d) / cushion;
      } else {
        this.warn = k * 0.3;
      }
    }

    if (d > cushion * 0.5) {
      this.safePos.copy(this.pos);
      this.insideTime = 0;
    } else if (d <= 0) {
      this.insideTime += dt;
      this.vel.set(0, 0, 0);
      const safeClear = this.distance(this.tmp.copy(this.safePos).addScaledVector(this.eye, this.localPerMetre)) > 0;
      if (safeClear && this.insideTime < 0.5) {
        this.pos.lerp(this.safePos, 1 - Math.exp(-8 * dt));
      } else {
        this.escape(cushion);
        this.insideTime = 0;
      }
      this.warn = 1;
      return;
    }

    this.pos.addScaledVector(this.vel, dt);
  }

  private escape(cushion: number): void {
    const eye = this.probe(new Vector3());
    const q = new Vector3();
    const limit = this.level.bound() * 4;
    for (let rr = Math.max(cushion * 2, 1e-9); rr < limit; rr *= 2) {
      let best = -Infinity;
      let bestDir = ESCAPE_DIRS[0];
      for (const dir of ESCAPE_DIRS) {
        const dd = this.distance(q.copy(eye).addScaledVector(dir, rr));
        if (dd > best) {
          best = dd;
          bestDir = dir;
        }
      }
      if (best > Math.max(cushion, rr * 0.1)) {
        this.pos.addScaledVector(bestDir, rr);
        this.safePos.copy(this.pos);
        return;
      }
    }
    this.reset();
  }

  perceivedSpeed(): number {
    return this.vel.length() / this.localPerMetre;
  }

  zoom(): number {
    return LIFE_SIZE / this.localPerMetre;
  }

  private targetScale(d: number): number {
    const s = LIFE_SIZE * Math.pow(Math.min(1, Math.max(d, 0) / SHRINK_START), SHRINK_EXP);
    return Math.max(this.minLocalPerMetre, s);
  }
}
