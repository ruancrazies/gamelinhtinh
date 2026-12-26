/** Bodies of the farm animals: one mesh with vertex colours for the body and one per leg, shared by all animals of a kind. */
import * as THREE from 'three';
import { Joinery } from './humanoidMeshes';

export type FarmAnimal = 'cow' | 'sheep' | 'pig' | 'chicken';

export interface FarmAnimalMeshes {
  readonly body: THREE.BufferGeometry;
  /** Head and neck, turned around `headAt`. */
  readonly head: THREE.BufferGeometry;
  readonly headAt: readonly [number, number, number];
  readonly leg: THREE.BufferGeometry;
  readonly legs: ReadonlyArray<readonly [number, number, number]>;
}

const DARK = 0x2a2420;
/** Lofts run up the y axis; these lie along z instead. */
const LYING = Math.PI / 2;

function eyes(j: Joinery, x: number, y: number, z: number, r: number): void {
  for (const s of [-1, 1]) j.ball(r, 0x17120f, { x: s * x, y, z }, 7, 5).ball(r * 0.35, 0xffffff, { x: s * (x + r * 0.62), y: y + r * 0.4, z: z + r * 0.5 }, 5, 4);
}

function cow(): FarmAnimalMeshes {
  const [coat, pink] = [0xf2ece0, 0xe0a898];
  const b = new Joinery();
  // rump to chest; rings are [z, half width, half height, height offset]
  b.loft([[-0.92, 0.12, 0.16, -0.1], [-0.84, 0.3, 0.32, -0.04], [-0.5, 0.4, 0.39], [0, 0.43, 0.42, 0.03], [0.45, 0.38, 0.4], [0.76, 0.27, 0.34, -0.05], [0.86, 0.12, 0.18, -0.08]], coat, { y: 1.02, rx: LYING }, { seg: 16 });
  for (const [x, y, z, sx, sy, sz] of [[0.36, 1.12, -0.25, 0.1, 0.26, 0.34], [-0.36, 1.05, 0.2, 0.1, 0.28, 0.3], [-0.3, 1.18, -0.6, 0.12, 0.2, 0.22], [0.05, 1.365, 0.42, 0.16, 0.075, 0.24], [0.32, 0.98, 0.55, 0.09, 0.2, 0.18]]) b.ball(1, DARK, { x, y, z, sx, sy, sz }, 10, 7);
  b.ball(0.17, pink, { y: 0.66, z: -0.48, sy: 0.7 }, 9, 6);
  for (const x of [-0.07, 0.07]) b.cone(0.025, 0.09, pink, { x, y: 0.53, z: -0.45, rx: Math.PI }, 5);
  b.loft([[-0.62, 0.012, 0.012, 0.03], [0, 0.03, 0.03]], coat, { y: 1.22, z: -0.9, rx: 0.12 }, { seg: 6 }).ball(0.06, DARK, { y: 0.62, z: -0.99, sy: 1.8 }, 7, 5);
  const h = new Joinery();
  h.loft([[-0.2, 0.2, 0.25, 0.06], [0.1, 0.15, 0.19], [0.24, 0.12, 0.14, -0.04]], coat, { rx: LYING - 0.35 }, { seg: 12 });
  h.loft([[0.12, 0.13, 0.14, -0.09], [0.26, 0.15, 0.155, -0.1], [0.42, 0.115, 0.12, -0.02], [0.56, 0.1, 0.095, 0.02], [0.62, 0.07, 0.06, 0.02]], DARK, { y: 0.1, rx: LYING + 0.42 }, { seg: 12 });
  h.ball(0.105, pink, { y: -0.13, z: 0.55, sy: 0.8, sz: 0.62 }, 10, 7);
  h.ball(0.06, coat, { y: 0.2, z: 0.4, sx: 0.7, sy: 1.6, sz: 0.6, rx: -0.55 }, 8, 6);
  for (const s of [-1, 1]) {
    h.ball(0.015, 0x5a3430, { x: s * 0.04, y: -0.12, z: 0.612 }, 5, 4).ball(0.1, DARK, { x: s * 0.2, y: 0.17, z: 0.2, sy: 0.42, sz: 0.5, rz: -s * 0.25 }, 8, 5);
    h.loft([[0, 0.032, 0.032], [0.09, 0.024, 0.024, 0.015], [0.17, 0.006, 0.006, 0.05]], 0xe8dcc0, { x: s * 0.1, y: 0.24, z: 0.22, rz: -s * 0.75 }, { seg: 7 });
  }
  eyes(h, 0.115, 0.13, 0.36, 0.024);
  const l = new Joinery().loft([[-0.66, 0.06, 0.065], [-0.58, 0.05, 0.055], [-0.34, 0.052, 0.055], [-0.2, 0.075, 0.09], [0.1, 0.11, 0.15]], coat, {}, { seg: 9 }).loft([[-0.7, 0.068, 0.078, 0.008], [-0.6, 0.056, 0.062]], DARK, {}, { seg: 9 });
  return { body: b.done()!, head: h.done()!, headAt: [0, 1.2, 0.78], leg: l.done()!, legs: [[-0.23, 0.7, 0.52], [0.23, 0.7, 0.52], [-0.24, 0.7, -0.6], [0.24, 0.7, -0.6]] };
}

function sheep(): FarmAnimalMeshes {
  const wool = 0xf2ece0;
  const b = new Joinery();
  b.ball(0.3, wool, { y: 0.62, sz: 1.5 }, 12, 9);
  // curls of the fleece
  for (let i = 0; i < 46; i++) {
    const v = 1 - (2 * (i + 0.5)) / 46;
    const a = i * 2.4;
    const r = Math.sqrt(1 - v * v);
    b.ball(0.095 + (i % 3) * 0.014, i % 4 ? wool : 0xe2dac8, { x: Math.cos(a) * r * 0.29, y: 0.62 + v * 0.27, z: Math.sin(a) * r * 0.43 }, 7, 5);
  }
  b.ball(0.07, wool, { y: 0.66, z: -0.5, sy: 1.3 }, 7, 5);
  const h = new Joinery();
  h.loft([[-0.12, 0.1, 0.11], [0.02, 0.085, 0.1], [0.14, 0.066, 0.075, 0.01], [0.22, 0.045, 0.045, 0.02]], 0x3a302a, { y: 0.02, z: 0.06, rx: LYING + 0.45 }, { seg: 10 });
  for (let i = 0; i < 6; i++) h.ball(0.06, wool, { x: Math.sin(i * 1.05) * 0.055, y: 0.12 + (i % 2) * 0.02, z: 0.01 + Math.cos(i * 1.05) * 0.05 }, 6, 5);
  for (const s of [-1, 1]) h.ball(0.07, 0x3a302a, { x: s * 0.13, y: 0.05, z: 0.02, sy: 0.4, sz: 0.5, rz: -s * 0.35 }, 7, 5);
  eyes(h, 0.066, 0.05, 0.12, 0.016);
  const l = new Joinery().loft([[-0.4, 0.034, 0.042, 0.006], [-0.34, 0.026, 0.028], [-0.12, 0.03, 0.032], [0.06, 0.06, 0.07]], 0x3a302a, {}, { seg: 7 });
  return { body: b.done()!, head: h.done()!, headAt: [0, 0.74, 0.44], leg: l.done()!, legs: [[-0.15, 0.4, 0.26], [0.15, 0.4, 0.26], [-0.15, 0.4, -0.27], [0.15, 0.4, -0.27]] };
}

function pig(): FarmAnimalMeshes {
  const [skin, dark] = [0xe8a89c, 0xd08a80];
  const b = new Joinery();
  b.loft([[-0.52, 0.08, 0.1], [-0.46, 0.2, 0.2], [-0.2, 0.27, 0.26], [0.15, 0.275, 0.27, 0.01], [0.4, 0.21, 0.22], [0.5, 0.12, 0.14]], skin, { y: 0.48, rx: LYING }, { seg: 14 });
  b.ball(0.16, 0x4a3a38, { x: 0.17, y: 0.58, z: -0.14, sx: 0.72, sz: 1.3 }, 9, 6);
  // curled tail
  b.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 13 }, (_, i) => new THREE.Vector3(Math.sin(i * 0.75) * 0.032, 0.56 + Math.cos(i * 0.75) * 0.032, -0.49 - i * 0.011))), 24, 0.013, 5), dark);
  const h = new Joinery();
  h.loft([[-0.14, 0.17, 0.18], [0.02, 0.155, 0.16], [0.16, 0.1, 0.1, 0.02], [0.25, 0.075, 0.07, 0.03]], skin, { rx: LYING + 0.14 }, { seg: 12 });
  h.loft([[0, 0.078, 0.07], [0.035, 0.074, 0.066]], dark, { y: -0.062, z: 0.236, rx: LYING }, { seg: 12 });
  for (const s of [-1, 1]) {
    h.ball(0.014, 0x7a4440, { x: s * 0.028, y: -0.06, z: 0.274, sz: 0.4 }, 5, 4);
    h.cone(0.075, 0.17, dark, { x: s * 0.105, y: 0.15, z: 0.02, rx: 0.75, rz: -s * 0.35, sz: 0.3 }, 6);
  }
  eyes(h, 0.098, 0.05, 0.12, 0.016);
  const l = new Joinery().loft([[-0.24, 0.042, 0.046], [-0.12, 0.042, 0.046], [0.07, 0.075, 0.085]], skin, {}, { seg: 8 }).loft([[-0.28, 0.046, 0.056, 0.008], [-0.22, 0.043, 0.048]], 0x5a403a, {}, { seg: 8 });
  return { body: b.done()!, head: h.done()!, headAt: [0, 0.54, 0.48], leg: l.done()!, legs: [[-0.15, 0.28, 0.27], [0.15, 0.28, 0.27], [-0.15, 0.28, -0.3], [0.15, 0.28, -0.3]] };
}

function chicken(): FarmAnimalMeshes {
  const [white, red, yellow] = [0xf6f0e2, 0xd0342a, 0xe8a83a];
  const b = new Joinery();
  b.loft([[-0.17, 0.02, 0.03, -0.07], [-0.1, 0.07, 0.075, -0.02], [0.02, 0.1, 0.105, 0.01], [0.11, 0.075, 0.09], [0.16, 0.03, 0.04, -0.03]], white, { y: 0.26, rx: LYING }, { seg: 11 });
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) b.ball(0.075 - i * 0.012, i ? 0xe4d8be : 0xeee4ce, { x: s * (0.092 + i * 0.004), y: 0.275 - i * 0.016, z: -i * 0.045, sx: 0.32, sy: 0.75, sz: 1.2, rx: 0.3 }, 8, 5);
  for (let i = 0; i < 5; i++) b.ball(0.07, i % 2 ? 0xd8cbb0 : white, { x: (i - 2) * 0.018, y: 0.39 - Math.abs(i - 2) * 0.014, z: -0.19, sx: 0.2, sy: 1.35, sz: 0.5, rx: -0.5, rz: -(i - 2) * 0.16 }, 7, 5);
  const h = new Joinery();
  h.loft([[-0.07, 0.062, 0.065, -0.01], [0.03, 0.04, 0.042, 0.012], [0.09, 0.042, 0.045, 0.02], [0.13, 0.02, 0.022, 0.018]], white, {}, { seg: 9 });
  h.cone(0.018, 0.055, yellow, { y: 0.082, z: 0.082, rx: LYING }, 6);
  for (let i = 0; i < 3; i++) h.ball(0.019, red, { y: 0.138 - Math.abs(i - 1) * 0.006, z: 0.045 - i * 0.024, sx: 0.4, sy: 1.25 }, 6, 5);
  for (const s of [-1, 1]) h.ball(0.014, red, { x: s * 0.012, y: 0.048, z: 0.066, sy: 1.5, sx: 0.6 }, 6, 4);
  eyes(h, 0.036, 0.094, 0.036, 0.0085);
  const l = new Joinery().loft([[-0.16, 0.007, 0.007], [-0.05, 0.008, 0.008], [0.03, 0.028, 0.032]], yellow, {}, { seg: 6 });
  for (const a of [-0.5, 0, 0.5, Math.PI]) l.box(0.01, 0.008, 0.055, yellow, { x: Math.sin(a) * 0.026, y: -0.161, z: Math.cos(a) * 0.026, ry: a });
  return { body: b.done()!, head: h.done()!, headAt: [0, 0.32, 0.12], leg: l.done()!, legs: [[-0.045, 0.165, 0], [0.045, 0.165, 0]] };
}

const BUILD = { cow, sheep, pig, chicken };
const cache = new Map<FarmAnimal, FarmAnimalMeshes>();

export function farmAnimalMeshes(kind: FarmAnimal): FarmAnimalMeshes {
  let m = cache.get(kind);
  if (!m) cache.set(kind, (m = BUILD[kind]()));
  return m;
}

export const farmAnimalMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
