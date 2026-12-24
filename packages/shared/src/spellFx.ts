/** What a client needs to draw a spell, taken from simulation events. Local play and the server use the same translation. */
import { areaDuration } from './spellAreas.ts';
import type { SpellSimEvent } from './spellSim.ts';

export interface SpellFx {
  readonly fx: 'area' | 'pulse' | 'areaEnd' | 'wall' | 'wallEnd' | 'support' | 'strike' | 'status' | 'blink';
  readonly spellId: string;
  readonly casterId: string;
  /** Area or wall this belongs to, or the entity a buff or status landed on. */
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly dirX: number;
  readonly dirZ: number;
  readonly radius: number;
  /** How long it lasts (area, wall, status). */
  readonly seconds: number;
  /** Element of a minion's hit, or the kind of status. */
  readonly tag: string;
  /** HP restored by a support spell. */
  readonly amount: number;
}

const base = { id: '', dirX: 0, dirZ: 1, radius: 0, seconds: 0, tag: '', amount: 0 };

/** `where` finds the position of an entity (for buffs and statuses). */
export function toSpellFx(ev: SpellSimEvent, where: (id: string) => { readonly x: number; readonly y: number; readonly z: number } | undefined): SpellFx | null {
  switch (ev.type) {
    case 'spellAreaSpawned': {
      const { area: a } = ev;
      const def = a.spell.area!;
      return {
        ...base, fx: 'area', spellId: a.spell.id, casterId: a.casterId, id: a.id, x: a.x, y: a.y, z: a.z, dirX: a.dirX, dirZ: a.dirZ,
        radius: def.radius, seconds: a.armed ? areaDuration(def) : (def.trap?.life ?? 0),
      };
    }
    case 'spellAreaPulse':
      return {
        ...base, fx: 'pulse', spellId: ev.area.spell.id, casterId: ev.area.casterId, id: ev.area.id, x: ev.x, y: ev.y, z: ev.z,
        dirX: ev.area.dirX, dirZ: ev.area.dirZ, radius: ev.radius, tag: ev.phase ? '' : 'trap',
      };
    case 'spellAreaEnded':
      return { ...base, fx: 'areaEnd', spellId: ev.spell.id, casterId: ev.casterId, id: ev.areaId, x: ev.x, y: ev.y, z: ev.z };
    case 'spellWallRaised':
    case 'spellWallFell': {
      const { wall: w } = ev;
      return {
        ...base, fx: ev.type === 'spellWallRaised' ? 'wall' : 'wallEnd', spellId: w.spell.id, casterId: w.casterId, id: w.id,
        x: w.x, y: w.y, z: w.z, dirX: w.dirX, dirZ: w.dirZ, radius: w.halfWidth, seconds: w.left,
      };
    }
    case 'spellSupport': {
      const at = where(ev.targetId);
      return at ? { ...base, fx: 'support', spellId: ev.spell.id, casterId: ev.casterId, id: ev.targetId, x: at.x, y: at.y, z: at.z, amount: ev.healed } : null;
    }
    case 'spellStatus': {
      if ((ev.status !== 'stun' && ev.status !== 'root') || ev.seconds < 0.5) return null;
      const at = where(ev.targetId);
      return at ? { ...base, fx: 'status', spellId: '', casterId: ev.attackerId, id: ev.targetId, x: at.x, y: at.y, z: at.z, seconds: ev.seconds, tag: ev.status } : null;
    }
    case 'spellMinionStrike':
      return {
        ...base, fx: 'strike', spellId: ev.minion.spell.id, casterId: ev.minion.casterId, id: ev.minion.id, x: ev.x, y: ev.y, z: ev.z, radius: ev.radius, tag: ev.element,
      };
    default:
      return null;
  }
}
