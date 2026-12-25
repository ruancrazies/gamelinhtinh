/**
 * PvP on the server (`apps/server/src/pvp.ts`): zone rules, friendly duels (1v1 or party vs party) and
 * the "in PvP" state that stops mana regeneration (GDD Ch.1 / Ch.4).
 */
import type { DuelEndReason } from '@shared/protocol';
import { playersMayFight, pvpModeAt, type PvpMode } from '@shared/pvpRules';
import { horizontalDistance, type PlayerEntry, type ShardHost } from './host.ts';
import { Invitations, type PartyManager } from './social.ts';

interface Duel {
  readonly sides: readonly [ReadonlySet<string>, ReadonlySet<string>];
  /** Beaten, fled or gone; they can no longer hit or be hit in this duel. */
  readonly out: Set<string>;
  readonly beginsAt: number;
  readonly endsAt: number;
  readonly center: { readonly x: number; readonly z: number };
  /** HP and mana before the duel: a friendly fight has no lasting effect. */
  readonly before: ReadonlyMap<string, { hp: number; mana: number }>;
}

const DUEL_COUNTDOWN_SECONDS = 3;
const DUEL_MAX_SECONDS = 180;
const DUEL_START_DISTANCE = 30;
const DUEL_LEASH = 60;

export class PvpManager {
  private readonly duelOf = new Map<string, Duel>();
  private readonly invites = new Invitations<{ team: boolean }>();
  private readonly pvpUntil = new Map<string, number>();
  private readonly modeCache = new Map<string, PvpMode>();

  constructor(
    private readonly host: ShardHost,
    private readonly parties: PartyManager,
  ) {}

  /** Policy handed to `WorldSim.step`. */
  readonly mayFight = (attackerId: string, targetId: string): boolean => {
    const a = this.duelOf.get(attackerId);
    const duelOpponents = this.areOpponents(attackerId, targetId);
    if (a && !duelOpponents && (a.out.has(attackerId) || a === this.duelOf.get(targetId))) return false;
    return playersMayFight({
      attackerMode: this.modeOf(attackerId),
      targetMode: this.modeOf(targetId),
      sameParty: this.parties.sameParty(attackerId, targetId),
      duelOpponents,
    });
  };

  readonly isLethal = (attackerId: string, targetId: string): boolean => !this.areOpponents(attackerId, targetId);

  private areOpponents(a: string, b: string): boolean {
    const d = this.duelOf.get(a);
    if (!d || d !== this.duelOf.get(b) || this.host.world.now < d.beginsAt || d.out.has(a) || d.out.has(b)) return false;
    return d.sides[0].has(a) !== d.sides[0].has(b);
  }

  private modeOf(playerId: string): PvpMode {
    let mode = this.modeCache.get(playerId);
    if (mode === undefined) {
      const p = this.host.players.get(playerId)?.sim;
      mode = p ? pvpModeAt(p.x, p.y, p.z) : 'none';
      this.modeCache.set(playerId, mode);
    }
    return mode;
  }

  inDuel(playerId: string): boolean {
    return this.duelOf.has(playerId);
  }

  inPvp(playerId: string): boolean {
    return this.duelOf.has(playerId) || (this.pvpUntil.get(playerId) ?? 0) > this.host.world.now;
  }

  // ------------------------------------------------------------------------- duels

  request(from: PlayerEntry, targetId: string, team: boolean): string | null {
    const target = this.host.players.get(targetId);
    if (!target || !target.online || target === from) return 'Không tìm thấy người chơi này';
    const problem = this.whyNoDuel(from, target, team);
    if (problem) return problem;
    this.invites.offer(from.id, targetId, this.host.world.now, { team });
    this.host.send(targetId, { kind: 'duelInvited', fromId: from.id, from: from.name, team });
    this.host.send(from.id, { kind: 'notice', text: `Đã thách đấu ${target.name}` });
    return null;
  }

  answer(player: PlayerEntry, fromId: string, accept: boolean): string | null {
    const invite = this.invites.take(fromId, player.id, this.host.world.now);
    if (!invite) return 'Lời thách đấu đã hết hạn';
    const from = this.host.players.get(fromId);
    if (!from) return 'Người thách đấu đã rời đi';
    if (!accept) {
      this.host.send(fromId, { kind: 'notice', text: `${player.name} từ chối đấu` });
      return null;
    }
    const problem = this.whyNoDuel(from, player, invite.data.team);
    if (problem) return problem;
    this.begin(this.sideOf(from, invite.data.team), this.sideOf(player, invite.data.team), from);
    return null;
  }

  private sideOf(p: PlayerEntry, team: boolean): PlayerEntry[] {
    const ids = team ? this.parties.membersOf(p.id) : [p.id];
    return ids.flatMap((id) => this.host.players.get(id) ?? []);
  }

  private whyNoDuel(a: PlayerEntry, b: PlayerEntry, team: boolean): string | null {
    if (team && this.parties.sameParty(a.id, b.id)) return 'Hai người đang cùng nhóm';
    for (const p of [...this.sideOf(a, team), ...this.sideOf(b, team)]) {
      if (!p.online || !p.sim.alive) return `${p.name} chưa sẵn sàng`;
      if (this.duelOf.has(p.id)) return `${p.name} đang trong trận khác`;
      if (this.modeOf(p.id) === 'none') return `${p.name} đang ở vùng cấm PvP`;
      if (horizontalDistance(p.sim, a.sim) > DUEL_START_DISTANCE) return `${p.name} ở quá xa`;
    }
    return null;
  }

  private begin(sideA: PlayerEntry[], sideB: PlayerEntry[], at: PlayerEntry): void {
    const now = this.host.world.now;
    const all = [...sideA, ...sideB];
    const duel: Duel = {
      sides: [new Set(sideA.map((p) => p.id)), new Set(sideB.map((p) => p.id))],
      out: new Set(),
      beginsAt: now + DUEL_COUNTDOWN_SECONDS,
      endsAt: now + DUEL_COUNTDOWN_SECONDS + DUEL_MAX_SECONDS,
      center: { x: at.sim.x, z: at.sim.z },
      before: new Map(all.map((p) => [p.id, { hp: p.sim.vitals.hp, mana: p.sim.caster.mana }])),
    };
    for (const p of all) {
      this.duelOf.set(p.id, duel);
      const mine = duel.sides[0].has(p.id) ? 0 : 1;
      this.host.send(p.id, {
        kind: 'duelStarted',
        allies: [...duel.sides[mine]],
        opponents: [...duel.sides[1 - mine]],
        seconds: DUEL_COUNTDOWN_SECONDS,
      });
    }
  }

  /** Marks someone as beaten in their duel, ending it when their whole side is out. */
  knockOut(playerId: string, reason: DuelEndReason): void {
    const duel = this.duelOf.get(playerId);
    if (!duel || duel.out.has(playerId)) return;
    duel.out.add(playerId);
    for (const side of [0, 1] as const) {
      if ([...duel.sides[side]].every((id) => duel.out.has(id))) {
        this.finish(duel, side === 0 ? 1 : 0, reason);
        return;
      }
    }
  }

  private finish(duel: Duel, winner: 0 | 1 | null, reason: DuelEndReason): void {
    for (const side of [0, 1] as const) {
      for (const id of duel.sides[side]) {
        if (this.duelOf.get(id) !== duel) continue;
        this.duelOf.delete(id);
        this.pvpUntil.delete(id);
        const p = this.host.players.get(id);
        if (!p) continue;
        const before = duel.before.get(id)!;
        if (p.sim.alive) {
          p.sim.vitals.hp = Math.min(p.sim.vitals.maxHp, Math.max(p.sim.vitals.hp, before.hp));
          p.sim.caster.mana = Math.min(p.sim.caster.maxMana, Math.max(p.sim.caster.mana, before.mana));
        }
        this.host.send(id, { kind: 'duelEnded', won: winner === null ? null : winner === side, reason });
      }
    }
  }

  // ------------------------------------------------------------------------- per tick

  noteHit(attackerId: string, targetId: string): void {
    if (!this.host.players.has(attackerId) || attackerId === targetId) return;
    const until = this.host.world.now + this.host.config.pvpCombatSeconds;
    this.pvpUntil.set(attackerId, until);
    this.pvpUntil.set(targetId, until);
  }

  /** Call once before every world step. */
  update(): void {
    this.modeCache.clear();
    const now = this.host.world.now;
    for (const duel of new Set(this.duelOf.values())) {
      if (now >= duel.endsAt) {
        this.finish(duel, null, 'timeout');
        continue;
      }
      for (const id of duel.before.keys()) {
        if (duel.out.has(id)) continue;
        const p = this.host.players.get(id);
        if (!p || !p.online) this.knockOut(id, 'forfeit');
        else if (this.modeOf(id) === 'none' || horizontalDistance(p.sim, duel.center) > DUEL_LEASH) this.knockOut(id, 'left_area');
      }
    }
    for (const p of this.host.players.values()) p.sim.caster.setContext(this.inPvp(p.id) ? 'pvp' : 'world');
  }

  forget(playerId: string): void {
    this.knockOut(playerId, 'forfeit');
    this.duelOf.delete(playerId);
    this.pvpUntil.delete(playerId);
  }
}
