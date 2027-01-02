/**
 * Who hands out work and trades with players (`packages/shared/src/quests/givers.ts`). They stand at fixed spots known
 * to both sides, so the server can check who a player is really talking to. Names are provisional (tạm).
 */
import { TOWNS } from '../worldTowns.ts';

export interface QuestGiver {
  readonly id: string;
  readonly name: string;
  readonly place: string;
  readonly x: number;
  readonly z: number;
  /** Nation (regions.ts NATIONS) that is grateful for the work; '' = none. */
  readonly nation: string;
  /** Buys and sells goods; a notice board does not. */
  readonly trades: boolean;
}

/** How close a player must stand (m). */
export const GIVER_RADIUS = 6;

/** Radius of the open ring around the well, where people wait (see `townWaypoints`). */
const PLAZA = { capital: 14, town: 11, village: 8 } as const;

export const QUEST_GIVERS: readonly QuestGiver[] = [
  // the two boards of cityGenerator.ts
  { id: 'hub_job_board', name: 'Bảng việc Hội Mạo Hiểm', place: 'Hub City', x: -24, z: -42, nation: '', trades: false },
  { id: 'hub_bounty_board', name: 'Bảng truy nã', place: 'Hub City', x: -14, z: 58, nation: '', trades: false },
  { id: 'hub_market', name: 'Quản sự chợ Hub City', place: 'Hub City', x: 28, z: 32, nation: '', trades: true },
  ...TOWNS.map((t): QuestGiver => ({
    id: `giver_${t.id}`,
    name: 'Quản sự thị trấn',
    place: t.label.replace(/ \(.*\)$/, ''),
    x: t.x,
    z: t.z + PLAZA[t.town!.size],
    nation: t.town!.nation,
    trades: true,
  })),
];

const byId = new Map(QUEST_GIVERS.map((g) => [g.id, g]));

export const giverById = (id: string): QuestGiver | undefined => byId.get(id);
