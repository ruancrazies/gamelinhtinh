/**
 * Who takes over when a traveller is dead for good (`packages/shared/src/livingWorld/succession.ts`). It depends on the
 * part they played (where there is money somebody turns up soon, a royal house mourns) and on how things stand (nobody
 * dares while the road is dangerous; whoever clears the robbers off it brings the next one sooner). The dead stay dead:
 * a successor is somebody else, who has heard what players did to the one before. Hours are provisional (tạm).
 */
import { factionName, travellerById, type Traveller, type TravellerRole } from './cast.ts';
import { roadName } from './convoy.ts';
import { DANGEROUS } from './memory.ts';

/** Real hours until somebody comes forward. */
export const WAIT_HOURS: Readonly<Record<TravellerRole, number>> = { merchant: 24, envoy: 72, royal: 168 };
/** Share of the wait left once players have cleared a camp off that road. */
const CLEARED = 0.5;
/** People talk about a newcomer for this long (hours). */
const NEWS_HOURS = 72;

export interface Vacancy {
  /** The one who died. */
  readonly after: Traveller;
  readonly hours: number;
  /** A camp beside their road was cleared since. */
  readonly cleared: boolean;
  /** Of their road, 0..1. */
  readonly danger: number;
}

export interface Successor {
  readonly who: Traveller;
  readonly after: Traveller;
  readonly because: readonly string[];
}

export const successorOf = (t: Traveller): Traveller => travellerById(`${t.line}.${t.generation + 1}`)!;
const hoursLeft = (v: Vacancy): number => WAIT_HOURS[v.after.role] * (v.cleared ? CLEARED : 1) - v.hours;

/** Who sets out for the first time now. `anyoneLeft`: some other traveller still lives. */
export function comeForward(vacancies: readonly Vacancy[], anyoneLeft: boolean): Successor[] {
  const take = (v: Vacancy, because: readonly string[]): Successor => ({ who: successorOf(v.after), after: v.after, because });
  const ready = vacancies.filter((v) => hoursLeft(v) <= 0 && v.danger < DANGEROUS);
  if (ready.length > 0) return ready.map((v) => take(v, ['đã đủ thời gian', v.cleared ? 'trại cướp đã bị dẹp' : 'đường đủ yên']));
  if (anyoneLeft || vacancies.length === 0) return [];
  // The roads never stay empty: whoever would have come first takes the risk.
  const first = vacancies.reduce((a, b) => (hoursLeft(b) < hoursLeft(a) ? b : a));
  return [take(first, ['không còn ai đi đường'])];
}

/** How one line of travellers stands, for people to talk about. */
export interface LineNews {
  readonly who: Traveller;
  readonly dead: boolean;
  /** Since their death, or since they took over; null for someone who was always there. */
  readonly hours: number | null;
}

export function successionTalk(lines: readonly LineNews[], danger: (road: string) => number): string[] {
  return lines.flatMap(({ who, dead, hours }) => {
    const nation = factionName(who.nation);
    if (dead) {
      const afraid = danger(who.road) >= DANGEROUS ? ` Đường ${roadName(who.road)} còn cướp thì chưa ai dám thay.` : '';
      switch (who.role) {
        case 'merchant':
          return [`Tuyến buôn ${roadName(who.road)} bỏ trống từ khi ${who.name} qua đời.${afraid}`];
        case 'envoy':
          return [`${nation} đang chọn người thay ${who.name}.${afraid}`];
        case 'royal':
          return [`${nation} đang để tang ${who.name}.${afraid}`];
      }
    }
    const before = predecessorOf(who);
    return before && hours !== null && hours < NEWS_HOURS ? [arrival(who, before)] : [];
  });
}

export const predecessorOf = (t: Traveller): Traveller | null => (t.generation > 1 ? travellerById(t.generation === 2 ? t.line : `${t.line}.${t.generation - 1}`)! : null);

export function arrival(who: Traveller, before: Traveller): string {
  switch (who.role) {
    case 'merchant':
      return `${who.name} vừa tiếp quản tuyến buôn của ${before.name}.`;
    case 'envoy':
      return `${factionName(who.nation)} đã cử ${who.name} thay ${before.name}.`;
    case 'royal':
      return `Hết tang ${before.name}, ${who.name} thay mặt hoàng tộc ${factionName(who.nation)} lên đường.`;
  }
}
