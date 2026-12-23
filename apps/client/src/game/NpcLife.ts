/**
 * Client-side town NPC display titles + re-exports of the shared `TownBrain`.
 * Simulation logic lives in `@shared/townBrain` so client and server share one scheduler.
 */
import type { JobKind } from '@shared/worldTownLife';
export { TownBrain, type BrainHost, type TownNpc } from '@shared/townBrain';

export const JOB_TITLE: Record<JobKind, string> = {
  blacksmith: 'Thợ rèn',
  farmer: 'Nông dân',
  herder: 'Người chăn nuôi',
  innkeeper: 'Chủ quán',
  patron: 'Thực khách',
  merchant: 'Thương nhân',
  priest: 'Tu sĩ',
  guard: 'Lính gác',
  villager: 'Dân làng',
};
