import * as THREE from 'three';
import type { Palette } from '../palette';
import type { LayerUniforms, Shared } from '../gl';
import type { V3 } from '../../data/rng';

export interface Anchor {
  id: string;
  text: string;
  sub?: string;
  pos: V3; // بإحداثيات الطبقة المحلية
  radius: number; // نصف قطر العنصر بوحدات الطبقة (لاختيار اللمس)
  kind: 'product' | 'region' | 'item' | 'part' | 'usedBy' | 'path';
  color?: string;
  state?: string;
}

export interface FrameCtx {
  time: number;
  dt: number;
  quality: { density: number };
  settings: { current: boolean; sparks: boolean };
  camera: THREE.Camera;
}

export interface Layer {
  readonly level: number;
  readonly group: THREE.Group;
  readonly uniforms: LayerUniforms;
  anchors(): Anchor[];
  update(ctx: FrameCtx): void;
  setDensity(d: number): void;
  setPalette(p: Palette): void;
  dispose(): void;
}

export interface LayerDeps {
  shared: Shared;
  palette: Palette;
}

/** يخلط مصفوفة بشكل ثابت (عشان نقدر نقصّ الكثافة بأخذ جزء من البداية). */
export function shuffleTriples<T>(arrays: { arr: T[]; stride: number }[], count: number, rand: () => number): void {
  const idx = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  for (const { arr, stride } of arrays) {
    const copy = arr.slice();
    for (let i = 0; i < count; i++) for (let s = 0; s < stride; s++) arr[i * stride + s] = copy[idx[i] * stride + s];
  }
}
