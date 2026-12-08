import { Vector2, Vector3, Vector4 } from 'three';
import type { Settings } from '../settings';
import type { Level } from './level';
import glsl from './mandelbulb.glsl?raw';

const TILT_C = Math.cos(0.5);
const TILT_S = Math.sin(0.5);
const PERT = 2;

export class MandelbulbLevel implements Level {
  readonly id = 'mandelbulb';
  readonly name = 'Mandelbulb';
  readonly description = 'A colossal power-8 bulb that endlessly pours into itself.';
  readonly glsl = glsl;
  readonly spawn = [0, 0.1, 3.0] as const;

  readonly uniforms = {
    uPower: { value: 8 },
    uPhase: { value: new Vector2() },
    uPhaseCS: { value: new Vector4(1, 0, 1, 0) },
    uJulia: { value: 0 },
    uJuliaC: { value: new Vector3() },
    uRotCS: { value: new Vector2(1, 0) },
    uRefValid: { value: 0 },
    uRefZ: { value: Array.from({ length: PERT + 1 }, () => new Vector3()) },
    uRefZlo: { value: Array.from({ length: PERT + 1 }, () => new Vector3()) },
    uRefTrig: { value: Array.from({ length: PERT }, () => new Vector4()) },
    uRefRad: { value: Array.from({ length: PERT }, () => new Vector3()) },
  };

  iterations = 10;

  private clock = { flow: 0, morph: 0, julia: 0, rotate: 0 };

  update(s: Settings, dt: number, fade: number): void {
    const a = s.anim;
    const k = fade;
    if (a.flow.on) this.clock.flow += a.flow.speed * k * dt;
    if (a.morph.on) this.clock.morph += a.morph.speed * k * dt;
    if (a.juliaDrift.on) this.clock.julia += a.juliaDrift.speed * k * dt;
    if (a.rotate.on) this.clock.rotate += a.rotate.speed * k * dt;

    const u = this.uniforms;
    u.uPhase.value.set(this.clock.flow, this.clock.flow * 0.5);
    const ph = u.uPhase.value;
    u.uPhaseCS.value.set(Math.cos(ph.x), Math.sin(ph.x), Math.cos(ph.y), Math.sin(ph.y));

    if (a.morph.on) {
      const lo = Math.min(a.morph.min, a.morph.max);
      const hi = Math.max(a.morph.min, a.morph.max);
      u.uPower.value = lo + (hi - lo) * (0.5 - 0.5 * Math.cos(this.clock.morph * Math.PI * 2));
    } else {
      u.uPower.value = s.fractal.power;
    }

    u.uJulia.value = s.fractal.julia ? 1 : 0;
    const jc = s.fractal.juliaC;
    if (a.juliaDrift.on) {
      const t = this.clock.julia * Math.PI * 2;
      u.uJuliaC.value.set(
        jc.x + 0.25 * Math.sin(t),
        jc.y + 0.25 * Math.cos(t * 0.7),
        jc.z + 0.25 * Math.sin(t * 1.3) * Math.cos(t * 0.5),
      );
    } else {
      u.uJuliaC.value.set(jc.x, jc.y, jc.z);
    }

    u.uRotCS.value.set(Math.cos(this.clock.rotate), Math.sin(this.clock.rotate));
  }

  setReference(px: number, py: number, pz: number): void {
    const u = this.uniforms;
    let [x, y, z] = this.toFrame(px, py, pz);
    const jul = u.uJulia.value;
    const jc = u.uJuliaC.value;
    const cx = x + (jc.x - x) * jul;
    const cy = y + (jc.y - y) * jul;
    const cz = z + (jc.z - z) * jul;
    const n = u.uPower.value;
    const ph = u.uPhase.value;
    let valid = 1;
    const put = (k: number) => {
      const hx = Math.fround(x), hy = Math.fround(y), hz = Math.fround(z);
      u.uRefZ.value[k].set(hx, hy, hz);
      u.uRefZlo.value[k].set(x - hx, y - hy, z - hz);
    };
    put(0);
    for (let k = 0; k < PERT; k++) {
      const r = Math.hypot(x, y, z);
      const rho = Math.hypot(x, z);
      if (r > 2 || rho < 1e-6) valid = 0;
      const th = Math.atan2(rho, y) * n + ph.x;
      const phi = Math.atan2(x, z) * n + ph.y;
      const R = Math.pow(Math.min(r, 4), n);
      const st = Math.sin(th);
      u.uRefTrig.value[k].set(st, Math.cos(th), Math.sin(phi), Math.cos(phi));
      u.uRefRad.value[k].set(r, rho, R);
      x = R * st * Math.sin(phi) + cx;
      y = R * Math.cos(th) + cy;
      z = R * st * Math.cos(phi) + cz;
      put(k + 1);
    }
    u.uRefValid.value = valid;
  }

  bound(): number {
    const u = this.uniforms;
    if (u.uJulia.value > 0.5) return 2.0;
    return u.uPower.value < 3 ? 1.8 : 1.35;
  }

  de(px: number, py: number, pz: number): number {
    const [x0, y0, z0] = this.toFrame(px, py, pz);
    return this.deAt(this.uniforms.uPower.value, x0, y0, z0);
  }

  private toFrame(px: number, py: number, pz: number): [number, number, number] {
    const cs = this.uniforms.uRotCS.value;
    const ty = TILT_C * py + TILT_S * pz;
    const tz = -TILT_S * py + TILT_C * pz;
    return [cs.x * px + cs.y * tz, ty, -cs.y * px + cs.x * tz];
  }

  private deAt(n: number, x0: number, y0: number, z0: number): number {
    const u = this.uniforms;
    const jul = u.uJulia.value;
    const jc = u.uJuliaC.value;
    const cx = x0 + (jc.x - x0) * jul;
    const cy = y0 + (jc.y - y0) * jul;
    const cz = z0 + (jc.z - z0) * jul;
    const ph = u.uPhase.value;
    let x = x0;
    let y = y0;
    let z = z0;
    let dr = 1;
    let r = Math.hypot(x, y, z);
    for (let i = 0; i < this.iterations; i++) {
      if (r > 2) break;
      r = Math.max(r, 1e-12);
      const theta = Math.acos(Math.min(1, Math.max(-1, y / r))) * n + ph.x;
      const phi = Math.atan2(x, z) * n + ph.y;
      const rn1 = Math.pow(r, n - 1);
      dr = n * rn1 * dr + (1 - jul);
      const zr = rn1 * r;
      const st = Math.sin(theta);
      x = zr * st * Math.sin(phi) + cx;
      y = zr * Math.cos(theta) + cy;
      z = zr * st * Math.cos(phi) + cz;
      r = Math.hypot(x, y, z);
    }
    const de = (0.5 * Math.log(Math.max(r, 1e-12)) * r) / dr;
    return r > 2 ? de : -Math.abs(de);
  }
}
