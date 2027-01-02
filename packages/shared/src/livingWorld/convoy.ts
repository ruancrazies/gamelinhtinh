/**
 * The convoy event (`packages/shared/src/livingWorld/convoy.ts`): a traveller rides a main road, a gang may lie in wait.
 *
 * Everything here is a pure function of the stored state and the world clock, so any process can continue an
 * event from the database. While players are near, a shard plays the fight out in detail (`npcSim.ts`); otherwise
 * the same state is moved on by these rules, and an ambush nobody comes to is settled by strength and luck.
 */
import type { NpcRole, NpcSide } from '../protocol.ts';
import { SeededRNG } from '../rng.ts';
import { WORLD_ROADS } from '../worldRoads.ts';
import { gangById, TRAVELLERS, travellerById, type Gang, type Traveller } from './cast.ts';
import { decide, hashSeed, type Decision, type Personality } from './npcBrain.ts';

/** All numbers are provisional (tạm). */
export const CONVOY = {
  speed: 3,
  guards: 5,
  bandits: 5,
  /** The gang strikes somewhere in this part of the road. */
  ambushFrom: 0.35,
  ambushTo: 0.6,
  /** How long the guards hold out while nobody is near (s): the time players have to get there. */
  standoffSeconds: 240,
  /** A captive is held this long before the gang decides their fate without players (s). */
  captivitySeconds: 1800,
  /** A camp moves on by itself after this long (s). */
  campSeconds: 3600,
  /** Effort that counts as having helped, for those who promised it: a hard fight, or twenty seconds of escort. */
  promise: 120,
  /** Reward shared by everyone who fought on the winning side. */
  expPool: 1200,
  reputationPool: 60,
} as const;

export const ROLE_STATS: Readonly<Record<NpcRole, { hp: number; damage: number; defense: number; speed: number; range: number }>> = {
  vip: { hp: 1400, damage: 0, defense: 5, speed: 3.4, range: 0 },
  guard: { hp: 1600, damage: 90, defense: 6, speed: 4.6, range: 1.7 },
  bandit: { hp: 1100, damage: 75, defense: 5, speed: 4.8, range: 1.7 },
  boss: { hp: 2600, damage: 110, defense: 10, speed: 4.4, range: 2 },
};

export interface MemberState {
  readonly id: string;
  readonly name: string;
  readonly role: NpcRole;
  readonly side: NpcSide;
  hp: number;
  /** Set once a shard has played them out in detail. */
  x?: number;
  z?: number;
}

export interface Contribution {
  readonly name: string;
  convoy: number;
  gang: number;
  /** Side this character made common cause with. */
  joined?: NpcSide;
}

export type EventKind =
  | 'convoy'
  | 'rescue'
  /** A gang's hideout beside a road it robs. */
  | 'camp';
export type EventOutcome =
  /** Nobody attacked. */
  | 'arrived'
  /** The attackers were beaten. */
  | 'saved'
  | 'captured'
  | 'killed'
  /** Nobody came: the gang moved on with its loot. */
  | 'left';

export interface EventState {
  readonly kind: EventKind;
  /** Null for a camp. */
  readonly travellerId: string | null;
  readonly gangId: string | null;
  readonly road: string;
  readonly seed: number;
  /** World time (s) the convoy set out (moved later by every halt), or the camp was set up. */
  startedAt: number;
  /** Distance along the road (m) where the gang waits; for a rescue, where the camp is. */
  readonly ambushAt: number;
  /** Where a camp stands when it was tracked down; otherwise beside the road at `ambushAt`. */
  readonly camp?: { readonly x: number; readonly z: number };
  /** World time (s) at which an unattended event is settled; null while the convoy still travels freely. */
  deadline: number | null;
  /** World time (s) until which losses have been worked into `members`. */
  attritionAt: number | null;
  /** The convoy's chance to win on its own, fixed when the standoff began. */
  odds: number | null;
  members: MemberState[];
  /** By character id. */
  contributions: Record<string, Contribution>;
}

export interface EventResult {
  readonly outcome: EventOutcome;
  /** Traveller got away hurt or most guards fell. */
  readonly costly: boolean;
  /** Character who struck the traveller down, if a player did. */
  readonly killer: string | null;
  readonly reason: string;
}

// --------------------------------------------------------------------------- the road

interface Road {
  readonly points: ReadonlyArray<readonly [number, number]>;
  readonly at: readonly number[];
  readonly length: number;
}

const roads = new Map<string, Road>();

export function roadById(id: string): Road {
  let road = roads.get(id);
  if (!road) {
    const path = WORLD_ROADS.find((r) => r.id === id);
    if (!path) throw new Error(`Unknown road ${id}`);
    const at = [0];
    for (let i = 1; i < path.points.length; i++) {
      at.push(at[i - 1] + Math.hypot(path.points[i][0] - path.points[i - 1][0], path.points[i][1] - path.points[i - 1][1]));
    }
    road = { points: path.points, at, length: at[at.length - 1] };
    roads.set(id, road);
  }
  return road;
}

/** Point and heading `distance` metres along a road. */
export function pointAlong(id: string, distance: number): { x: number; z: number; yaw: number } {
  const { points, at, length } = roadById(id);
  const d = Math.min(length, Math.max(0, distance));
  let i = 1;
  while (i < points.length - 1 && at[i] < d) i++;
  const [ax, az] = points[i - 1];
  const [bx, bz] = points[i];
  const t = at[i] > at[i - 1] ? (d - at[i - 1]) / (at[i] - at[i - 1]) : 0;
  return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, yaw: Math.atan2(bx - ax, bz - az) };
}

// --------------------------------------------------------------------------- setting out

function member(id: string, name: string, role: NpcRole, side: NpcSide): MemberState {
  return { id, name, role, side, hp: ROLE_STATS[role].hp };
}

const gangMembers = (eventId: string, gang: Gang, strength: number): MemberState[] => [
  member(`${eventId}:boss`, gang.boss, 'boss', 'gang'),
  ...Array.from({ length: Math.max(2, Math.round(CONVOY.bandits * strength)) }, (_, i) => member(`${eventId}:b${i + 1}`, gang.name, 'bandit', 'gang')),
];

/** `gang` null: nobody lies in wait this time. `gangStrength` scales the size of the band. */
export function startConvoy(eventId: string, traveller: Traveller, gang: Gang | null, gangStrength: number, seed: number, now: number, guards: number = CONVOY.guards): EventState {
  const rng = new SeededRNG(seed);
  const { length } = roadById(traveller.road);
  return {
    kind: 'convoy',
    travellerId: traveller.id,
    gangId: gang?.id ?? null,
    road: traveller.road,
    seed,
    startedAt: now,
    ambushAt: length * rng.range(CONVOY.ambushFrom, CONVOY.ambushTo),
    deadline: null,
    attritionAt: null,
    odds: null,
    members: [
      member(traveller.id, traveller.name, 'vip', 'convoy'),
      ...Array.from({ length: guards }, (_, i) => member(`${eventId}:g${i + 1}`, `Hộ vệ ${i + 1}`, 'guard', 'convoy')),
      ...(gang ? gangMembers(eventId, gang, gangStrength) : []),
    ],
    contributions: {},
  };
}

/** The captive is kept in a camp near where the convoy was lost. */
export function startRescue(eventId: string, traveller: Traveller, gang: Gang, gangStrength: number, lostAt: number, seed: number, now: number): EventState {
  return {
    kind: 'rescue',
    travellerId: traveller.id,
    gangId: gang.id,
    road: traveller.road,
    seed,
    startedAt: now,
    ambushAt: lostAt,
    deadline: now + CONVOY.captivitySeconds,
    attritionAt: null,
    odds: null,
    members: [member(traveller.id, traveller.name, 'vip', 'convoy'), ...gangMembers(eventId, gang, gangStrength * 0.7)],
    contributions: {},
  };
}

/** The gang at rest in its hideout. */
export function startCamp(eventId: string, road: string, gang: Gang, gangStrength: number, at: number, seed: number, now: number, camp?: { x: number; z: number }): EventState {
  return {
    kind: 'camp',
    travellerId: null,
    gangId: gang.id,
    road,
    seed,
    startedAt: now,
    ambushAt: at,
    ...(camp ? { camp } : {}),
    deadline: now + CONVOY.campSeconds,
    attritionAt: null,
    odds: null,
    members: gangMembers(eventId, gang, gangStrength),
    contributions: {},
  };
}

/** The ambush has begun (always true for a camp). */
export const isFighting = (s: EventState): boolean => s.deadline !== null;

/** Where the event is on the map at world time `now`. */
export function eventPosition(s: EventState, now: number): { x: number; z: number; yaw: number } {
  const travelled = Math.max(0, now - s.startedAt) * CONVOY.speed;
  if (s.kind !== 'convoy') {
    const p = pointAlong(s.road, s.ambushAt);
    // Off the road, on the side the seed picks.
    const side = s.seed % 2 === 0 ? 1 : -1;
    if (s.camp) return { ...s.camp, yaw: p.yaw };
    return { x: p.x + Math.cos(p.yaw) * 45 * side, z: p.z - Math.sin(p.yaw) * 45 * side, yaw: p.yaw };
  }
  return pointAlong(s.road, s.gangId ? Math.min(travelled, s.ambushAt) : travelled);
}

// --------------------------------------------------------------------------- moving on without players

const strengthOf = (s: EventState, side: NpcSide): number =>
  s.members.filter((m) => m.side === side && m.hp > 0).reduce((sum, m) => sum + (m.hp / ROLE_STATS[m.role].hp) * ROLE_STATS[m.role].damage, 0);

/** Chance that the convoy's guards beat the gang on their own. */
export function convoyOdds(s: EventState): number {
  const [ours, theirs] = [strengthOf(s, 'convoy') ** 1.5, strengthOf(s, 'gang') ** 1.5];
  return ours + theirs > 0 ? ours / (ours + theirs) : 1;
}

/** Leaves the convoy and the gang fighting on their own from `at` on. */
export function beginStandoff(s: EventState, at: number): void {
  if (s.kind !== 'convoy') return;
  s.deadline = at + CONVOY.standoffSeconds;
  s.attritionAt = at;
  s.odds = convoyOdds(s);
}

/** Works the losses of a standoff up to `now` into the members: whoever comes late finds fewer guards standing. */
export function applyAttrition(s: EventState, now: number): void {
  if (s.kind !== 'convoy' || s.deadline === null || s.attritionAt === null || s.odds === null) return;
  const until = Math.min(now, s.deadline);
  const share = Math.max(0, until - s.attritionAt) / CONVOY.standoffSeconds;
  if (share <= 0) return;
  const { odds } = s;
  s.attritionAt = until;
  for (const side of ['convoy', 'gang'] as const) {
    // The likely loser bleeds faster, but the traveller is out of the line of fire.
    const fighters = s.members.filter((m) => m.side === side && m.role !== 'vip');
    let loss = fighters.reduce((sum, m) => sum + ROLE_STATS[m.role].hp, 0) * share * 0.8 * (side === 'convoy' ? 1 - odds : odds);
    for (const m of fighters) {
      const hit = Math.min(m.hp, loss);
      m.hp -= hit;
      loss -= hit;
    }
  }
}

/** "Hub City – Valdor". */
export function roadName(road: string): string {
  const t = TRAVELLERS.find((x) => x.road === road);
  return t ? `${t.from} – ${t.to}` : 'cái';
}

/** One line of news about an event as it stands. */
export function headline(s: EventState): string {
  if (!s.travellerId) return `${gangById(s.gangId!)!.name} đang cắm trại gần đường ${roadName(s.road)}.`;
  const who = travellerById(s.travellerId)!;
  if (s.kind === 'rescue') return `${who.name} đang bị ${gangById(s.gangId!)!.name} giam giữ.`;
  if (isFighting(s)) return `Đoàn xe của ${who.name} đang bị ${gangById(s.gangId!)!.name} tấn công!`;
  const extra = s.members.filter((m) => m.role === 'guard').length - CONVOY.guards;
  return `Đoàn xe của ${who.name} rời ${who.from} đi ${who.to}${extra > 0 ? `, thuê thêm ${extra} hộ vệ vì đường hay bị cướp` : ''}.`;
}

/** What the gang does with a traveller at its mercy. */
export function decideFate(gang: Personality, traveller: Personality, seed: number, playersNear: number): Decision<'captured' | 'killed'> {
  return decide(
    [
      { choice: 'captured', reasons: [['tiền chuộc', gang.greed], ['còn cần con tin', 0.3], ['nạn nhân giàu có', traveller.greed * 0.2]] },
      { choice: 'killed', reasons: [['tàn nhẫn', gang.cruelty], ['sợ bị truy đuổi', playersNear * 0.1]] },
    ],
    seed,
  );
}

/**
 * Advances an event no shard is playing. Returns its result once it is over.
 * Calling it more or less often leads to the same end, because every roll comes from the event's own seed.
 */
export function advanceUnattended(s: EventState, now: number, gang: Personality | null, traveller: Personality | null): EventResult | null {
  if (s.kind === 'convoy' && s.deadline === null) {
    const travelled = (now - s.startedAt) * CONVOY.speed;
    if (!s.gangId) {
      return travelled >= roadById(s.road).length ? { outcome: 'arrived', costly: false, killer: null, reason: 'đường đi yên ổn' } : null;
    }
    if (travelled < s.ambushAt) return null;
    beginStandoff(s, s.startedAt + s.ambushAt / CONVOY.speed);
  }
  if (s.deadline === null || now < s.deadline) {
    applyAttrition(s, now);
    return null;
  }

  if (s.kind === 'camp') return { outcome: 'left', costly: false, killer: null, reason: 'không ai đến dẹp' };
  const rng = new SeededRNG(hashSeed(s.seed, s.kind, 'end'));
  if (s.kind === 'convoy') {
    const odds = s.odds ?? convoyOdds(s);
    applyAttrition(s, now);
    if (rng.next() < odds) {
      const guards = s.members.filter((m) => m.role === 'guard');
      const standing = guards.filter((m) => m.hp > 0).length;
      return { outcome: 'saved', costly: standing * 2 < guards.length, killer: null, reason: `hộ vệ tự đánh lui được (${Math.round(odds * 100)}%)` };
    }
  } else if (rng.next() < 0.5) {
    return { outcome: 'saved', costly: true, killer: null, reason: 'được chuộc về' };
  }
  const fate = decideFate(gang!, traveller!, hashSeed(s.seed, 'fate'), 0);
  // Nobody paid and nobody came: a captive cannot be captured again.
  const outcome = s.kind === 'rescue' ? 'killed' : fate.choice;
  return { outcome, costly: true, killer: null, reason: s.kind === 'rescue' ? 'không ai đến cứu' : fate.because.join(', ') };
}

// --------------------------------------------------------------------------- who earned what

export interface Share {
  readonly characterId: string;
  readonly side: NpcSide;
  /** 0..1 of the winning side's effort. */
  readonly fraction: number;
}

/** Effort below this share of the total is noise, not help. */
const MIN_FRACTION = 0.02;

/** Splits the reward among those who fought for `side`. */
export function sharesFor(contributions: EventState['contributions'], side: NpcSide): Share[] {
  const net = Object.entries(contributions)
    .map(([characterId, c]) => ({ characterId, effort: side === 'convoy' ? c.convoy - c.gang : c.gang - c.convoy }))
    .filter((c) => c.effort > 0);
  const total = net.reduce((sum, c) => sum + c.effort, 0);
  return net
    .map((c) => ({ characterId: c.characterId, side, fraction: c.effort / total }))
    .filter((c) => c.fraction >= MIN_FRACTION)
    .sort((a, b) => b.fraction - a.fraction || (a.characterId < b.characterId ? -1 : 1));
}

/** Whether a character did enough for the convoy's side to have kept a promise to help (`CONVOY.promise`). */
export const keptPromise = (s: EventState, characterId: string): boolean => {
  const c = s.contributions[characterId];
  return c !== undefined && c.convoy - c.gang >= CONVOY.promise && sharesFor(s.contributions, 'convoy').some((x) => x.characterId === characterId);
};

/** The side an outcome is a victory for; null when nobody fought. */
export const winnerOf = (outcome: EventOutcome): NpcSide | null => (outcome === 'saved' ? 'convoy' : outcome === 'arrived' ? null : 'gang');
