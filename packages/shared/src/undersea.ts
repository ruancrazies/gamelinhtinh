/**
 * The sea people can enter: the air under the dome of the Sea Palace, ocean currents that carry swimmers, bubble vents
 * and the Pearls of Breath. Pure data and geometry in world coordinates, no 'three' / DOM and no imports, because the
 * water queries themselves depend on it.
 */

export const SEA_PALACE = { x: -16100, z: -180, seabed: -97.4 } as const;
/** Half ellipsoid of air over the palace. Inside it people walk, breathe and fight as on land. */
export const AIR_DOME = { r: 80, h: 62 } as const;

/** Is this point in the air under the palace dome? */
export function inAirDome(x: number, y: number, z: number): boolean {
  const dx = x - SEA_PALACE.x;
  const dz = z - SEA_PALACE.z;
  if (dx > AIR_DOME.r || dx < -AIR_DOME.r || dz > AIR_DOME.r || dz < -AIR_DOME.r) return false;
  const k = (dx * dx + dz * dz) / (AIR_DOME.r * AIR_DOME.r);
  if (k >= 1) return false;
  const up = (y - SEA_PALACE.seabed) / AIR_DOME.h;
  return k + Math.max(0, up) ** 2 < 1;
}

export interface Point3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface OceanCurrent {
  readonly id: string;
  readonly name: string;
  readonly points: readonly Point3[];
  /** Radius of the stream (m) and its speed in the middle (m/s). */
  readonly radius: number;
  readonly speed: number;
}

const path = (...p: Array<[number, number, number]>): Point3[] => p.map(([x, y, z]) => ({ x, y, z }));

/** From the coral city down into the trench, and back up along the other side. */
export const OCEAN_CURRENTS: readonly OceanCurrent[] = [
  {
    id: 'hai_luu_xuong', name: 'Hải lưu Lam Ngọc', radius: 7, speed: 17,
    points: path(
      [-15072, -5, -70], [-15140, -6, -84], [-15205, -10, -100], [-15313, -23, -116], [-15426, -40, -112], [-15538, -60, -122], [-15650, -77, -146],
      [-15763, -86, -166], [-15875, -89, -176], [-15996, -90.5, -180],
    ),
  },
  {
    id: 'hai_luu_len', name: 'Hải lưu trở lại', radius: 7, speed: 17,
    points: path(
      [-15998, -90.5, -120], [-15875, -87, -86], [-15763, -84, -66], [-15650, -75, -50], [-15538, -58, -38], [-15426, -38, -30], [-15313, -21, -26],
      [-15205, -9, -24], [-15140, -5, -30], [-15072, -4, -36],
    ),
  },
];

/** Velocity (m/s) the sea gives a swimmer here, with a gentle pull towards the middle of the stream. */
export function currentAt(x: number, y: number, z: number, out: { x: number; y: number; z: number }): boolean {
  out.x = out.y = out.z = 0;
  if (x > -15060 || x < -16010 || z < -200 || z > 0 || y > 0) return false;
  for (const c of OCEAN_CURRENTS) {
    let best = c.radius;
    let hit = false;
    for (let i = 1; i < c.points.length; i++) {
      const a = c.points[i - 1];
      const b = c.points[i];
      const [ex, ey, ez] = [b.x - a.x, b.y - a.y, b.z - a.z];
      const len2 = ex * ex + ey * ey + ez * ez;
      const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (y - a.y) * ey + (z - a.z) * ez) / len2));
      const [gx, gy, gz] = [a.x + ex * t - x, a.y + ey * t - y, a.z + ez * t - z];
      const d = Math.hypot(gx, gy, gz);
      if (d >= best) continue;
      best = d;
      hit = true;
      const k = 1 - d / c.radius;
      const push = (c.speed * Math.min(1, k * 2.2)) / Math.sqrt(len2);
      const pull = 0.45 * k;
      out.x = ex * push + gx * pull;
      out.y = ey * push + gy * pull;
      out.z = ez * push + gz * pull;
    }
    if (hit) return true;
  }
  return false;
}

/** Columns of air bubbles rising from the seabed: breath comes back inside them. `y` = seabed. */
export const BUBBLE_VENTS: readonly Point3[] = [
  ...path([-15240, -24, -128], [-15390, -44, -84], [-15540, -70.6, -96], [-15690, -91.6, -122], [-15840, -97, -148], [-15960, -97.2, -206], [-15962, -97.2, -96]),
  ...Array.from({ length: 5 }, (_, i): Point3 => {
    const a = 0.9 + (i / 5) * Math.PI * 2;
    return { x: SEA_PALACE.x + Math.cos(a) * 112, y: SEA_PALACE.seabed, z: SEA_PALACE.z + Math.sin(a) * 112 };
  }),
];
export const VENT_RADIUS = 3.2;
export const VENT_HEIGHT = 26;

export function inBubbles(x: number, y: number, z: number): boolean {
  if (y > -10) return false;
  return BUBBLE_VENTS.some((v) => Math.abs(x - v.x) < VENT_RADIUS && Math.abs(z - v.z) < VENT_RADIUS && y < v.y + VENT_HEIGHT);
}

/** Whoever touches a Pearl of Breath breathes water for a while: one at the coral city, one at the palace gate. */
export const BREATH_PEARLS: readonly Point3[] = path([-14966, -4.5, -25], [-16008, -95.6, -194]);
export const PEARL_REACH = 7;
/** Seconds the gift of the pearl lasts. */
export const GILLS_SECONDS = 1200;

export function atPearl(x: number, y: number, z: number): boolean {
  return BREATH_PEARLS.some((p) => Math.hypot(x - p.x, y - p.y, z - p.z) < PEARL_REACH);
}
