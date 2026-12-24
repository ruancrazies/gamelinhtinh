/** Webbed fins, frills and crests: skin stretched between spines. */
import { add, mix3, mul, sheet, spike, sub, type Chart, type SkinWeight, type V3 } from './sculpt.ts';

/** One spine from each root to its tip, webbing in between that sags towards the root. */
export function fin(roots: readonly V3[], tips: readonly V3[], skin: SkinWeight | readonly SkinWeight[], o: { piece: string; swatch: string; r: number; sag?: number; thick?: number; density?: number }): Chart[] {
  const n = roots.length;
  const many = Array.isArray(skin[0]?.[0]) ? (skin as readonly SkinWeight[]) : null;
  const at = (i: number): SkinWeight => (many ? many[i] : (skin as SkinWeight));
  const cols = Array.from({ length: n * 2 - 1 }, (_, i) => {
    const [a, b] = [Math.floor(i / 2), Math.ceil(i / 2)];
    return { root: mix3(roots[a], roots[b], 0.5), tip: mix3(tips[a], tips[b], 0.5), k: a === b ? 1 : 1 - (o.sag ?? 0.22), skin: at(a) };
  });
  return [
    ...sheet([0, 0.5, 1].map((t) => cols.map((c) => ({ p: mix3(c.root, c.tip, t * (t === 1 ? c.k : 1)), skin: c.skin }))), { piece: o.piece, density: o.density ?? 1.2, thick: o.thick ?? 0.006 }),
    ...roots.map((p, i) => spike(p, add(p, mul(sub(tips[i], p), 1.12)), o.r, at(i), o.swatch, { sides: 4, steps: 2, bend: mul(sub(tips[i], p), 0.02), tint: 0.3 + (i / n) * 0.4 })),
  ];
}
