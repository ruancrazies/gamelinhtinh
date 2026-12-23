/**
 * Everything the player can hit (city NPCs, monsters, players...) behind one interface, so the
 * player's attacks and spells do not care which manager owns a target.
 */
import {
  ENVIRONMENT_ATTACKER_ID,
  type AttackerId,
  type Damageable,
  type DamageResult,
  type HitReaction,
} from '@shared/combat';

export interface Combatant extends Damageable {
  /** Presentation-only bright hit flash driven by CombatFeel (0 = off, 0..1 intensity + linear RGB). */
  setHitFlash?(intensity: number, r: number, g: number, b: number): void;
}

export interface CombatantSource {
  readonly combatants: readonly Combatant[];
  owns(t: Combatant): boolean;
  applyHit(t: Combatant, damage: number, reaction: HitReaction, dirX: number, dirZ: number, knockback: number, now: number, attackerId?: AttackerId, blocked?: boolean): { result: DamageResult };
  applyDot(t: Combatant, damage: number, now: number, attackerId?: AttackerId): DamageResult;
  /** Weakness / resistance multiplier for an element ('' or 'pure' = physical). */
  elementMult?(t: Combatant, element: string): number;
}

export class CombatWorld {
  private readonly all: Combatant[] = [];

  constructor(private readonly sources: CombatantSource[]) {}

  /** Every target from every source (alive or not). Rebuilt on each call: the lists change as monsters spawn. */
  get npcs(): Combatant[] {
    this.all.length = 0;
    for (const s of this.sources) for (const c of s.combatants) this.all.push(c);
    return this.all;
  }

  private sourceOf(t: Combatant): CombatantSource {
    const s = this.sources.find((x) => x.owns(t));
    if (!s) throw new Error('Combatant without a source');
    return s;
  }

  applyHit(t: Combatant, damage: number, reaction: HitReaction, dirX: number, dirZ: number, knockback: number, now: number, attackerId: AttackerId = ENVIRONMENT_ATTACKER_ID, blocked = false): { result: DamageResult } {
    return this.sourceOf(t).applyHit(t, damage, reaction, dirX, dirZ, knockback, now, attackerId, blocked);
  }

  applyDot(t: Combatant, damage: number, now: number, attackerId: AttackerId = ENVIRONMENT_ATTACKER_ID): DamageResult {
    return this.sourceOf(t).applyDot(t, damage, now, attackerId);
  }

  elementMult(t: Combatant, element: string): number {
    return this.sourceOf(t).elementMult?.(t, element) ?? 1;
  }
}
