/**
 * Daily life of town NPCs: every NPC has a job (blacksmith, farmer, herder, innkeeper, patron, merchant,
 * priest, guard, villager), a home and work spots from worldTownLife.ts. A small scheduler picks the next
 * task (go somewhere, then work / sit / pray there); day and night differ (workers go home at night and
 * vanish indoors; the tavern fills up). Routes follow the town's street graph and leave walled towns
 * through the gates.
 *
 * Pure TypeScript in `packages/shared/src` (no Three.js / DOM / Math.random) so both client and server run the
 * exact same town schedule.
 */
import type { WaypointNode } from './types.ts';
import type { WorldSite } from './worldSites.ts';
import type { Activity, JobKind, Spot, TownLife } from './worldTownLife.ts';
import { hasWall, wallRadius } from './worldTowns.ts';

/** Things NPCs say when the player walks up to them. */
const LINES: Record<JobKind, string[]> = {
  blacksmith: ['Keng! Keng!', 'Kiếm mới rèn, sắc lắm đấy.', 'Cần sửa giáp không?', 'Lò đang nóng, đứng xa ra!'],
  farmer: ['Mùa này lúa tốt.', 'Lũ quạ lại phá ruộng rồi.', 'Mưa thêm chút nữa là đẹp.', 'Đất ở đây màu mỡ lắm.'],
  herder: ['Đàn bò hôm nay ngoan ghê.', 'Coi chừng sói đêm qua.', 'Sữa tươi đây!'],
  innkeeper: ['Món nóng đây!', 'Vào quán nghỉ chân đi!', 'Rượu mới về, thử không?', 'Còn bàn trống đấy.'],
  patron: ['Ngon quá!', 'Thêm một vò nữa!', 'Nghe nói quái vật xuất hiện ngoài thành...', 'Hôm nay mệt quá.'],
  merchant: ['Mời ghé xem hàng!', 'Giá hời đây!', 'Hàng mới từ cảng Bờ Đông!', 'Mua nhiều có giảm giá.'],
  priest: ['Nguyện ngũ thần phù hộ.', 'Hãy cầu nguyện cùng ta.', 'Bình an cho lữ khách.'],
  guard: ['Dừng lại! ...À, mời qua.', 'Giữ trật tự trong thành.', 'Đêm nay phải canh kỹ.', 'Thấy quái thì báo ngay!'],
  villager: ['Chào lữ khách!', 'Trời hôm nay đẹp nhỉ.', 'Đi chợ thôi.', 'Ông thợ rèn lại cãi nhau với chủ quán.'],
};

type Pt = { x: number; z: number };

interface Task {
  kind: 'go' | 'do';
  route: Pt[];
  spot: Spot | null;
  /** Seconds to perform the activity once there. */
  duration: number;
  t: number;
  /** After arriving: vanish indoors (home at night). */
  enterHome: boolean;
  seat: number;
}

interface Mind {
  job: JobKind;
  slot: number;
  home: Spot;
  task: Task | null;
  sayAt: number;
  stuck: number;
  lastD: number;
}

/** Minimal NPC interface needed by `TownBrain` (decoupled from client rendering/DOM `Npc`). */
export interface TownNpc {
  x: number;
  z: number;
  yaw: number;
  speed: number;
  walkPhase: number;
  /** Optional presentation hook for speech chatter near a player. */
  say?(text: string, now: number): void;
}

/** What the brain needs from its host (client `NpcManager` or headless server). */
export interface BrainHost<TNpc extends TownNpc = TownNpc> {
  collide(npc: TNpc): void;
  setHidden(npc: TNpc, hidden: boolean): void;
}

export class TownBrain<TNpc extends TownNpc = TownNpc> {
  private readonly minds = new WeakMap<TownNpc, Mind>();
  private readonly nodes: WaypointNode[];
  private readonly byId: Map<string, WaypointNode>;
  private readonly seatsTaken = new Set<number>();
  private readonly R: number;
  private rngState: number;

  constructor(
    private readonly town: WorldSite,
    private readonly life: TownLife,
    waypoints: WaypointNode[],
    private readonly isNight: () => boolean,
    seed: number,
  ) {
    this.nodes = waypoints;
    this.byId = new Map(waypoints.map((n) => [n.id, n]));
    this.R = hasWall(town) ? wallRadius(town) : Infinity;
    this.rngState = (seed ^ 0x2545f491) >>> 0;
  }

  private rand(): number {
    this.rngState = (this.rngState + 0x6d2b79f5) >>> 0;
    let t = this.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  private range(a: number, b: number): number {
    return a + this.rand() * (b - a);
  }
  private pick<T>(list: T[]): T | null {
    return list.length ? list[Math.floor(this.rand() * list.length)] : null;
  }

  // ------------------------------------------------------------------------------ setup

  assign(npc: TNpc, job: JobKind, slot: number): void {
    const homes = this.life.homes;
    const home = homes.length ? homes[(slot * 7 + job.length) % homes.length] : { x: this.town.x, z: this.town.z, yaw: 0, activity: 'idle' as Activity };
    this.minds.set(npc, { job, slot, home, task: null, sayAt: 0, stuck: 0, lastD: Infinity });
  }

  jobOf(npc: TNpc): JobKind | null {
    return this.minds.get(npc)?.job ?? null;
  }

  /** First placement: start right at the first task's spot so towns look busy immediately. */
  init(npc: TNpc): void {
    const m = this.minds.get(npc);
    if (!m) return;
    this.releaseSeat(m);
    m.task = this.nextTask(npc, m);
    const p = m.task.spot ?? m.task.route[m.task.route.length - 1] ?? m.home;
    npc.x = p.x + this.range(-0.3, 0.3);
    npc.z = p.z + this.range(-0.3, 0.3);
    m.task.route = [];
    m.task.kind = 'do';
    if (m.task.enterHome) m.task.duration = 0;
  }

  /** Forget the current task (after a fight, a respawn...). */
  reset(npc: TNpc): void {
    const m = this.minds.get(npc);
    if (!m) return;
    this.releaseSeat(m);
    m.task = null;
  }

  private releaseSeat(m: Mind): void {
    if (m.task && m.task.seat >= 0) this.seatsTaken.delete(m.task.seat);
  }

  // ------------------------------------------------------------------------------ scheduling

  private spotsOf(job: JobKind): Spot[] {
    return this.life.spots[job];
  }

  private ownSpot(m: Mind): Spot | null {
    const s = this.spotsOf(m.job);
    return s.length ? s[m.slot % s.length] : null;
  }

  private freeSeat(): number {
    const free: number[] = [];
    this.life.seats.forEach((_, i) => !this.seatsTaken.has(i) && free.push(i));
    return free.length ? free[Math.floor(this.rand() * free.length)] : -1;
  }

  private nextTask(npc: TNpc, m: Mind): Task {
    const night = this.isNight();
    const go = (spot: Spot | null, duration: number, enterHome = false, seat = -1): Task => ({
      kind: 'go',
      route: spot ? this.route({ x: npc.x, z: npc.z }, spot) : [],
      spot,
      duration,
      t: 0,
      enterHome,
      seat,
    });
    const goHome = () => go(m.home, 0, true);
    const sit = (dur: number): Task | null => {
      const seat = this.freeSeat();
      if (seat < 0) return null;
      this.seatsTaken.add(seat);
      return go(this.life.seats[seat], dur, false, seat);
    };
    const r = this.rand();
    switch (m.job) {
      case 'blacksmith':
        if (night) return goHome();
        if (r < 0.15) return sit(this.range(20, 40)) ?? go(this.ownSpot(m), this.range(25, 50));
        return go(r < 0.8 ? this.ownSpot(m) : this.pick(this.spotsOf('blacksmith')), this.range(25, 60));
      case 'farmer':
        if (night) return goHome();
        return go(this.pick(this.spotsOf('farmer')), this.range(15, 35));
      case 'herder':
        if (night) return goHome();
        return go(this.pick(this.spotsOf('herder')), this.range(20, 40));
      case 'innkeeper': {
        // stay around the tavern this innkeeper belongs to
        const anchor = this.ownSpot(m);
        const near = anchor ? this.spotsOf('innkeeper').filter((s) => Math.hypot(s.x - anchor.x, s.z - anchor.z) < 12) : [];
        return go(this.pick(near) ?? anchor, this.range(5, 12));
      }
      case 'patron':
        if (night || r < 0.75) return sit(this.range(30, 90)) ?? go(this.pick(this.spotsOf('villager')), this.range(10, 20));
        return go(this.pick(this.spotsOf('villager')), this.range(10, 20));
      case 'merchant':
        if (night) return goHome();
        return go(r < 0.85 ? this.ownSpot(m) : this.pick(this.spotsOf('villager')), this.range(40, 90));
      case 'priest':
        return go(this.ownSpot(m), this.range(30, 60));
      case 'guard': {
        if (r < 0.3 && this.nodes.length) {
          // patrol to a random point on the outer street, look around there
          const outer = this.nodes.filter((n) => Math.hypot(n.x - this.town.x, n.z - this.town.z) > (this.R === Infinity ? 0 : this.R * 0.55));
          const n = this.pick(outer.length ? outer : this.nodes)!;
          return go({ x: n.x, z: n.z, yaw: Math.atan2(n.x - this.town.x, n.z - this.town.z), activity: 'guard' }, this.range(5, 10));
        }
        return go(this.ownSpot(m) ?? this.pick(this.spotsOf('guard')), this.range(30, 70));
      }
      case 'villager':
      default:
        if (night) return r < 0.6 ? goHome() : sit(this.range(30, 80)) ?? goHome();
        if (r < 0.2) return sit(this.range(20, 50)) ?? go(this.pick(this.spotsOf('villager')), this.range(15, 40));
        return go(this.pick(this.spotsOf('villager')), this.range(15, 40));
    }
  }

  // ------------------------------------------------------------------------------ routing

  private nearestNode(p: Pt): WaypointNode | null {
    let best: WaypointNode | null = null;
    let bd = Infinity;
    for (const n of this.nodes) {
      const d = (n.x - p.x) ** 2 + (n.z - p.z) ** 2;
      if (d < bd) {
        bd = d;
        best = n;
      }
    }
    return best;
  }

  /** Dijkstra over the street graph (≤ ~150 nodes). */
  private graphPath(a: WaypointNode, b: WaypointNode): Pt[] {
    if (a === b) return [{ x: a.x, z: a.z }];
    const dist = new Map<string, number>([[a.id, 0]]);
    const prev = new Map<string, string>();
    const open = new Set<string>([a.id]);
    while (open.size) {
      let cur = '';
      let cd = Infinity;
      for (const id of open) {
        const d = dist.get(id)!;
        if (d < cd) {
          cd = d;
          cur = id;
        }
      }
      open.delete(cur);
      if (cur === b.id) break;
      const cn = this.byId.get(cur)!;
      for (const nid of cn.neighbors) {
        const nn = this.byId.get(nid);
        if (!nn) continue;
        const nd = cd + Math.hypot(nn.x - cn.x, nn.z - cn.z);
        if (nd < (dist.get(nid) ?? Infinity)) {
          dist.set(nid, nd);
          prev.set(nid, cur);
          open.add(nid);
        }
      }
    }
    const out: Pt[] = [];
    for (let id: string | undefined = b.id; id; id = prev.get(id)) {
      const n = this.byId.get(id)!;
      out.push({ x: n.x, z: n.z });
      if (id === a.id) break;
    }
    return out.reverse();
  }

  private inside(p: Pt): boolean {
    return Math.hypot(p.x - this.town.x, p.z - this.town.z) < this.R - 2;
  }

  private gateFor(p: Pt): TownLife['gates'][number] | null {
    const a = Math.atan2(p.x - this.town.x, p.z - this.town.z);
    let best: TownLife['gates'][number] | null = null;
    let bd = Infinity;
    for (const g of this.life.gates) {
      const d = Math.abs(Math.atan2(Math.sin(a - g.angle), Math.cos(a - g.angle)));
      if (d < bd) {
        bd = d;
        best = g;
      }
    }
    return best;
  }

  /** Points to walk through from `from` to `to`, leaving / entering walled towns through a gate. */
  private route(from: Pt, to: Pt): Pt[] {
    const inFrom = this.inside(from);
    const inTo = this.inside(to);
    const street = (a: Pt, b: Pt): Pt[] => {
      const na = this.nearestNode(a);
      const nb = this.nearestNode(b);
      if (!na || !nb) return [];
      // skip the graph for short hops
      if (Math.hypot(a.x - b.x, a.z - b.z) < 12) return [];
      return this.graphPath(na, nb);
    };
    if (this.R === Infinity || (inFrom && inTo)) return [...street(from, to), { x: to.x, z: to.z }];
    if (inFrom && !inTo) {
      const g = this.gateFor(to);
      if (!g) return [{ x: to.x, z: to.z }];
      return [...street(from, g.inner), g.inner, g.outer, { x: to.x, z: to.z }];
    }
    if (!inFrom && inTo) {
      const g = this.gateFor(from);
      if (!g) return [{ x: to.x, z: to.z }];
      return [g.outer, g.inner, ...street(g.inner, to), { x: to.x, z: to.z }];
    }
    return [{ x: to.x, z: to.z }];
  }

  // ------------------------------------------------------------------------------ per frame

  /**
   * Advances the NPC's daily life. Returns the activity to pose (or null while walking).
   * `hidden` NPCs (indoors) are woken up when their schedule says so.
   */
  update(npc: TNpc, dt: number, now: number, host: BrainHost<TNpc>, player: Pt, hidden: boolean): { activity: Activity | null; t: number; walking: boolean } {
    const m = this.minds.get(npc);
    if (!m) return { activity: null, t: 0, walking: false };
    if (hidden) {
      // indoors: come out when it is day again (or for the evening tavern)
      if (!this.isNight() || (m.job === 'villager' && this.rand() < dt * 0.02)) {
        host.setHidden(npc, false);
        npc.x = m.home.x;
        npc.z = m.home.z;
        m.task = null;
      } else {
        return { activity: null, t: 0, walking: false };
      }
    }
    if (!m.task) {
      m.task = this.nextTask(npc, m);
      m.stuck = 0;
      m.lastD = Infinity;
    }
    const task = m.task;
    if (task.kind === 'go') {
      const target = task.route[0] ?? task.spot;
      if (!target) {
        m.task = null;
        return { activity: 'idle', t: 0, walking: false };
      }
      const dx = target.x - npc.x;
      const dz = target.z - npc.z;
      const d = Math.hypot(dx, dz);
      if (d < (task.route.length > 1 ? 1.2 : 0.35)) {
        task.route.shift();
        if (!task.route.length) {
          if (task.enterHome) {
            host.setHidden(npc, true);
            m.task = null;
            return { activity: null, t: 0, walking: false };
          }
          task.kind = 'do';
          task.t = 0;
          if (task.spot) {
            npc.x = task.spot.x;
            npc.z = task.spot.z;
          }
        }
        return { activity: 'idle', t: 0, walking: false };
      }
      const speed = npc.speed * (m.job === 'guard' ? 0.9 : 1);
      const step = Math.min(d, speed * dt);
      npc.x += (dx / d) * step;
      npc.z += (dz / d) * step;
      let diff = Math.atan2(dx, dz) - npc.yaw;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      npc.yaw += diff * Math.min(1, dt * 8);
      npc.walkPhase += dt * speed * 5;
      host.collide(npc);
      // stuck: skip to the next point
      m.stuck += dt;
      if (m.stuck > 3) {
        if (m.lastD - d < 0.6) {
          npc.x = target.x;
          npc.z = target.z;
        }
        m.stuck = 0;
        m.lastD = d;
      }
      return { activity: null, t: 0, walking: true };
    }
    // doing
    task.t += dt;
    if (task.spot) {
      let diff = task.spot.yaw - npc.yaw;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      npc.yaw += diff * Math.min(1, dt * 6);
    }
    if (task.t >= task.duration) {
      this.releaseSeat(m);
      m.task = null;
    }
    // chatter when the player is close
    if (Math.hypot(player.x - npc.x, player.z - npc.z) < 7 && now > m.sayAt) {
      m.sayAt = now + this.range(7, 14);
      const line = this.pick(LINES[m.job]);
      if (line) npc.say?.(line, now);
    }
    return { activity: task.spot?.activity ?? 'idle', t: task.t, walking: false };
  }
}
