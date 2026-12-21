/**
 * Everything the player can hit (city NPCs, monsters...) behind one interface, so the player's attacks
 * and spells do not care which manager owns a target.
 */
import type { CombatTarget, DamageResult, HitReaction } from '@shared/combat';

export type DamageSource = 'player' | 'environment';

export interface Combatant extends CombatTarget {
  y: number;
  /** Body height (m): where damage numbers and effects appear. */
  readonly height: number;
  /** Flat DEF stat used by the GDD Ch.4 damage formula (0 when unarmored). */
  readonly defense: number;
  /** Extra percentage damage reduction (shields/buffs/species), 0..1. */
  readonly reduction: number;
  readonly vitals: { hp: number; maxHp: number };
  /** Presentation-only bright hit flash driven by CombatFeel (0 = off, 0..1 intensity + linear RGB). */
  setHitFlash?(intensity: number, r: number, g: number, b: number): void;
}

export interface CombatantSource {
  readonly combatants: readonly Combatant[];
  owns(t: Combatant): boolean;
  applyHit(t: Combatant, damage: number, reaction: HitReaction, dirX: number, dirZ: number, knockback: number, now: number, source?: DamageSource, blocked?: boolean): { result: DamageResult };
  applyDot(t: Combatant, damage: number, now: number, source?: DamageSource): DamageResult;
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

  applyHit(t: Combatant, damage: number, reaction: HitReaction, dirX: number, dirZ: number, knockback: number, now: number, source: DamageSource = 'environment', blocked = false): { result: DamageResult } {
    return this.sourceOf(t).applyHit(t, damage, reaction, dirX, dirZ, knockback, now, source, blocked);
  }

  applyDot(t: Combatant, damage: number, now: number, source: DamageSource = 'environment'): DamageResult {
    return this.sourceOf(t).applyDot(t, damage, now, source);
  }

  elementMult(t: Combatant, element: string): number {
    return this.sourceOf(t).elementMult?.(t, element) ?? 1;
  }
}
