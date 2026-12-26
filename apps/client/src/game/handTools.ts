/**
 * Things people hold: one mesh with vertex colours each, shared by everybody (drawn with the holder's own material).
 * The grip is at the origin, the tool points along +Z and its working side faces -Y (see `Humanoid.hold`).
 */
import * as THREE from 'three';
import { Joinery } from './humanoidMeshes';

export type HandTool = 'hammer' | 'hoe' | 'spear' | 'sword' | 'axe';

const [STEEL, IRON, WOOD, LEATHER, GOLD] = [0xc4ccd6, 0x5c636c, 0x7a5a38, 0x4a3022, 0xd0a040];
/** Lofts are built along +Y; this lays them along +Z (their depth becomes the height). */
const ALONG = { rx: Math.PI / 2 };

/** Handle from `a` to `b` along the tool. */
const handle = (j: Joinery, a: number, b: number, r: number, color = WOOD): Joinery => j.loft([[a, r, r], [b, r * 0.92, r * 0.92]], color, ALONG, { seg: 7 });

const BUILD: Record<HandTool, () => Joinery> = {
  hammer: () => handle(new Joinery(), -0.09, 0.27, 0.014)
    .box(0.056, 0.13, 0.056, IRON, { z: 0.26 })
    .box(0.066, 0.03, 0.066, STEEL, { y: -0.075, z: 0.26 }).box(0.066, 0.03, 0.066, STEEL, { y: 0.075, z: 0.26 }),
  hoe: () => handle(new Joinery(), -0.2, 1.26, 0.015)
    .loft([[1.18, 0.024, 0.024], [1.27, 0.022, 0.022]], IRON, ALONG, { seg: 7 })
    .loft([[0, 0.022, 0.012], [0.05, 0.055, 0.007], [0.19, 0.085, 0.004]], IRON, { z: 1.23, rx: Math.PI }, { seg: 4 }),
  spear: () => handle(new Joinery(), -0.98, 0.92, 0.0155)
    .loft([[-1.0, 0.012, 0.012], [-0.93, 0.02, 0.02]], IRON, ALONG, { seg: 7 })
    .loft([[0.86, 0.021, 0.021], [0.95, 0.017, 0.017]], IRON, ALONG, { seg: 7 })
    .loft([[0.93, 0.008, 0.014], [1.0, 0.011, 0.042], [1.19, 0.002, 0.002]], STEEL, ALONG, { seg: 4 }),
  sword: () => handle(new Joinery(), -0.075, 0.07, 0.015, LEATHER)
    .ball(0.024, GOLD, { z: -0.09 }, 8, 6)
    .box(0.028, 0.18, 0.026, GOLD, { z: 0.08 })
    .loft([[0.09, 0.008, 0.03], [0.74, 0.006, 0.023], [0.87, 0.001, 0.002]], STEEL, ALONG, { seg: 4 }),
  axe: () => handle(new Joinery(), -0.12, 0.54, 0.0155)
    .box(0.04, 0.07, 0.08, IRON, { z: 0.47 })
    .loft([[0, 0.016, 0.034], [0.09, 0.011, 0.06], [0.16, 0.002, 0.105]], STEEL, { y: -0.03, z: 0.47, rx: Math.PI }, { seg: 4 }),
};

const cache = new Map<HandTool, THREE.BufferGeometry>();

export function handToolMesh(kind: HandTool): THREE.BufferGeometry {
  let g = cache.get(kind);
  if (!g) cache.set(kind, (g = BUILD[kind]().done()!));
  return g;
}
