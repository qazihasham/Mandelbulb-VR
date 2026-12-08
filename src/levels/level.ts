import type { IUniform } from 'three';
import type { Settings } from '../settings';

export interface Level {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly glsl: string;
  readonly uniforms: Record<string, IUniform>;
  readonly spawn: readonly [number, number, number];
  update(settings: Settings, dt: number, fade: number): void;
  de(x: number, y: number, z: number): number;
  setReference(x: number, y: number, z: number): void;
  bound(): number;
}
