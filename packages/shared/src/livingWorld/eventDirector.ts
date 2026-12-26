/**
 * Decides what the world does next (`packages/shared/src/livingWorld/eventDirector.ts`): who travels, whether a gang goes
 * after them, and how NPCs answer players. Pure rules over the stored facts; every decision explains itself.
 */
import type { NpcSide } from '../protocol.ts';
import type { Gang, Traveller } from './cast.ts';
import { DANGEROUS, type RoadMemory } from './memory.ts';
import { decide, hashSeed, type Decision, type Personality } from './npcBrain.ts';

export type NpcStatus = 'alive' | 'wounded' | 'captive' | 'dead';

export interface TravellerFacts {
  readonly who: Traveller;
  readonly status: NpcStatus;
  /** World time (s) of the last trip. */
  readonly lastTripAt: number;
}

export interface GangFacts {
  readonly who: Gang;
  /** 1 = the band it started as; grows with success, shrinks with defeat. */
  readonly strength: number;
}

const HOUR = 3600;
/** A band that was beaten down further has to recover first. */
export const MIN_STRENGTH = 0.4;

/** Picks who sets out next, or null when nobody can or wants to. */
export function chooseTraveller(all: readonly TravellerFacts[], now: number, seed: number, danger: (road: string) => number = () => 0): { facts: TravellerFacts; decision: Decision<string> } | null {
  const free = all.filter((t) => t.status === 'alive');
  if (free.length === 0) return null;
  const decision = decide(
    free.map((t) => ({
      choice: t.who.id,
      reasons: [
        ['lâu rồi chưa đi', Math.min(1, (now - t.lastTripAt) / (4 * HOUR))] as const,
        ['ham lợi', t.who.personality.greed * 0.3] as const,
        ['không ngại đường xa', t.who.personality.courage * 0.3] as const,
        ['sợ đường hay bị cướp', -danger(t.who.road) * (1 - t.who.personality.courage) * 0.8] as const,
      ],
    })),
    seed,
  );
  return { facts: free.find((t) => t.who.id === decision.choice)!, decision };
}

/** Picks the gang that lies in wait; `choice` 'none' lets the convoy pass. */
export function chooseGang(gangs: readonly GangFacts[], traveller: Traveller, night: boolean, seed: number): { gang: GangFacts | null; decision: Decision<string> } {
  const decision = decide(
    [
      { choice: 'none', reasons: [['không đáng liều', 0.7]] },
      ...gangs
        .filter((g) => g.strength >= MIN_STRENGTH)
        .map((g) => ({
          choice: g.who.id,
          reasons: [
            ['thèm của', g.who.personality.greed * (0.5 + traveller.personality.greed * 0.5)] as const,
            ['đông người', Math.min(1, g.strength) * 0.4] as const,
            ['liều lĩnh', g.who.personality.courage * 0.3] as const,
            ['trời tối dễ ra tay', night ? 0.2 : 0] as const,
          ],
        })),
    ],
    seed,
  );
  return { gang: gangs.find((g) => g.who.id === decision.choice) ?? null, decision };
}

/** What a robbed road leads to: a gang that did well there may settle beside it. Null: the roads are quiet enough. */
export function chooseCamp(gangs: readonly GangFacts[], roads: readonly RoadMemory[], seed: number): { gang: GangFacts; road: RoadMemory; decision: Decision<string> } | null {
  const spots = roads.flatMap((road) => {
    const gang = gangs.find((g) => g.who.id === road.last?.gangId);
    return gang && gang.strength >= MIN_STRENGTH && road.danger >= DANGEROUS ? [{ gang, road }] : [];
  });
  if (spots.length === 0) return null;
  const decision = decide(
    [
      { choice: 'none', reasons: [['cứ di chuyển cho an toàn', 0.75]] },
      ...spots.map(({ gang, road }) => ({
        choice: road.road,
        reasons: [
          ['đường này dễ kiếm ăn', road.danger] as const,
          ['đông người', Math.min(1, gang.strength) * 0.2] as const,
        ],
      })),
    ],
    hashSeed(seed, 'camp'),
  );
  const spot = spots.find((s) => s.road.road === decision.choice);
  return spot ? { ...spot, decision } : null;
}

/** A band beaten down finds new members while nobody bothers it, once per story. */
export const gangRecovery = (strength: number): number => (strength < 1 ? Math.min(1, strength + 0.05) : strength);

export interface PlayerStanding {
  /** Reputation with the NPC's faction. */
  readonly reputation: number;
  /** Has hurt or betrayed this NPC's side before or in this very fight. */
  readonly wronged: boolean;
  /** Has saved this NPC before. */
  readonly saved: boolean;
  /** What this NPC has heard about them and the one they took over from. */
  readonly kin?: { readonly name: string; readonly saved: boolean; readonly wronged: boolean };
}

/** Whether an NPC takes a player up on the offer to fight on its side. */
export function answerOffer(npc: Personality, side: NpcSide, p: PlayerStanding, underAttack: boolean, seed: number): Decision<'accept' | 'refuse'> {
  return decide(
    [
      {
        choice: 'accept',
        reasons: [
          ['dễ tin người', npc.trust],
          ['danh tiếng tốt', Math.min(1, Math.max(0, p.reputation) / 100)],
          ['từng được cứu', p.saved ? 1 : 0],
          ['từng cứu người đi trước', p.kin?.saved ? 0.15 : 0],
          ['đang nguy cấp', underAttack ? 0.5 : 0],
          ['thêm người thêm sức', side === 'gang' ? npc.greed * 0.3 : 0],
        ],
      },
      {
        choice: 'refuse',
        reasons: [
          ['không quen biết', 0.5],
          ['đa nghi', (1 - npc.trust) * 0.5],
          ['tai tiếng xấu', Math.min(1, Math.max(0, -p.reputation) / 50)],
          ['từng bị phản bội', p.wronged ? 2 : 0],
          ['từng hại người đi trước', p.kin?.wronged ? 0.15 : 0],
        ],
      },
    ],
    hashSeed(seed, side),
  );
}

/** Reputation of the band after an event: success feeds it, defeat scatters it. */
export function gangStrengthAfter(strength: number, won: boolean): number {
  return Math.min(1.6, Math.max(0.2, won ? strength + 0.15 : strength - 0.35));
}
