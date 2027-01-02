/**
 * What the player knows about their own life online (`apps/client/src/net/OnlineState.ts`): items, gold, quests, party,
 * duel, trade, open invitations and world news, rebuilt from server events. No DOM and no Three.js.
 */
import { playersMayFight, pvpModeAt } from '@shared/pvpRules';
import type { ClientAction, ItemView, PartyMemberView, QuestView, ServerGameEvent, SnapshotMessage } from '@shared/protocol';
import { giverById } from '@shared/quests/givers';
import { MAX_ACTIVE_QUESTS, OFFER_SECONDS } from '@shared/quests/questRules';

type EventOf<K extends ServerGameEvent['kind']> = Extract<ServerGameEvent, { kind: K }>;

export interface Invitation {
  readonly kind: 'party' | 'duel' | 'trade' | 'quest';
  /** The player asking, or the ID of the quest that came up. */
  readonly fromId: string;
  readonly text: string;
  /** Work that came up by itself. */
  readonly quest?: QuestView;
  /** Time to answer in full (s). */
  readonly seconds: number;
  readonly expiresAt: number;
}

export interface NewsItem {
  readonly text: string;
  readonly x?: number;
  readonly z?: number;
  readonly camp?: boolean;
}

/** A quest in the journal. */
export interface ActiveQuest extends QuestView {
  /** When it runs out, on the clock given to `apply` (s). */
  readonly until: number;
}

/** Over a giver's head: work to hand in, work to ask for, work of theirs still under way. */
export type GiverMark = 'handIn' | 'work' | 'waiting' | null;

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
  gold = 0;
  quests: readonly ActiveQuest[] = [];
  /** What each giver last answered. */
  readonly offers = new Map<string, { readonly text: string; readonly quests: readonly QuestView[]; readonly at: number }>();
  /** The store of the trader last looked at: units by item. */
  market: { readonly giverId: string; readonly stock: ReadonlyMap<string, number> } | null = null;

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
        this.gold = 0;
        this.quests = [];
        this.offers.clear();
        this.market = null;
        break;
      case 'quests':
        this.quests = ev.quests.map((q) => ({ ...q, until: now + q.seconds }));
        this.invitations = this.invitations.filter((i) => !ev.quests.some((q) => q.id === i.fromId));
        // Taken ones are no longer on offer, also after giving them up.
        for (const [id, o] of this.offers) this.offers.set(id, { ...o, quests: o.quests.filter((q) => !ev.quests.some((t) => t.id === q.id)) });
        break;
      case 'questFound':
        // The server keeps only the latest one open.
        this.invitations = [
          ...this.invitations.filter((i) => i.kind !== 'quest'),
          { kind: 'quest', fromId: ev.quest.id, text: ev.quest.title, quest: ev.quest, seconds: ev.answerSeconds, expiresAt: now + ev.answerSeconds },
        ];
        break;
      case 'questProgress':
        this.quests = this.quests.map((q) => (q.id === ev.questId ? { ...q, progress: ev.progress } : q));
        break;
      case 'questOffers':
        this.offers.set(ev.giverId, { text: ev.text, quests: ev.offers, at: now });
        break;
      case 'gold':
        this.gold = ev.gold;
        break;
      case 'market':
        this.market = { giverId: ev.giverId, stock: new Map(ev.goods.map((g) => [g.item, g.stock])) };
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
        else this.news.set(ev.eventId, { text: ev.text, x: ev.x, z: ev.z, camp: ev.camp });
        break;
    }
  }

  private invite(kind: Invitation['kind'], fromId: string, text: string, now: number): void {
    this.invitations = [...this.invitations.filter((i) => i.kind !== kind || i.fromId !== fromId), { kind, fromId, text, seconds: INVITE_SECONDS, expiresAt: now + INVITE_SECONDS }];
  }

  dropExpired(now: number): void {
    if (this.invitations.some((i) => i.expiresAt <= now)) this.invitations = this.invitations.filter((i) => i.expiresAt > now);
  }

  /** Answers the oldest open invitation. */
  answer(accept: boolean): ClientAction | null {
    const [first, ...rest] = this.invitations;
    if (!first) return null;
    this.invitations = rest;
    if (first.kind === 'quest') return { kind: accept ? 'questAccept' : 'questDecline', questId: first.fromId };
    return { kind: `${first.kind}Answer`, fromId: first.fromId, accept } as ClientAction;
  }

  inBag(item: string): number {
    return this.items.reduce((n, i) => n + (i.loc === 'bag' && i.defId === item ? i.count : 0), 0);
  }

  /** Monsters killed, spots seen or goods in the bag, never more than asked for. */
  doneOf(q: QuestView): number {
    const { objective } = q;
    return Math.min(objective.count, objective.kind === 'gather' ? this.inBag(objective.item) : q.progress);
  }

  isReady(q: QuestView): boolean {
    return this.doneOf(q) >= q.objective.count;
  }

  /** Where to go for a quest now: back to whoever pays, after a moving event, or to the next spot. */
  placeOf(q: QuestView): { readonly x: number; readonly z: number } {
    if (this.isReady(q)) return giverById(q.giverId) ?? q;
    const news = q.objective.kind === 'event' ? this.news.get(q.objective.eventId) : undefined;
    return news?.x !== undefined && news.z !== undefined ? { x: news.x, z: news.z } : q;
  }

  markOf(giverId: string, now: number): GiverMark {
    if (!this.persistent) return null;
    const theirs = this.quests.filter((q) => q.giverId === giverId);
    if (theirs.some((q) => this.isReady(q))) return 'handIn';
    const heard = this.offers.get(giverId);
    const nothingLeft = heard !== undefined && heard.quests.length === 0 && now < heard.at + OFFER_SECONDS;
    if (this.quests.length < MAX_ACTIVE_QUESTS && !nothingLeft) return 'work';
    return theirs.length > 0 ? 'waiting' : null;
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
