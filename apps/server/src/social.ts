/** Parties and chat (`apps/server/src/social.ts`). Parties live on one shard and are not stored. */
import type { ChatChannel, PartyMemberView } from '@shared/protocol';
import { horizontalDistance, type PlayerEntry, type ShardHost } from './host.ts';

interface Party {
  leaderId: string;
  readonly members: Set<string>;
}

const INVITE_SECONDS = 30;
const PARTY_REFRESH_SECONDS = 1;

/** Pending yes/no questions between two players, keyed by who was asked and who asked. */
export class Invitations<T = undefined> {
  private readonly pending = new Map<string, { expiresAt: number; data: T }>();

  offer(fromId: string, toId: string, now: number, data: T): void {
    for (const [key, p] of this.pending) if (p.expiresAt < now) this.pending.delete(key);
    this.pending.set(`${toId}<${fromId}`, { expiresAt: now + INVITE_SECONDS, data });
  }

  /** Removes and returns the invitation if it is still open. */
  take(fromId: string, toId: string, now: number): { data: T } | null {
    const key = `${toId}<${fromId}`;
    const p = this.pending.get(key);
    this.pending.delete(key);
    return p && p.expiresAt >= now ? p : null;
  }
}

export class PartyManager {
  private readonly partyOf = new Map<string, Party>();
  private readonly invites = new Invitations();
  private nextRefresh = 0;

  constructor(private readonly host: ShardHost) {}

  sameParty(a: string, b: string): boolean {
    const p = this.partyOf.get(a);
    return p !== undefined && p === this.partyOf.get(b);
  }

  /** The player's party members including themselves; just themselves when solo. */
  membersOf(playerId: string): readonly string[] {
    const p = this.partyOf.get(playerId);
    return p ? [...p.members] : [playerId];
  }

  invite(from: PlayerEntry, targetId: string): string | null {
    const target = this.host.players.get(targetId);
    if (!target || !target.online || target === from) return 'Không tìm thấy người chơi này';
    const mine = this.partyOf.get(from.id);
    if (mine && mine.leaderId !== from.id) return 'Chỉ trưởng nhóm được mời';
    if (mine && mine.members.size >= this.host.config.partyMax) return 'Nhóm đã đủ người';
    if (this.partyOf.has(targetId)) return `${target.name} đã có nhóm`;
    this.invites.offer(from.id, targetId, this.host.world.now, undefined);
    this.host.send(targetId, { kind: 'partyInvited', fromId: from.id, from: from.name });
    this.host.send(from.id, { kind: 'notice', text: `Đã mời ${target.name} vào nhóm` });
    return null;
  }

  answer(player: PlayerEntry, fromId: string, accept: boolean): string | null {
    if (!this.invites.take(fromId, player.id, this.host.world.now)) return 'Lời mời đã hết hạn';
    const from = this.host.players.get(fromId);
    if (!from) return 'Người mời đã rời đi';
    if (!accept) {
      this.host.send(fromId, { kind: 'notice', text: `${player.name} từ chối vào nhóm` });
      return null;
    }
    if (this.partyOf.has(player.id)) return 'Bạn đã có nhóm';
    let party = this.partyOf.get(fromId);
    if (party && party.leaderId !== fromId) return 'Người mời không còn là trưởng nhóm';
    if (party && party.members.size >= this.host.config.partyMax) return 'Nhóm đã đủ người';
    if (!party) {
      party = { leaderId: fromId, members: new Set([fromId]) };
      this.partyOf.set(fromId, party);
    }
    party.members.add(player.id);
    this.partyOf.set(player.id, party);
    this.publish(party);
    return null;
  }

  kick(leader: PlayerEntry, targetId: string): string | null {
    const party = this.partyOf.get(leader.id);
    if (!party || party.leaderId !== leader.id) return 'Chỉ trưởng nhóm được mời ra';
    if (!party.members.has(targetId) || targetId === leader.id) return 'Người này không ở trong nhóm';
    this.leave(targetId);
    return null;
  }

  leave(playerId: string): void {
    const party = this.partyOf.get(playerId);
    if (!party) return;
    party.members.delete(playerId);
    this.partyOf.delete(playerId);
    this.host.send(playerId, { kind: 'party', leaderId: null, members: [] });
    if (party.members.size === 1) {
      const [last] = party.members;
      this.partyOf.delete(last);
      this.host.send(last, { kind: 'party', leaderId: null, members: [] });
      return;
    }
    if (party.leaderId === playerId) party.leaderId = [...party.members][0];
    this.publish(party);
  }

  /** Keeps party frames (HP, level) roughly current. */
  update(): void {
    if (this.host.world.now < this.nextRefresh) return;
    this.nextRefresh = this.host.world.now + PARTY_REFRESH_SECONDS;
    for (const party of new Set(this.partyOf.values())) this.publish(party);
  }

  private publish(party: Party): void {
    const members: PartyMemberView[] = [];
    for (const id of party.members) {
      const p = this.host.players.get(id);
      if (!p) continue;
      members.push({ id, name: p.name, level: p.sim.progress.level, hp: Math.round(p.sim.vitals.hp), maxHp: Math.round(p.sim.vitals.maxHp), online: p.online });
    }
    for (const id of party.members) this.host.send(id, { kind: 'party', leaderId: party.leaderId, members });
  }
}

export class ChatManager {
  private readonly budget = new Map<string, { tokens: number; at: number }>();

  constructor(
    private readonly host: ShardHost,
    private readonly parties: PartyManager,
  ) {}

  say(from: PlayerEntry, channel: ChatChannel, text: string): string | null {
    // World chat reaches everyone, so it costs five times a local line.
    if (!this.spend(from.id, channel === 'world' ? 5 : 1)) return 'Bạn đang nhắn quá nhanh';
    let to: Iterable<string>;
    if (channel === 'party') {
      to = this.parties.membersOf(from.id);
    } else {
      to = [...this.host.players.values()]
        .filter((p) => channel === 'world' || horizontalDistance(p.sim, from.sim) <= this.host.config.chatNearRadius)
        .map((p) => p.id);
    }
    for (const id of to) this.host.send(id, { kind: 'chat', channel, fromId: from.id, from: from.name, text });
    return null;
  }

  forget(playerId: string): void {
    this.budget.delete(playerId);
  }

  private spend(playerId: string, cost: number): boolean {
    const now = this.host.world.now;
    const b = this.budget.get(playerId) ?? { tokens: 6, at: now };
    b.tokens = Math.min(6, b.tokens + (now - b.at));
    b.at = now;
    this.budget.set(playerId, b);
    if (b.tokens < cost) return false;
    b.tokens -= cost;
    return true;
  }
}
