/** Chất nhờn: a see-through teal dome on a puddle, dripping, with a glowing core and what is left of its meals. */
import type { CreatureSource } from '../lib/creature/bake.ts';
import {
  add, ball, capsule, clamp, ellipsoid, fbm, mix3, mul, norm, rng, sculpt, smooth, spike, tube,
  type BoneDef, type Chart, type Shape, type SkinWeight, type V3,
} from '../lib/creature/sculpt.ts';

/** Rings of the body, bottom to top: the rig stretches and squashes by moving them. */
const LEVELS = [0.02, 0.17, 0.32, 0.46] as const;
const bones: BoneDef[] = [
  { name: 'root', parent: null, at: [0, 0, 0] },
  ...LEVELS.map((y, i): BoneDef => ({ name: `level${i}`, parent: 'root', at: [0, y, 0] })),
  { name: 'core', parent: 'root', at: [0, 0.25, 0] },
];
/** Weights by height, so every slice follows its own level. */
const levelSkin = (p: V3): SkinWeight => {
  const i = LEVELS.findIndex((y) => y > p[1]);
  if (i === 0) return [['level0', 1]];
  if (i < 0) return [['level3', 1]];
  const t = smooth(LEVELS[i - 1], LEVELS[i], p[1]);
  return t < 0.01 ? [[`level${i - 1}`, 1]] : t > 0.99 ? [[`level${i}`, 1]] : [[`level${i - 1}`, 1 - t], [`level${i}`, t]];
};

const rnd = rng(31);
const around = (a: number, r: number, y: number): V3 => [Math.sin(a) * r, y, Math.cos(a) * r];
const gel: Shape[] = [
  ellipsoid('level1', [0, 0.225, 0], [0.236, 0.25, 0.226], 0.02),
  ellipsoid('level1', [0, 0.1, 0], [0.232, 0.12, 0.222], 0.08),
  ellipsoid('level0', [0, 0.012, 0], [0.265, 0.03, 0.25], 0.07),
];
// puddle: uneven lobes; curtains running down into it
for (let i = 0; i < 9; i++) {
  const a = (i / 9) * Math.PI * 2 + rnd() * 0.4;
  const r = 0.225 + rnd() * 0.05;
  const s = 0.05 + rnd() * 0.035;
  gel.push(ellipsoid('level0', around(a, r, 0.01), [s, 0.02, s], 0.04));
  gel.push(capsule('level0', around(a, 0.2, 0.13), around(a, r + 0.01, 0.02), 0.018, 0.022, 0.05));
}
// drips hanging from a thicker cap
for (let i = 0; i < 11; i++) {
  const a = (i / 11) * Math.PI * 2 + rnd() * 0.45;
  const top = 0.3 + rnd() * 0.05;
  const end = top - 0.07 - rnd() * 0.11;
  const wall = (y: number): number => 0.233 * Math.sqrt(Math.max(0, 1 - Math.pow((y - 0.225) / 0.25, 2)));
  gel.push(capsule('level2', around(a, wall(top) + 0.001, top), around(a, wall(end) + 0.007, end), 0.011, 0.014, 0.02));
  gel.push(ellipsoid('level1', around(a, wall(end) + 0.009, end), [0.017, 0.021, 0.017], 0.012));
}

const skinned = (charts: Chart[]): Chart[] => {
  for (const c of charts) for (const v of c.verts) {
    v.p = [v.p[0], Math.max(0.002, v.p[1]), v.p[2]]; // flat underneath
    v.skin = levelSkin(v.p);
  }
  return charts;
};
const charts: Chart[] = skinned(sculpt(gel, { piece: 'gel', material: 'gel', cell: 0.011, tris: 2300, soft: 0.02, bump: (x, y, z) => (y < 0.05 ? 0 : (fbm(x * 9, y * 9, z * 9, 2) - 0.5) * 0.012) }));
for (let i = 0; i < 7; i++) {
  const a = rnd() * Math.PI * 2;
  const s = 0.012 + rnd() * 0.016;
  charts.push(...skinned([ball(around(a, 0.35 + rnd() * 0.05, s * 0.2), s, [0, 1, 0], [['level0', 1]], 'gel', { seg: 8, rings: 5, material: 'gel', squash: 0.35 })]));
}

// core: a bright heart with threads into the body
const CORE: V3 = [0, 0.25, 0];
const coreSkin: SkinWeight = [['core', 1]];
charts.push(ball(CORE, 0.04, [0, 0, 1], coreSkin, 'glow', { seg: 14, rings: 9, material: 'core' }));
for (let i = 0; i < 9; i++) {
  const d = norm([rnd() - 0.5, (rnd() - 0.5) * 1.1, rnd() - 0.5]);
  const end = add(CORE, mul(d, 0.14 + rnd() * 0.05));
  charts.push(spike(add(CORE, mul(d, 0.045)), end, 0.0085, coreSkin, 'glow', { sides: 4, bend: [(rnd() - 0.5) * 0.04, (rnd() - 0.5) * 0.04, 0], steps: 3, material: 'core' }));
}

/** Rigid objects floating in the gel follow the level they float at. */
const at = (p: V3): SkinWeight => levelSkin(p);
const legBone = (c: V3, dir: V3, l: number): void => {
  const d = norm(dir);
  const p = (t: number): V3 => add(c, mul(d, t * l));
  const skin = at(c);
  charts.push(tube([{ at: p(-0.42), r: 0.0075, skin }, { at: p(-0.2), r: 0.0062, skin }, { at: p(0.2), r: 0.0062, skin }, { at: p(0.42), r: 0.0075, skin }], 6, { piece: 'bone' }));
  const s = norm([d[1], -d[0], 0.001]);
  for (const t of [-0.46, 0.46]) for (const k of [-1, 1]) charts.push(ball(add(p(t), mul(s, k * 0.0072)), 0.0098, mul(d, t), skin, 'bone', { seg: 6, rings: 4 }));
};
legBone([-0.09, 0.355, 0.1], [0.6, 0.8, 0.1], 0.11);
legBone([-0.115, 0.115, 0.12], [0.75, -0.7, 0.1], 0.1);
legBone([0.07, 0.15, -0.13], [0.8, 0.5, 0.2], 0.12);
// a length of spine
for (let i = 0; i < 5; i++) {
  const c: V3 = [0.075 + i * 0.0175, 0.375 - i * i * 0.0042, 0.1 - i * 0.004];
  const skin = at([0.1, 0.36, 0.1]);
  charts.push(ball(c, 0.0125, [1, -0.3, 0], skin, 'bone', { seg: 6, rings: 4, squash: 0.6 }));
  charts.push(spike(c, add(c, [0.007, 0.024, 0.004]), 0.005, skin, 'bone', { sides: 4 }));
  charts.push(spike(c, add(c, [-0.002, -0.004, 0.022]), 0.004, skin, 'bone', { sides: 3 }));
}
// small skull, looking out to the front left
const SK: V3 = [0.105, 0.105, 0.125];
const skull = (p: V3): V3 => {
  const [c, s] = [Math.cos(-0.75), Math.sin(-0.75)];
  return add(SK, [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c]);
};
const skullSkin = at(SK);
const skullShapes: Shape[] = [
  ellipsoid('level1', skull([0, 0.004, -0.018]), [0.027, 0.025, 0.03], 0.01),
  capsule('level1', skull([0, -0.004, 0.012]), skull([0, -0.012, 0.05]), 0.018, 0.011, 0.014),
  ...[-1, 1].flatMap((k) => [
    capsule('level1', skull([k * 0.022, -0.006, 0.014]), skull([k * 0.026, -0.006, -0.016]), 0.006, 0.006, 0.008),
    ellipsoid('level1', skull([k * 0.017, 0.007, 0.014]), [0.0105, 0.0095, 0.0105], 0.004, [0, 0, 0], true),
  ]),
  ellipsoid('level1', skull([0, -0.004, 0.062]), [0.005, 0.006, 0.007], 0.003, [0, 0, 0], true),
];
for (const c of sculpt(skullShapes, { piece: 'bone', cell: 0.0034, tris: 420, soft: 0.02, density: 1.5 })) {
  for (const v of c.verts) v.skin = skullSkin;
  charts.push(c);
}
for (const k of [-1, 1]) {
  charts.push(spike(skull([k * 0.008, -0.016, 0.05]), skull([k * 0.008, -0.04, 0.052]), 0.0042, skullSkin, 'bone', { sides: 4 }));
  for (let i = 0; i < 3; i++) charts.push(spike(skull([k * 0.012, -0.016, 0.036 - i * 0.009]), skull([k * 0.012, -0.026, 0.036 - i * 0.009]), 0.0034, skullSkin, 'bone', { sides: 3 }));
}
for (const c of [[0.155, 0.2, 0.07], [-0.15, 0.24, 0.05], [-0.02, 0.06, 0.16], [0.02, 0.07, -0.16], [-0.13, 0.2, -0.09], [0.13, 0.31, -0.06]] as V3[]) {
  charts.push(ball(c, 0.011 + rnd() * 0.007, [rnd(), rnd(), rnd()], at(c), 'pebble', { seg: 5, rings: 3, squash: 0.7 }));
}

export const slime: CreatureSource = {
  id: 'slime',
  height: 0.5,
  far: ['gel'],
  bones,
  charts,
  occluders: [],
  aoReach: 0.02,
  textureSize: 512,
  materials: {
    gel: { color: [0.012, 0.115, 0.13], emissive: [0.05, 0.72, 0.55], rough: 0.07, opacity: 0.6 },
    core: { color: [0.2, 0.9, 0.72], emissive: [0.32, 1, 0.8], rough: 0.4 },
  },
  paint: ({ p, n }) => {
    const f = fbm(p[0] * 120, p[1] * 120, p[2] * 120, 3);
    return { c: mul(mix3([0.55, 0.49, 0.34], [0.83, 0.78, 0.62], clamp(f * 0.8 + 0.25 + n[1] * 0.15)), 1), rough: 0.7, h: f * 0.0008 };
  },
  swatches: {
    bone: (u, v) => ({ c: mul(mix3([0.6, 0.54, 0.38], [0.84, 0.79, 0.62], v), 0.9 + u * 0.15), rough: 0.7 }),
    pebble: (u, v) => ({ c: mul(mix3([0.34, 0.29, 0.23], [0.2, 0.17, 0.14], v), 0.8 + u * 0.4), rough: 0.9 }),
  },
};
