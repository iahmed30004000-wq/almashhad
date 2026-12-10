import type { SettingsStore } from '../settings/store';
import { CATALOG, LIBRARY_IDS } from '../settings/catalog';
import { hexToRgb } from './gl';

export type RGB = [number, number, number];

export interface Palette {
  /** لون كل نوع مكتبة */
  lib: Record<string, RGB>;
  libHex: Record<string, string>;
  /** لون كل منتج (والعام) */
  product: Record<string, RGB>;
  productHex: Record<string, string>;
  winner: RGB;
  path: RGB;
  refused: RGB;
  spark: RGB;
  bgDeep: RGB;
  nebA: RGB;
  nebB: RGB;
  bioA: RGB;
  bioB: RGB;
}

export function readPalette(s: SettingsStore): Palette {
  const lib: Record<string, RGB> = {};
  const libHex: Record<string, string> = {};
  for (const id of LIBRARY_IDS) {
    libHex[id] = s.str(`color.lib.${id}`);
    lib[id] = hexToRgb(libHex[id]);
  }
  const product: Record<string, RGB> = {};
  const productHex: Record<string, string> = {};
  for (const p of [CATALOG.general, ...CATALOG.products]) {
    productHex[p.id] = s.str(`color.product.${p.id}`);
    product[p.id] = hexToRgb(productHex[p.id]);
  }
  return {
    lib,
    libHex,
    product,
    productHex,
    winner: hexToRgb(s.str('color.winner')),
    path: hexToRgb(s.str('color.path')),
    refused: hexToRgb(s.str('color.refused')),
    spark: hexToRgb(s.str('color.spark')),
    bgDeep: hexToRgb(s.str('color.bgDeep')),
    nebA: hexToRgb(s.str('color.nebulaA')),
    nebB: hexToRgb(s.str('color.nebulaB')),
    bioA: hexToRgb(s.str('color.bioA')),
    bioB: hexToRgb(s.str('color.bioB')),
  };
}

export const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const scale = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];
const WHITE: RGB = [1, 1, 1];
export const whiten = (a: RGB, t: number): RGB => mix(a, WHITE, t);

export const rgbToHex = (c: RGB): string => '#' + c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');
