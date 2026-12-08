export interface CosinePalette {
  a: [number, number, number];
  b: [number, number, number];
  c: [number, number, number];
  d: [number, number, number];
}

export const PALETTES: Record<string, CosinePalette> = {
  Nebula: { a: [0.35, 0.25, 0.5], b: [0.4, 0.3, 0.45], c: [1, 1, 1], d: [0.62, 0.78, 0.9] },
  'Cosmic Purple': { a: [0.45, 0.25, 0.65], b: [0.4, 0.25, 0.35], c: [1, 1, 0.5], d: [0.8, 0.9, 0.3] },
  'Molten Gold': { a: [0.6, 0.38, 0.14], b: [0.45, 0.32, 0.15], c: [1, 1, 1], d: [0.0, 0.1, 0.2] },
  Ice: { a: [0.5, 0.65, 0.82], b: [0.3, 0.28, 0.18], c: [1, 1, 1], d: [0.5, 0.55, 0.6] },
  Bioluminescent: { a: [0.08, 0.45, 0.45], b: [0.1, 0.45, 0.4], c: [1, 1, 1], d: [0.3, 0.0, 0.15] },
  'IQ Classic': { a: [0.5, 0.5, 0.5], b: [0.5, 0.5, 0.5], c: [1, 1, 1], d: [0.0, 0.1, 0.2] },
  Aurora: { a: [0.3, 0.5, 0.45], b: [0.3, 0.4, 0.4], c: [1, 1, 1], d: [0.6, 0.3, 0.1] },
  Ember: { a: [0.5, 0.2, 0.12], b: [0.5, 0.22, 0.12], c: [1, 1, 1], d: [0.0, 0.15, 0.3] },
  Prism: { a: [0.5, 0.5, 0.5], b: [0.5, 0.5, 0.5], c: [1, 1, 1], d: [0.0, 0.33, 0.67] },
};
