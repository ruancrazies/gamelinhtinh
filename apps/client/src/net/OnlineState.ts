/**
 * What the player knows about their own social life online (`apps/client/src/net/OnlineState.ts`): items, party, duel,
 * trade, open invitations and world news, rebuilt from server events. No DOM and no Three.js.
 */
import { playersMayFight, pvpModeAt } from '@shared/pvpRules';
import type { ClientAction, ItemView, PartyMemberView, ServerGameEvent, SnapshotMessage } from '@shared/protocol';

type EventOf<K extends ServerGameEvent['kind']> = Extract<ServerGameEvent, { kind: K }>;

export interface Invitation {
  readonly kind: 'party' | 'duel' | 'trade';
  readonly fromId: string;
  readonly text: string;
  readonly expiresAt: number;
}

export interface NewsItem {
  readonly text: string;
  readonly x?: number;
  readonly z?: number;
}

/** Slightly shorter than on the server, so an offer on screen can still be accepted (s). */
export const INVITE_SECONDS = 28;

export class OnlineState {
  persistent = false;
  pvpAllowed = false;
  selfId: string | null = null;
  items: readonly ItemView[] = [];
  party: { readonly leaderId: string | null; readonly members: readonly PartyMemberView[] } = { leaderId: null, members: [] };
  duel: { readonly allies: ReadonlySet<string>; readonly opponents: ReadonlySet<string>; readonly beginsAt: number } | null = null;
  trade: EventOf<'trade'> | null = null;
  invitations: Invitation[] = [];
  readonly news = new Map<string, NewsItem>();

  /** `now` in seconds, any steady clock. */
  apply(ev: ServerGameEvent, now: number): void {
    switch (ev.kind) {
      case 'joined':
        // A fresh connection, perhaps to another shard: parties, duels and trades do not travel.
        this.selfId = ev.playerId;
        this.persistent = ev.persistent;
        this.pvpAllowed = ev.pvp;
        this.party = { leaderId: null, members: [] };
        this.duel = null;
        this.trade = null;
        this.invitations = [];
        this.news.clear();
        break;
      case 'inventory':
        this.items = ev.items;
        break;
      case 'party':
        this.party = { leaderId: ev.leaderId, members: ev.members };
        break;
      case 'partyInvited':
        this.invite('party', ev.fromId, `${ev.from} mời bạn vào nhóm`, now);
        break;
      case 'duelInvited':
        this.invite('duel', ev.fromId, ev.team ? `${ev.from} thách nhóm bạn đấu giao hữu` : `${ev.from} thách bạn đấu giao hữu`, now);
        break;
      case 'tradeInvited':
        this.invite('trade', ev.fromId, `${ev.from} muốn giao dịch`, now);
        break;
      case 'duelStarted':
        this.duel = { allies: new Set(ev.allies), opponents: new Set(ev.opponents), beginsAt: now + ev.seconds };
        break;
      case 'duelEnded':
        this.duel = null;
        break;
      case 'trade':
        this.trade = ev;
        break;
      case 'tradeEnded':
        this.trade = null;
        break;
      case 'worldNews':
        if (ev.over) this.news.delete(ev.eventId);
        else this.news.set(ev.eventId, { text: ev.text, x: ev.x, z: ev.z });
        break;
    }
  }

  private invite(kind: Invitation['kind'], fromId: string, text: string, now: number): void {
    this.invitations = [...this.invitations.filter((i) => i.kind !== kind || i.fromId !== fromId), { kind, fromId, text, expiresAt: now + INVITE_SECONDS }];
  }

  dropExpired(now: number): void {
    if (this.invitations.some((i) => i.expiresAt <= now)) this.invitations = this.invitations.filter((i) => i.expiresAt > now);
  }

  /** Answers the oldest open invitation. */
  answer(accept: boolean): ClientAction | null {
    const [first, ...rest] = this.invitations;
    if (!first) return null;
    this.invitations = rest;
    return { kind: `${first.kind}Answer`, fromId: first.fromId, accept } as ClientAction;
  }

  inParty(playerId: string): boolean {
    return this.party.members.some((m) => m.id === playerId);
  }

  /** The server's PvP rule as far as this client can tell; used only to predict the player's own attacks. */
  mayFight(attackerId: string, targetId: string, snapshot: SnapshotMessage | null, now: number): boolean {
    if (!this.pvpAllowed) return false;
    const at = (id: string) => {
      const p = snapshot?.players.find((q) => q.id === id) ?? (id === snapshot?.selfId ? snapshot.selfState : undefined);
      return p ? pvpModeAt(p.x, p.y, p.z) : 'none';
    };
    const running = this.duel !== null && now >= this.duel.beginsAt;
    return playersMayFight({
      attackerMode: at(attackerId),
      targetMode: at(targetId),
      sameParty: this.inParty(attackerId) && this.inParty(targetId),
      duelOpponents: running && (this.duel!.opponents.has(targetId) || this.duel!.opponents.has(attackerId)),
    });
  }
}
