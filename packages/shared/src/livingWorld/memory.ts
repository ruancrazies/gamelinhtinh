/**
 * What the world remembers and how that changes it (`packages/shared/src/livingWorld/memory.ts`): roads where convoys get
 * robbed, land nobody hunts in any more, and people who keep their word or do not. Plain statistics over stored facts,
 * so every effect can be explained. Memories fade; rewards never depend on them. Numbers are provisional (tạm).
 */
import type { EventKind, EventOutcome } from './convoy.ts';

// --------------------------------------------------------------------------- roads

/** An event that has ended. */
export interface PastEvent {
  readonly kind: EventKind;
  readonly road: string;
  /** Null: nobody lay in wait. */
  readonly gangId: string | null;
  /** Null for a camp: no traveller took part. */
  readonly travellerId: string | null;
  readonly outcome: EventOutcome;
  readonly costly: boolean;
  /** Distance along the road (m). */
  readonly at: number;
  readonly hoursAgo: number;
}

export interface RoadMemory {
  readonly road: string;
  /** 0 = safe, 1 = nobody gets through. */
  readonly danger: number;
  /** Convoys attacked here within memory. */
  readonly attacks: number;
  /** The latest attack, until its gang was dealt with or moved on. */
  readonly last: PastEvent | null;
}

/** Older events are not even looked up. */
export const ROAD_MEMORY_HOURS = 72;
const ROAD_HALF_LIFE_HOURS = 12;
/** From here on people call a road dangerous. */
export const DANGEROUS = 0.4;

/** How bad an ending was for the road (0..1), and how much it counts. */
function verdict(e: PastEvent): readonly [severity: number, weight: number] {
  switch (e.outcome) {
    case 'arrived':
      return [0, 1];
    case 'saved':
      // Clearing a camp is what makes a road safe again.
      return e.kind === 'camp' ? [0, 3] : e.kind === 'rescue' ? [0, 1] : [e.costly ? 0.6 : 0.3, 1];
    case 'captured':
      return [1, 1];
    case 'killed':
      return [1, e.kind === 'rescue' ? 0.5 : 1];
    case 'left':
      return [1, 0.5];
  }
}

export function rememberRoads(events: readonly PastEvent[]): RoadMemory[] {
  const roads = new Map<string, { bad: number; all: number; attacks: number; last: PastEvent | null; settledHoursAgo: number }>();
  for (const e of events) {
    if (e.hoursAgo > ROAD_MEMORY_HOURS) continue;
    let r = roads.get(e.road);
    if (!r) roads.set(e.road, (r = { bad: 0, all: 0, attacks: 0, last: null, settledHoursAgo: Infinity }));
    const [severity, weight] = verdict(e);
    const w = weight * 0.5 ** (Math.max(0, e.hoursAgo) / ROAD_HALF_LIFE_HOURS);
    r.bad += severity * w;
    r.all += w;
    if (e.kind === 'camp' || (e.kind === 'rescue' && e.outcome === 'saved')) r.settledHoursAgo = Math.min(r.settledHoursAgo, e.hoursAgo);
    if (e.kind !== 'convoy' || !e.gangId) continue;
    r.attacks++;
    if (!r.last || e.hoursAgo < r.last.hoursAgo) r.last = e;
  }
  // The 1 stands for "no news": a single robbery makes a road suspect, not deadly.
  return [...roads].map(([road, r]) => ({ road, danger: r.bad / (r.all + 1), attacks: r.attacks, last: r.last && r.last.hoursAgo < r.settledHoursAgo ? r.last : null }));
}

/** Guards hired on top of the usual ones. */
export const extraGuards = (danger: number): number => Math.round(Math.min(1, Math.max(0, danger)) * 4);

// --------------------------------------------------------------------------- hunting grounds

/** Hunting in one region, all monsters together. */
export interface RegionHunts {
  /** Kills in the last two days. */
  readonly recent: number;
  /** What two days usually bring, from the weeks before. */
  readonly usual: number;
  /** Players killed by monsters in the last two days. */
  readonly deaths: number;
}

/** Below this many kills a region was never really hunted in, so nobody can have neglected it. */
const USED_GROUND = 60;
const THINNED_AT = 600;

/** From -1 (hunted out) over 0 (as always) to 1 (monsters are taking over). */
export function regionPressure(h: RegionHunts): number {
  const neglect = h.usual >= USED_GROUND ? Math.max(0, 1 - h.recent / h.usual) : 0;
  const fear = Math.min(0.5, h.deaths / 20);
  const thinned = Math.min(1, Math.max(0, h.recent - h.usual) / THINNED_AT);
  return Math.max(-1, Math.min(1, neglect + fear - thinned));
}

/** Factor on how many monsters roam around a player there. Kept small: it must be felt, not break the balance. */
export const crowding = (pressure: number): number => 1 + 0.25 * pressure;

// --------------------------------------------------------------------------- people

/** What a giver remembers of a character. */
export interface Dealings {
  readonly kept: number;
  /** Accepted, then given up or left undone. */
  readonly broken: number;
  /** Attacked travellers of the giver's nation, or let them down for a gang. */
  readonly betrayed: boolean;
  /** Work done for the nation since then. */
  readonly amends: number;
}

export type Attitude = 'betrayed' | 'wary' | 'neutral' | 'trusted';

export const NO_DEALINGS: Dealings = { kept: 0, broken: 0, betrayed: false, amends: 0 };
export const DEALINGS_DAYS = 30;
/** Work it takes before a betrayal is forgiven. */
export const AMENDS_NEEDED = 3;

export function attitude(d: Dealings): Attitude {
  if (d.betrayed && d.amends < AMENDS_NEEDED) return 'betrayed';
  if (d.broken >= 2 && d.broken > d.kept / 2) return 'wary';
  return d.kept >= 3 && d.broken * 4 <= d.kept ? 'trusted' : 'neutral';
}

/** How much work someone is given to choose from. */
export const offersFor = (a: Attitude): number => (a === 'betrayed' ? 1 : a === 'wary' ? 2 : 3);
/** Whether they are let in on robbers, convoys and strange deaths. */
export const isConfidant = (a: Attitude): boolean => a === 'neutral' || a === 'trusted';

/** The first words of someone who remembers; empty for a stranger. */
export function greeting(d: Dealings): string {
  switch (attitude(d)) {
    case 'betrayed':
      return d.amends > 0
        ? `Bạn từng quay lưng với người của chúng tôi. Bạn đã làm xong ${d.amends} việc để chuộc lỗi, còn ${AMENDS_NEEDED - d.amends} việc nữa.`
        : `Chúng tôi chưa quên bạn đã quay lưng với người của mình. Làm xong ${AMENDS_NEEDED} việc rồi hãy nói chuyện tin tưởng.`;
    case 'wary':
      return `Bạn đã bỏ dở ${d.broken} việc của tôi, nên tôi chỉ dám giao việc nhỏ.`;
    case 'trusted':
      return `Lại là bạn! Đã ${d.kept} lần nhờ và lần nào cũng xong, tôi yên tâm lắm.`;
    case 'neutral':
      return '';
  }
}
