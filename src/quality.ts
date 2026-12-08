import type { QualityPreset } from './settings';

export interface PresetSpec {
  steps: number;
  iterations: number;
  detail: number;
  resScale: number;
  xrScale: number;
  shadows: boolean;
  foveation: number;
  aoSamples: number;
}

export const PRESETS: Record<QualityPreset, PresetSpec> = {
  Low: { steps: 64, iterations: 7, detail: 2.5, resScale: 0.7, xrScale: 0.5, shadows: false, foveation: 1, aoSamples: 2 },
  Medium: { steps: 90, iterations: 8, detail: 2.0, resScale: 0.85, xrScale: 0.7, shadows: false, foveation: 1, aoSamples: 3 },
  High: { steps: 120, iterations: 10, detail: 1.5, resScale: 1.0, xrScale: 0.8, shadows: false, foveation: 1, aoSamples: 4 },
  Ultra: { steps: 200, iterations: 12, detail: 1.0, resScale: 1.2, xrScale: 0.9, shadows: true, foveation: 0.75, aoSamples: 4 },
  'PC VR': { steps: 220, iterations: 12, detail: 1.0, resScale: 1.0, xrScale: 0.9, shadows: false, foveation: 0, aoSamples: 4 },
};

export const PRESET_NAMES = Object.keys(PRESETS) as QualityPreset[];

export class QualityManager {
  q = 1;
  frameMs = 0;
  private ema = 0;
  private gpuEma = 0;
  private cooldown = 0;
  private goodTime = 0;

  current(preset: PresetSpec, xr: boolean) {
    const q = this.q;
    const seg = (lo: number, hi: number) => Math.min(1, Math.max(0, (q - lo) / (hi - lo)));
    const a = seg(0.5, 1);
    const c = seg(0, 0.5);
    return {
      steps: Math.round(preset.steps * (0.8 + 0.2 * a)),
      iterations: preset.iterations,
      foveation: preset.foveation,
      detail: preset.detail * (1 + 0.5 * (1 - c)),
      desktopScale: xr ? 1 : preset.resScale * (0.55 + 0.45 * c),
      xrRes: 0.5 + 0.5 * c,
      shadows: preset.shadows && q > 0.9,
      aoSamples: preset.aoSamples,
    };
  }

  tick(dtMs: number, budgetMs: number, adaptive: boolean, gpuMs = 0): void {
    this.ema = this.ema === 0 ? dtMs : this.ema + (dtMs - this.ema) * 0.08;
    this.frameMs = this.ema;
    if (gpuMs > 0) this.gpuEma = this.gpuEma === 0 ? gpuMs : this.gpuEma + (gpuMs - this.gpuEma) * 0.15;
    const dt = dtMs / 1000;
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (!adaptive) {
      this.q = 1;
      return;
    }
    const gpu = gpuMs > 0;
    const load = gpu ? Math.max(this.gpuEma / (budgetMs * 0.85), this.ema / (budgetMs * 1.5)) : this.ema / budgetMs;
    const dropAt = gpu ? 1.05 : 1.2;
    const climbBelow = gpu ? 0.85 : 1.06;
    if (load > dropAt) {
      const over = load;
      this.q = Math.max(0, this.q - Math.min(2.5, 0.6 + 1.5 * Math.max(0, over - 1.2)) * dt);
      this.cooldown = 2;
      this.goodTime = 0;
    } else if (load < climbBelow) {
      this.goodTime += dt;
      if (this.cooldown === 0 && this.goodTime > 1) this.q = Math.min(1, this.q + 0.3 * dt);
    }
  }

  reset(): void {
    this.q = 1;
    this.ema = 0;
    this.gpuEma = 0;
    this.cooldown = 0;
    this.goodTime = 0;
  }
}
